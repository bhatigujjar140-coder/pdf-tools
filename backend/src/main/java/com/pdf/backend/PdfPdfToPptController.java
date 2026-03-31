package com.pdf.backend;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.pdf.backend.service.pdf.LibreOfficeConvertService;
import com.pdf.backend.util.http.DownloadResponseUtil;
import com.pdf.backend.util.http.ConversionFailedException;

@RestController
@RequestMapping("/api/pdf")
public class PdfPdfToPptController {

	private static final Logger log = LoggerFactory.getLogger(PdfPdfToPptController.class);

	private final LibreOfficeConvertService libreOfficeConvertService;

	public PdfPdfToPptController(LibreOfficeConvertService libreOfficeConvertService) {
		this.libreOfficeConvertService = libreOfficeConvertService;
	}

	@PostMapping(value = "/pdf-to-ppt", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> pdfToPpt(@RequestParam("file") MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		String contentType = file.getContentType() == null ? "" : file.getContentType().toLowerCase();
		boolean isPdf = contentType.equals("application/pdf") || lower.endsWith(".pdf");
		if (!isPdf) {
			throw new IllegalArgumentException("Invalid PDF file type");
		}

		final LibreOfficeConvertService.PdfToPptResult result;
		try {
			result = libreOfficeConvertService.pdfToPpt(file.getBytes(), stripExtension(originalName));
		} catch (Exception e) {
			log.error("PDF→PPT conversion failed", e);
			String details = e.getMessage() == null ? "" : e.getMessage();
			throw new ConversionFailedException("PowerPoint conversion failed", details, e);
		}

		Long contentLength = null;
		try {
			contentLength = Files.size(result.pptxFile());
		} catch (IOException ignored) {
		}

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = Files.newInputStream(result.pptxFile())) {
				in.transferTo(outputStream);
				outputStream.flush();
			} finally {
				result.workspace().close();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.pptxAttachmentHeaders("converted.pptx", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}

	private static String stripExtension(String filename) {
		if (filename == null)
			return "output";
		int idx = filename.lastIndexOf('.');
		return idx > 0 ? filename.substring(0, idx) : filename;
	}
}
