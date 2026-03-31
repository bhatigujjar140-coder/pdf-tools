package com.pdf.backend;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import com.pdf.backend.service.pdf.PdfMergeService;
import com.pdf.backend.service.pdf.PdfMergeService.MergeResult;
import com.pdf.backend.util.http.DownloadResponseUtil;

@RestController
@RequestMapping("/api/pdf")
public class PdfMergeController {

  private final PdfMergeService pdfMergeService;

  public PdfMergeController(PdfMergeService pdfMergeService) {
    this.pdfMergeService = pdfMergeService;
  }

  @PostMapping(value = "/merge", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
  public ResponseEntity<StreamingResponseBody> merge(@RequestParam("files") MultipartFile[] files) {
    final MergeResult result;
    try {
      result = pdfMergeService.merge(files);
    } catch (IllegalArgumentException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
    } catch (IOException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Failed to merge PDFs", e);
    }

    Long contentLength = null;
    try {
      contentLength = Files.size(result.mergedPdf());
    } catch (IOException ignored) {
    }

    StreamingResponseBody body = outputStream -> {
      try (InputStream in = Files.newInputStream(result.mergedPdf())) {
        in.transferTo(outputStream);
        outputStream.flush();
      } finally {
        result.workspace().close();
      }
    };

    HttpHeaders headers = DownloadResponseUtil.pdfAttachmentHeaders("merged.pdf", contentLength);
    return ResponseEntity.ok().headers(headers).body(body);
  }
}
