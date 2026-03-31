package com.pdf.backend.service.pdf;

import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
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

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfCompareService {

	public record CompareResult(TempWorkspace workspace, Path pdfFile) {
	}

	public CompareResult compare(MultipartFile file1, MultipartFile file2) throws IOException {
		if (file1 == null || file1.isEmpty()) {
			throw new IllegalArgumentException("First PDF file is required");
		}
		if (file2 == null || file2.isEmpty()) {
			throw new IllegalArgumentException("Second PDF file is required");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-compare-");
		try {
			Path aPath = Objects.requireNonNull(workspace.createTempFile("a-", ".pdf"));
			Path bPath = Objects.requireNonNull(workspace.createTempFile("b-", ".pdf"));
			file1.transferTo(aPath);
			file2.transferTo(bPath);

			final int dpi = 120;
			final int gap = 16;
			final int diffThreshold = 30;
			final float highlightAlpha = 0.45f;

			try (PDDocument aDoc = PDDocument.load(aPath.toFile(), MemoryUsageSetting.setupTempFileOnly());
					PDDocument bDoc = PDDocument.load(bPath.toFile(), MemoryUsageSetting.setupTempFileOnly());
					PDDocument out = new PDDocument()) {

				int aPages = aDoc.getNumberOfPages();
				int bPages = bDoc.getNumberOfPages();
				int pages = Math.max(aPages, bPages);
				if (pages <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				PDFRenderer aRenderer = new PDFRenderer(aDoc);
				PDFRenderer bRenderer = new PDFRenderer(bDoc);

				for (int i = 0; i < pages; i++) {
					BufferedImage aImg = i < aPages ? aRenderer.renderImageWithDPI(i, dpi, ImageType.RGB) : null;
					BufferedImage bImg = i < bPages ? bRenderer.renderImageWithDPI(i, dpi, ImageType.RGB) : null;

					BufferedImage base = aImg != null ? aImg : bImg;
					int baseW = base != null ? base.getWidth() : 800;
					int baseH = base != null ? base.getHeight() : 1100;

					if (aImg == null) {
						aImg = placeholder(baseW, baseH, "Missing page in PDF #1");
					}
					if (bImg == null) {
						bImg = placeholder(baseW, baseH, "Missing page in PDF #2");
					}

					int maxW = Math.max(aImg.getWidth(), bImg.getWidth());
					int maxH = Math.max(aImg.getHeight(), bImg.getHeight());

					BufferedImage aPad = padTo(aImg, maxW, maxH);
					BufferedImage bPad = padTo(bImg, maxW, maxH);

					highlightDifferences(aPad, bPad, diffThreshold, highlightAlpha);

					BufferedImage combined = new BufferedImage(maxW * 2 + gap, maxH, BufferedImage.TYPE_INT_RGB);
					Graphics2D g = combined.createGraphics();
					try {
						g.setColor(Color.WHITE);
						g.fillRect(0, 0, combined.getWidth(), combined.getHeight());
						g.drawImage(aPad, 0, 0, null);
						g.drawImage(bPad, maxW + gap, 0, null);
					} finally {
						g.dispose();
					}

					float wPt = combined.getWidth() * 72f / dpi;
					float hPt = combined.getHeight() * 72f / dpi;
					PDPage outPage = new PDPage(new PDRectangle(wPt, hPt));
					out.addPage(outPage);

					PDImageXObject ximg = LosslessFactory.createFromImage(out, combined);
					try (PDPageContentStream cs = new PDPageContentStream(out, outPage,
							PDPageContentStream.AppendMode.OVERWRITE, true, true)) {
						cs.drawImage(ximg, 0, 0, wPt, hPt);
					}
				}

				Path outFile = Objects.requireNonNull(workspace.createTempFile("diff-", ".pdf"));
				out.save(outFile.toFile());
				workspace.track(outFile);
				return new CompareResult(workspace, outFile);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static BufferedImage padTo(BufferedImage src, int w, int h) {
		if (src.getWidth() == w && src.getHeight() == h) {
			return src;
		}
		BufferedImage out = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
		Graphics2D g = out.createGraphics();
		try {
			g.setColor(Color.WHITE);
			g.fillRect(0, 0, w, h);
			g.drawImage(src, 0, 0, null);
		} finally {
			g.dispose();
		}
		return out;
	}

	private static BufferedImage placeholder(int w, int h, String text) {
		BufferedImage img = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
		Graphics2D g = img.createGraphics();
		try {
			g.setColor(Color.WHITE);
			g.fillRect(0, 0, w, h);
			g.setColor(new Color(200, 0, 0));
			g.setFont(new Font("SansSerif", Font.BOLD, Math.max(16, Math.min(48, w / 20))));
			g.drawString(text, Math.max(20, w / 10), Math.max(60, h / 2));
		} finally {
			g.dispose();
		}
		return img;
	}

	private static void highlightDifferences(BufferedImage a, BufferedImage b, int threshold, float alpha) {
		int w = Math.min(a.getWidth(), b.getWidth());
		int h = Math.min(a.getHeight(), b.getHeight());

		int[] aPixels = a.getRGB(0, 0, w, h, null, 0, w);
		int[] bPixels = b.getRGB(0, 0, w, h, null, 0, w);

		for (int i = 0; i < aPixels.length; i++) {
			int pa = aPixels[i];
			int pb = bPixels[i];

			int ra = (pa >> 16) & 0xFF;
			int ga = (pa >> 8) & 0xFF;
			int ba = pa & 0xFF;

			int rb = (pb >> 16) & 0xFF;
			int gb = (pb >> 8) & 0xFF;
			int bb = pb & 0xFF;

			int d = Math.abs(ra - rb) + Math.abs(ga - gb) + Math.abs(ba - bb);
			if (d > threshold) {
				aPixels[i] = blendRed(ra, ga, ba, alpha);
				bPixels[i] = blendRed(rb, gb, bb, alpha);
			}
		}

		a.setRGB(0, 0, w, h, aPixels, 0, w);
		b.setRGB(0, 0, w, h, bPixels, 0, w);
	}

	private static int blendRed(int r, int g, int b, float alpha) {
		float inv = 1f - alpha;
		int nr = Math.min(255, Math.max(0, Math.round(r * inv + 255f * alpha)));
		int ng = Math.min(255, Math.max(0, Math.round(g * inv + 0f * alpha)));
		int nb = Math.min(255, Math.max(0, Math.round(b * inv + 0f * alpha)));
		return (0xFF << 24) | (nr << 16) | (ng << 8) | nb;
	}
}
