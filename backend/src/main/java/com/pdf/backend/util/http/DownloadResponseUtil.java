package com.pdf.backend.util.http;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

public final class DownloadResponseUtil {

  private DownloadResponseUtil() {
  }

  public static HttpHeaders pdfAttachmentHeaders(String filename, Long contentLength) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.APPLICATION_PDF);
    headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
    if (contentLength != null && contentLength >= 0) {
      headers.setContentLength(contentLength);
    }
    return headers;
  }

  public static HttpHeaders zipAttachmentHeaders(String filename, Long contentLength) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.parseMediaType("application/zip"));
    headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
    if (contentLength != null && contentLength >= 0) {
      headers.setContentLength(contentLength);
    }
    return headers;
  }

  public static HttpHeaders docxAttachmentHeaders(String filename, Long contentLength) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.parseMediaType(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"));
    headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
    if (contentLength != null && contentLength >= 0) {
      headers.setContentLength(contentLength);
    }
    return headers;
  }

  public static HttpHeaders pptxAttachmentHeaders(String filename, Long contentLength) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.parseMediaType(
        "application/vnd.openxmlformats-officedocument.presentationml.presentation"));
    headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
    if (contentLength != null && contentLength >= 0) {
      headers.setContentLength(contentLength);
    }
    return headers;
  }

  public static HttpHeaders xlsxAttachmentHeaders(String filename, Long contentLength) {
    HttpHeaders headers = new HttpHeaders();
    headers.setContentType(MediaType.parseMediaType(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
    headers.setContentDisposition(ContentDisposition.attachment().filename(filename).build());
    if (contentLength != null && contentLength >= 0) {
      headers.setContentLength(contentLength);
    }
    return headers;
  }
}
