package com.pdf.backend.service.pdf;

import java.io.IOException;

import org.springframework.stereotype.Service;

@Service
public class PptConvertService {

	private final LibreOfficeConvertService libreOfficeConvertService;

	public PptConvertService(LibreOfficeConvertService libreOfficeConvertService) {
		this.libreOfficeConvertService = libreOfficeConvertService;
	}

	public LibreOfficeConvertService.WordToPdfResult pptToPdf(byte[] content, String filename) throws IOException {
		return libreOfficeConvertService.pptToPdf(content, filename);
	}

	public LibreOfficeConvertService.PdfToPptResult pdfToPpt(byte[] content, String filename) throws IOException {
		return libreOfficeConvertService.pdfToPpt(content, stripExtension(filename));
	}

	private static String stripExtension(String filename) {
		if (filename == null)
			return "output";
		int idx = filename.lastIndexOf('.');
		return idx > 0 ? filename.substring(0, idx) : filename;
	}
}
