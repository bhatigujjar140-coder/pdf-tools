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
public class PdfPptToPdfController {

	private static final Logger log = LoggerFactory.getLogger(PdfPptToPdfController.class);

	private final LibreOfficeConvertService libreOfficeConvertService;

	public PdfPptToPdfController(LibreOfficeConvertService libreOfficeConvertService) {
		this.libreOfficeConvertService = libreOfficeConvertService;
	}

	@PostMapping(value = "/ppt-to-pdf", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> pptToPdf(@RequestParam("file") MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PowerPoint file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		boolean ok = lower.endsWith(".ppt") || lower.endsWith(".pptx");
		if (!ok) {
			throw new IllegalArgumentException("Invalid PowerPoint file type");
		}

		final LibreOfficeConvertService.WordToPdfResult result;
		try {
			result = libreOfficeConvertService.pptToPdf(file.getBytes(), originalName);
		} catch (Exception e) {
			log.error("PPT→PDF conversion failed", e);
			String details = e.getMessage() == null ? "" : e.getMessage();
			throw new ConversionFailedException("PowerPoint conversion failed", details, e);
		}

		Long contentLength = null;
		try {
			contentLength = Files.size(result.pdfFile());
		} catch (IOException ignored) {
		}

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = Files.newInputStream(result.pdfFile())) {
				in.transferTo(outputStream);
				outputStream.flush();
			} finally {
				result.workspace().close();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("converted.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
