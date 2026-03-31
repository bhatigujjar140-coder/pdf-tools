package com.pdf.backend.auth;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

@Entity
@Table(name = "users")
public class User {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, unique = true, length = 320)
  private String email;

  @Column(length = 150)
  private String name;

  @Column(nullable = false, length = 255)
  private String password;

  @Column(nullable = false, columnDefinition = "boolean default false")
  private boolean emailVerified;

  @Column(length = 80)
  private String emailVerificationTokenHash;

  private Instant emailVerificationExpiresAt;

  @Column(nullable = false)
  private Instant createdAt;

  @PrePersist
  void onCreate() {
    if (createdAt == null) {
      createdAt = Instant.now();
    }
  }

  public Long getId() {
    return id;
  }

  public void setId(Long id) {
    this.id = id;
  }

  public String getEmail() {
    return email;
  }

  public void setEmail(String email) {
    this.email = email;
  }

  public String getName() {
    return name;
  }

  public void setName(String name) {
    this.name = name;
  }

  public String getPassword() {
    return password;
  }

  public void setPassword(String password) {
    this.password = password;
  }

  public boolean isEmailVerified() {
    return emailVerified;
  }

  public void setEmailVerified(boolean emailVerified) {
    this.emailVerified = emailVerified;
  }

  public String getEmailVerificationTokenHash() {
    return emailVerificationTokenHash;
  }

  public void setEmailVerificationTokenHash(String emailVerificationTokenHash) {
    this.emailVerificationTokenHash = emailVerificationTokenHash;
  }

  public Instant getEmailVerificationExpiresAt() {
    return emailVerificationExpiresAt;
  }

  public void setEmailVerificationExpiresAt(Instant emailVerificationExpiresAt) {
    this.emailVerificationExpiresAt = emailVerificationExpiresAt;
  }

  public Instant getCreatedAt() {
    return createdAt;
  }

  public void setCreatedAt(Instant createdAt) {
    this.createdAt = createdAt;
  }
}
