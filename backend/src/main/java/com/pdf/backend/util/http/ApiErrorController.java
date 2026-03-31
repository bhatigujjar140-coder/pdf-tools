package com.pdf.backend.util.http;

import java.time.Instant;
import java.util.Map;

import org.springframework.boot.web.error.ErrorAttributeOptions;
import org.springframework.boot.web.servlet.error.ErrorAttributes;
import org.springframework.boot.web.servlet.error.ErrorController;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.context.request.ServletWebRequest;

import jakarta.servlet.http.HttpServletRequest;

@Controller
public class ApiErrorController implements ErrorController {

	private final ErrorAttributes errorAttributes;

	public ApiErrorController(ErrorAttributes errorAttributes) {
		this.errorAttributes = errorAttributes;
	}

	@RequestMapping("/error")
	public ResponseEntity<ApiError> error(HttpServletRequest request) {
		Map<String, Object> attrs = errorAttributes.getErrorAttributes(new ServletWebRequest(request),
				ErrorAttributeOptions.defaults());
		int statusCode = ((Number) attrs.getOrDefault("status", 500)).intValue();
		HttpStatus status = HttpStatus.resolve(statusCode);
		if (status == null)
			status = HttpStatus.INTERNAL_SERVER_ERROR;

		String message = String.valueOf(attrs.getOrDefault("message", status.getReasonPhrase()));
		String path = String.valueOf(attrs.getOrDefault("path", request.getRequestURI()));

		ApiError body = new ApiError(Instant.now(), status.value(), status.getReasonPhrase(),
				message == null || message.isBlank() ? status.getReasonPhrase() : message, path);
		return ResponseEntity.status(status).body(body);
	}
}
