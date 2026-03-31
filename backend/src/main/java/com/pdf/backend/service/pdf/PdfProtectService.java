package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.Objects;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfProtectService {

	public record ProtectResult(TempWorkspace workspace, Path pdfFile) {
	}

	public ProtectResult protect(MultipartFile file, String password) throws IOException {
		if (file == null || file.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		String pw = password == null ? "" : password.trim();
		if (pw.isBlank()) {
			throw new IllegalArgumentException("Password is required");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-protect-");
		try {
			Path input = Objects.requireNonNull(workspace.createTempFile("input-", ".pdf"));
			file.transferTo(input);

			try (PDDocument doc = PDDocument.load(input.toFile(), MemoryUsageSetting.setupTempFileOnly())) {
				AccessPermission ap = new AccessPermission();
				StandardProtectionPolicy policy = new StandardProtectionPolicy(pw, pw, ap);
				policy.setEncryptionKeyLength(128);
				policy.setPermissions(ap);
				doc.protect(policy);

				Path output = Objects.requireNonNull(workspace.createTempFile("protected-", ".pdf"));
				doc.save(output.toFile());
				workspace.track(output);
				return new ProtectResult(workspace, output);
			} catch (InvalidPasswordException e) {
				throw e;
			}
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}
}
