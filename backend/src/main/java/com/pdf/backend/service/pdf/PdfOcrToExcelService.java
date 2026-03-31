package com.pdf.backend.service.pdf;

import java.awt.Rectangle;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfOcrToExcelService {

	public byte[] pdfToExcel(byte[] pdfBytes) throws IOException {
		if (pdfBytes == null || pdfBytes.length == 0) {
			throw new IllegalArgumentException("No PDF content provided");
		}

		try (PDDocument doc = PDDocument.load(pdfBytes); XSSFWorkbook wb = new XSSFWorkbook()) {
			Sheet sheet = wb.createSheet("Sheet1");
			PDFRenderer renderer = new PDFRenderer(doc);
			TempWorkspace workspace = TempWorkspace.create("pdf-ocr-");

			int outRow = 0;
			boolean anyTable = false;
			try {
				for (int page = 0; page < doc.getNumberOfPages(); page++) {
					BufferedImage img = renderer.renderImageWithDPI(page, 300, ImageType.RGB);
					Path imagePath = workspace.createTempFile("page-" + (page + 1) + "-", ".png");
					ImageIO.write(img, "png", imagePath.toFile());
					List<OcrToken> tokens = runTesseractTsv(imagePath, workspace.getDir());
					TableGrid grid = extractTableGrid(tokens);
					if (grid.rows.isEmpty() || grid.colCount < 2) {
						continue;
					}
					anyTable = true;

					for (List<String> rowValues : grid.rows) {
						Row r = sheet.createRow(outRow++);
						for (int c = 0; c < rowValues.size(); c++) {
							String v = rowValues.get(c);
							if (v == null || v.isBlank()) {
								continue;
							}
							Cell cell = r.createCell(c);
							cell.setCellValue(v);
						}
					}

					outRow++;
				}
			} finally {
				workspace.close();
			}

			if (!anyTable) {
				throw new NoTabularDataException();
			}

			try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
				wb.write(baos);
				wb.close();
				return baos.toByteArray();
			}
		}
	}

	private static String resolveTesseractExecutable() {
		String configured = System.getenv("TESSERACT_PATH");
		if (configured != null) {
			String trimmed = configured.trim();
			if (trimmed.startsWith("\"") && trimmed.endsWith("\"") && trimmed.length() > 1) {
				trimmed = trimmed.substring(1, trimmed.length() - 1);
			}
			if (!trimmed.isBlank()) {
				try {
					Path p = Path.of(trimmed);
					if (Files.exists(p) && !Files.isDirectory(p)) {
						return p.toAbsolutePath().toString();
					}
					if (Files.isDirectory(p)) {
						Path exe = p.resolve("tesseract.exe");
						if (Files.exists(exe)) {
							return exe.toAbsolutePath().toString();
						}
						Path bin = p.resolve("tesseract");
						if (Files.exists(bin)) {
							return bin.toAbsolutePath().toString();
						}
					}
				} catch (Exception ignored) {
				}
			}
		}

		String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
		if (os.contains("win")) {
			String[] candidates = new String[] {
					"C:\\Program Files\\Tesseract-OCR\\tesseract.exe",
					"C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe"
			};
			for (String c : candidates) {
				try {
					Path p = Path.of(c);
					if (Files.exists(p)) {
						return p.toAbsolutePath().toString();
					}
				} catch (Exception ignored) {
				}
			}
		}
		return "tesseract";
	}

	private static List<OcrToken> runTesseractTsv(Path imagePath, Path workingDir) throws IOException {
		String tesseract = resolveTesseractExecutable();
		Path outBase = Files.createTempFile(workingDir, "tess-", "");
		Files.deleteIfExists(outBase);
		String outBaseStr = outBase.toAbsolutePath().toString();
		List<String> cmd = new ArrayList<>(Arrays.asList(
				tesseract,
				imagePath.toAbsolutePath().toString(),
				outBaseStr,
				"-l",
				"eng",
				"--dpi",
				"300",
				"tsv"));

		ProcessBuilder pb = new ProcessBuilder(cmd);
		pb.directory(workingDir.toFile());
		pb.redirectErrorStream(true);
		Process p;
		try {
			p = pb.start();
		} catch (IOException e) {
			throw new IOException(
					"OCR engine unavailable. Cannot execute Tesseract (" + tesseract
							+ "). Set TESSERACT_PATH to the full path of tesseract.exe or add it to PATH.",
					e);
		}

		boolean finished;
		try {
			finished = p.waitFor(Duration.ofMinutes(2).toMillis(), TimeUnit.MILLISECONDS);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			p.destroyForcibly();
			throw new IOException("OCR interrupted", e);
		}

		String output = "";
		try (InputStream in = p.getInputStream()) {
			output = new String(in.readAllBytes(), StandardCharsets.UTF_8);
		} catch (IOException ignored) {
		}

		if (!finished) {
			p.destroyForcibly();
			throw new IOException("OCR timed out");
		}
		if (p.exitValue() != 0) {
			throw new IOException(output == null || output.isBlank() ? "OCR failed" : output.trim());
		}

		Path tsv = Path.of(outBaseStr + ".tsv");
		if (!Files.exists(tsv)) {
			return List.of();
		}
		List<String> lines = Files.readAllLines(tsv, StandardCharsets.UTF_8);
		Files.deleteIfExists(tsv);
		return parseTesseractTsv(lines);
	}

	private static List<OcrToken> parseTesseractTsv(List<String> lines) {
		if (lines == null || lines.size() <= 1) {
			return List.of();
		}
		List<OcrToken> tokens = new ArrayList<>();
		for (int i = 1; i < lines.size(); i++) {
			String line = lines.get(i);
			if (line == null || line.isBlank()) {
				continue;
			}
			String[] parts = line.split("\t");
			if (parts.length < 12) {
				continue;
			}
			String level = parts[0];
			if (!"5".equals(level)) {
				continue;
			}
			String text = parts[11] == null ? "" : parts[11].trim();
			if (text.isBlank()) {
				continue;
			}
			try {
				int left = Integer.parseInt(parts[6]);
				int top = Integer.parseInt(parts[7]);
				int width = Integer.parseInt(parts[8]);
				int height = Integer.parseInt(parts[9]);
				if (width <= 0 || height <= 0) {
					continue;
				}
				Rectangle box = new Rectangle(left, top, width, height);
				tokens.add(new OcrToken(text, box));
			} catch (NumberFormatException ignored) {
				continue;
			}
		}
		return tokens;
	}

	private static TableGrid extractTableGrid(List<OcrToken> tokens) {
		if (tokens == null || tokens.isEmpty()) {
			return new TableGrid(List.of(), 0);
		}

		tokens.sort(Comparator.comparingInt((OcrToken t) -> t.centerY).thenComparingInt(t -> t.centerX));

		List<List<OcrToken>> lineGroups = new ArrayList<>();
		int lineThresholdPx = 12;
		for (OcrToken tok : tokens) {
			if (lineGroups.isEmpty()) {
				lineGroups.add(new ArrayList<>(List.of(tok)));
				continue;
			}
			List<OcrToken> last = lineGroups.get(lineGroups.size() - 1);
			int lastY = last.get(0).centerY;
			if (Math.abs(tok.centerY - lastY) <= lineThresholdPx) {
				last.add(tok);
			} else {
				lineGroups.add(new ArrayList<>(List.of(tok)));
			}
		}

		List<List<OcrToken>> candidateLines = new ArrayList<>();
		for (List<OcrToken> line : lineGroups) {
			line.sort(Comparator.comparingInt(t -> t.centerX));
			if (line.size() >= 2) {
				candidateLines.add(line);
			}
		}
		if (candidateLines.size() < 2) {
			return new TableGrid(List.of(), 0);
		}

		List<Integer> centers = new ArrayList<>();
		for (List<OcrToken> line : candidateLines) {
			for (OcrToken t : line) {
				centers.add(t.centerX);
			}
		}
		centers.sort(Integer::compareTo);

		List<Cluster> clusters = new ArrayList<>();
		int colThresholdPx = 35;
		for (Integer x : centers) {
			if (clusters.isEmpty()) {
				clusters.add(new Cluster(x));
				continue;
			}
			Cluster last = clusters.get(clusters.size() - 1);
			if (Math.abs(x - last.center) <= colThresholdPx) {
				last.add(x);
			} else {
				clusters.add(new Cluster(x));
			}
		}

		if (clusters.size() < 2) {
			return new TableGrid(List.of(), 0);
		}

		for (Cluster c : clusters) {
			c.finish();
		}

		List<List<String>> rows = new ArrayList<>();
		for (List<OcrToken> line : candidateLines) {
			String[] cells = new String[clusters.size()];
			for (OcrToken t : line) {
				int col = nearestClusterIndex(clusters, t.centerX);
				if (col < 0) {
					continue;
				}
				String current = cells[col];
				cells[col] = current == null ? t.text : (current + " " + t.text);
			}

			int nonEmpty = 0;
			for (String v : cells) {
				if (v != null && !v.isBlank()) {
					nonEmpty++;
				}
			}
			if (nonEmpty >= 2) {
				List<String> row = new ArrayList<>(cells.length);
				for (String v : cells) {
					row.add(v == null ? "" : v);
				}
				rows.add(row);
			}
		}

		int maxCols = 0;
		for (List<String> r : rows) {
			maxCols = Math.max(maxCols, r.size());
		}

		return new TableGrid(rows, maxCols);
	}

	private static int nearestClusterIndex(List<Cluster> clusters, int x) {
		int best = -1;
		int bestDist = Integer.MAX_VALUE;
		for (int i = 0; i < clusters.size(); i++) {
			int d = Math.abs(x - clusters.get(i).center);
			if (d < bestDist) {
				bestDist = d;
				best = i;
			}
		}
		return best;
	}

	private static final class OcrToken {
		final String text;
		final Rectangle box;
		final int centerX;
		final int centerY;

		OcrToken(String text, Rectangle box) {
			this.text = text;
			this.box = box;
			this.centerX = box.x + box.width / 2;
			this.centerY = box.y + box.height / 2;
		}
	}

	private static final class Cluster {
		int center;
		private int count;
		private long sum;

		Cluster(int first) {
			this.center = first;
			this.sum = first;
			this.count = 1;
		}

		void add(int x) {
			sum += x;
			count++;
			center = (int) Math.round(sum / (double) count);
		}

		void finish() {
			center = (int) Math.round(sum / (double) count);
		}
	}

	private static final class TableGrid {
		final List<List<String>> rows;
		final int colCount;

		TableGrid(List<List<String>> rows, int colCount) {
			this.rows = rows;
			this.colCount = colCount;
		}
	}
}
