package com.pdf.backend.util.temp;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class TempWorkspace implements AutoCloseable {

  private final Path dir;
  private final List<Path> trackedPaths = new ArrayList<>();
  private boolean closed;

  private TempWorkspace(Path dir) {
    this.dir = dir;
  }

  public static TempWorkspace create(String prefix) throws IOException {
    Path dir = Files.createTempDirectory(prefix);
    return new TempWorkspace(dir);
  }

  public Path getDir() {
    return dir;
  }

  public Path createTempFile(String prefix, String suffix) throws IOException {
    Path p = Files.createTempFile(dir, prefix, suffix);
    trackedPaths.add(p);
    return p;
  }

  public void track(Path path) {
    if (path == null)
      return;
    trackedPaths.add(path);
  }

  @Override
  public void close() {
    if (closed)
      return;
    closed = true;

    List<Path> copy = new ArrayList<>(trackedPaths);
    Collections.reverse(copy);
    for (Path p : copy) {
      deleteIfExistsQuietly(p);
    }
    deleteIfExistsQuietly(dir);
  }

  private static void deleteIfExistsQuietly(Path p) {
    if (p == null)
      return;
    try {
      Files.deleteIfExists(p);
    } catch (IOException ignored) {
    }
  }
}
