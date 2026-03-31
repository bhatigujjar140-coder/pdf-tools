package com.pdf.backend;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

import org.springframework.http.ContentDisposition;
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

import com.pdf.backend.service.pdf.PdfPdfToTxtService;

@RestController
@RequestMapping("/api/pdf")
public class PdfPdfToTxtController {

	private final PdfPdfToTxtService pdfPdfToTxtService;

	public PdfPdfToTxtController(PdfPdfToTxtService pdfPdfToTxtService) {
		this.pdfPdfToTxtService = pdfPdfToTxtService;
	}

	@PostMapping(value = "/pdf-to-txt", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> pdfToTxt(@RequestParam("file") MultipartFile file) {
		final PdfPdfToTxtService.PdfToTxtResult result;
		try {
			result = pdfPdfToTxtService.extract(file);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Failed to extract text", e);
		}

		Long contentLength = null;
		try {
			contentLength = Files.size(result.txtFile());
		} catch (IOException ignored) {
		}

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = Files.newInputStream(result.txtFile())) {
				in.transferTo(outputStream);
				outputStream.flush();
			} finally {
				result.workspace().close();
			}
		};

		HttpHeaders headers = new HttpHeaders();
		headers.setContentType(MediaType.TEXT_PLAIN);
		headers.setContentDisposition(ContentDisposition.attachment().filename("extracted.txt").build());
		if (contentLength != null && contentLength >= 0) {
			headers.setContentLength(contentLength);
		}
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
