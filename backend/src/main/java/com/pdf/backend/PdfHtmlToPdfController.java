package com.pdf.backend;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import com.pdf.backend.service.pdf.PdfHtmlToPdfService;
import com.pdf.backend.service.pdf.PdfHtmlToPdfService.HtmlToPdfResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfHtmlToPdfController {

	private final PdfHtmlToPdfService pdfHtmlToPdfService;

	public PdfHtmlToPdfController(PdfHtmlToPdfService pdfHtmlToPdfService) {
		this.pdfHtmlToPdfService = pdfHtmlToPdfService;
	}

	@PostMapping(value = "/html-to-pdf", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> htmlToPdf(
			@RequestParam(value = "file", required = false) MultipartFile file,
			@RequestParam(value = "url", required = false) String url) {
		final HtmlToPdfResult result;
		try {
			result = pdfHtmlToPdfService.convert(file, url);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			String msg = e.getMessage();
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
					(msg == null || msg.isBlank()) ? "Failed to convert HTML to PDF" : msg, e);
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

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("html.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
