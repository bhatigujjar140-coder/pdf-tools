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

import com.pdf.backend.service.pdf.PdfEditService;
import com.pdf.backend.service.pdf.PdfEditService.EditResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfEditController {

	private final PdfEditService pdfEditService;

	public PdfEditController(PdfEditService pdfEditService) {
		this.pdfEditService = pdfEditService;
	}

	@PostMapping(value = "/edit", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> edit(
			@RequestParam("file") MultipartFile file,
			@RequestParam("edits") String edits,
			@RequestParam(value = "images", required = false) MultipartFile[] images) {

		final EditResult result;
		try {
			result = pdfEditService.edit(file, edits, images);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to edit PDF", e);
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

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("edited.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
