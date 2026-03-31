package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.util.Matrix;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfPageNumbersService {

	public record PageNumbersResult(TempWorkspace workspace, Path pdfFile) {
	}

	public PageNumbersResult addPageNumbers(MultipartFile file, String position) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		Position pos = parsePosition(position);

		TempWorkspace workspace = TempWorkspace.create("pdf-page-numbers-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				final float fontSize = 12f;
				final float margin = 24f;

				for (int i = 0; i < pageCount; i++) {
					PDPage page = doc.getPage(i);
					String text = String.valueOf(i + 1);
					addNumberToPage(doc, page, text, pos, fontSize, margin);
				}

				Path output = Objects.requireNonNull(workspace.createTempFile("page-numbers-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new PageNumbersResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void addNumberToPage(PDDocument doc, PDPage page, String text, Position pos, float fontSize, float margin)
			throws IOException {
		PDRectangle box = page.getCropBox() != null ? page.getCropBox() : page.getMediaBox();
		float w = box.getWidth();
		float h = box.getHeight();

		float textWidth = PDType1Font.HELVETICA.getStringWidth(text) / 1000f * fontSize;

		int rotation = normalizeRotation(page.getRotation());
		float displayW = (rotation == 90 || rotation == 270) ? h : w;
		float displayH = (rotation == 90 || rotation == 270) ? w : h;

		float xd = switch (pos.h) {
			case LEFT -> margin;
			case CENTER -> (displayW - textWidth) / 2f;
			case RIGHT -> displayW - margin - textWidth;
		};
		float yd = (pos.v == VAlign.BOTTOM) ? margin : (displayH - margin - fontSize);

		float x;
		float y;
		switch (rotation) {
			case 0 -> {
				x = xd;
				y = yd;
			}
			case 90 -> {
				x = w - yd;
				y = xd;
			}
			case 180 -> {
				x = w - xd;
				y = h - yd;
			}
			case 270 -> {
				x = yd;
				y = h - xd;
			}
			default -> {
				x = xd;
				y = yd;
			}
		}

		float theta = (float) Math.toRadians(-rotation);

		try (PDPageContentStream cs = new PDPageContentStream(doc, page,
				PDPageContentStream.AppendMode.APPEND, true, true)) {
			cs.beginText();
			cs.setFont(PDType1Font.HELVETICA, fontSize);
			cs.setTextMatrix(Matrix.getRotateInstance(theta, x, y));
			cs.showText(text);
			cs.endText();
		}
	}

	private static int normalizeRotation(int rotation) {
		int r = rotation % 360;
		if (r < 0) r += 360;
		return r;
	}

	private static Position parsePosition(String position) {
		String p = position == null ? "" : position.trim().toLowerCase(Locale.ROOT);
		if (p.isBlank()) {
			return new Position(VAlign.BOTTOM, HAlign.CENTER);
		}

		return switch (p) {
			case "bottom-left" -> new Position(VAlign.BOTTOM, HAlign.LEFT);
			case "bottom-center" -> new Position(VAlign.BOTTOM, HAlign.CENTER);
			case "bottom-right" -> new Position(VAlign.BOTTOM, HAlign.RIGHT);
			case "top-left" -> new Position(VAlign.TOP, HAlign.LEFT);
			case "top-center" -> new Position(VAlign.TOP, HAlign.CENTER);
			case "top-right" -> new Position(VAlign.TOP, HAlign.RIGHT);
			default -> throw new IllegalArgumentException(
					"Invalid position. Use one of: bottom-left, bottom-center, bottom-right, top-left, top-center, top-right");
		};
	}

	private record Position(VAlign v, HAlign h) {
	}

	private enum VAlign {
		TOP,
		BOTTOM
	}

	private enum HAlign {
		LEFT,
		CENTER,
		RIGHT
	}
}
