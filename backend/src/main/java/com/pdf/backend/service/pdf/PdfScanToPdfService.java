package com.pdf.backend.service.pdf;

import java.awt.AlphaComposite;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import javax.imageio.ImageIO;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.graphics.image.JPEGFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfScanToPdfService {

	public record ScanToPdfResult(TempWorkspace workspace, Path pdfFile) {
	}

	public ScanToPdfResult convert(MultipartFile[] images) throws IOException {
		if (images == null || images.length == 0) {
			throw new IllegalArgumentException("No images provided");
		}

		List<MultipartFile> valid = new ArrayList<>();
		for (MultipartFile f : images) {
			if (f == null || f.isEmpty()) {
				continue;
			}
			String originalFilename = f.getOriginalFilename();
			String name = (originalFilename == null ? "" : originalFilename).toLowerCase();
			String contentType = f.getContentType();
			String type = contentType == null ? "" : contentType.toLowerCase();
			boolean ok = type.equals("image/jpeg") || type.equals("image/jpg") || type.equals("image/png")
					|| name.endsWith(".jpg") || name.endsWith(".jpeg") || name.endsWith(".png");
			if (!ok) {
				throw new IllegalArgumentException("Only JPG/PNG images are supported");
			}
			valid.add(f);
		}

		if (valid.isEmpty()) {
			throw new IllegalArgumentException("No valid images provided");
		}

		final int maxDimensionPx = 2000;
		final float jpegQuality = 0.75f;

		TempWorkspace workspace = TempWorkspace.create("scan-to-pdf-");
		try {
			Path out = workspace.createTempFile("scan-", ".pdf");

			try (PDDocument doc = new PDDocument(MemoryUsageSetting.setupTempFileOnly())) {
				for (MultipartFile imgFile : valid) {
					BufferedImage raw = ImageIO.read(imgFile.getInputStream());
					if (raw == null) {
						throw new IllegalArgumentException("Unsupported image file");
					}

					BufferedImage scaled = optimizeImage(raw, maxDimensionPx);
					PDRectangle pageSize = PDRectangle.A4;
					PDPage page = new PDPage(pageSize);
					doc.addPage(page);

					PDImageXObject pdImage = JPEGFactory.createFromImage(doc, scaled, jpegQuality);

					float pageW = pageSize.getWidth();
					float pageH = pageSize.getHeight();
					float imgW = scaled.getWidth();
					float imgH = scaled.getHeight();

					float scale = Math.min(pageW / imgW, pageH / imgH);
					float drawW = imgW * scale;
					float drawH = imgH * scale;
					float x = (pageW - drawW) / 2f;
					float y = (pageH - drawH) / 2f;

					try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
						cs.drawImage(pdImage, x, y, drawW, drawH);
					}
				}

				doc.save(out.toFile());
				workspace.track(out);
				return new ScanToPdfResult(workspace, out);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static BufferedImage optimizeImage(BufferedImage src, int maxDim) {
		BufferedImage rgb = toRgb(src);
		int w = rgb.getWidth();
		int h = rgb.getHeight();
		int max = Math.max(w, h);
		if (max <= maxDim) {
			return rgb;
		}
		float scale = (float) maxDim / (float) max;
		int nw = Math.max(1, Math.round(w * scale));
		int nh = Math.max(1, Math.round(h * scale));

		BufferedImage out = new BufferedImage(nw, nh, BufferedImage.TYPE_INT_RGB);
		Graphics2D g = out.createGraphics();
		try {
			g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
			g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
			g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
			g.drawImage(rgb, 0, 0, nw, nh, null);
		} finally {
			g.dispose();
		}
		return out;
	}

	private static BufferedImage toRgb(BufferedImage src) {
		if (src.getType() == BufferedImage.TYPE_INT_RGB) {
			return src;
		}
		BufferedImage out = new BufferedImage(src.getWidth(), src.getHeight(), BufferedImage.TYPE_INT_RGB);
		Graphics2D g = out.createGraphics();
		try {
			g.setComposite(AlphaComposite.SrcOver);
			g.setColor(Color.WHITE);
			g.fillRect(0, 0, out.getWidth(), out.getHeight());
			g.drawImage(src, 0, 0, null);
		} finally {
			g.dispose();
		}
		return out;
	}
}
