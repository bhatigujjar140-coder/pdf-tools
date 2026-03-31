package com.pdf.backend.service.pdf;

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
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfSignService {

	public record SignResult(TempWorkspace workspace, Path pdfFile) {
	}

	public SignResult sign(MultipartFile file, MultipartFile signature) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		if (signature == null || signature.isEmpty()) {
			throw new IllegalArgumentException("Signature image is required");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-sign-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			String ext = imageExtension(signature);
			Path sigPath = Objects.requireNonNull(workspace.createTempFile("signature-", ext));
			signature.transferTo(sigPath);

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				BufferedImage bi = ImageIO.read(sigPath.toFile());
				if (bi == null) {
					throw new IllegalArgumentException("Unsupported signature image format");
				}
				PDImageXObject sigImage = LosslessFactory.createFromImage(doc, bi);

				PDPage page = doc.getPage(pageCount - 1);
				stampOnLastPage(doc, page, sigImage);

				Path output = Objects.requireNonNull(workspace.createTempFile("signed-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new SignResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void stampOnLastPage(PDDocument doc, PDPage page, PDImageXObject image) throws IOException {
		PDRectangle box = page.getCropBox() != null ? page.getCropBox() : page.getMediaBox();
		if (box == null) {
			throw new IllegalArgumentException("PDF page has no media box");
		}

		float llx = box.getLowerLeftX();
		float lly = box.getLowerLeftY();
		float w = box.getWidth();
		float h = box.getHeight();

		int rotation = normalizeRotation(page.getRotation());
		float displayW = (rotation == 90 || rotation == 270) ? h : w;
		float displayH = (rotation == 90 || rotation == 270) ? w : h;

		float margin = 36f;
		float targetVisW = Math.min(200f, displayW * 0.25f);

		float iw = image.getWidth();
		float ih = image.getHeight();
		float aspect = ih == 0 ? 1f : (iw / ih);

		float drawW;
		float drawH;
		if (rotation == 90 || rotation == 270) {
			drawH = targetVisW;
			drawW = drawH * aspect;
		} else {
			drawW = targetVisW;
			drawH = drawW / aspect;
		}

		float visW = (rotation == 90 || rotation == 270) ? drawH : drawW;
		float visH = (rotation == 90 || rotation == 270) ? drawW : drawH;

		if (visW + margin * 2f > displayW || visH + margin * 2f > displayH) {
			float maxVisW = Math.max(10f, displayW - margin * 2f);
			float scale = maxVisW / visW;
			drawW *= scale;
			drawH *= scale;
			visW *= scale;
			visH *= scale;
		}

		float xd = displayW - margin - visW;
		float yd = margin;

		float x;
		float y;
		switch (rotation) {
			case 0 -> {
				x = llx + xd;
				y = lly + yd;
			}
			case 90 -> {
				x = llx + (w - yd - drawW);
				y = lly + xd;
			}
			case 180 -> {
				x = llx + (w - xd - drawW);
				y = lly + (h - yd - drawH);
			}
			case 270 -> {
				x = llx + yd;
				y = lly + (h - xd - drawH);
			}
			default -> {
				x = llx + xd;
				y = lly + yd;
			}
		}

		try (PDPageContentStream cs = new PDPageContentStream(doc, page,
				PDPageContentStream.AppendMode.APPEND, true, true)) {
			cs.drawImage(image, x, y, drawW, drawH);
		}
	}

	private static int normalizeRotation(int rotation) {
		int r = rotation % 360;
		if (r < 0) r += 360;
		return r;
	}

	private static String imageExtension(MultipartFile image) {
		String name = image.getOriginalFilename();
		String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
		if (lower.endsWith(".png")) return ".png";
		if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return ".jpg";
		String type = image.getContentType();
		String t = type == null ? "" : type.toLowerCase(Locale.ROOT);
		if (t.contains("png")) return ".png";
		if (t.contains("jpeg") || t.contains("jpg")) return ".jpg";
		return ".img";
	}
}
