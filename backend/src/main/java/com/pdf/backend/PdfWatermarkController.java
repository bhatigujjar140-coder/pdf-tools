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

import com.pdf.backend.service.pdf.PdfWatermarkService;
import com.pdf.backend.service.pdf.PdfWatermarkService.WatermarkResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfWatermarkController {

	private final PdfWatermarkService pdfWatermarkService;

	public PdfWatermarkController(PdfWatermarkService pdfWatermarkService) {
		this.pdfWatermarkService = pdfWatermarkService;
	}

	@PostMapping(value = "/watermark", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> watermark(
			@RequestParam("file") MultipartFile file,
			@RequestParam(value = "text", required = false) String text,
			@RequestParam(value = "image", required = false) MultipartFile image) {

		final WatermarkResult result;
		try {
			result = pdfWatermarkService.watermark(file, text, image);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to watermark PDF", e);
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

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("watermarked.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
