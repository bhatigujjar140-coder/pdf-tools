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

import com.pdf.backend.service.pdf.PdfRotateService;
import com.pdf.backend.service.pdf.PdfRotateService.RotateResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfRotateController {

	private final PdfRotateService pdfRotateService;

	public PdfRotateController(PdfRotateService pdfRotateService) {
		this.pdfRotateService = pdfRotateService;
	}

	@PostMapping(value = "/rotate", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> rotate(
			@RequestParam("file") MultipartFile file,
			@RequestParam("angle") String angle) {

		final RotateResult result;
		try {
			result = pdfRotateService.rotate(file, angle);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to rotate PDF", e);
		}

		Long contentLength = null;
		try {
			contentLength = Files.size(result.rotatedPdf());
		} catch (IOException ignored) {
		}

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = Files.newInputStream(result.rotatedPdf())) {
				in.transferTo(outputStream);
				outputStream.flush();
			} finally {
				result.workspace().close();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("rotated.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
