package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.multipdf.Splitter;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfSplitService {

	public record SplitResult(TempWorkspace workspace, Path zipFile) {
	}

	public SplitResult split(MultipartFile file, String mode, String ranges) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String normalizedMode = mode == null ? "all" : mode.trim().toLowerCase(Locale.ROOT);
		if (normalizedMode.isBlank()) normalizedMode = "all";

		TempWorkspace workspace = TempWorkspace.create("pdf-split-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			file.transferTo(input);

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				int pageCount = doc.getNumberOfPages();
				if (pageCount <= 0) {
					throw new IllegalArgumentException("PDF has no pages");
				}

				List<SplitPart> parts;
				switch (normalizedMode) {
					case "all" -> parts = splitAllPages(doc, workspace);
					case "ranges" -> parts = splitByRanges(doc, workspace, ranges);
					default -> throw new IllegalArgumentException("Invalid mode. Use 'all' or 'ranges'");
				}

				Path zip = workspace.createTempFile("split-", ".zip");
				writeZip(zip, parts);
				workspace.track(zip);

				return new SplitResult(workspace, zip);
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static List<SplitPart> splitAllPages(PDDocument doc, TempWorkspace workspace) throws IOException {
		Splitter splitter = new Splitter();
		splitter.setSplitAtPage(1);
		List<PDDocument> docs = splitter.split(doc);

		List<SplitPart> parts = new ArrayList<>(docs.size());
		int index = 1;
		for (PDDocument d : docs) {
			try (PDDocument part = d) {
				Path out = workspace.createTempFile("page-", ".pdf");
				part.save(out.toFile());
				String name = String.format(Locale.ROOT, "page-%03d.pdf", index);
				parts.add(new SplitPart(name, out));
				index++;
			}
		}
		return parts;
	}

	private static List<SplitPart> splitByRanges(PDDocument doc, TempWorkspace workspace, String ranges) throws IOException {
		if (ranges == null || ranges.trim().isBlank()) {
			throw new IllegalArgumentException("Ranges are required when mode=ranges (example: 1-3,4-6)");
		}

		List<IntRange> parsed = parseRanges(ranges);
		int pageCount = doc.getNumberOfPages();
		for (IntRange r : parsed) {
			if (r.start < 1 || r.end < 1 || r.start > r.end || r.end > pageCount) {
				throw new IllegalArgumentException("Invalid range: " + r.start + "-" + r.end + " (PDF pages: 1-" + pageCount + ")");
			}
		}

		List<SplitPart> parts = new ArrayList<>(parsed.size());
		for (IntRange r : parsed) {
			Splitter splitter = new Splitter();
			splitter.setStartPage(r.start);
			splitter.setEndPage(r.end);
			splitter.setSplitAtPage(r.end - r.start + 1);

			List<PDDocument> docs = splitter.split(doc);
			for (PDDocument d : docs) {
				try (PDDocument part = d) {
					Path out = workspace.createTempFile("range-", ".pdf");
					part.save(out.toFile());
					String name = String.format(Locale.ROOT, "range-%d-%d.pdf", r.start, r.end);
					parts.add(new SplitPart(name, out));
				}
			}
		}
		return parts;
	}

	private static void writeZip(Path zipFile, List<SplitPart> parts) throws IOException {
		try (ZipOutputStream zos = new ZipOutputStream(Files.newOutputStream(zipFile))) {
			for (SplitPart part : parts) {
				ZipEntry entry = new ZipEntry(part.entryName);
				zos.putNextEntry(entry);
				Files.copy(part.path, zos);
				zos.closeEntry();
			}
		}
	}

	private static List<IntRange> parseRanges(String ranges) {
		String[] tokens = ranges.split(",");
		List<IntRange> out = new ArrayList<>();
		for (String raw : tokens) {
			String t = raw.trim();
			if (t.isEmpty()) continue;

			if (t.contains("-")) {
				String[] parts = t.split("-");
				if (parts.length != 2) {
					throw new IllegalArgumentException("Invalid range token: " + t);
				}
				int start = parsePositiveInt(parts[0].trim(), t);
				int end = parsePositiveInt(parts[1].trim(), t);
				out.add(new IntRange(start, end));
			} else {
				int page = parsePositiveInt(t, t);
				out.add(new IntRange(page, page));
			}
		}

		if (out.isEmpty()) {
			throw new IllegalArgumentException("No valid ranges found");
		}
		return out;
	}

	private static int parsePositiveInt(String value, String token) {
		try {
			int i = Integer.parseInt(value);
			if (i <= 0) throw new NumberFormatException("non-positive");
			return i;
		} catch (NumberFormatException e) {
			throw new IllegalArgumentException("Invalid page number in token: " + token);
		}
	}

	private record IntRange(int start, int end) {
	}

	private record SplitPart(String entryName, Path path) {
	}
}
