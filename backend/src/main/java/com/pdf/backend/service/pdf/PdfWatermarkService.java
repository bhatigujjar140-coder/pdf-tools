package com.pdf.backend.service.pdf;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Objects;

import javax.imageio.ImageIO;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfWatermarkService {

	public record WatermarkResult(TempWorkspace workspace, Path pdfFile) {
	}

	public WatermarkResult watermark(MultipartFile file, String text, MultipartFile image) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String normalizedText = text == null ? "" : text.trim();
		boolean hasText = !normalizedText.isBlank();
		boolean hasImage = image != null && !image.isEmpty();
		if (!hasText && !hasImage) {
			throw new IllegalArgumentException("Watermark text or image is required");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-watermark-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			Path imagePath = null;
			if (image != null && !image.isEmpty()) {
				MultipartFile img = image;
				String ext = imageExtension(img);
				imagePath = Objects.requireNonNull(workspace.createTempFile("watermark-", ext));
				img.transferTo(imagePath);
			}

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				PDImageXObject watermarkImage = null;
				if (imagePath != null) {
					BufferedImage bi = ImageIO.read(imagePath.toFile());
					if (bi == null) {
						throw new IllegalArgumentException("Unsupported watermark image format");
					}
					watermarkImage = LosslessFactory.createFromImage(doc, bi);
				}

				for (int i = 0; i < pageCount; i++) {
					PDPage page = doc.getPage(i);
					addWatermarkToPage(doc, page, normalizedText, watermarkImage);
				}

				Path output = Objects.requireNonNull(workspace.createTempFile("watermarked-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new WatermarkResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void addWatermarkToPage(PDDocument doc, PDPage page, String text, PDImageXObject image)
			throws IOException {
		PDRectangle box = page.getCropBox() != null ? page.getCropBox() : page.getMediaBox();
		float w = box.getWidth();
		float h = box.getHeight();

		int rotation = normalizeRotation(page.getRotation());
		float displayW = (rotation == 90 || rotation == 270) ? h : w;
		float displayH = (rotation == 90 || rotation == 270) ? w : h;

		float centerXd = displayW / 2f;
		float centerYd = displayH / 2f;

		float x;
		float y;
		switch (rotation) {
			case 0 -> {
				x = centerXd;
				y = centerYd;
			}
			case 90 -> {
				x = w - centerYd;
				y = centerXd;
			}
			case 180 -> {
				x = w - centerXd;
				y = h - centerYd;
			}
			case 270 -> {
				x = centerYd;
				y = h - centerXd;
			}
			default -> {
				x = centerXd;
				y = centerYd;
			}
		}

		float alpha = 0.18f;
		PDExtendedGraphicsState gs = new PDExtendedGraphicsState();
		gs.setNonStrokingAlphaConstant(alpha);
		gs.setStrokingAlphaConstant(alpha);

		try (PDPageContentStream cs = new PDPageContentStream(doc, page,
				PDPageContentStream.AppendMode.APPEND, true, true)) {
			cs.saveGraphicsState();
			cs.setGraphicsStateParameters(gs);

			float theta = (float) Math.toRadians(45f - rotation);

			if (text != null && !text.isBlank()) {
				float fontSize = Math.max(24f, Math.min(72f, Math.min(displayW, displayH) / 10f));
				float textWidth = PDType1Font.HELVETICA_BOLD.getStringWidth(text) / 1000f * fontSize;
				cs.beginText();
				cs.setNonStrokingColor(new Color(120, 120, 120));
				cs.setFont(PDType1Font.HELVETICA_BOLD, fontSize);
				cs.setTextMatrix(Matrix.getRotateInstance(theta, x, y));
				cs.newLineAtOffset(-textWidth / 2f, 0);
				cs.showText(text);
				cs.endText();
			}

			if (image != null) {
				float maxW = displayW * 0.45f;
				float maxH = displayH * 0.45f;
				float iw = image.getWidth();
				float ih = image.getHeight();
				float scale = Math.min(maxW / iw, maxH / ih);
				float drawW = iw * scale;
				float drawH = ih * scale;

				Matrix m = Matrix.getRotateInstance(theta, x, y);
				m.translate(-drawW / 2f, -drawH / 2f);
				m.scale(drawW, drawH);
				cs.drawImage(image, m);
			}

			cs.restoreGraphicsState();
		}
	}

	private static int normalizeRotation(int rotation) {
		int r = rotation % 360;
		if (r < 0)
			r += 360;
		return r;
	}

	private static String imageExtension(MultipartFile image) {
		if (image == null)
			return ".img";
		String name = image.getOriginalFilename();
		String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
		if (lower.endsWith(".png"))
			return ".png";
		if (lower.endsWith(".jpg") || lower.endsWith(".jpeg"))
			return ".jpg";
		String type = image.getContentType();
		String t = type == null ? "" : type.toLowerCase(Locale.ROOT);
		if (t.contains("png"))
			return ".png";
		if (t.contains("jpeg") || t.contains("jpg"))
			return ".jpg";
		return ".img";
	}
}
