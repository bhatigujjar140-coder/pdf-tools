package com.pdf.backend.service.pdf;

public class NoTabularDataException extends RuntimeException {
	public NoTabularDataException() {
		super("Unable to detect tabular data in this PDF");
	}
}
