package com.pdf.backend;

import java.io.IOException;
import java.util.Locale;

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

import com.pdf.backend.service.pdf.PdfToImageService;
import com.pdf.backend.service.pdf.PdfToImageService.PdfToImageStreamPlan;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfToImageController {

	private final PdfToImageService pdfToImageService;

	public PdfToImageController(PdfToImageService pdfToImageService) {
		this.pdfToImageService = pdfToImageService;
	}

	@PostMapping(value = "/pdf-to-image", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> pdfToImage(
			@RequestParam("file") MultipartFile file,
			@RequestParam(value = "format", required = false) String format,
			@RequestParam(value = "purpose", required = false) String purpose,
			@RequestParam(value = "dpi", required = false) Integer dpi) {

		final PdfToImageStreamPlan plan;
		try {
			String effectivePurpose = (purpose == null || purpose.isBlank()) ? "preview" : purpose.trim();
			effectivePurpose = effectivePurpose.toLowerCase(Locale.ROOT);
			plan = pdfToImageService.prepareStream(file, format, effectivePurpose, dpi);
		} catch (IllegalArgumentException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to convert PDF to images", e);
		}

		StreamingResponseBody body = outputStream -> {
			try {
				pdfToImageService.writeZip(plan.inputPdf(), plan.ext(), plan.dpi(), outputStream);
				outputStream.flush();
			} finally {
				plan.workspace().close();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.zipAttachmentHeaders("images.zip", null);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
