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

import com.pdf.backend.service.pdf.LibreOfficeConvertService;
import com.pdf.backend.util.http.ConversionFailedException;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfExcelToPdfController {

	private static final Logger log = LoggerFactory.getLogger(PdfExcelToPdfController.class);

	private final LibreOfficeConvertService libreOfficeConvertService;

	public PdfExcelToPdfController(LibreOfficeConvertService libreOfficeConvertService) {
		this.libreOfficeConvertService = libreOfficeConvertService;
	}

	@PostMapping(value = "/excel-to-pdf", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> excelToPdf(@RequestParam("file") MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No Excel file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		boolean ok = lower.endsWith(".xls") || lower.endsWith(".xlsx");
		if (!ok) {
			throw new IllegalArgumentException("Invalid Excel file type");
		}

		final LibreOfficeConvertService.ExcelToPdfResult result;
		try {
			result = libreOfficeConvertService.excelToPdf(file.getBytes(), originalName);
		} catch (Exception e) {
			log.error("Excel→PDF conversion failed", e);
			String details = e.getMessage() == null ? "" : e.getMessage();
			throw new ConversionFailedException("Excel conversion failed", details, e);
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

		HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("converted.pdf", contentLength);
		return ResponseEntity.ok().headers(headers).body(body);
	}
}
