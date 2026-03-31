package com.pdf.backend.service.pdf;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfRedactService {

	public record Redaction(int page, float x, float y, float w, float h) {
	}

	public record RedactResult(TempWorkspace workspace, Path pdfFile) {
	}

	private final ObjectMapper objectMapper;

	public PdfRedactService(ObjectMapper objectMapper) {
		this.objectMapper = objectMapper;
	}

	public RedactResult redact(MultipartFile file, String redactionsJson) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		if (redactionsJson == null || redactionsJson.trim().isBlank()) {
			throw new IllegalArgumentException("Redactions are required");
		}

		List<Redaction> redactions = parseRedactions(redactionsJson);
		if (redactions.isEmpty()) {
			throw new IllegalArgumentException("No redactions provided");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-redact-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			final int dpi = 150;
			try (PDDocument src = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = src.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				for (Redaction r : redactions) {
					if (r.page() < 1 || r.page() > pageCount) {
						throw new IllegalArgumentException("Redaction page out of range: " + r.page());
					}
					validateRect(r);
				}

				PDFRenderer renderer = new PDFRenderer(src);

				List<BufferedImage> rendered = new ArrayList<>(pageCount);
				for (int i = 0; i < pageCount; i++) {
					BufferedImage img = renderer.renderImageWithDPI(i, dpi, ImageType.RGB);
					rendered.add(img);
				}

				for (Redaction r : redactions) {
					int idx = r.page() - 1;
					BufferedImage img = rendered.get(idx);
					applyRect(img, r);
				}

				Path output = Objects.requireNonNull(workspace.createTempFile("redacted-", ".pdf"));
				try (PDDocument out = new PDDocument()) {
					for (int i = 0; i < pageCount; i++) {
						BufferedImage img = rendered.get(i);
						float wPt = img.getWidth() * 72f / dpi;
						float hPt = img.getHeight() * 72f / dpi;
						PDPage page = new PDPage(new PDRectangle(wPt, hPt));
						out.addPage(page);

						PDImageXObject ximg = LosslessFactory.createFromImage(out, img);
						try (PDPageContentStream cs = new PDPageContentStream(out, page,
								PDPageContentStream.AppendMode.OVERWRITE, true, true)) {
							cs.drawImage(ximg, 0, 0, wPt, hPt);
						}
					}
					out.save(output.toFile());
				}

				workspace.track(output);
				return new RedactResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private List<Redaction> parseRedactions(String redactionsJson) {
		try {
			return objectMapper.readValue(redactionsJson, new TypeReference<List<Redaction>>() {
			});
		} catch (Exception e) {
			throw new IllegalArgumentException("Invalid redactions JSON", e);
		}
	}

	private static void validateRect(Redaction r) {
		if (!(r.x() >= 0f && r.x() < 1f)) throw new IllegalArgumentException("Invalid redaction x");
		if (!(r.y() >= 0f && r.y() < 1f)) throw new IllegalArgumentException("Invalid redaction y");
		if (!(r.w() > 0f && r.w() <= 1f)) throw new IllegalArgumentException("Invalid redaction w");
		if (!(r.h() > 0f && r.h() <= 1f)) throw new IllegalArgumentException("Invalid redaction h");
		if (r.x() + r.w() > 1f) throw new IllegalArgumentException("Invalid redaction rect (x+w) > 1");
		if (r.y() + r.h() > 1f) throw new IllegalArgumentException("Invalid redaction rect (y+h) > 1");
	}

	private static void applyRect(BufferedImage img, Redaction r) {
		int x = Math.round(r.x() * img.getWidth());
		int y = Math.round(r.y() * img.getHeight());
		int w = Math.round(r.w() * img.getWidth());
		int h = Math.round(r.h() * img.getHeight());

		w = Math.max(1, Math.min(w, img.getWidth() - x));
		h = Math.max(1, Math.min(h, img.getHeight() - y));

		Graphics2D g = img.createGraphics();
		try {
			g.setColor(Color.BLACK);
			g.fillRect(x, y, w, h);
		} finally {
			g.dispose();
		}
	}
}
