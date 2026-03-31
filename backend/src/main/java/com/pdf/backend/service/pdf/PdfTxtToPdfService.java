package com.pdf.backend.service.pdf;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.charset.MalformedInputException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfTxtToPdfService {

	public record TxtToPdfResult(TempWorkspace workspace, Path pdfFile) {
	}

	public TxtToPdfResult convert(MultipartFile file) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No TXT file provided");
		}

		String originalName = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
		String lower = originalName.toLowerCase();
		String contentType = file.getContentType() == null ? "" : file.getContentType().toLowerCase();
		boolean isTxt = contentType.startsWith("text/plain") || lower.endsWith(".txt");
		if (!isTxt) {
			throw new IllegalArgumentException("Only .txt (text/plain) files are supported");
		}

		TempWorkspace workspace = TempWorkspace.create("txt-to-pdf-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".txt"));
			file.transferTo(input);

			if (Files.size(input) <= 0) {
				throw new IllegalArgumentException("The TXT file is empty");
			}

			Path out = Objects.requireNonNull(workspace.createTempFile("converted-", ".pdf"));

			PDRectangle pageSize = PDRectangle.A4;
			float margin = 50f;
			float fontSize = 12f;
			float lineHeight = 15f;
			float maxWidth = pageSize.getWidth() - (2f * margin);
			float yStart = pageSize.getHeight() - margin;

			boolean hasAnyText = false;

			try (PDDocument doc = new PDDocument(MemoryUsageSetting.setupTempFileOnly());
					BufferedReader br = Files.newBufferedReader(input, StandardCharsets.UTF_8)) {

				PDPage page = new PDPage(pageSize);
				doc.addPage(page);

				PDPageContentStream cs = new PDPageContentStream(doc, page);
				try {
					cs.beginText();
					cs.setFont(PDType1Font.HELVETICA, fontSize);
					cs.setLeading(lineHeight);
					cs.newLineAtOffset(margin, yStart);

					float y = yStart;
					String raw;
					while ((raw = br.readLine()) != null) {
						String line = raw.replace("\t", "    ");
						if (line.trim().isEmpty()) {
							if (y - lineHeight < margin) {
								cs.endText();
								cs.close();
								page = new PDPage(pageSize);
								doc.addPage(page);
								cs = new PDPageContentStream(doc, page);
								cs.beginText();
								cs.setFont(PDType1Font.HELVETICA, fontSize);
								cs.setLeading(lineHeight);
								cs.newLineAtOffset(margin, yStart);
								y = yStart;
							}
							cs.newLine();
							y -= lineHeight;
							continue;
						}

						hasAnyText = true;
						for (String wrapped : wrapText(line, PDType1Font.HELVETICA, fontSize, maxWidth)) {
							if (wrapped.isEmpty()) {
								continue;
							}
							if (y - lineHeight < margin) {
								cs.endText();
								cs.close();
								page = new PDPage(pageSize);
								doc.addPage(page);
								cs = new PDPageContentStream(doc, page);
								cs.beginText();
								cs.setFont(PDType1Font.HELVETICA, fontSize);
								cs.setLeading(lineHeight);
								cs.newLineAtOffset(margin, yStart);
								y = yStart;
							}
							cs.showText(safeLatin(wrapped));
							cs.newLine();
							y -= lineHeight;
						}
					}

					cs.endText();
				} finally {
					cs.close();
				}

				doc.save(out.toFile());
			} catch (MalformedInputException e) {
				throw new IllegalArgumentException("TXT file must be UTF-8 encoded", e);
			}

			if (!hasAnyText) {
				throw new IllegalArgumentException("The TXT file is empty");
			}

			workspace.track(out);
			return new TxtToPdfResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static List<String> wrapText(String text, PDType1Font font, float fontSize, float maxWidth)
			throws IOException {
		List<String> out = new ArrayList<>();
		String t = text == null ? "" : text.trim();
		if (t.isEmpty()) {
			return out;
		}

		String[] words = t.split("\\s+");
		StringBuilder line = new StringBuilder();

		for (String word : words) {
			if (word == null || word.isEmpty()) {
				continue;
			}

			String candidate = line.length() == 0 ? word : (line + " " + word);
			if (stringWidth(font, fontSize, candidate) <= maxWidth) {
				line.setLength(0);
				line.append(candidate);
				continue;
			}

			if (line.length() > 0) {
				out.add(line.toString());
				line.setLength(0);
			}

			if (stringWidth(font, fontSize, word) <= maxWidth) {
				line.append(word);
				continue;
			}

			for (String chunk : splitLongWord(font, fontSize, word, maxWidth)) {
				if (!chunk.isEmpty()) {
					out.add(chunk);
				}
			}
		}

		if (line.length() > 0) {
			out.add(line.toString());
		}
		return out;
	}

	private static List<String> splitLongWord(PDType1Font font, float fontSize, String word, float maxWidth)
			throws IOException {
		List<String> parts = new ArrayList<>();
		String w = word == null ? "" : word;
		if (w.isEmpty()) {
			return parts;
		}

		StringBuilder cur = new StringBuilder();
		for (int i = 0; i < w.length(); i += 1) {
			char ch = w.charAt(i);
			String next = cur.toString() + ch;
			if (!cur.isEmpty() && stringWidth(font, fontSize, next) > maxWidth) {
				parts.add(cur.toString());
				cur.setLength(0);
			}
			cur.append(ch);
		}
		if (!cur.isEmpty()) {
			parts.add(cur.toString());
		}
		return parts;
	}

	private static float stringWidth(PDType1Font font, float fontSize, String text) throws IOException {
		String s = text == null ? "" : text;
		return (font.getStringWidth(safeLatin(s)) / 1000f) * fontSize;
	}

	private static String safeLatin(String s) {
		if (s == null || s.isEmpty())
			return "";
		StringBuilder sb = new StringBuilder(s.length());
		for (int i = 0; i < s.length(); i += 1) {
			char ch = s.charAt(i);
			if (ch >= 32 && ch <= 126) {
				sb.append(ch);
			} else if (ch == 0x0A || ch == 0x0D || ch == 0x09) {
				sb.append(' ');
			} else if (ch <= 0xFF) {
				sb.append(ch);
			} else {
				sb.append('?');
			}
		}
		return sb.toString();
	}
}
