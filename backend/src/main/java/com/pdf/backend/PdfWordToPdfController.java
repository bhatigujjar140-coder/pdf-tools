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

import com.pdf.backend.service.pdf.LibreOfficeConvertService;
import com.pdf.backend.service.pdf.LibreOfficeConvertService.WordInputType;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfWordToPdfController {

	private final LibreOfficeConvertService libreOfficeConvertService;

	public PdfWordToPdfController(LibreOfficeConvertService libreOfficeConvertService) {
		this.libreOfficeConvertService = libreOfficeConvertService;
	}

	@PostMapping(value = "/word-to-pdf", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
	public ResponseEntity<StreamingResponseBody> wordToPdf(@RequestParam("file") MultipartFile file) {
		if (file == null || file.isEmpty()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "No Word file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		WordInputType type;
		if (lower.endsWith(".docx")) {
			type = WordInputType.DOCX;
		} else if (lower.endsWith(".doc")) {
			type = WordInputType.DOC;
		} else {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Only .doc/.docx files are supported");
		}

		final LibreOfficeConvertService.WordToPdfResult result;
		try {
			result = libreOfficeConvertService.wordToPdf(file.getBytes(), type, stripExtension(originalName));
		} catch (IOException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
		} catch (IllegalStateException e) {
			throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, e.getMessage(), e);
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

	private static String stripExtension(String filename) {
		if (filename == null)
			return "output";
		int idx = filename.lastIndexOf('.');
		return idx > 0 ? filename.substring(0, idx) : filename;
	}
}
