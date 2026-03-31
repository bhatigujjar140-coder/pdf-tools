package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfRotateService {

	public record RotateResult(TempWorkspace workspace, Path rotatedPdf) {
	}

	public RotateResult rotate(MultipartFile file, String angle) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		int rotation = parseRotation(angle);

		TempWorkspace workspace = TempWorkspace.create("pdf-rotate-");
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
					int current = page.getRotation();
					int next = normalizeRotation(current + rotation);
					page.setRotation(next);
				}

				Path output = Objects.requireNonNull(workspace.createTempFile("rotated-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new RotateResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static int parseRotation(String angle) {
		if (angle == null || angle.trim().isBlank()) {
			throw new IllegalArgumentException("Rotation angle is required (90, 180, 270)");
		}
		final int rotation;
		try {
			rotation = Integer.parseInt(angle.trim());
		} catch (NumberFormatException e) {
			throw new IllegalArgumentException("Invalid rotation angle. Use 90, 180, or 270");
		}
		if (rotation != 90 && rotation != 180 && rotation != 270) {
			throw new IllegalArgumentException("Invalid rotation angle. Use 90, 180, or 270");
		}
		return rotation;
	}

	private static int normalizeRotation(int rotation) {
		int r = rotation % 360;
		if (r < 0) {
			r += 360;
		}
		return r;
	}
}
