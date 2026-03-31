package com.pdf.backend.service.pdf;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

import javax.imageio.ImageIO;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.cos.COSArray;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.PDResources;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.graphics.color.PDColor;
import org.apache.pdfbox.pdmodel.graphics.color.PDDeviceRGB;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.pdmodel.graphics.state.PDExtendedGraphicsState;
import org.apache.pdfbox.util.Matrix;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfEditService {

	public record PointF(float x, float y) {
	}

	public record RectF(float x, float y, float w, float h) {
	}

	public record EditAction(
			String type,
			int page,
			float x,
			float y,
			float w,
			float h,
			String text,
			Integer fontSize,
			String color,
			Float opacity,
			Integer imageIndex,
			List<RectF> rects,
			List<List<PointF>> paths,
			Float strokeWidth) {
	}

	public record EditResult(TempWorkspace workspace, Path pdfFile) {
	}

	private final ObjectMapper objectMapper;

	public PdfEditService(ObjectMapper objectMapper) {
		this.objectMapper = objectMapper;
	}

	public EditResult edit(MultipartFile file, String editsJson, MultipartFile[] images) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		if (editsJson == null || editsJson.trim().isBlank()) {
			throw new IllegalArgumentException("Edits are required");
		}

		List<EditAction> edits = parseEdits(editsJson);
		if (edits.isEmpty()) {
			throw new IllegalArgumentException("No edits provided");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-edit-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			Path output = Objects.requireNonNull(workspace.createTempFile("edited-", ".pdf"));

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				List<PDImageXObject> imageObjects = loadImages(doc, images);

				for (EditAction e : edits) {
					validateEdit(e, pageCount, imageObjects.size());
					PDPage page = doc.getPage(e.page() - 1);
					applyEdit(doc, page, e, imageObjects);
				}

				doc.save(output.toFile());
			}

			workspace.track(output);
			return new EditResult(workspace, output);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private List<EditAction> parseEdits(String json) {
		try {
			return objectMapper.readValue(json, new TypeReference<List<EditAction>>() {
			});
		} catch (Exception e) {
			throw new IllegalArgumentException("Invalid edits JSON", e);
		}
	}

	private static List<PDImageXObject> loadImages(PDDocument doc, MultipartFile[] images) throws IOException {
		List<PDImageXObject> list = new ArrayList<>();
		if (images == null || images.length == 0) {
			return list;
		}

		for (MultipartFile f : images) {
			if (f == null || f.isEmpty()) {
				list.add(null);
				continue;
			}
			BufferedImage img = ImageIO.read(f.getInputStream());
			if (img == null) {
				throw new IllegalArgumentException(
						"Invalid image file: " + (f.getOriginalFilename() == null ? "image" : f.getOriginalFilename()));
			}
			list.add(LosslessFactory.createFromImage(doc, img));
		}

		return list;
	}

	private static void validateEdit(EditAction e, int pageCount, int imagesCount) {
		if (e == null) {
			throw new IllegalArgumentException("Invalid edit");
		}
		String type = (e.type() == null ? "" : e.type().trim().toLowerCase(Locale.ROOT));
		boolean isKnown = type.equals("text") || type.equals("image") || type.equals("freetext")
				|| type.equals("highlighttext") || type.equals("highlightmarker");
		if (!isKnown) {
			throw new IllegalArgumentException("Invalid edit type");
		}
		if (e.page() < 1 || e.page() > pageCount) {
			throw new IllegalArgumentException("Edit page out of range: " + e.page());
		}

		if (type.equals("highlighttext")) {
			List<RectF> rects = e.rects();
			if (rects == null || rects.isEmpty()) {
				validateRect(e);
			} else {
				for (RectF r : rects) {
					validateRect(r);
				}
			}
		} else if (type.equals("highlightmarker")) {
			List<List<PointF>> paths = e.paths();
			if (paths == null || paths.isEmpty()) {
				validateRect(e);
			} else {
				boolean hasAnyPoint = false;
				for (List<PointF> path : paths) {
					if (path == null || path.isEmpty())
						continue;
					hasAnyPoint = true;
					for (PointF p : path) {
						validatePoint(p);
					}
				}
				if (!hasAnyPoint)
					throw new IllegalArgumentException("Invalid highlight marker path");
			}
		} else {
			validateRect(e);
		}

		if (type.equals("text") || type.equals("freetext")) {
			if (e.text() == null || e.text().isBlank()) {
				throw new IllegalArgumentException("Text is required");
			}
			int fs = (e.fontSize() == null ? 16 : e.fontSize());
			if (fs < 6 || fs > 200) {
				throw new IllegalArgumentException("Invalid fontSize");
			}
		} else if (type.equals("image")) {
			if (e.imageIndex() == null) {
				throw new IllegalArgumentException("imageIndex is required");
			}
			int idx = e.imageIndex();
			if (idx < 0 || idx >= imagesCount) {
				throw new IllegalArgumentException("imageIndex out of range");
			}
		}
	}

	private static void validateRect(EditAction e) {
		if (!(e.x() >= 0f && e.x() < 1f))
			throw new IllegalArgumentException("Invalid x");
		if (!(e.y() >= 0f && e.y() < 1f))
			throw new IllegalArgumentException("Invalid y");
		if (!(e.w() > 0f && e.w() <= 1f))
			throw new IllegalArgumentException("Invalid w");
		if (!(e.h() > 0f && e.h() <= 1f))
			throw new IllegalArgumentException("Invalid h");
		if (e.x() + e.w() > 1f)
			throw new IllegalArgumentException("Invalid rect (x+w) > 1");
		if (e.y() + e.h() > 1f)
			throw new IllegalArgumentException("Invalid rect (y+h) > 1");
	}

	private static void validateRect(RectF r) {
		if (r == null)
			throw new IllegalArgumentException("Invalid rect");
		if (!(r.x() >= 0f && r.x() < 1f))
			throw new IllegalArgumentException("Invalid x");
		if (!(r.y() >= 0f && r.y() < 1f))
			throw new IllegalArgumentException("Invalid y");
		if (!(r.w() > 0f && r.w() <= 1f))
			throw new IllegalArgumentException("Invalid w");
		if (!(r.h() > 0f && r.h() <= 1f))
			throw new IllegalArgumentException("Invalid h");
		if (r.x() + r.w() > 1f)
			throw new IllegalArgumentException("Invalid rect (x+w) > 1");
		if (r.y() + r.h() > 1f)
			throw new IllegalArgumentException("Invalid rect (y+h) > 1");
	}

	private static void validatePoint(PointF p) {
		if (p == null)
			throw new IllegalArgumentException("Invalid point");
		if (!(p.x() >= 0f && p.x() <= 1f))
			throw new IllegalArgumentException("Invalid x");
		if (!(p.y() >= 0f && p.y() <= 1f))
			throw new IllegalArgumentException("Invalid y");
	}

	private static void applyEdit(PDDocument doc, PDPage page, EditAction edit, List<PDImageXObject> images)
			throws IOException {
		PDRectangle crop = page.getCropBox();
		float w = crop.getWidth();
		float h = crop.getHeight();
		int rotation = page.getRotation();
		if (rotation < 0)
			rotation = 0;
		rotation = ((rotation % 360) + 360) % 360;
		if (rotation == 180) {
			page.setRotation(0);
			rotation = 0;
		}

		float dispW = (rotation == 90 || rotation == 270) ? h : w;
		float dispH = (rotation == 90 || rotation == 270) ? w : h;

		String type = edit.type().trim().toLowerCase(Locale.ROOT);
		if (type.equals("image")) {
			applyImage(doc, page, edit, images, crop, w, h, rotation, dispW, dispH);
			return;
		}
		if (type.equals("text")) {
			applyFlatText(doc, page, edit, crop, w, h, rotation, dispW, dispH);
			return;
		}
		if (type.equals("freetext")) {
			applyFlatText(doc, page, edit, crop, w, h, rotation, dispW, dispH);
			return;
		}
		if (type.equals("highlighttext")) {
			applyFlatHighlight(doc, page, edit, crop, w, h, rotation, dispW, dispH);
			return;
		}
		if (type.equals("highlightmarker")) {
			applyFlatMarker(doc, page, edit, crop, w, h, rotation, dispW, dispH);
			return;
		}
	}

	private static void applyImage(PDDocument doc, PDPage page, EditAction edit, List<PDImageXObject> images,
			PDRectangle crop, float pageW, float pageH, int rotation, float dispW, float dispH) throws IOException {
		Rect rect = toUnrotatedRectFromNorm(pageW, pageH, rotation, dispW, dispH, edit.x(), edit.y(), edit.w(), edit.h());
		float xPt = crop.getLowerLeftX() + rect.x();
		float yPt = crop.getLowerLeftY() + rect.y();
		try (PDPageContentStream cs = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true,
				true)) {
			Float opacity = edit.opacity();
			if (opacity != null) {
				applyOpacity(page, cs, opacity, true, true);
			}
			PDImageXObject img = images.get(edit.imageIndex());
			if (img == null) {
				throw new IllegalArgumentException("Missing image at imageIndex " + edit.imageIndex());
			}
			cs.drawImage(img, xPt, yPt, rect.w(), rect.h());
		}
	}

	private static void applyFlatText(PDDocument doc, PDPage page, EditAction edit, PDRectangle crop, float pageW,
			float pageH, int rotation, float dispW, float dispH) throws IOException {
		Rect rect = toUnrotatedRectFromNorm(pageW, pageH, rotation, dispW, dispH, edit.x(), edit.y(), edit.w(), edit.h());
		float xPt = crop.getLowerLeftX() + rect.x();
		float yPt = crop.getLowerLeftY() + rect.y();
		try (PDPageContentStream cs = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true,
				true)) {
			Float opacity = edit.opacity();
			if (opacity != null) {
				applyOpacity(page, cs, opacity, true, false);
			}
			Color color = parseColor(edit.color());
			if (color != null) {
				cs.setNonStrokingColor(color);
			}
			int fontSize = (edit.fontSize() == null ? 16 : edit.fontSize());
			float boxH = Math.max(rect.h(), fontSize * 1.2f);
			float baseline = yPt + Math.max(0f, boxH - fontSize);
			cs.beginText();
			cs.setFont(PDType1Font.HELVETICA, fontSize);
			cs.setTextMatrix(Matrix.getTranslateInstance(xPt, baseline));
			cs.showText(safeText(edit.text()));
			cs.endText();
		}
	}

	private static void applyFlatHighlight(PDDocument doc, PDPage page, EditAction edit, PDRectangle crop, float pageW,
			float pageH, int rotation, float dispW, float dispH) throws IOException {
		List<RectF> rects = (edit.rects() == null || edit.rects().isEmpty())
				? List.of(new RectF(edit.x(), edit.y(), edit.w(), edit.h()))
				: edit.rects();
		try (PDPageContentStream cs = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true,
				true)) {
			Float opacity = edit.opacity();
			if (opacity != null) {
				applyOpacity(page, cs, opacity, true, false);
			}
			Color c = parseColor(edit.color());
			cs.setNonStrokingColor(c == null ? Color.YELLOW : c);
			for (RectF r : rects) {
				Rect rr = toUnrotatedRectFromNorm(pageW, pageH, rotation, dispW, dispH, r.x(), r.y(), r.w(), r.h());
				float xPt = crop.getLowerLeftX() + rr.x();
				float yPt = crop.getLowerLeftY() + rr.y();
				cs.addRect(xPt, yPt, rr.w(), rr.h());
				cs.fill();
			}
		}
	}

	private static void applyFlatMarker(PDDocument doc, PDPage page, EditAction edit, PDRectangle crop, float pageW,
			float pageH, int rotation, float dispW, float dispH) throws IOException {
		List<List<PointF>> paths = edit.paths();
		if (paths == null || paths.isEmpty()) {
			return;
		}
		float strokeW = (edit.strokeWidth() == null ? 18f : edit.strokeWidth());
		strokeW = Math.max(2f, Math.min(80f, strokeW));
		try (PDPageContentStream cs = new PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true,
				true)) {
			Float opacity = edit.opacity();
			if (opacity != null) {
				applyOpacity(page, cs, opacity, false, true);
			}
			Color c = parseColor(edit.color());
			cs.setStrokingColor(c == null ? Color.YELLOW : c);
			cs.setLineWidth(strokeW);
			cs.setLineCapStyle(1);
			cs.setLineJoinStyle(1);
			for (List<PointF> path : paths) {
				if (path == null || path.size() < 2)
					continue;
				boolean first = true;
				for (PointF p : path) {
					float[] unrot = toUnrotatedPointFromNorm(pageW, pageH, rotation, dispW, dispH, p.x(), p.y());
					float xPt = crop.getLowerLeftX() + unrot[0];
					float yPt = crop.getLowerLeftY() + unrot[1];
					if (first) {
						cs.moveTo(xPt, yPt);
						first = false;
					} else {
						cs.lineTo(xPt, yPt);
					}
				}
				cs.stroke();
			}
		}
	}

	private static void applyOpacity(PDPage page, PDPageContentStream cs, float opacity, boolean nonStroke,
			boolean stroke) throws IOException {
		float a = Math.max(0f, Math.min(1f, opacity));
		PDExtendedGraphicsState gs = new PDExtendedGraphicsState();
		if (nonStroke)
			gs.setNonStrokingAlphaConstant(a);
		if (stroke)
			gs.setStrokingAlphaConstant(a);
		PDResources resources = page.getResources();
		if (resources == null) {
			resources = new PDResources();
			page.setResources(resources);
		}
		resources.add(gs);
		cs.setGraphicsStateParameters(gs);
	}

	private static Rect toUnrotatedRectFromNorm(float pageW, float pageH, int rotation, float dispW, float dispH,
			float xNorm, float yNorm, float wNorm, float hNorm) {
		float xDisp = xNorm * dispW;
		float yDisp = yNorm * dispH;
		float wDisp = wNorm * dispW;
		float hDisp = hNorm * dispH;
		float xDispLL = xDisp;
		float yDispLL = dispH - yDisp - hDisp;
		return toUnrotatedRect(pageW, pageH, rotation, xDispLL, yDispLL, wDisp, hDisp);
	}

	private static float[] toUnrotatedPointFromNorm(float pageW, float pageH, int rotation, float dispW, float dispH,
			float xNorm, float yNorm) {
		float xDisp = xNorm * dispW;
		float yDisp = yNorm * dispH;
		float xDispLL = xDisp;
		float yDispLL = dispH - yDisp;
		float[] unrot = invRotate(pageW, pageH, rotation, xDispLL, yDispLL);
		float x = clamp(unrot[0], 0, pageW);
		float y = clamp(unrot[1], 0, pageH);
		return new float[] { x, y };
	}

	private static float[] parseColorRgb01(String c) {
		Color color = parseColor(c);
		if (color == null)
			color = Color.YELLOW;
		return new float[] { color.getRed() / 255f, color.getGreen() / 255f, color.getBlue() / 255f };
	}

	private static String safeText(String s) {
		if (s == null)
			return "";
		return s.replace("\r", " ").replace("\n", " ");
	}

	private static Color parseColor(String c) {
		if (c == null)
			return Color.BLACK;
		String s = c.trim();
		if (s.isEmpty())
			return Color.BLACK;
		if (s.startsWith("#"))
			s = s.substring(1);
		if (s.length() != 6)
			return Color.BLACK;
		try {
			int r = Integer.parseInt(s.substring(0, 2), 16);
			int g = Integer.parseInt(s.substring(2, 4), 16);
			int b = Integer.parseInt(s.substring(4, 6), 16);
			return new Color(r, g, b);
		} catch (NumberFormatException e) {
			return Color.BLACK;
		}
	}

	private record Rect(float x, float y, float w, float h) {
	}

	private static Rect toUnrotatedRect(float pageW, float pageH, int rotation, float x, float y, float w, float h) {
		float x1 = x;
		float y1 = y;
		float x2 = x + w;
		float y2 = y + h;

		float[] p1 = invRotate(pageW, pageH, rotation, x1, y1);
		float[] p2 = invRotate(pageW, pageH, rotation, x2, y1);
		float[] p3 = invRotate(pageW, pageH, rotation, x1, y2);
		float[] p4 = invRotate(pageW, pageH, rotation, x2, y2);

		float minX = Math.min(Math.min(p1[0], p2[0]), Math.min(p3[0], p4[0]));
		float minY = Math.min(Math.min(p1[1], p2[1]), Math.min(p3[1], p4[1]));
		float maxX = Math.max(Math.max(p1[0], p2[0]), Math.max(p3[0], p4[0]));
		float maxY = Math.max(Math.max(p1[1], p2[1]), Math.max(p3[1], p4[1]));

		minX = clamp(minX, 0, pageW);
		maxX = clamp(maxX, 0, pageW);
		minY = clamp(minY, 0, pageH);
		maxY = clamp(maxY, 0, pageH);

		float outW = Math.max(1e-3f, maxX - minX);
		float outH = Math.max(1e-3f, maxY - minY);
		return new Rect(minX, minY, outW, outH);
	}

	private static float[] invRotate(float pageW, float pageH, int rotation, float xd, float yd) {
		rotation = ((rotation % 360) + 360) % 360;
		if (rotation == 90) {
			float xu = pageW - yd;
			float yu = xd;
			return new float[] { xu, yu };
		}
		if (rotation == 180) {
			float xu = pageW - xd;
			float yu = pageH - yd;
			return new float[] { xu, yu };
		}
		if (rotation == 270) {
			float xu = yd;
			float yu = pageH - xd;
			return new float[] { xu, yu };
		}
		return new float[] { xd, yd };
	}

	private static float clamp(float v, float min, float max) {
		return Math.max(min, Math.min(max, v));
	}
}
