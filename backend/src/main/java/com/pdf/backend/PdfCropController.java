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

import com.pdf.backend.service.pdf.PdfCropService;
import com.pdf.backend.service.pdf.PdfCropService.CropResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfCropController {

	private final PdfCropService pdfCropService;

	public PdfCropController(PdfCropService pdfCropService) {
		this.pdfCropService = pdfCropService;
	}

	@PostMapping(value = "/crop", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> crop(
			@RequestParam("file") MultipartFile file,
			@RequestParam(value = "top", required = false) String top,
			@RequestParam(value = "right", required = false) String right,
			@RequestParam(value = "bottom", required = false) String bottom,
			@RequestParam(value = "left", required = false) String left) {

		final CropResult result;
		try {
			result = pdfCropService.crop(file, top, right, bottom, left);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to crop PDF", e);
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

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("cropped.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
