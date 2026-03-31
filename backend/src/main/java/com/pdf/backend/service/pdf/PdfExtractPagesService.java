package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfExtractPagesService {

	public record ExtractResult(TempWorkspace workspace, Path extractedPdf) {
	}

	public ExtractResult extractPages(MultipartFile file, String pages) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		if (pages == null || pages.trim().isBlank()) {
			throw new IllegalArgumentException("Page numbers are required (example: 1,3,5-7)");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-extract-pages-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			try (PDDocument src = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = src.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				List<Integer> pageNumbers = parsePagesSpec(pages);
				if (pageNumbers.isEmpty()) {
					throw new IllegalArgumentException("No valid page numbers found");
				}

				LinkedHashSet<Integer> unique = new LinkedHashSet<>(pageNumbers);
				for (int p : unique) {
					if (p < 1 || p > pageCount) {
						throw new IllegalArgumentException(
								"Page out of range: " + p + " (PDF pages: 1-" + pageCount + ")");
					}
				}

				Path output = Objects.requireNonNull(workspace.createTempFile("extracted-", ".pdf"));
				try (PDDocument out = new PDDocument()) {
					for (int p : unique) {
						PDPage page = src.getPage(p - 1);
						out.importPage(page);
					}
					out.save(output.toFile());
				}

				workspace.track(output);
				return new ExtractResult(workspace, output);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static List<Integer> parsePagesSpec(String pages) {
		String[] tokens = pages.split(",");
		List<Integer> out = new ArrayList<>();
		for (String raw : tokens) {
			String t = raw == null ? "" : raw.trim();
			if (t.isEmpty()) {
				continue;
			}

			if (t.contains("-")) {
				String[] parts = t.split("-");
				if (parts.length != 2) {
					throw new IllegalArgumentException("Invalid range token: " + t);
				}
				int start = parsePositiveInt(parts[0].trim(), t);
				int end = parsePositiveInt(parts[1].trim(), t);
				if (start > end) {
					throw new IllegalArgumentException("Invalid range token: " + t);
				}
				for (int i = start; i <= end; i++) {
					out.add(i);
				}
			} else {
				out.add(parsePositiveInt(t, t));
			}
		}
		return out;
	}

	private static int parsePositiveInt(String value, String token) {
		try {
			int i = Integer.parseInt(value);
			if (i <= 0) {
				throw new NumberFormatException("non-positive");
			}
			return i;
		} catch (NumberFormatException e) {
			throw new IllegalArgumentException("Invalid page number in token: " + token);
		}
	}
}
