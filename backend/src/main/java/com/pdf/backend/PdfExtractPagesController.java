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

import com.pdf.backend.service.pdf.PdfExtractPagesService;
import com.pdf.backend.service.pdf.PdfExtractPagesService.ExtractResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfExtractPagesController {

	private final PdfExtractPagesService pdfExtractPagesService;

	public PdfExtractPagesController(PdfExtractPagesService pdfExtractPagesService) {
		this.pdfExtractPagesService = pdfExtractPagesService;
	}

	@PostMapping(value = "/extract-pages", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> extractPages(
			@RequestParam("file") MultipartFile file,
			@RequestParam("pages") String pages) {

		final ExtractResult result;
		try {
			result = pdfExtractPagesService.extractPages(file, pages);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to extract pages", e);
		}

		Long contentLength = null;
		try {
			contentLength = Files.size(result.extractedPdf());
		} catch (IOException ignored) {
		}

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = Files.newInputStream(result.extractedPdf())) {
				in.transferTo(outputStream);
				outputStream.flush();
			} finally {
				result.workspace().close();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("extracted-pages.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
