package com.pdf.backend.auth;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/auth")
@Validated
public class AuthController {

  private final AuthService authService;

  public AuthController(AuthService authService) {
    this.authService = authService;
  }

  @PostMapping("/signup")
  public ResponseEntity<AuthDtos.MessageResponse> signup(@Valid @RequestBody AuthDtos.SignupRequest req) {
    try {
      authService.signup(req.email(), req.password(), req.name());
      return ResponseEntity.ok(new AuthDtos.MessageResponse("Account created. Please verify your email."));
    } catch (AuthService.InvalidEmailException e) {
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(new AuthDtos.MessageResponse(e.getMessage()));
    } catch (AuthService.EmailAlreadyRegisteredException e) {
      return ResponseEntity.status(HttpStatus.CONFLICT).body(new AuthDtos.MessageResponse(e.getMessage()));
    } catch (IllegalStateException e) {
      return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
          .body(new AuthDtos.MessageResponse("Failed to send verification email"));
    }
  }

  @GetMapping("/email-exists")
  public ResponseEntity<?> emailExists(@RequestParam("email") String email) {
    try {
      boolean exists = authService.emailExists(email);
      return ResponseEntity.ok(new AuthDtos.EmailExistsResponse(exists));
    } catch (AuthService.InvalidEmailException e) {
      return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(new AuthDtos.MessageResponse(e.getMessage()));
    }
  }

  @PostMapping("/login")
  public ResponseEntity<?> login(@Valid @RequestBody AuthDtos.LoginRequest req) {
    try {
      return ResponseEntity.ok(authService.login(req.email(), req.password()));
    } catch (IllegalStateException e) {
      String m = e.getMessage() == null ? "" : e.getMessage().toLowerCase();
      if (m.contains("failed to send verification email")) {
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
            .body(new AuthDtos.MessageResponse("Failed to send verification email"));
      }
      return ResponseEntity.status(HttpStatus.FORBIDDEN)
          .body(new AuthDtos.MessageResponse("Please verify your email before logging in"));
    } catch (IllegalArgumentException e) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
          .body(new AuthDtos.MessageResponse("Invalid email or password"));
    }
  }

  @PostMapping("/verify-email")
  public ResponseEntity<?> verifyEmail(@Valid @RequestBody AuthDtos.VerifyEmailRequest req) {
    try {
      return ResponseEntity.ok(authService.verifyEmail(req.token()));
    } catch (IllegalArgumentException e) {
      return ResponseEntity.status(HttpStatus.BAD_REQUEST)
          .body(new AuthDtos.MessageResponse("Invalid verification token"));
    }
  }

  @PostMapping("/google")
  public ResponseEntity<?> google(@Valid @RequestBody AuthDtos.GoogleLoginRequest req) {
    try {
      return ResponseEntity.ok(authService.loginWithGoogle(req.idToken()));
    } catch (IllegalStateException e) {
      return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
          .body(new AuthDtos.MessageResponse("Google login not configured"));
    } catch (IllegalArgumentException e) {
      return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
          .body(new AuthDtos.MessageResponse("Invalid Google token"));
    }
  }

  @PostMapping("/logout")
  public ResponseEntity<AuthDtos.MessageResponse> logout() {
    return ResponseEntity.ok(new AuthDtos.MessageResponse("Logged out"));
  }
}
