package com.pdf.backend.util.http;

public class ConversionFailedException extends RuntimeException {

	private final String publicMessage;
	private final String details;

	public ConversionFailedException(String publicMessage, String details, Throwable cause) {
		super(publicMessage, cause);
		this.publicMessage = publicMessage == null ? "Conversion failed" : publicMessage;
		this.details = details == null ? "" : details;
	}

	public String getPublicMessage() {
		return publicMessage;
	}

	public String getDetails() {
		return details;
	}
}
