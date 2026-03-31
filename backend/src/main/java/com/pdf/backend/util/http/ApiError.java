package com.pdf.backend.util.http;

import java.time.Instant;

public record ApiError(Instant timestamp, int status, String error, String message, String path) {
}
