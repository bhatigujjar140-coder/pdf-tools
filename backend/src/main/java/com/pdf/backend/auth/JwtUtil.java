package com.pdf.backend.auth;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;

import javax.crypto.SecretKey;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;

@Component
public class JwtUtil {

  private final SecretKey key;
  private final long expirationMillis;

  public JwtUtil(
      @Value("${app.jwt.secret}") String secret,
      @Value("${app.jwt.expiration-millis:86400000}") long expirationMillis) {
    this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
    this.expirationMillis = expirationMillis;
  }

  public String generateToken(String email) {
    Instant now = Instant.now();
    Date issuedAt = Date.from(now);
    Date expiry = Date.from(now.plusMillis(expirationMillis));

    return Jwts.builder()
        .subject(email)
        .issuedAt(issuedAt)
        .expiration(expiry)
        .signWith(key)
        .compact();
  }

  public String getEmail(String token) {
    return parseAllClaims(token).getSubject();
  }

  public boolean isTokenValid(String token) {
    try {
      parseAllClaims(token);
      return true;
    } catch (Exception e) {
      return false;
    }
  }

  private Claims parseAllClaims(String token) {
    return Jwts.parser()
        .verifyWith(key)
        .build()
        .parseSignedClaims(token)
        .getPayload();
  }
}
