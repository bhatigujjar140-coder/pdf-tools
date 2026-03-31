package com.pdf.backend.auth;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

@Service
public class AuthService {

  private static final Pattern EMAIL_PATTERN = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

  private static final Logger log = LoggerFactory.getLogger(AuthService.class);

  public static final class InvalidEmailException extends RuntimeException {
    public InvalidEmailException(String message) {
      super(message);
    }
  }

  public static final class EmailAlreadyRegisteredException extends RuntimeException {
    public EmailAlreadyRegisteredException(String message) {
      super(message);
    }
  }

  private final UserRepository userRepository;
  private final PasswordEncoder passwordEncoder;
  private final JwtUtil jwtUtil;
  private final JavaMailSender mailSender;
  private final String mailHost;
  private final String mailFrom;
  private final String frontendBaseUrl;
  private final String googleClientId;

  public AuthService(
      UserRepository userRepository,
      PasswordEncoder passwordEncoder,
      JwtUtil jwtUtil,
      JavaMailSender mailSender,
      @Value("${spring.mail.host:}") String mailHost,
      @Value("${app.mail.from:no-reply@localhost}") String mailFrom,
      @Value("${app.frontend.base-url:http://localhost:5173}") String frontendBaseUrl,
      @Value("${app.google.client-id:}") String googleClientId) {
    this.userRepository = userRepository;
    this.passwordEncoder = passwordEncoder;
    this.jwtUtil = jwtUtil;
    this.mailSender = mailSender;
    this.mailHost = mailHost == null ? "" : mailHost.trim();
    this.mailFrom = mailFrom == null ? "" : mailFrom.trim();
    this.frontendBaseUrl = frontendBaseUrl == null ? "" : frontendBaseUrl.trim();
    this.googleClientId = googleClientId == null ? "" : googleClientId.trim();
  }

  public void signup(String email, String rawPassword, String name) {
    String normalized = normalizeEmail(email);
    validateEmailOrThrow(normalized);

    Optional<User> existing = userRepository.findByEmailIgnoreCase(normalized);
    if (existing.isPresent()) {
      User u = existing.get();
      if (!u.isEmailVerified()) {
        Instant now = Instant.now();
        String token = generateVerificationToken();
        u.setEmailVerificationTokenHash(sha256Hex(token));
        u.setEmailVerificationExpiresAt(now.plus(24, ChronoUnit.HOURS));
        if (name != null && !name.isBlank()) {
          u.setName(name);
        }
        userRepository.save(u);
        sendVerificationEmail(u.getEmail(), token);
        throw new EmailAlreadyRegisteredException("This email is not verified. A new verification link has been sent.");
      }
      throw new EmailAlreadyRegisteredException("This email is already registered. Please log in.");
    }

    User u = new User();
    u.setEmail(normalized);
    u.setPassword(passwordEncoder.encode(rawPassword));
    if (name != null && !name.isBlank()) {
      u.setName(name);
    }
    u.setEmailVerified(false);
    String token = generateVerificationToken();
    u.setEmailVerificationTokenHash(sha256Hex(token));
    u.setEmailVerificationExpiresAt(Instant.now().plus(24, ChronoUnit.HOURS));
    userRepository.save(u);
    sendVerificationEmail(u.getEmail(), token);
  }

  public boolean emailExists(String email) {
    String normalized = normalizeEmail(email);
    validateEmailOrThrow(normalized);
    return userRepository.existsByEmailIgnoreCase(normalized);
  }

  public AuthDtos.AuthResponse login(String email, String rawPassword) {
    String normalized = normalizeEmail(email);

    User u = userRepository.findByEmailIgnoreCase(normalized)
        .orElseThrow(() -> new IllegalArgumentException("Invalid email or password"));

    if (!passwordEncoder.matches(rawPassword, u.getPassword())) {
      throw new IllegalArgumentException("Invalid email or password");
    }

    if (!u.isEmailVerified()) {
      Instant now = Instant.now();
      Instant exp = u.getEmailVerificationExpiresAt();
      boolean needsNewToken = u.getEmailVerificationTokenHash() == null || u.getEmailVerificationTokenHash().isBlank()
          || exp == null || exp.isBefore(now);

      if (needsNewToken) {
        String token = generateVerificationToken();
        u.setEmailVerificationTokenHash(sha256Hex(token));
        u.setEmailVerificationExpiresAt(now.plus(24, ChronoUnit.HOURS));
        userRepository.save(u);
        sendVerificationEmail(u.getEmail(), token);
      }

      throw new IllegalStateException("Email not verified");
    }

    String token = jwtUtil.generateToken(u.getEmail());
    return new AuthDtos.AuthResponse(token, u.getEmail());
  }

  public AuthDtos.AuthResponse verifyEmail(String verificationToken) {
    String t = String.valueOf(verificationToken == null ? "" : verificationToken).trim();
    if (t.isBlank()) {
      throw new IllegalArgumentException("Invalid verification token");
    }

    String hash = sha256Hex(t);
    User u = userRepository.findByEmailVerificationTokenHash(hash)
        .orElseThrow(() -> new IllegalArgumentException("Invalid verification token"));

    Instant exp = u.getEmailVerificationExpiresAt();
    if (exp == null || exp.isBefore(Instant.now())) {
      throw new IllegalArgumentException("Invalid verification token");
    }

    u.setEmailVerified(true);
    u.setEmailVerificationTokenHash(null);
    u.setEmailVerificationExpiresAt(null);
    userRepository.save(u);

    String token = jwtUtil.generateToken(u.getEmail());
    return new AuthDtos.AuthResponse(token, u.getEmail());
  }

  public AuthDtos.AuthResponse loginWithGoogle(String idToken) {
    String t = String.valueOf(idToken == null ? "" : idToken).trim();
    if (t.isBlank()) {
      throw new IllegalArgumentException("Invalid Google token");
    }
    if (googleClientId.isBlank()) {
      throw new IllegalStateException("Google login not configured");
    }

    Map<String, Object> info;
    try {
      info = RestClient.create()
          .get()
          .uri("https://oauth2.googleapis.com/tokeninfo?id_token={token}", t)
          .retrieve()
          .body(Map.class);
    } catch (RestClientResponseException e) {
      throw new IllegalArgumentException("Invalid Google token", e);
    }

    String aud = String.valueOf(info == null ? "" : info.getOrDefault("aud", ""));
    if (!googleClientId.equals(aud)) {
      throw new IllegalArgumentException("Invalid Google token");
    }

    String email = String.valueOf(info.getOrDefault("email", "")).trim();
    String emailVerified = String.valueOf(info.getOrDefault("email_verified", ""));
    if (email.isBlank() || !("true".equalsIgnoreCase(emailVerified) || "1".equals(emailVerified))) {
      throw new IllegalArgumentException("Invalid Google token");
    }

    String normalized = normalizeEmail(email);
    validateEmailOrThrow(normalized);

    User u = userRepository.findByEmailIgnoreCase(normalized).orElseGet(() -> {
      User nu = new User();
      nu.setEmail(normalized);
      nu.setPassword(passwordEncoder.encode(UUID.randomUUID().toString()));
      nu.setEmailVerified(true);
      return userRepository.save(nu);
    });

    if (!u.isEmailVerified()) {
      u.setEmailVerified(true);
      u.setEmailVerificationTokenHash(null);
      u.setEmailVerificationExpiresAt(null);
      userRepository.save(u);
    }

    String token = jwtUtil.generateToken(u.getEmail());
    return new AuthDtos.AuthResponse(token, u.getEmail());
  }

  private static String normalizeEmail(String email) {
    return (email == null ? "" : email.trim()).toLowerCase(Locale.ROOT);
  }

  private static void validateEmailOrThrow(String email) {
    if (email == null || email.isBlank() || !EMAIL_PATTERN.matcher(email).matches()) {
      throw new InvalidEmailException("Invalid email address. Please try another email.");
    }
  }

  private void sendVerificationEmail(String email, String token) {
    String base = frontendBaseUrl.isBlank() ? "http://localhost:5173" : frontendBaseUrl;
    String link = base + "/verify-email?token=" + URLEncoder.encode(token, StandardCharsets.UTF_8);

    if (mailHost.isBlank()) {
      log.info("Email verification link for {}: {}", email, link);
      return;
    }

    try {
      SimpleMailMessage msg = new SimpleMailMessage();
      if (!mailFrom.isBlank())
        msg.setFrom(mailFrom);
      msg.setTo(email);
      msg.setSubject("Verify your email");
      msg.setText("Click the link to verify your email: " + link);
      mailSender.send(msg);
    } catch (Exception e) {
      throw new IllegalStateException("Failed to send verification email", e);
    }
  }

  private static String generateVerificationToken() {
    return UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "");
  }

  private static String sha256Hex(String input) {
    try {
      MessageDigest md = MessageDigest.getInstance("SHA-256");
      byte[] dig = md.digest(String.valueOf(input).getBytes(StandardCharsets.UTF_8));
      StringBuilder sb = new StringBuilder(dig.length * 2);
      for (byte b : dig) {
        sb.append(String.format("%02x", b));
      }
      return sb.toString();
    } catch (Exception e) {
      throw new IllegalStateException("Hashing failure", e);
    }
  }
}
