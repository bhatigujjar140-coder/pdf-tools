package com.pdf.backend.service.pdf;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import javax.imageio.ImageIO;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfToImageService {

	private static final Logger log = LoggerFactory.getLogger(PdfToImageService.class);

	private static final int DEFAULT_PREVIEW_DPI = 150;
	private static final int DEFAULT_DOWNLOAD_DPI = 300;
	private static final int MIN_DPI = 72;
	private static final int MAX_DPI = 600;
	private static final long MAX_PIXELS_PER_PAGE = 100_000_000L;
	private static final int MAX_PARALLEL_THREADS = 4;

	public record PdfToImageResult(TempWorkspace workspace, Path zipFile) {
	}

	public record PdfToImageStreamPlan(TempWorkspace workspace, Path inputPdf, String ext, int dpi) {
	}

	private record RenderedPage(int pageIndex, byte[] bytes) {
	}

	public int resolveDpi(String purpose, Integer dpi) {
		if (dpi != null) {
			if (dpi < MIN_DPI || dpi > MAX_DPI) {
				throw new IllegalArgumentException("dpi must be between " + MIN_DPI + " and " + MAX_DPI);
			}
			return dpi;
		}

		String p = purpose == null ? "download" : purpose.trim().toLowerCase(Locale.ROOT);
		if (p.isBlank()) {
			p = "download";
		}
		return p.equals("preview") ? DEFAULT_PREVIEW_DPI : DEFAULT_DOWNLOAD_DPI;
	}

	public String normalizeExt(String format) {
		String normalized = format == null ? "png" : format.trim().toLowerCase(Locale.ROOT);
		if (normalized.isBlank()) {
			normalized = "png";
		}
		if (!normalized.equals("png") && !normalized.equals("jpg") && !normalized.equals("jpeg")) {
			throw new IllegalArgumentException("Invalid format. Use 'png' or 'jpg'");
		}
		return normalized.equals("jpeg") ? "jpg" : normalized;
	}

	public void writeZip(Path pdfFile, String ext, int dpi, OutputStream outputStream) throws IOException {
		if (pdfFile == null) {
			throw new IllegalArgumentException("PDF file is required");
		}
		if (outputStream == null) {
			throw new IllegalArgumentException("Output stream is required");
		}
		if (dpi < MIN_DPI || dpi > MAX_DPI) {
			throw new IllegalArgumentException("dpi must be between " + MIN_DPI + " and " + MAX_DPI);
		}
		final String extFinal = (ext == null || ext.isBlank()) ? "png" : ext;

		int threads = Math.max(1, Math.min(Runtime.getRuntime().availableProcessors(), MAX_PARALLEL_THREADS));
		ExecutorService executor = Executors.newFixedThreadPool(threads);

		try (PDDocument doc = PDDocument.load(pdfFile.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
			int pageCount = doc.getNumberOfPages();
			if (pageCount <= 0) {
				throw new IllegalArgumentException("PDF has no pages");
			}

			ThreadLocal<PDFRenderer> rendererTl = ThreadLocal.withInitial(() -> new PDFRenderer(doc));
			ZipOutputStream zos = new ZipOutputStream(outputStream);
			try {
				for (int base = 0; base < pageCount; base += threads) {
					int end = Math.min(pageCount, base + threads);
					List<Future<RenderedPage>> futures = new ArrayList<>(end - base);
					for (int i = base; i < end; i++) {
						final int pageIndex = i;
						futures.add(executor.submit(() -> renderPage(rendererTl.get(), doc, pageIndex, dpi, extFinal)));
					}

					for (Future<RenderedPage> f : futures) {
						RenderedPage rp = getFuture(f);
						String name = String.format(Locale.ROOT, "page-%03d.%s", rp.pageIndex + 1, extFinal);
						zos.putNextEntry(new ZipEntry(name));
						zos.write(rp.bytes);
						zos.closeEntry();
					}
				}
			} finally {
				zos.finish();
				zos.flush();
			}
		} finally {
			executor.shutdown();
			try {
				executor.awaitTermination(3, TimeUnit.SECONDS);
			} catch (InterruptedException ignored) {
				Thread.currentThread().interrupt();
			}
			executor.shutdownNow();
		}
	}

	private static RenderedPage renderPage(PDFRenderer renderer, PDDocument doc, int pageIndex, int dpi, String ext)
			throws IOException {
		long startNanos = System.nanoTime();
		log.info("PDF→Image: rendering page {} at {} DPI", pageIndex + 1, dpi);

		validatePageSize(doc.getPage(pageIndex), dpi);

		var image = renderer.renderImageWithDPI(pageIndex, dpi, ImageType.RGB);
		try {
			ByteArrayOutputStream baos = new ByteArrayOutputStream(64 * 1024);
			boolean ok = ImageIO.write(image, ext, baos);
			if (!ok) {
				throw new IllegalArgumentException("Unsupported output format: " + ext);
			}
			byte[] bytes = baos.toByteArray();
			long tookMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNanos);
			log.info("PDF→Image: done page {} ({} bytes, {} ms)", pageIndex + 1, bytes.length, tookMs);
			return new RenderedPage(pageIndex, bytes);
		} finally {
			image.flush();
		}
	}

	private static void validatePageSize(PDPage page, int dpi) {
		PDRectangle box = page.getCropBox() != null ? page.getCropBox() : page.getMediaBox();
		if (box == null) {
			return;
		}
		double widthPx = (box.getWidth() / 72.0) * dpi;
		double heightPx = (box.getHeight() / 72.0) * dpi;
		long pixels = (long) Math.ceil(widthPx) * (long) Math.ceil(heightPx);
		if (pixels > MAX_PIXELS_PER_PAGE) {
			throw new IllegalArgumentException(
					"Page is too large to render at " + dpi + " DPI. Try a lower dpi (e.g. 150-200).");
		}
	}

	private static RenderedPage getFuture(Future<RenderedPage> f) throws IOException {
		try {
			return f.get();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IOException("Interrupted while rendering page", e);
		} catch (ExecutionException e) {
			Throwable cause = e.getCause();
			if (cause instanceof IllegalArgumentException iae) {
				throw iae;
			}
			if (cause instanceof IOException ioe) {
				throw ioe;
			}
			throw new IOException("Failed to render page", cause);
		}
	}

	public PdfToImageStreamPlan prepareStream(MultipartFile file, String format, String purpose, Integer dpi)
			throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String ext = normalizeExt(format);
		int resolvedDpi = resolveDpi(purpose, dpi);

		TempWorkspace workspace = TempWorkspace.create("pdf-to-img-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			file.transferTo(input.toFile());
			workspace.track(input);
			return new PdfToImageStreamPlan(workspace, input, ext, resolvedDpi);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	public PdfToImageResult convert(MultipartFile file, String format) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		String ext = normalizeExt(format);

		TempWorkspace workspace = TempWorkspace.create("pdf-to-img-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			file.transferTo(input.toFile());

			Path zip = workspace.createTempFile("images-", ".zip");
			try (OutputStream out = Files.newOutputStream(zip)) {
				writeZip(input, ext, DEFAULT_PREVIEW_DPI, out);
			}

			workspace.track(zip);
			return new PdfToImageResult(workspace, zip);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}
}
