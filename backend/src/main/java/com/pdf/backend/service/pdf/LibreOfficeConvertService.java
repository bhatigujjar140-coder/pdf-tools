package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import org.springframework.stereotype.Service;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class LibreOfficeConvertService {

	public enum WordInputType {
		DOC, DOCX
	}

	public record WordToPdfResult(TempWorkspace workspace, Path pdfFile) {
	}

	public record PdfToWordResult(TempWorkspace workspace, Path docxFile) {
	}

	public record PdfToPptResult(TempWorkspace workspace, Path pptxFile) {
	}

	public record ExcelToPdfResult(TempWorkspace workspace, Path pdfFile) {
	}

	public record PdfToExcelResult(TempWorkspace workspace, Path xlsxFile) {
	}

	public WordToPdfResult wordToPdf(byte[] content, WordInputType type, String outputBaseName) throws IOException {
		TempWorkspace workspace = TempWorkspace.create("word-to-pdf-");
		try {
			String suffix = type == WordInputType.DOC ? ".doc" : ".docx";
			Path input = workspace.createTempFile("input-", suffix);
			Files.write(input, content);

			runSofficeConvert(input, workspace.getDir(), "pdf", Duration.ofMinutes(2));

			Path out = workspace.getDir().resolve(safeBaseName(outputBaseName) + ".pdf");
			if (!Files.exists(out)) {
				out = findFirstByExtension(workspace.getDir(), ".pdf");
			}
			if (out == null || !Files.exists(out)) {
				throw new IllegalStateException("Conversion produced no PDF output");
			}
			workspace.track(out);
			return new WordToPdfResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static String resolveFromPath(String... candidates) {
		if (candidates == null || candidates.length == 0) {
			return null;
		}
		String key = isWindows() ? "Path" : "PATH";
		String raw = System.getenv(key);
		if (raw == null || raw.isBlank()) {
			return null;
		}
		String[] parts = raw.split(java.util.regex.Pattern.quote(java.io.File.pathSeparator));
		for (String part : parts) {
			if (part == null || part.isBlank()) {
				continue;
			}
			Path dir;
			try {
				dir = Paths.get(part);
			} catch (Exception ignored) {
				continue;
			}
			for (String c : candidates) {
				if (c == null || c.isBlank()) {
					continue;
				}
				Path exe = dir.resolve(c);
				if (Files.exists(exe)) {
					return exe.toAbsolutePath().toString();
				}
			}
		}
		return null;
	}

	public ExcelToPdfResult excelToPdf(byte[] content, String originalFilename) throws IOException {
		TempWorkspace workspace = TempWorkspace.create("excel-to-pdf-");
		try {
			String lower = originalFilename == null ? "" : originalFilename.toLowerCase(Locale.ROOT);
			String suffix = lower.endsWith(".xlsx") ? ".xlsx" : ".xls";
			Path input = workspace.createTempFile("input-", suffix);
			Files.write(input, content);
			String lastOutput = "";
			try {
				// Prefer Calc-specific PDF export filter for more consistent results.
				lastOutput = runSofficeConvertCapture(input, workspace.getDir(), "pdf:calc_pdf_Export",
						Duration.ofMinutes(2));
			} catch (IOException first) {
				// Fallback to generic pdf conversion if filter name differs across builds.
				String out2 = runSofficeConvertCapture(input, workspace.getDir(), "pdf", Duration.ofMinutes(2));
				lastOutput = (lastOutput == null ? "" : lastOutput) + "\n" + (out2 == null ? "" : out2);
			}

			Path out = findFirstByExtension(workspace.getDir(), ".pdf");
			if (out == null || !Files.exists(out)) {
				String listing;
				try {
					listing = listDirEntries(workspace.getDir());
				} catch (IOException ignored) {
					listing = "";
				}
				String msg = "Conversion produced no PDF output";
				if (listing != null && !listing.isBlank()) {
					msg += ". Output directory contains: " + listing;
				}
				if (lastOutput != null && !lastOutput.isBlank()) {
					msg += ". LibreOffice output: " + lastOutput.trim();
				}
				throw new IllegalStateException(msg);
			}
			workspace.track(out);
			return new ExcelToPdfResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	public PdfToExcelResult pdfToExcel(byte[] content, String outputBaseName) throws IOException {
		TempWorkspace workspace = TempWorkspace.create("pdf-to-excel-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			Files.write(input, content);
			String lastOutput = "";

			// 1) Try direct PDF -> XLSX
			lastOutput = runSofficeConvertCapture(input, workspace.getDir(), "xlsx", "calc_pdf_import",
					Duration.ofMinutes(3));

			Path out = workspace.getDir().resolve(safeBaseName(outputBaseName) + ".xlsx");
			if (!Files.exists(out)) {
				out = findFirstByExtension(workspace.getDir(), ".xlsx");
			}

			// 2) Some installs may output ODS/XLS instead. Convert that to XLSX.
			if (out == null || !Files.exists(out)) {
				// Some LibreOffice builds may not recognize the calc PDF infilter. Try again
				// without infilter.
				String out2 = runSofficeConvertCapture(input, workspace.getDir(), "xlsx:Calc MS Excel 2007 XML",
						Duration.ofMinutes(3));
				lastOutput = (lastOutput == null ? "" : lastOutput) + "\n" + (out2 == null ? "" : out2);
				out = workspace.getDir().resolve(safeBaseName(outputBaseName) + ".xlsx");
				if (!Files.exists(out)) {
					out = findFirstByExtension(workspace.getDir(), ".xlsx");
				}
			}

			if (out == null || !Files.exists(out)) {
				Path intermediate = findFirstByExtension(workspace.getDir(), ".ods");
				if (intermediate == null || !Files.exists(intermediate)) {
					intermediate = findFirstByExtension(workspace.getDir(), ".xls");
				}
				if (intermediate == null || !Files.exists(intermediate)) {
					// 3) Fallback: explicitly convert PDF -> ODS, then ODS -> XLSX
					lastOutput = runSofficeConvertCapture(input, workspace.getDir(), "ods", "calc_pdf_import",
							Duration.ofMinutes(3));
					intermediate = findFirstByExtension(workspace.getDir(), ".ods");
				}
				if (intermediate != null && Files.exists(intermediate)) {
					lastOutput = runSofficeConvertCapture(intermediate, workspace.getDir(), "xlsx:Calc MS Excel 2007 XML",
							Duration.ofMinutes(2));
					out = workspace.getDir().resolve(safeBaseName(outputBaseName) + ".xlsx");
					if (!Files.exists(out)) {
						out = findFirstByExtension(workspace.getDir(), ".xlsx");
					}
				}
			}

			if (out == null || !Files.exists(out)) {
				String listing;
				try {
					listing = listDirEntries(workspace.getDir());
				} catch (IOException ignored) {
					listing = "";
				}
				String msg = "Conversion produced no XLSX output";
				if (listing != null && !listing.isBlank()) {
					msg += ". Output directory contains: " + listing;
				}
				if (lastOutput != null && !lastOutput.isBlank()) {
					msg += ". LibreOffice output: " + lastOutput.trim();
				}
				throw new IllegalStateException(msg);
			}
			workspace.track(out);
			return new PdfToExcelResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static String runSofficeConvertCapture(Path input, Path outDir, String convertTo, String infilter,
			Duration timeout) throws IOException {
		String soffice = resolveSofficeExecutable();
		Path sofficeProgramDir = resolveSofficeProgramDir(soffice);
		Path profileDir = outDir.resolve("lo-profile");
		Files.createDirectories(profileDir);
		String profileUri = profileDir.toUri().toString();

		List<String> cmd = new ArrayList<>();
		cmd.add(soffice);
		cmd.add("--headless");
		cmd.add("--nologo");
		cmd.add("--nolockcheck");
		cmd.add("--nodefault");
		cmd.add("--nofirststartwizard");
		cmd.add("--norestore");
		cmd.add("-env:UserInstallation=" + profileUri);
		if (infilter != null && !infilter.isBlank()) {
			cmd.add("--infilter=" + infilter);
		}
		cmd.add("--convert-to");
		cmd.add(convertTo);
		cmd.add("--outdir");
		cmd.add(outDir.toAbsolutePath().toString());
		cmd.add(input.toAbsolutePath().toString());

		ProcessBuilder pb = new ProcessBuilder(cmd);
		String workingDirForMsg;
		if (sofficeProgramDir != null) {
			pb.directory(sofficeProgramDir.toFile());
			prependToPath(pb, sofficeProgramDir.toString());
			applyLibreOfficeBootstrapEnv(pb, sofficeProgramDir);
			workingDirForMsg = sofficeProgramDir.toAbsolutePath().toString();
		} else {
			pb.directory(outDir.toFile());
			workingDirForMsg = outDir.toAbsolutePath().toString();
		}
		pb.redirectErrorStream(true);
		final Process p;
		try {
			p = pb.start();
		} catch (IOException e) {
			String msg = e.getMessage() == null ? "" : e.getMessage();
			if (msg.toLowerCase(Locale.ROOT).contains("cannot find")
					|| msg.toLowerCase(Locale.ROOT).contains("createprocess error=2")
					|| msg.toLowerCase(Locale.ROOT).contains("error=2")) {
				throw new IllegalStateException(
						"LibreOffice not found. Install LibreOffice and ensure 'soffice' is in PATH, or set SOFFICE_PATH to soffice.exe",
						e);
			}
			throw e;
		}

		boolean finished;
		try {
			finished = p.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS);
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			p.destroyForcibly();
			throw new IOException("Conversion interrupted", e);
		}

		String output;
		try {
			output = new String(p.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
		} catch (IOException e) {
			output = "";
		}

		if (!finished) {
			p.destroyForcibly();
			throw new IOException(
					"LibreOffice conversion timed out (soffice=" + soffice + ", cwd=" + workingDirForMsg + ")");
		}

		int code = p.exitValue();
		if (code != 0) {
			String base = output == null || output.isBlank() ? "LibreOffice conversion failed" : output.trim();
			String msg = base + " (soffice=" + soffice + ", cwd=" + workingDirForMsg + ")";
			throw new IOException(msg);
		}

		String prefix = "(soffice=" + soffice + ", cwd=" + workingDirForMsg + ")";
		if (output == null || output.isBlank()) {
			return prefix;
		}
		return prefix + "\n" + output;
	}

	private static String runSofficeConvertCapture(Path input, Path outDir, String convertTo, Duration timeout)
			throws IOException {
		return runSofficeConvertCapture(input, outDir, convertTo, null, timeout);
	}

	public WordToPdfResult pptToPdf(byte[] content, String originalFilename) throws IOException {
		TempWorkspace workspace = TempWorkspace.create("ppt-to-pdf-");
		try {
			String lower = originalFilename == null ? "" : originalFilename.toLowerCase(Locale.ROOT);
			String suffix = lower.endsWith(".pptx") ? ".pptx" : ".ppt";
			Path input = workspace.createTempFile("input-", suffix);
			Files.write(input, content);

			runSofficeConvert(input, workspace.getDir(), "pdf", Duration.ofMinutes(2));

			Path out = findFirstByExtension(workspace.getDir(), ".pdf");
			if (out == null || !Files.exists(out)) {
				throw new IllegalStateException("Conversion produced no PDF output");
			}
			workspace.track(out);
			return new WordToPdfResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	public PdfToPptResult pdfToPpt(byte[] content, String outputBaseName) throws IOException {
		TempWorkspace workspace = TempWorkspace.create("pdf-to-ppt-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			Files.write(input, content);

			runSofficeConvert(input, workspace.getDir(), "pptx", "impress_pdf_import", Duration.ofMinutes(3));

			Path out = workspace.getDir().resolve(safeBaseName(outputBaseName) + ".pptx");
			if (!Files.exists(out)) {
				out = findFirstByExtension(workspace.getDir(), ".pptx");
			}
			if (out == null || !Files.exists(out)) {
				throw new IllegalStateException("Conversion produced no PPTX output");
			}
			workspace.track(out);
			return new PdfToPptResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	public PdfToWordResult pdfToWord(byte[] content, String outputBaseName) throws IOException {
		TempWorkspace workspace = TempWorkspace.create("pdf-to-word-");
		try {
			Path input = workspace.createTempFile("input-", ".pdf");
			Files.write(input, content);

			// Force PDF import into Writer and export as DOCX.
			// This makes the conversion more reliable than a bare "docx".
			runSofficeConvert(input, workspace.getDir(), "docx:MS Word 2007 XML", "writer_pdf_import",
					Duration.ofMinutes(3));

			Path out = workspace.getDir().resolve(safeBaseName(outputBaseName) + ".docx");
			if (!Files.exists(out)) {
				out = findFirstByExtension(workspace.getDir(), ".docx");
			}
			if ((out == null || !Files.exists(out))) {
				// Some LibreOffice installs/exporters may still produce .doc
				out = findFirstByExtension(workspace.getDir(), ".doc");
			}
			if (out == null || !Files.exists(out)) {
				throw new IllegalStateException("Conversion produced no DOCX output");
			}
			// If a .doc was created, surface a clearer error for the UI.
			if (out.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(".doc")) {
				throw new IllegalStateException(
						"LibreOffice produced .doc instead of .docx. Please ensure DOCX export support is available.");
			}
			workspace.track(out);
			return new PdfToWordResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void runSofficeConvert(Path input, Path outDir, String convertTo, String infilter, Duration timeout)
			throws IOException {
		runSofficeConvertCapture(input, outDir, convertTo, infilter, timeout);
	}

	private static void runSofficeConvert(Path input, Path outDir, String convertTo, Duration timeout)
			throws IOException {
		runSofficeConvertCapture(input, outDir, convertTo, null, timeout);
	}

	private static String resolveSofficeExecutable() {
		String configured = System.getenv("SOFFICE_PATH");
		if (configured != null && !configured.isBlank()) {
			return configured;
		}

		if (isWindows()) {
			Path p0 = Paths.get("C:", "Program Files", "LibreOffice", "program", "soffice.com");
			if (Files.exists(p0))
				return p0.toString();
			Path p1 = Paths.get("C:", "Program Files", "LibreOffice", "program", "soffice.exe");
			if (Files.exists(p1))
				return p1.toString();
			Path p1c = Paths.get("C:", "Program Files", "LibreOffice", "program", "soffice.com");
			if (Files.exists(p1c))
				return p1c.toString();
			Path p2c = Paths.get("C:", "Program Files (x86)", "LibreOffice", "program", "soffice.com");
			if (Files.exists(p2c))
				return p2c.toString();
			Path p2 = Paths.get("C:", "Program Files (x86)", "LibreOffice", "program", "soffice.exe");
			if (Files.exists(p2))
				return p2.toString();
			String fromPath = resolveFromPath("soffice.com", "soffice.exe");
			return fromPath != null ? fromPath : "soffice.exe";
		}

		String fromPath = resolveFromPath("soffice");
		return fromPath != null ? fromPath : "soffice";
	}

	private static boolean isWindows() {
		return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
	}

	private static Path resolveSofficeProgramDir(String sofficeExecutable) {
		if (sofficeExecutable == null || sofficeExecutable.isBlank()) {
			return null;
		}
		try {
			Path p = Paths.get(sofficeExecutable);
			if (Files.exists(p)) {
				Path parent = p.getParent();
				if (parent != null && Files.isDirectory(parent)) {
					return parent;
				}
			}
		} catch (Exception ignored) {
			return null;
		}
		return null;
	}

	private static void prependToPath(ProcessBuilder pb, String dir) {
		if (pb == null || dir == null || dir.isBlank()) {
			return;
		}
		String key = isWindows() ? "Path" : "PATH";
		String current = pb.environment().get(key);
		if (current == null || current.isBlank()) {
			pb.environment().put(key, dir);
			return;
		}
		pb.environment().put(key, dir + java.io.File.pathSeparator + current);
	}

	private static void applyLibreOfficeBootstrapEnv(ProcessBuilder pb, Path sofficeProgramDir) {
		if (pb == null || sofficeProgramDir == null) {
			return;
		}
		// Helps LibreOffice locate its URE + filters when started from a non-standard
		// environment (esp. Windows)
		pb.environment().putIfAbsent("UNO_PATH", sofficeProgramDir.toAbsolutePath().toString());
		pb.environment().putIfAbsent("SAL_USE_VCLPLUGIN", "svp");
		pb.environment().putIfAbsent("SAL_DISABLE_OPENGL", "true");
		Path fundamental = sofficeProgramDir.resolve("fundamental.ini");
		if (Files.exists(fundamental)) {
			String nativePath = fundamental.toAbsolutePath().toString();
			if (isWindows()) {
				nativePath = nativePath.replace('\\', '/');
			}
			// Common bootstrap format used by LibreOffice on Windows
			pb.environment().putIfAbsent("URE_BOOTSTRAP", "vnd.sun.star.pathname:" + nativePath);
		}
	}

	private static String safeBaseName(String name) {
		String n = name == null ? "output" : name.trim();
		if (n.isBlank())
			n = "output";
		n = n.replaceAll("[^a-zA-Z0-9._-]+", "-");
		while (n.startsWith("."))
			n = n.substring(1);
		if (n.isBlank())
			n = "output";
		return n;
	}

	private static Path findFirstByExtension(Path dir, String extLower) throws IOException {
		try (var stream = Files.list(dir)) {
			return stream.filter(p -> p.getFileName().toString().toLowerCase(Locale.ROOT).endsWith(extLower)).findFirst()
					.orElse(null);
		}
	}

	private static String listDirEntries(Path dir) throws IOException {
		try (var stream = Files.list(dir)) {
			return stream.map(p -> p.getFileName().toString()).sorted().reduce((a, b) -> a + ", " + b).orElse("");
		}
	}
}
