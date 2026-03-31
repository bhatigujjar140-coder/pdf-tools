package com.pdf.backend.service.pdf;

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
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfImageToPdfService {

	public record ImageToPdfResult(TempWorkspace workspace, Path pdfFile) {
	}

	public ImageToPdfResult convert(MultipartFile[] images) throws IOException {
		if (images == null || images.length == 0) {
			throw new IllegalArgumentException("No images provided");
		}

		List<MultipartFile> valid = new ArrayList<>();
		for (MultipartFile f : images) {
			if (f == null || f.isEmpty())
				continue;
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

		TempWorkspace workspace = TempWorkspace.create("img-to-pdf-");
		try {
			Path out = workspace.createTempFile("images-", ".pdf");

			try (PDDocument doc = new PDDocument(MemoryUsageSetting.setupTempFileOnly())) {
				for (MultipartFile imgFile : valid) {
					BufferedImage img = ImageIO.read(imgFile.getInputStream());
					if (img == null) {
						throw new IllegalArgumentException("Unsupported image file");
					}

					PDRectangle pageSize = PDRectangle.A4;
					PDPage page = new PDPage(pageSize);
					doc.addPage(page);

					PDImageXObject pdImage = LosslessFactory.createFromImage(doc, img);

					float pageW = pageSize.getWidth();
					float pageH = pageSize.getHeight();
					float imgW = img.getWidth();
					float imgH = img.getHeight();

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
				return new ImageToPdfResult(workspace, out);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}
}
