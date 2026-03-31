package com.pdf.backend.util.http;

import java.time.Instant;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import jakarta.servlet.http.HttpServletRequest;
import com.pdf.backend.util.http.ConversionFailedException;
import com.pdf.backend.service.pdf.NoTabularDataException;

@RestControllerAdvice
public class ApiExceptionHandler {

	private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

	@ExceptionHandler(ResponseStatusException.class)
	public ResponseEntity<ApiError> handleResponseStatus(ResponseStatusException e, HttpServletRequest request) {
		HttpStatus status = HttpStatus.resolve(e.getStatusCode().value());
		if (status == null)
			status = HttpStatus.INTERNAL_SERVER_ERROR;
		return ResponseEntity.status(status).body(error(status, e.getReason(), request));
	}

	@ExceptionHandler(IllegalArgumentException.class)
	public ResponseEntity<ApiError> handleIllegalArgument(IllegalArgumentException e, HttpServletRequest request) {
		HttpStatus status = HttpStatus.BAD_REQUEST;
		return ResponseEntity.status(status).body(error(status, e.getMessage(), request));
	}

	@ExceptionHandler({ MultipartException.class, MissingServletRequestParameterException.class })
	public ResponseEntity<ApiError> handleBadMultipart(Exception e, HttpServletRequest request) {
		HttpStatus status = HttpStatus.BAD_REQUEST;
		return ResponseEntity.status(status).body(error(status, e.getMessage(), request));
	}

	@ExceptionHandler(NoResourceFoundException.class)
	public ResponseEntity<ApiError> handleNoResourceFound(NoResourceFoundException e, HttpServletRequest request) {
		HttpStatus status = HttpStatus.NOT_FOUND;
		return ResponseEntity.status(status).body(error(status, e.getMessage(), request));
	}

	@ExceptionHandler(NoTabularDataException.class)
	public ResponseEntity<?> handleNoTabularData(NoTabularDataException e, HttpServletRequest request) {
		return ResponseEntity.status(HttpStatus.BAD_REQUEST)
				.contentType(org.springframework.http.MediaType.APPLICATION_JSON)
				.body(java.util.Map.of("error", "Unable to detect tabular data in this PDF"));
	}

	@ExceptionHandler(ConversionFailedException.class)
	public ResponseEntity<?> handleConversionFailed(ConversionFailedException e, HttpServletRequest request) {
		log.error("Conversion failed", e);
		String message = e.getPublicMessage();
		return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
				.contentType(org.springframework.http.MediaType.APPLICATION_JSON)
				.body(java.util.Map.of(
						"error", e.getPublicMessage(),
						"message", message,
						"path", request.getRequestURI()));
	}

	@ExceptionHandler(Exception.class)
	public ResponseEntity<ApiError> handleGeneric(Exception e, HttpServletRequest request) {
		log.error("Unhandled server error", e);
		HttpStatus status = HttpStatus.INTERNAL_SERVER_ERROR;
		String msg = e.getMessage();
		if (msg == null || msg.isBlank()) {
			msg = "Unexpected server error";
		}
		return ResponseEntity.status(status).body(error(status, msg, request));
	}

	private static ApiError error(HttpStatus status, String message, HttpServletRequest request) {
		String msg = message == null || message.isBlank() ? status.getReasonPhrase() : message;
		return new ApiError(Instant.now(), status.value(), status.getReasonPhrase(), msg, request.getRequestURI());
	}
}
