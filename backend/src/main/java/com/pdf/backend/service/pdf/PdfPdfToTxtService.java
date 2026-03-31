package com.pdf.backend.service.pdf;

import java.io.BufferedWriter;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfPdfToTxtService {

	public record PdfToTxtResult(TempWorkspace workspace, Path txtFile) {
	}

	public PdfToTxtResult extract(MultipartFile file) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		String contentType = file.getContentType() == null ? "" : file.getContentType().toLowerCase();
		boolean isPdf = contentType.equals("application/pdf") || lower.endsWith(".pdf");
		if (!isPdf) {
			throw new IllegalArgumentException("Only PDF files are supported");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-to-txt-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			Path out = Objects.requireNonNull(workspace.createTempFile("extracted-", ".txt"));

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly());
					BufferedWriter writer = Files.newBufferedWriter(out, StandardCharsets.UTF_8)) {

				PDFTextStripper stripper = new PDFTextStripper();
				stripper.setSortByPosition(true);
				stripper.setLineSeparator("\n");
				stripper.writeText(doc, writer);
			}

			if (isBlankTextFile(out)) {
				throw new IllegalArgumentException(
						"No readable text found. This PDF may be scanned. Try the OCR tool.");
			}

			workspace.track(out);
			return new PdfToTxtResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static boolean isBlankTextFile(Path txt) throws IOException {
		if (txt == null || !Files.exists(txt))
			return true;
		if (Files.size(txt) <= 0)
			return true;

		try (var reader = Files.newBufferedReader(txt, StandardCharsets.UTF_8)) {
			char[] buf = new char[8192];
			int n = reader.read(buf);
			if (n <= 0)
				return true;
			String s = new String(buf, 0, n);
			return s.trim().isEmpty();
		}
	}
}
