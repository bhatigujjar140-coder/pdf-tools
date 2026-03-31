package com.pdf.backend.service.pdf;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;

import javax.imageio.ImageIO;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.multipdf.PDFMergerUtility;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfOcrService {

	public record OcrResult(TempWorkspace workspace, Path pdfFile) {
	}

	public OcrResult ocr(MultipartFile file) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-ocr-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			final int dpi = 300;
			final String lang = "eng";

			List<Path> pagePdfs = new ArrayList<>();
			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				PDFRenderer renderer = new PDFRenderer(doc);
				for (int i = 0; i < pageCount; i++) {
					var image = renderer.renderImageWithDPI(i, dpi, ImageType.RGB);
					Path imgPath = Objects.requireNonNull(workspace.createTempFile("page-" + (i + 1) + "-", ".png"));
					ImageIO.write(image, "png", imgPath.toFile());

					Path pagePdf = runTesseractPdf(imgPath, workspace.getDir(), lang);
					workspace.track(pagePdf);
					pagePdfs.add(pagePdf);
				}
			}

			Path output = Objects.requireNonNull(workspace.createTempFile("ocr-", ".pdf"));
			mergePdfs(pagePdfs, output);

			workspace.track(output);
			return new OcrResult(workspace, output);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void mergePdfs(List<Path> sources, Path dest) throws IOException {
		PDFMergerUtility merger = new PDFMergerUtility();
		for (Path p : sources) {
			merger.addSource(p.toFile());
		}
		merger.setDestinationFileName(dest.toAbsolutePath().toString());
		merger.mergeDocuments(MemoryUsageSetting.setupTempFileOnly());
	}

	private static Path runTesseractPdf(Path imagePath, Path workingDir, String lang) throws IOException {
		String tesseract = resolveTesseractExecutable();
		String base = workingDir.resolve("tess-" + UUID.randomUUID()).toAbsolutePath().toString();
		List<String> cmd = new ArrayList<>(Arrays.asList(
				tesseract,
				imagePath.toAbsolutePath().toString(),
				base,
				"-l",
				(lang == null || lang.isBlank()) ? "eng" : lang,
				"pdf"));

		ProcessBuilder pb = new ProcessBuilder(cmd);
		pb.directory(workingDir.toFile());
		pb.redirectErrorStream(true);

		Process p;
		try {
			p = pb.start();
		} catch (IOException e) {
			throw new IOException(
					"OCR engine unavailable. Cannot execute Tesseract (" + tesseract
							+ "). Set TESSERACT_PATH to the full path of tesseract.exe or add it to PATH.",
				e);
		}

		ByteArrayOutputStream baos = new ByteArrayOutputStream();
		try (InputStream in = p.getInputStream()) {
			in.transferTo(baos);
		}

		try {
			int exit = p.waitFor();
			if (exit != 0) {
				String out = baos.toString(StandardCharsets.UTF_8);
				throw new IOException("Tesseract OCR failed (exit " + exit + "): " + out);
			}
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IOException("Tesseract OCR interrupted", e);
		}

		Path outPdf = Path.of(base + ".pdf");
		if (!Files.exists(outPdf)) {
			String out = baos.toString(StandardCharsets.UTF_8);
			throw new IOException("Tesseract did not produce output PDF. Output: " + out);
		}
		return outPdf;
	}

	private static String resolveTesseractExecutable() {
		String configured = System.getenv("TESSERACT_PATH");
		if (configured != null) {
			String trimmed = configured.trim();
			if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length() > 1) {
				trimmed = trimmed.substring(1, trimmed.length() - 1);
			}
			if (!trimmed.isBlank()) {
				try {
					Path p = Path.of(trimmed);
					if (Files.isRegularFile(p)) {
						return p.toAbsolutePath().toString();
					}
					if (Files.isDirectory(p)) {
						Path exe = p.resolve("tesseract.exe");
						if (Files.exists(exe)) {
							return exe.toAbsolutePath().toString();
						}
						Path bin = p.resolve("tesseract");
						if (Files.exists(bin)) {
							return bin.toAbsolutePath().toString();
						}
					}
				} catch (Exception ignored) {
				}
			}
		}

		String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
		if (os.contains("win")) {
			String[] candidates = new String[] {
					"C:\\Program Files\\Tesseract-OCR\\tesseract.exe",
					"C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe"
			};
			for (String c : candidates) {
				try {
					Path p = Path.of(c);
					if (Files.isRegularFile(p)) {
						return p.toAbsolutePath().toString();
					}
				} catch (Exception ignored) {
				}
			}
		}
		return "tesseract";
	}
}
