package com.pdf.backend.service.pdf;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Objects;

import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.w3c.dom.Document;

import com.openhtmltopdf.pdfboxout.PdfRendererBuilder;
import com.pdf.backend.util.temp.TempWorkspace;
import org.jsoup.Jsoup;
import org.jsoup.helper.W3CDom;

@Service
public class PdfHtmlToPdfService {

	public record HtmlToPdfResult(TempWorkspace workspace, Path pdfFile) {
	}

	public HtmlToPdfResult convert(MultipartFile htmlFile, String url) throws IOException {
		boolean hasFile = htmlFile != null && !htmlFile.isEmpty();
		boolean hasUrl = url != null && !url.isBlank();
		if (!hasFile && !hasUrl) {
			throw new IllegalArgumentException("Provide an HTML file or a URL");
		}
		if (hasFile && hasUrl) {
			throw new IllegalArgumentException("Provide either an HTML file or a URL, not both");
		}

		TempWorkspace workspace = TempWorkspace.create("html-to-pdf-");
		try {
			String html;
			String baseUri;

			if (hasUrl) {
				URI uri = parseHttpUrl(url);
				html = fetchHtml(uri);
				baseUri = uri.toString();
			} else {
				validateHtmlFile(htmlFile);
				Path htmlPath = Objects.requireNonNull(workspace.createTempFile("input-", ".html"));
				htmlFile.transferTo(htmlPath);
				html = Files.readString(htmlPath, StandardCharsets.UTF_8);
				baseUri = htmlPath.getParent().toUri().toString();
			}

			Path out = Objects.requireNonNull(workspace.createTempFile("html-", ".pdf"));
			try (OutputStream os = Files.newOutputStream(out)) {
				org.jsoup.nodes.Document jsoupDoc = Jsoup.parse(html, baseUri);
				Document w3cDoc = new W3CDom().fromJsoup(jsoupDoc);

				PdfRendererBuilder builder = new PdfRendererBuilder();
				builder.useFastMode();
				builder.withW3cDocument(w3cDoc, baseUri);
				builder.toStream(os);
				builder.run();
			}

			workspace.track(out);
			return new HtmlToPdfResult(workspace, out);
		} catch (RuntimeException | IOException e) {
			workspace.close();
			throw e;
		}
	}

	private static void validateHtmlFile(MultipartFile htmlFile) {
		String name = htmlFile.getOriginalFilename();
		String lower = (name == null ? "" : name).toLowerCase();
		String type = htmlFile.getContentType();
		String lowerType = (type == null ? "" : type).toLowerCase();
		boolean ok = lower.endsWith(".html") || lower.endsWith(".htm")
				|| lowerType.equals("text/html") || lowerType.equals("application/xhtml+xml");
		if (!ok) {
			throw new IllegalArgumentException("Only HTML files are supported");
		}
	}

	private static URI parseHttpUrl(String url) {
		final URI uri;
		try {
			uri = URI.create(url.trim());
		} catch (IllegalArgumentException e) {
			throw new IllegalArgumentException("Invalid URL");
		}
		String scheme = uri.getScheme();
		if (scheme == null || (!scheme.equalsIgnoreCase("http") && !scheme.equalsIgnoreCase("https"))) {
			throw new IllegalArgumentException("Only http/https URLs are supported");
		}
		return uri;
	}

	private static String fetchHtml(URI uri) throws IOException {
		HttpClient client = HttpClient.newBuilder()
				.followRedirects(HttpClient.Redirect.NORMAL)
				.connectTimeout(Duration.ofSeconds(10))
				.build();

		HttpRequest req = HttpRequest.newBuilder(uri)
				.timeout(Duration.ofSeconds(20))
				.header("User-Agent", "PDF-Tools/1.0")
				.GET()
				.build();

		final HttpResponse<InputStream> resp;
		try {
			resp = client.send(req, HttpResponse.BodyHandlers.ofInputStream());
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
			throw new IOException("HTML fetch interrupted", e);
		} catch (IOException e) {
			throw new IOException("Failed to fetch URL", e);
		}

		int status = resp.statusCode();
		if (status < 200 || status >= 300) {
			throw new IOException("Failed to fetch URL (HTTP " + status + ")");
		}

		byte[] bytes;
		try (InputStream in = resp.body()) {
			bytes = in.readAllBytes();
		}
		if (bytes.length == 0) {
			throw new IOException("Empty HTML response");
		}
		if (bytes.length > 5 * 1024 * 1024) {
			throw new IOException("HTML response too large");
		}
		return new String(bytes, StandardCharsets.UTF_8);
	}
}
