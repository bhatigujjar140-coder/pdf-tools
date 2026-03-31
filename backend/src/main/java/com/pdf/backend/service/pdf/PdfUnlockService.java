package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfUnlockService {

	public record UnlockResult(TempWorkspace workspace, Path pdfFile) {
	}

	public UnlockResult unlock(MultipartFile file, String password) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}

		String pw = password == null ? "" : password;

		TempWorkspace workspace = TempWorkspace.create("pdf-unlock-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			try (PDDocument doc = PDDocument.load(input.toFile(), pw, MemoryUsageSetting.setupTempFileOnly())) {
				doc.setAllSecurityToBeRemoved(true);

				Path output = Objects.requireNonNull(workspace.createTempFile("unlocked-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new UnlockResult(workspace, output);
			} catch (InvalidPasswordException e) {
				throw e;
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}
}
