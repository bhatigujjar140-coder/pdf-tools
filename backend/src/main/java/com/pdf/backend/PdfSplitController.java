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

import com.pdf.backend.service.pdf.PdfSplitService;
import com.pdf.backend.service.pdf.PdfSplitService.SplitResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfSplitController {

	private final PdfSplitService pdfSplitService;

	public PdfSplitController(PdfSplitService pdfSplitService) {
		this.pdfSplitService = pdfSplitService;
	}

	@PostMapping(value = "/split", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> split(
			@RequestParam("file") MultipartFile file,
			@RequestParam(value = "mode", required = false) String mode,
			@RequestParam(value = "ranges", required = false) String ranges) {

		final SplitResult result;
		try {
			result = pdfSplitService.split(file, mode, ranges);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to split PDF", e);
		}

		Long contentLength = null;
		try {
			contentLength = Files.size(result.zipFile());
		} catch (IOException ignored) {
		}

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = Files.newInputStream(result.zipFile())) {
				in.transferTo(outputStream);
				outputStream.flush();
			} finally {
				result.workspace().close();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.zipAttachmentHeaders("split-result.zip", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
