package com.pdf.backend.auth;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class AuthExceptionHandler {

  @ExceptionHandler(MethodArgumentNotValidException.class)
  public ResponseEntity<AuthDtos.MessageResponse> handleValidation(MethodArgumentNotValidException ex) {
    List<FieldError> errors = ex.getBindingResult().getFieldErrors();
    String message = errors != null && !errors.isEmpty()
        ? (errors.get(0).getDefaultMessage() == null ? "Invalid request" : errors.get(0).getDefaultMessage())
        : "Invalid request";
    return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(new AuthDtos.MessageResponse(message));
  }
}
