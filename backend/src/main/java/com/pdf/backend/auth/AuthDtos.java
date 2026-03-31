package com.pdf.backend.auth;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public final class AuthDtos {

        private AuthDtos() {
        }

        public record SignupRequest(
                        @NotBlank(message = "Invalid email address. Please try another email.") String email,
                        @NotBlank @Size(min = 6, message = "Password must be at least 6 characters") String password,
                        String name) {
        }

        public record LoginRequest(
                        @NotBlank String email,
                        @NotBlank String password) {
        }

        public record GoogleLoginRequest(
                        @NotBlank String idToken) {
        }

        public record VerifyEmailRequest(
                        @NotBlank String token) {
        }

        public record AuthResponse(String token, String email) {
        }

        public record MessageResponse(String message) {
        }

        public record EmailExistsResponse(boolean exists) {
        }
}
