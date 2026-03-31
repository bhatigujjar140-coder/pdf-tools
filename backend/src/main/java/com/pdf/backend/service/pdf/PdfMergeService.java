package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.apache.pdfbox.io.MemoryUsageSetting;
import org.apache.pdfbox.multipdf.PDFMergerUtility;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.pdf.backend.util.temp.TempWorkspace;

@Service
public class PdfMergeService {

  public record MergeResult(TempWorkspace workspace, Path mergedPdf) {
  }

  public MergeResult merge(MultipartFile[] files) throws IOException {
    if (files == null || files.length == 0) {
      throw new IllegalArgumentException("No files provided");
    }

    TempWorkspace workspace = TempWorkspace.create("pdf-merge-");
    try {
      List<Path> inputs = new ArrayList<>();
      for (MultipartFile file : files) {
        if (file == null || file.isEmpty()) {
          continue;
        }

        Path tempFile = workspace.createTempFile("input-", ".pdf");
        file.transferTo(tempFile);
        inputs.add(tempFile);
      }

      if (inputs.isEmpty()) {
        throw new IllegalArgumentException("All provided files were empty");
      }

      Path output = workspace.createTempFile("merged-", ".pdf");

      PDFMergerUtility merger = new PDFMergerUtility();
      for (Path p : inputs) {
        merger.addSource(p.toFile());
      }
      merger.setDestinationFileName(output.toString());
      merger.mergeDocuments(MemoryUsageSetting.setupTempFileOnly());

      return new MergeResult(workspace, output);
    } catch (RuntimeException | IOException e) {
      workspace.close();
      throw e;
    }
  }
}
