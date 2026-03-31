package com.pdf.backend.service.pdf;

import java.awt.color.ICC_Profile;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;
import java.util.List;
import java.util.Objects;
import java.util.stream.Collectors;

import javax.xml.transform.TransformerException;

import org.apache.pdfbox.cos.COSDictionary;
import org.apache.pdfbox.cos.COSName;
import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDDocumentInformation;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDMetadata;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.interactive.viewerpreferences.PDViewerPreferences;
import org.apache.pdfbox.pdmodel.graphics.color.PDOutputIntent;
import org.apache.pdfbox.pdmodel.graphics.image.JPEGFactory;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.apache.pdfbox.preflight.PreflightDocument;
import org.apache.pdfbox.preflight.ValidationResult;
import org.apache.pdfbox.preflight.ValidationResult.ValidationError;
import org.apache.pdfbox.preflight.exception.SyntaxValidationException;
import org.apache.pdfbox.preflight.parser.PreflightParser;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.xmpbox.XMPMetadata;
import org.apache.xmpbox.schema.AdobePDFSchema;
import org.apache.xmpbox.schema.DublinCoreSchema;
import org.apache.xmpbox.schema.XMPBasicSchema;
import org.apache.xmpbox.schema.PDFAIdentificationSchema;
import org.apache.xmpbox.type.BadFieldValueException;
import org.apache.xmpbox.xml.XmpSerializer;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfToPdfaService {

	public record PdfaResult(TempWorkspace workspace, Path pdfFile) {
	}

	public PdfaResult convertToPdfa(MultipartFile file) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		TempWorkspace workspace = TempWorkspace.create("pdfa-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			Path output = Objects.requireNonNull(workspace.createTempFile("pdfa-", ".pdf"));
			Path outputRaster = Objects.requireNonNull(workspace.createTempFile("pdfa-raster-", ".pdf"));

			ValidationResult validation;
			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				applyPdfaBasics(doc);
				doc.save(output.toFile());
			}

			validation = validatePdfa(output);
			if (validation != null && validation.isValid()) {
				workspace.track(output);
				return new PdfaResult(workspace, output);
			}

			if (shouldRasterize(validation)) {
				try (PDDocument src = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
					try (PDDocument raster = rasterizeToImageOnlyPdf(src)) {
						applyPdfaBasics(raster);
						raster.save(outputRaster.toFile());
					}
				}

				ValidationResult rasterValidation = validatePdfa(outputRaster);
				if (rasterValidation != null && rasterValidation.isValid()) {
					workspace.track(outputRaster);
					return new PdfaResult(workspace, outputRaster);
				}
				throw new IllegalArgumentException(buildValidationMessage(rasterValidation));
			}

			throw new IllegalArgumentException(buildValidationMessage(validation));
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void applyPdfaBasics(PDDocument doc) throws IOException {
		if (doc.getDocumentCatalog().getViewerPreferences() == null) {
			PDViewerPreferences vp = new PDViewerPreferences(new COSDictionary());
			doc.getDocumentCatalog().setViewerPreferences(vp);
		}

		ensureOutputIntent(doc);

		PDDocumentInformation info = doc.getDocumentInformation();
		if (info == null) {
			info = new PDDocumentInformation();
			doc.setDocumentInformation(info);
		}
		stripInfoMetadataForPdfa(info);
		if (info.getProducer() == null || info.getProducer().isBlank()) {
			info.setProducer("PDF Tools");
		}

		ensureXmpMetadata(doc, info);
	}

	private static void stripInfoMetadataForPdfa(PDDocumentInformation info) {
		if (info == null) {
			return;
		}
		COSDictionary dict = info.getCOSObject();
		dict.removeItem(COSName.TITLE);
		dict.removeItem(COSName.AUTHOR);
		dict.removeItem(COSName.SUBJECT);
		dict.removeItem(COSName.KEYWORDS);
		dict.removeItem(COSName.CREATOR);
		dict.removeItem(COSName.CREATION_DATE);
		dict.removeItem(COSName.MOD_DATE);
	}

	private static void ensureOutputIntent(PDDocument doc) throws IOException {
		if (doc.getDocumentCatalog().getOutputIntents() != null
				&& !doc.getDocumentCatalog().getOutputIntents().isEmpty()) {
			return;
		}

		ICC_Profile icc = ICC_Profile.getInstance(java.awt.color.ColorSpace.CS_sRGB);
		byte[] iccBytes = icc.getData();
		try (InputStream in = new ByteArrayInputStream(iccBytes)) {
			PDOutputIntent oi = new PDOutputIntent(doc, in);
			oi.setInfo("sRGB IEC61966-2.1");
			oi.setOutputCondition("sRGB IEC61966-2.1");
			oi.setOutputConditionIdentifier("sRGB IEC61966-2.1");
			oi.setRegistryName("http://www.color.org");
			doc.getDocumentCatalog().addOutputIntent(oi);
		}
	}

	private static void ensureXmpMetadata(PDDocument doc, PDDocumentInformation info) throws IOException {
		try {
			XMPMetadata xmp = XMPMetadata.createXMPMetadata();

			PDFAIdentificationSchema id = xmp.createAndAddPDFAIdentificationSchema();
			id.setPart(1);
			id.setConformance("B");

			DublinCoreSchema dc = xmp.createAndAddDublinCoreSchema();
			dc.setFormat("application/pdf");

			XMPBasicSchema basic = xmp.createAndAddXMPBasicSchema();
			basic.setCreatorTool("PDF Tools");

			AdobePDFSchema pdf = xmp.createAndAddAdobePDFSchema();
			String producer = (info == null) ? null : info.getProducer();
			if (producer != null && !producer.isBlank()) {
				pdf.setProducer(producer);
			}

			ByteArrayOutputStream baos = new ByteArrayOutputStream();
			new XmpSerializer().serialize(xmp, baos, true);

			PDMetadata metadata = new PDMetadata(doc);
			metadata.importXMPMetadata(baos.toByteArray());
			doc.getDocumentCatalog().setMetadata(metadata);
		} catch (BadFieldValueException | TransformerException e) {
			throw new IOException("Failed to build PDF/A XMP metadata", e);
		}
	}

	private static ValidationResult validatePdfa(Path pdfPath) throws IOException {
		PreflightParser parser = new PreflightParser(pdfPath.toFile());
		try {
			parser.parse();
			try (PreflightDocument preflight = parser.getPreflightDocument()) {
				preflight.validate();
				return preflight.getResult();
			}
		} catch (SyntaxValidationException e) {
			ValidationResult res = e.getResult();
			if (res != null) {
				return res;
			}
			throw e;
		}
	}

	private static boolean shouldRasterize(ValidationResult result) {
		if (result == null || result.isValid()) {
			return false;
		}
		List<ValidationError> errors = result.getErrorsList();
		if (errors == null || errors.isEmpty()) {
			return false;
		}
		return errors.stream().anyMatch(e -> {
			String code = e.getErrorCode();
			String details = e.getDetails();
			String combined = ((code == null) ? "" : code) + " " + ((details == null) ? "" : details);
			combined = combined.toLowerCase();
			return combined.contains("font") && (combined.contains("fontfile")
					|| combined.contains("widths")
					|| combined.contains("font descriptor")
					|| combined.contains("invalid font"));
		});
	}

	private static PDDocument rasterizeToImageOnlyPdf(PDDocument src) throws IOException {
		final float dpi = 150f;
		PDDocument out = new PDDocument();
		PDFRenderer renderer = new PDFRenderer(src);

		for (int i = 0; i < src.getNumberOfPages(); i++) {
			var image = renderer.renderImageWithDPI(i, dpi, ImageType.RGB);
			float widthPt = image.getWidth() * 72f / dpi;
			float heightPt = image.getHeight() * 72f / dpi;
			PDPage page = new PDPage(new PDRectangle(widthPt, heightPt));
			out.addPage(page);

			PDImageXObject ximg = JPEGFactory.createFromImage(out, image, 0.85f);
			try (
					PDPageContentStream cs = new PDPageContentStream(out, page, PDPageContentStream.AppendMode.OVERWRITE, true)) {
				cs.drawImage(ximg, 0, 0, widthPt, heightPt);
			}
		}

		return out;
	}

	private static String buildValidationMessage(ValidationResult result) {
		if (result == null) {
			return "PDF/A validation failed";
		}
		List<ValidationError> errors = result.getErrorsList();
		if (errors == null || errors.isEmpty()) {
			return "PDF/A validation failed";
		}

		String details = errors.stream()
				.limit(20)
				.map(e -> {
					String code = e.getErrorCode();
					String msg = e.getDetails();
					if (msg == null || msg.isBlank()) {
						msg = e.getErrorCode();
					}
					return (code == null || code.isBlank()) ? msg : (code + ": " + msg);
				})
				.collect(Collectors.joining("\n"));

		if (errors.size() > 20) {
			details += "\n... (" + (errors.size() - 20) + " more)";
		}

		return "PDF/A validation failed:\n" + details;
	}
}
