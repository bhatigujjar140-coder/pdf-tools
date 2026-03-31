package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfRepairService {

	public record RepairResult(TempWorkspace workspace, Path pdfFile) {
	}

	public RepairResult repair(MultipartFile file) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-repair-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			Path output = Objects.requireNonNull(workspace.createTempFile("repaired-", ".pdf"));

			try {
				try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
					doc.save(output.toFile());
				}
			} catch (InvalidPasswordException e) {
				throw e;
			} catch (IOException first) {
				try {
					try (InputStream in = Files.newInputStream(input); PDDocument doc = PDDocument.load(in)) {
						doc.save(output.toFile());
					}
				} catch (InvalidPasswordException e) {
					throw e;
				} catch (IOException second) {
					IllegalArgumentException ex = new IllegalArgumentException(
							"PDF is unreadable or too corrupted to repair");
					ex.addSuppressed(first);
					ex.addSuppressed(second);
					throw ex;
				}
			}

			workspace.track(output);
			return new RepairResult(workspace, output);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}
}
