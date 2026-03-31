package com.pdf.backend;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import com.pdf.backend.service.pdf.PdfOcrToExcelService;
import com.pdf.backend.service.pdf.NoTabularDataException;
import com.pdf.backend.util.http.ConversionFailedException;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfPdfToExcelController {

	private static final Logger log = LoggerFactory.getLogger(PdfPdfToExcelController.class);

	private final PdfOcrToExcelService pdfOcrToExcelService;

	public PdfPdfToExcelController(PdfOcrToExcelService pdfOcrToExcelService) {
		this.pdfOcrToExcelService = pdfOcrToExcelService;
	}

	@PostMapping(value = "/pdf-to-excel", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> pdfToExcel(@RequestParam("file") MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		String contentType = file.getContentType() == null ? "" : file.getContentType().toLowerCase();
		boolean isPdf = contentType.equals("application/pdf") || lower.endsWith(".pdf");
		if (!isPdf) {
			throw new IllegalArgumentException("Invalid PDF file type");
		}

		final byte[] xlsx;
		try {
			xlsx = pdfOcrToExcelService.pdfToExcel(file.getBytes());
		} catch (NoTabularDataException e) {
			throw e;
		} catch (Exception e) {
			log.error("PDF→Excel conversion failed", e);
			String msg = e.getMessage();
			if (msg != null) {
				String trimmed = msg.trim();
				if (trimmed.startsWith("OCR engine unavailable")
						|| trimmed.startsWith("OCR timed out")
						|| trimmed.startsWith("OCR failed")
						|| trimmed.startsWith("OCR interrupted")) {
					throw new ConversionFailedException(trimmed, "", e);
				}
			}
			throw new ConversionFailedException("Excel conversion failed", "", e);
		}
		Long contentLength = xlsx == null ? null : (long) xlsx.length;

		StreamingResponseBody body = outputStream -> {
			try (InputStream in = new java.io.ByteArrayInputStream(xlsx)) {
				in.transferTo(outputStream);
				outputStream.flush();
			}
		};

		HttpHeaders headers = DownloadResponseUtil.xlsxAttachmentHeaders("converted.xlsx", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
