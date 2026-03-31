package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfOrganizeService {

	public record OrganizeResult(TempWorkspace workspace, Path pdfFile) {
	}

	private final ObjectMapper objectMapper;

	public PdfOrganizeService(ObjectMapper objectMapper) {
		this.objectMapper = objectMapper;
	}

	public OrganizeResult organize(MultipartFile main, MultipartFile[] inserts, String planJson) throws IOException {
		if (main == null || main.isEmpty()) {
			throw new IllegalArgumentException("No PDF file provided");
		}
		if (planJson == null || planJson.isBlank()) {
			throw new IllegalArgumentException("Plan is required");
		}

		OrganizePlan plan;
		try {
			plan = objectMapper.readValue(planJson, OrganizePlan.class);
		} catch (Exception e) {
			throw new IllegalArgumentException("Invalid plan JSON", e);
		}
		if (plan.pages == null || plan.pages.isEmpty()) {
			throw new IllegalArgumentException("Plan must include at least one page");
		}

		TempWorkspace workspace = TempWorkspace.create("pdf-organize-");
		List<PDDocument> loaded = new ArrayList<>();
		try {
			Path mainPath = workspace.createTempFile("main-", ".pdf");
			main.transferTo(mainPath);

			loaded.add(PDDocument.load(mainPath.toFile(), MemoryUsageSetting.setupTempFileOnly()));

			List<Path> insertPaths = new ArrayList<>();
			if (inserts != null) {
				for (MultipartFile f : inserts) {
					if (f == null || f.isEmpty()) {
						continue;
					}
					Path p = workspace.createTempFile("insert-", ".pdf");
					f.transferTo(p);
					insertPaths.add(p);
				}
			}
			for (Path p : insertPaths) {
				loaded.add(PDDocument.load(p.toFile(), MemoryUsageSetting.setupTempFileOnly()));
			}

			for (OrganizePageRef ref : plan.pages) {
				if (ref == null) {
					throw new IllegalArgumentException("Plan contains null page reference");
				}
				int docIndex = ref.doc;
				int pageIndex = ref.page;
				int rotate = ref.rotate == null ? 0 : ref.rotate;
				if (docIndex < 0 || docIndex >= loaded.size()) {
					throw new IllegalArgumentException("Invalid doc index: " + docIndex);
				}
				int pageCount = loaded.get(docIndex).getNumberOfPages();
				if (pageIndex < 0 || pageIndex >= pageCount) {
					throw new IllegalArgumentException(
							"Invalid page index " + pageIndex + " for doc " + docIndex + " (pages: 0-" + (pageCount - 1)
									+ ")");
				}
				validateRotate(rotate);
			}

			Path out = workspace.createTempFile("organized-", ".pdf");
			try (PDDocument result = new PDDocument(MemoryUsageSetting.setupTempFileOnly())) {
				for (OrganizePageRef ref : plan.pages) {
					PDDocument srcDoc = loaded.get(ref.doc);
					PDPage srcPage = srcDoc.getPage(ref.page);
					PDPage imported = result.importPage(srcPage);
					int rotate = ref.rotate == null ? 0 : ref.rotate;
					int newRotation = normalizeRotation(srcPage.getRotation() + rotate);
					imported.setRotation(newRotation);
					if (srcPage.getMediaBox() != null) {
						imported.setMediaBox(srcPage.getMediaBox());
					}
					if (srcPage.getCropBox() != null) {
						imported.setCropBox(srcPage.getCropBox());
					}
				}
				result.save(out.toFile());
			}

			for (PDDocument d : loaded) {
				try {
					d.close();
				} catch (IOException ignored) {
				}
			}
			loaded.clear();

			workspace.track(out);
			return new OrganizeResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			for (PDDocument d : loaded) {
				try {
					d.close();
				} catch (IOException ignored) {
				}
			}
			workspace.close();
			throw e;
		}
	}

	public static final class OrganizePlan {
		public List<OrganizePageRef> pages;
	}

	public static final class OrganizePageRef {
		public int doc;
		public int page;
		public Integer rotate;
	}

	private static void validateRotate(int rotate) {
		if (rotate % 90 != 0) {
			throw new IllegalArgumentException("Rotate must be a multiple of 90 degrees");
		}
		int normalized = normalizeRotation(rotate);
		if (!(normalized == 0 || normalized == 90 || normalized == 180 || normalized == 270)) {
			throw new IllegalArgumentException("Rotate must resolve to 0/90/180/270 degrees");
		}
	}

	private static int normalizeRotation(int rotation) {
		int r = rotation % 360;
		if (r < 0) {
			r += 360;
		}
		return r;
	}
}
