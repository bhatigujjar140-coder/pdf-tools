package com.pdf.backend;

import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

@RestController
@RequestMapping("/api")
@Validated
public class ContactController {

  private static final Logger log = LoggerFactory.getLogger(ContactController.class);

  public record ContactRequest(
      @NotBlank(message = "Name is required") @Size(max = 80, message = "Name is too long") String name,
      @NotBlank(message = "Email is required") @Email(message = "Invalid email") @Size(max = 160, message = "Email is too long") String email,
      @NotBlank(message = "Message is required") @Size(max = 2000, message = "Message is too long") String message) {
  }

  @PostMapping("/contact")
  public ResponseEntity<?> contact(@Valid @RequestBody ContactRequest req) {
    String name = req.name() == null ? "" : req.name().trim();
    String email = req.email() == null ? "" : req.email().trim();
    String message = req.message() == null ? "" : req.message().trim();

    log.info("Contact message received: name='{}', email='{}', messageLength={}", name, email, message.length());

    return ResponseEntity.ok(Map.of("message", "Thank you! We’ll get back to you soon."));
  }
}
