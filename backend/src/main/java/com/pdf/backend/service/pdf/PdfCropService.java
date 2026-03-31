package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfCropService {

	public record CropResult(TempWorkspace workspace, Path pdfFile) {
	}

	public CropResult crop(MultipartFile file, String top, String right, String bottom, String left) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		Margins m = parseMargins(top, right, bottom, left);

		TempWorkspace workspace = TempWorkspace.create("pdf-crop-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				for (int i = 0; i < pageCount; i++) {
					PDPage page = doc.getPage(i);
					applyCrop(page, m);
				}

				Path output = Objects.requireNonNull(workspace.createTempFile("cropped-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new CropResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void applyCrop(PDPage page, Margins m) {
		PDRectangle base = page.getCropBox() != null ? page.getCropBox() : page.getMediaBox();
		if (base == null) {
			throw new IllegalArgumentException("PDF page has no media box");
		}

		float llx = base.getLowerLeftX();
		float lly = base.getLowerLeftY();
		float w = base.getWidth();
		float h = base.getHeight();

		int rotation = normalizeRotation(page.getRotation());
		float displayW = (rotation == 90 || rotation == 270) ? h : w;
		float displayH = (rotation == 90 || rotation == 270) ? w : h;

		if (m.left + m.right >= displayW) {
			throw new IllegalArgumentException("Crop margins too large: left+right must be less than page width");
		}
		if (m.top + m.bottom >= displayH) {
			throw new IllegalArgumentException("Crop margins too large: top+bottom must be less than page height");
		}

		float minX;
		float maxX;
		float minY;
		float maxY;

		switch (rotation) {
			case 0 -> {
				minX = llx + m.left;
				maxX = llx + w - m.right;
				minY = lly + m.bottom;
				maxY = lly + h - m.top;
			}
			case 90 -> {
				minX = llx + m.top;
				maxX = llx + w - m.bottom;
				minY = lly + m.left;
				maxY = lly + h - m.right;
			}
			case 180 -> {
				minX = llx + m.right;
				maxX = llx + w - m.left;
				minY = lly + m.top;
				maxY = lly + h - m.bottom;
			}
			case 270 -> {
				minX = llx + m.bottom;
				maxX = llx + w - m.top;
				minY = lly + m.right;
				maxY = lly + h - m.left;
			}
			default -> {
				minX = llx + m.left;
				maxX = llx + w - m.right;
				minY = lly + m.bottom;
				maxY = lly + h - m.top;
			}
		}

		if (maxX <= minX || maxY <= minY) {
			throw new IllegalArgumentException("Crop results in empty page area");
		}

		PDRectangle rect = new PDRectangle();
		rect.setLowerLeftX(minX);
		rect.setLowerLeftY(minY);
		rect.setUpperRightX(maxX);
		rect.setUpperRightY(maxY);

		page.setCropBox(rect);
		page.setMediaBox(rect);
	}

	private static int normalizeRotation(int rotation) {
		int r = rotation % 360;
		if (r < 0) r += 360;
		return r;
	}

	private static Margins parseMargins(String top, String right, String bottom, String left) {
		float t = parseNonNegativeFloat(top, "top");
		float r = parseNonNegativeFloat(right, "right");
		float b = parseNonNegativeFloat(bottom, "bottom");
		float l = parseNonNegativeFloat(left, "left");
		return new Margins(t, r, b, l);
	}

	private static float parseNonNegativeFloat(String value, String name) {
		String v = value == null ? "" : value.trim();
		if (v.isBlank()) {
			return 0f;
		}
		final float f;
		try {
			f = Float.parseFloat(v);
		} catch (NumberFormatException e) {
			throw new IllegalArgumentException("Invalid margin: " + name);
		}
		if (f < 0f) {
			throw new IllegalArgumentException("Invalid margin: " + name + " must be >= 0");
		}
		return f;
	}

	private record Margins(float top, float right, float bottom, float left) {
	}
}
