package com.pdf.backend.service.pdf;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.Locale;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDResources;
import org.apache.pdfbox.pdmodel.graphics.PDXObject;
import org.apache.pdfbox.pdmodel.graphics.form.PDFormXObject;
import org.apache.pdfbox.pdmodel.graphics.image.JPEGFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.cos.COSName;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfCompressService {

	public record CompressResult(TempWorkspace workspace, Path compressedPdf) {
	}

	public CompressResult compress(MultipartFile file, String level) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		CompressionProfile profile = CompressionProfile.from(level);

		TempWorkspace workspace = TempWorkspace.create("pdf-compress-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			file.transferTo(input);

			Path output = workspace.createTempFile("compressed-", ".pdf");

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				for (PDPage page : doc.getPages()) {
					processResources(doc, page.getResources(), profile);
				}

				doc.save(output.toFile());
				workspace.track(output);
				return new CompressResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void processResources(PDDocument doc, PDResources resources, CompressionProfile profile)
			throws IOException {
		if (resources == null) {
			return;
		}

		for (COSName name : resources.getXObjectNames()) {
			PDXObject xObject = resources.getXObject(name);
			if (xObject instanceof PDImageXObject image) {
				PDImageXObject recompressed = recompressImage(doc, image, profile);
				if (recompressed != null) {
					resources.put(name, recompressed);
				}
			} else if (xObject instanceof PDFormXObject form) {
				processResources(doc, form.getResources(), profile);
			}
		}
	}

	private static PDImageXObject recompressImage(PDDocument doc, PDImageXObject image, CompressionProfile profile)
			throws IOException {
		BufferedImage buffered = image.getImage();
		if (buffered == null) {
			return null;
		}

		BufferedImage scaled = downscaleIfNeeded(buffered, profile.maxDimension);
		BufferedImage rgb = toRgb(scaled);

		return JPEGFactory.createFromImage(doc, rgb, profile.jpegQuality);
	}

	private static BufferedImage downscaleIfNeeded(BufferedImage input, int maxDimension) {
		if (maxDimension <= 0) {
			return input;
		}

		int w = input.getWidth();
		int h = input.getHeight();
		int max = Math.max(w, h);
		if (max <= maxDimension) {
			return input;
		}

		double scale = (double) maxDimension / (double) max;
		int nw = Math.max(1, (int) Math.round(w * scale));
		int nh = Math.max(1, (int) Math.round(h * scale));

		BufferedImage out = new BufferedImage(nw, nh, BufferedImage.TYPE_INT_RGB);
		Graphics2D g = out.createGraphics();
		try {
			g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
			g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
			g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
			g.drawImage(input, 0, 0, nw, nh, null);
		} finally {
			g.dispose();
		}
		return out;
	}

	private static BufferedImage toRgb(BufferedImage input) {
		if (input.getType() == BufferedImage.TYPE_INT_RGB) {
			return input;
		}
		BufferedImage out = new BufferedImage(input.getWidth(), input.getHeight(), BufferedImage.TYPE_INT_RGB);
		Graphics2D g = out.createGraphics();
		try {
			g.drawImage(input, 0, 0, null);
		} finally {
			g.dispose();
		}
		return out;
	}

	private record CompressionProfile(float jpegQuality, int maxDimension) {
		static CompressionProfile from(String level) {
			String normalized = level == null ? "medium" : level.trim().toLowerCase(Locale.ROOT);
			if (normalized.isBlank()) normalized = "medium";

			return switch (normalized) {
				case "low" -> new CompressionProfile(0.85f, 2000);
				case "high" -> new CompressionProfile(0.45f, 1000);
				default -> new CompressionProfile(0.65f, 1500);
			};
		}
	}
}
