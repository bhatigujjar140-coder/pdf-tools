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

import com.pdf.backend.service.pdf.PdfOrganizeService;
import com.pdf.backend.service.pdf.PdfOrganizeService.OrganizeResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfOrganizeController {

	private final PdfOrganizeService pdfOrganizeService;

	public PdfOrganizeController(PdfOrganizeService pdfOrganizeService) {
		this.pdfOrganizeService = pdfOrganizeService;
	}

	@PostMapping(value = "/organize", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> organize(
			@RequestParam("main") MultipartFile main,
			@RequestParam(value = "inserts", required = false) MultipartFile[] inserts,
			@RequestParam("plan") String plan) {

		final OrganizeResult result;
		try {
			result = pdfOrganizeService.organize(main, inserts, plan);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to organize PDF", e);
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

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("organized.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
