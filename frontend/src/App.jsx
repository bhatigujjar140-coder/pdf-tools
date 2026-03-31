import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";

import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

function getStoredToken() {
  try {
    return localStorage.getItem("authToken") || "";
  } catch {
    return "";
  }
}

function setStoredToken(token) {
  try {
    if (!token) localStorage.removeItem("authToken");
    else localStorage.setItem("authToken", token);
  } catch {}
}

function isAuthenticated() {
  return !!getStoredToken();
}

function isValidEmail(email) {
  const s = String(email || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function ensureGoogleIdentityScript() {
  if (window.google && window.google.accounts && window.google.accounts.id) {
    return Promise.resolve(true);
  }

  const existing = document.querySelector(
    'script[src*="accounts.google.com/gsi/client"]',
  );
  if (existing) {
    return new Promise((resolve) => {
      existing.addEventListener("load", () => resolve(true));
      existing.addEventListener("error", () => resolve(false));
      setTimeout(
        () =>
          resolve(
            !!(
              window.google &&
              window.google.accounts &&
              window.google.accounts.id
            ),
          ),
        2500,
      );
    });
  }

  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

function GoogleLoginButton({ disabled, onAuthed, onError }) {
  const mountRef = useRef(null);
  const onAuthedRef = useRef(onAuthed);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onAuthedRef.current = onAuthed;
    onErrorRef.current = onError;
  }, [onAuthed, onError]);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let cancelled = false;

    (async () => {
      const ok = await ensureGoogleIdentityScript();
      if (cancelled || !ok) return;
      const g = window.google;
      if (!g || !g.accounts || !g.accounts.id) return;

      try {
        g.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: async (resp) => {
            if (disabled) return;
            try {
              const idToken =
                resp && resp.credential ? String(resp.credential) : "";
              if (!idToken) throw new Error("Google sign-in failed");

              const res = await fetch("/api/auth/google", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ idToken }),
              });

              const ct = (res.headers.get("content-type") || "").toLowerCase();
              const data = ct.includes("application/json")
                ? await res.json()
                : null;
              if (!res.ok || !data?.token) {
                throw new Error(data?.message || "Google sign-in failed");
              }

              if (onAuthedRef.current) onAuthedRef.current(data.token);
            } catch (e) {
              if (onErrorRef.current) {
                onErrorRef.current(e?.message || "Google sign-in failed");
              }
            }
          },
        });

        if (mountRef.current) {
          mountRef.current.innerHTML = "";
          g.accounts.id.renderButton(mountRef.current, {
            theme: "outline",
            size: "large",
            text: "continue_with",
            shape: "pill",
            width: 360,
          });
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
    };
  }, [disabled]);

  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <div className={`googleBtnWrap ${disabled ? "googleBtnDisabled" : ""}`}>
      <div ref={mountRef} />
    </div>
  );
}

function Footer({ onNavigate }) {
  return (
    <footer className="siteFooter" aria-label="Footer">
      <div className="siteFooterInner">
        <div className="siteFooterBrand">
          <div className="siteFooterLogo">PDF Tools</div>
          <div className="siteFooterNote">
            Simple, secure, and powerful PDF tools for everyone.
          </div>
        </div>

        <div className="siteFooterLinks" aria-label="Footer links">
          <button
            type="button"
            className="siteFooterLink"
            onClick={() => onNavigate("/about")}
          >
            About Us
          </button>
          <button
            type="button"
            className="siteFooterLink"
            onClick={() => onNavigate("/contact")}
          >
            Contact Us
          </button>
          <button
            type="button"
            className="siteFooterLink"
            onClick={() => onNavigate("/security")}
          >
            Security
          </button>
          <button
            type="button"
            className="siteFooterLink"
            onClick={() => onNavigate("/help")}
          >
            Help
          </button>
        </div>

        <div className="siteFooterMeta">
          <div className="siteFooterMetaText">
            © {new Date().getFullYear()} PDF Tools
          </div>
        </div>
      </div>
    </footer>
  );
}

function EyeIcon({ off, blink }) {
  return (
    <svg
      className={blink ? "eyeSvg eyeBlink" : "eyeSvg"}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <g className="eyeOpen">
        <path
          d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8-10-8-10-8z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 15a3 3 0 100-6 3 3 0 000 6z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {off ? (
          <path
            d="M3 3l18 18"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        ) : null}
      </g>
      <path
        className="eyeClosed"
        d="M4 12c2.7 2.5 5.5 3.75 8 3.75s5.3-1.25 8-3.75"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TxtToPdfPage({ onToast }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSingleTxt = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const type = (first.type || "").toLowerCase();
    const ok = type.startsWith("text/plain") || name.endsWith(".txt");
    return ok ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSingleTxt(incoming);
      if (!f) {
        setError("Please select a .txt file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSingleTxt],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404) {
      return "Backend endpoint not found (404). Make sure the Spring Boot backend is running and restarted, then try again.";
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/txt-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (onToast) onToast("Converted", "TXT converted to PDF successfully.");
      reset();
    } catch (err) {
      setIsProcessing(false);
      const msg = err?.message || "Failed to convert TXT to PDF";
      setError(msg);
      if (onToast) onToast("Conversion failed", msg);
    }
  }, [canProcess, file, onToast, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a TXT file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="text/plain,.txt"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one TXT file to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? (
              <span>
                <span className="spinner" />
                Converting...
              </span>
            ) : (
              "Convert to PDF"
            )}
          </button>
          <div className="helperText">
            Output will be a paginated PDF with word wrapping.
          </div>
        </div>
      </section>
    </>
  );
}

function PdfToTxtPage({ onToast }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const [pageCount, setPageCount] = useState(0);

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setPageCount(0);
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    (async () => {
      try {
        const buf = await file.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: buf }).promise;
        if (cancelled) return;
        setPageCount(doc.numPages || 0);
      } catch {
        if (cancelled) return;
        setPageCount(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
    setPageCount(0);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404) {
      return "Backend endpoint not found (404). Make sure the Spring Boot backend is running and restarted, then try again.";
    }
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/pdf-to-txt", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "extracted.txt";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (onToast) onToast("Extracted", "Text extracted successfully.");
      reset();
    } catch (err) {
      setIsProcessing(false);
      const msg = err?.message || "Failed to extract text";
      setError(msg);
      if (onToast) {
        const lower = String(msg).toLowerCase();
        const title =
          lower.includes("no readable text") || lower.includes("scanned")
            ? "No text found"
            : "Extraction failed";
        onToast(title, msg);
      }
    }
  }, [canProcess, file, onToast, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Extract</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">
              {Math.ceil(file.size / 1024)} KB
              {pageCount ? ` • ${pageCount} pages` : ""}
            </div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to extract text.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? (
              <span>
                <span className="spinner" />
                Extracting...
              </span>
            ) : (
              "Extract Text"
            )}
          </button>
          <div className="helperText">
            If the PDF is scanned, use OCR for best results.
          </div>
        </div>
      </section>
    </>
  );
}

function LoginForm({ onSuccess, onSwitchTab }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");

  useEffect(() => {
    if (!isBlinking) return;
    const t = setTimeout(() => setIsBlinking(false), 260);
    return () => clearTimeout(t);
  }, [isBlinking]);

  const submit = useCallback(async () => {
    const e = String(email || "").trim();
    const p = String(password || "");
    setEmailError("");
    setPasswordError("");

    let ok = true;
    if (!isValidEmail(e)) {
      setEmailError("Invalid email address. Please try another email.");
      ok = false;
    }
    if (!p) {
      setPasswordError("Invalid email or password");
      ok = false;
    }
    if (!ok) return;

    setIsLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: e, password: p }),
      });

      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const data = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok) {
        setPasswordError(data?.message || "Invalid email or password");
        return;
      }

      if (!data?.token) {
        setPasswordError("Invalid email or password");
        return;
      }

      onSuccess(data.token);
    } catch {
      setPasswordError("Invalid email or password");
    } finally {
      setIsLoading(false);
    }
  }, [email, onSuccess, password]);

  return (
    <>
      <div className="authTitle">Login</div>
      <div className="authSub">Sign in to access PDF tools</div>

      <GoogleLoginButton
        disabled={isLoading}
        onAuthed={onSuccess}
        onError={(msg) => setPasswordError(msg || "Google sign-in failed")}
      />

      <div className="authDivider">or</div>

      <label className="authField">
        <div className="authLabel">Email</div>
        <input
          className="authInput"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (emailError) setEmailError("");
            if (passwordError) setPasswordError("");
          }}
          type="email"
          autoComplete="email"
          disabled={isLoading}
        />
        {emailError ? <div className="authError">{emailError}</div> : null}
      </label>

      <label className="authField">
        <div className="authLabel">Password</div>
        <div className="authInputWrap">
          <input
            className="authInput authInputInner"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            disabled={isLoading}
          />
          <button
            type="button"
            className="authEyeBtn"
            onClick={() => {
              setShowPassword((v) => !v);
              setIsBlinking(true);
            }}
            disabled={isLoading}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            <svg
              className={isBlinking ? "eyeSvg eyeBlink" : "eyeSvg"}
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <g className="eyeOpen">
                <path
                  d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8-10-8-10-8z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 15a3 3 0 100-6 3 3 0 000 6z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {showPassword ? (
                  <path
                    d="M3 3l18 18"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : null}
              </g>
              <path
                className="eyeClosed"
                d="M4 12c2.7 2.5 5.5 3.75 8 3.75s5.3-1.25 8-3.75"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                fill="none"
              />
            </svg>
          </button>
        </div>
      </label>

      {emailError ? <div className="authError">{emailError}</div> : null}

      <button
        type="button"
        className="authPrimary"
        onClick={submit}
        disabled={isLoading}
      >
        {isLoading ? "Logging in..." : "Login"}
      </button>

      <div className="authLinkRow">
        <span>New here?</span>
        <button
          type="button"
          className="authLink"
          onClick={() => onSwitchTab("signup")}
          disabled={isLoading}
        >
          Create account
        </button>
      </div>
    </>
  );
}

function SignupForm({ onSuccess, onSwitchTab }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isBlinking, setIsBlinking] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const lastCheckedEmailRef = useRef("");
  const lastEmailExistsRef = useRef(false);

  useEffect(() => {
    if (!isBlinking) return;
    const t = setTimeout(() => setIsBlinking(false), 260);
    return () => clearTimeout(t);
  }, [isBlinking]);

  const validateEmailRealtime = useCallback(
    async (raw) => {
      const e = String(raw || "").trim();
      if (!e) return { ok: false, exists: false };
      if (!isValidEmail(e)) {
        setEmailError("Invalid email address. Please try another email.");
        lastEmailExistsRef.current = false;
        return { ok: false, exists: false };
      }

      const normalized = e.toLowerCase();
      if (lastCheckedEmailRef.current === normalized) {
        return { ok: true, exists: lastEmailExistsRef.current };
      }
      lastCheckedEmailRef.current = normalized;

      try {
        const res = await fetch(
          `/api/auth/email-exists?email=${encodeURIComponent(e)}`,
        );
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        const data = ct.includes("application/json") ? await res.json() : null;
        if (!res.ok) {
          const msg = data?.message || "";
          if (msg) setEmailError(msg);
          return { ok: false, exists: false };
        }
        if (data?.exists) {
          setEmailError("This email is already used. Please log in.");
          lastEmailExistsRef.current = true;
          return { ok: true, exists: true };
        }

        if (emailError) setEmailError("");
        lastEmailExistsRef.current = false;
        return { ok: true, exists: false };
      } catch {
        return { ok: true, exists: false };
      }
    },
    [emailError, setEmailError],
  );

  const submit = useCallback(async () => {
    const n = String(name || "").trim();
    const e = String(email || "").trim();
    const p = String(password || "");
    setEmailError("");
    setPasswordError("");
    setInfoMsg("");

    if (!e || !isValidEmail(e)) {
      setEmailError("Please enter a valid email address");
      return;
    }
    if (!p || p.length < 6) {
      setPasswordError("Password must be at least 6 characters");
      return;
    }

    const check = await validateEmailRealtime(e);
    if (!check?.ok) return;
    if (check?.exists) return;

    setIsLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: e, password: p, name: n }),
      });

      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const data = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok) {
        const msg = data?.message || "Registration failed";
        const m = String(msg).toLowerCase();
        if (res.status === 409) {
          setEmailError("This email is already registered. Please log in.");
        } else if (m.includes("email")) {
          setEmailError(msg);
        } else {
          setPasswordError(msg);
        }
        return;
      }

      setInfoMsg(
        "Account created. Please check your email for a verification link before logging in.",
      );
    } catch {
      setPasswordError("Registration failed");
    } finally {
      setIsLoading(false);
    }
  }, [email, onSuccess, password, validateEmailRealtime]);

  return (
    <>
      <div className="authTitle">Create account</div>
      <div className="authSub">Register to access PDF tools</div>

      <GoogleLoginButton
        disabled={isLoading}
        onAuthed={onSuccess}
        onError={(msg) => setEmailError(msg || "Google sign-in failed")}
      />

      <div className="authDivider">or</div>

      <label className="authField">
        <div className="authLabel">Name</div>
        <input
          className="authInput"
          value={name}
          onChange={(e) => setName(e.target.value)}
          type="text"
          placeholder="Your name"
          autoComplete="name"
        />
      </label>

      <label className="authField">
        <div className="authLabel">Email</div>
        <input
          className="authInput"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            lastCheckedEmailRef.current = "";
            lastEmailExistsRef.current = false;
            if (emailError) setEmailError("");
            if (passwordError) setPasswordError("");
          }}
          onBlur={() => {
            validateEmailRealtime(email);
          }}
          type="email"
          autoComplete="email"
          disabled={isLoading}
        />
        {emailError ? <div className="authError">{emailError}</div> : null}
      </label>

      <label className="authField">
        <div className="authLabel">Password</div>
        <div className="authInputWrap">
          <input
            className="authInput authInputInner"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            disabled={isLoading}
          />
          <button
            type="button"
            className="authEyeBtn"
            onClick={() => {
              setShowPassword((v) => !v);
              setIsBlinking(true);
            }}
            disabled={isLoading}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            <svg
              className={isBlinking ? "eyeSvg eyeBlink" : "eyeSvg"}
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <g className="eyeOpen">
                <path
                  d="M2 12s3.5-8 10-8 10 8 10 8-3.5 8-10 8-10-8-10-8z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 15a3 3 0 100-6 3 3 0 000 6z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {showPassword ? (
                  <path
                    d="M3 3l18 18"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : null}
              </g>
              <path
                className="eyeClosed"
                d="M4 12c2.7 2.5 5.5 3.75 8 3.75s5.3-1.25 8-3.75"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        {passwordError ? (
          <div className="authError">{passwordError}</div>
        ) : null}
      </label>

      <button
        type="button"
        className="authPrimary"
        onClick={submit}
        disabled={isLoading}
      >
        {isLoading ? "Creating..." : "Create Account"}
      </button>

      {infoMsg ? <div className="authInfo">{infoMsg}</div> : null}

      <div className="authLinkRow">
        <span>Already have an account?</span>
        <button
          type="button"
          className="authLink"
          onClick={() => onSwitchTab("login")}
          disabled={isLoading}
        >
          Login
        </button>
      </div>
    </>
  );
}

function VerifyEmailPage({ token, onAuthed, onDone }) {
  const [status, setStatus] = useState("Verifying...");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = String(token || "").trim();
      if (!t) {
        if (!cancelled) {
          setError("Missing verification token");
          setStatus("");
        }
        return;
      }

      try {
        const res = await fetch("/api/auth/verify-email", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: t }),
        });
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        const data = ct.includes("application/json") ? await res.json() : null;
        if (!res.ok || !data?.token) {
          throw new Error(data?.message || "Verification failed");
        }

        if (cancelled) return;
        setStatus("Verified. Logging you in...");
        onAuthed(data.token);
        window.history.replaceState({}, "", "/dashboard");
        if (onDone) onDone();
      } catch (e) {
        if (!cancelled) {
          setError(e?.message || "Verification failed");
          setStatus("");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [onAuthed, onDone, token]);

  return (
    <section className="panel">
      <div className="panelHeader">
        <div className="panelTitle">Verify Email</div>
        <div className="panelSub">
          {status ? (
            <span>
              <span className="spinner" /> {status}
            </span>
          ) : error ? (
            error
          ) : null}
        </div>
      </div>
    </section>
  );
}

function AuthModal({ open, tab, onTabChange, onClose, onAuthed }) {
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };

    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div className="authModalOverlay" onClick={onClose} role="presentation">
      <div
        className="authModal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="authModalHeader">
          <div className="authTabs" role="tablist">
            <button
              type="button"
              className={`authTab ${tab === "login" ? "authTabActive" : ""}`}
              onClick={() => onTabChange("login")}
              role="tab"
              aria-selected={tab === "login"}
            >
              Login
            </button>
            <button
              type="button"
              className={`authTab ${tab === "signup" ? "authTabActive" : ""}`}
              onClick={() => onTabChange("signup")}
              role="tab"
              aria-selected={tab === "signup"}
            >
              Sign Up
            </button>
          </div>

          <button
            type="button"
            className="authModalClose"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="authModalCard">
          {tab === "login" ? (
            <LoginForm onSuccess={onAuthed} onSwitchTab={onTabChange} />
          ) : (
            <SignupForm onSuccess={onAuthed} onSwitchTab={onTabChange} />
          )}
        </div>
      </div>
    </div>
  );
}

function Icon({ children }) {
  return (
    <svg
      className="navIcon"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

function Icons() {
  return {
    merge: (
      <Icon>
        <path
          d="M6 6l6 6-6 6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 12h7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M19 10l2 2-2 2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    split: (
      <Icon>
        <path
          d="M6 12h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M12 12l7-6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 12l7 6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M19 4l2 2-2 2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M19 16l2 2-2 2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    compress: (
      <Icon>
        <path
          d="M4 9V6h3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20 9V6h-3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M4 15v3h3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20 15v3h-3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9 12h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    presentation: (
      <Icon>
        <path
          d="M5 6h14a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8 20h8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M12 16v4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M8 10h8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    browser: (
      <Icon>
        <path
          d="M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M2 9h20"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M6 7h.01M9 7h.01"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </Icon>
    ),
    pdfFile: (
      <Icon>
        <path
          d="M14 3H8a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M14 3v6h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8.5 16.5h7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    pdfWord: (
      <Icon>
        <path
          d="M14 3H8a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M14 3v6h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8 14l1 4 1-3 1 3 1-4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    pdfExcel: (
      <Icon>
        <path
          d="M14 3H8a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M14 3v6h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8 14l4 4M12 14l-4 4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    pdfImage: (
      <Icon>
        <path
          d="M14 3H8a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M14 3v6h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8 17l2-2 2 2 2-3 2 3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M9 12h.01"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </Icon>
    ),
    imagePdf: (
      <Icon>
        <path
          d="M4 7a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M7 15l2-2 2 2 2-3 2 3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M20 8v10"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M18 8h2a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2h-2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    rotatePdf: (
      <Icon>
        <path
          d="M7 8a7 7 0 1 1-1 7"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M7 8V4H3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    extractPages: (
      <Icon>
        <path
          d="M7 7h9a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M9 12h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M12 9l3 3-3 3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    removePages: (
      <Icon>
        <path
          d="M7 7h10v12H7z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M9 7V5h6v2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M10 12h4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    watermark: (
      <Icon>
        <path
          d="M12 3a6 6 0 0 1 6 6c0 4-6 12-6 12S6 13 6 9a6 6 0 0 1 6-6Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 9.5a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0Z"
          stroke="currentColor"
          strokeWidth="2"
        />
      </Icon>
    ),
    crop: (
      <Icon>
        <path
          d="M6 3v14a4 4 0 0 0 4 4h14"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M3 6h14a4 4 0 0 1 4 4v14"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    unlock: (
      <Icon>
        <path
          d="M8 11V8a4 4 0 0 1 7.4-2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M7 11h10v10H7z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    lock: (
      <Icon>
        <path
          d="M8 11V8a4 4 0 0 1 8 0v3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M7 11h10v10H7z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    sign: (
      <Icon>
        <path
          d="M4 20h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M8 17l10-10a2 2 0 0 1 3 3L11 20H8z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    ocr: (
      <Icon>
        <path
          d="M7 7h10v10H7z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M4 9V7h2M20 9V7h-2M4 15v2h2M20 15v2h-2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M9 12h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    compare: (
      <Icon>
        <path
          d="M7 4h6v16H7z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M11 6h6v14h-6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M9 9h2M9 13h2M9 17h2"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    repair: (
      <Icon>
        <path
          d="M13 7a5 5 0 1 0 4 8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M14 6l4-2 2 4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M3 21l6-6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    scan: (
      <Icon>
        <path
          d="M7 7V4h10v3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M6 10h12a3 3 0 0 1 3 3v4H3v-4a3 3 0 0 1 3-3Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8 17h8v4H8z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    convert: (
      <Icon>
        <path
          d="M7 7h10v10H7z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M9 12h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    organize: (
      <Icon>
        <path
          d="M7 6h10M7 12h10M7 18h10"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M5 6h.01M5 12h.01M5 18h.01"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </Icon>
    ),
    tools: (
      <Icon>
        <path
          d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"
          stroke="currentColor"
          strokeWidth="2"
        />
      </Icon>
    ),
    user: (
      <Icon>
        <path
          d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Z"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path
          d="M4 20a8 8 0 0 1 16 0"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    shield: (
      <Icon>
        <path
          d="M12 3 20 7v6c0 5-3.6 8.3-8 9-4.4-.7-8-4-8-9V7l8-4Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    edit: (
      <Icon>
        <path
          d="M4 20h4l10-10-4-4L4 16v4Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M13 7l4 4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    arrowDown: (
      <Icon>
        <path
          d="m7 10 5 5 5-5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Icon>
    ),
    menu: (
      <Icon>
        <path
          d="M4 7h16M4 12h16M4 17h16"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    close: (
      <Icon>
        <path
          d="M6 6l12 12M18 6 6 18"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
    textFile: (
      <Icon>
        <path
          d="M14 3H8a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3V9z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M14 3v6h6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M8.5 12h7M8.5 15h7M8.5 18h5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </Icon>
    ),
  };
}

const TOOL_LABELS = {
  dashboard: "All PDF Tools",
  merge: "Merge PDF",
  split: "Split PDF",
  compress: "Compress PDF",
  pricing: "Pricing",
  security: "Security",
  features: "Features",
  about: "About Us",
  contact: "Contact Us",
  help: "Help",
  language: "Language",
  imageToPdf: "JPG to PDF",
  wordToPdf: "Word to PDF",
  pptToPdf: "PowerPoint to PDF",
  excelToPdf: "Excel to PDF",
  htmlToPdf: "HTML to PDF",
  pdfToImage: "PDF to JPG",
  pdfToWord: "PDF to Word",
  pdfToPpt: "PDF to PowerPoint",
  pdfToExcel: "PDF to Excel",
  toPdfa: "PDF to PDF/A",
  txtToPdf: "TXT to PDF",
  pdfToTxt: "PDF to TXT",
  organize: "Organize PDF",
  removePages: "Remove Pages",
  extractPages: "Extract Pages",
  scanToPdf: "Scan to PDF",
  repair: "Repair PDF",
  ocr: "OCR PDF",
  rotate: "Rotate PDF",
  pageNumbers: "Add Page Numbers",
  watermark: "Add Watermark",
  crop: "Crop PDF",
  edit: "Edit PDF",
  unlock: "Unlock PDF",
  protect: "Protect PDF",
  sign: "Sign PDF",
  redact: "Redact PDF",
  compare: "Compare PDF",
};

function InfoPage({ title, subtitle, onBack }) {
  return (
    <section className="panel">
      <div className="panelHeader">
        <div className="panelTitle">{title}</div>
        <button type="button" className="textButton" onClick={onBack}>
          Back
        </button>
      </div>
      <div className="emptyState">{subtitle}</div>
    </section>
  );
}

function AboutPage({ onStart }) {
  const offerCards = useMemo(
    () => [
      {
        title: "PDF Editing",
        desc: "Edit text, pages, and elements in your PDF directly in the browser.",
      },
      {
        title: "Conversion Tools",
        desc: "Convert to/from PDF with iLovePDF / Sejda-style workflows.",
      },
      {
        title: "Compression",
        desc: "Reduce file size while keeping quality.",
      },
      {
        title: "Security & Privacy",
        desc: "Secure processing with privacy-first defaults.",
      },
      {
        title: "Online Editor",
        desc: "No installation required. Work from any device.",
      },
    ],
    [],
  );

  const whyItems = useMemo(
    () => [
      {
        title: "No installation required",
        desc: "Use tools instantly in your browser.",
      },
      {
        title: "Secure processing",
        desc: "Files are handled securely during processing.",
      },
      {
        title: "Fast & reliable",
        desc: "Optimized workflows designed for speed.",
      },
      {
        title: "Easy-to-use interface",
        desc: "Clean, modern UI inspired by top PDF tools.",
      },
    ],
    [],
  );

  return (
    <section className="infoPageWrap">
      <div className="pageHero infoHero">
        <div className="pageHeroTitle">About Us</div>
        <div className="pageHeroSub">
          Simple, secure, and powerful PDF tools for everyone
        </div>
      </div>

      <div className="infoGrid">
        <div className="panel infoPanel">
          <div className="panelHeader">
            <div className="panelTitle">Who we are</div>
          </div>
          <div className="infoText">
            We’re an online PDF tools platform focused on simplicity, speed, and
            privacy. Our goal is to make everyday document tasks effortless —
            inspired by productivity tools like iLovePDF and Sejda, with a
            modern neumorphic experience.
          </div>
        </div>

        <div className="panel infoPanel">
          <div className="panelHeader">
            <div className="panelTitle">What we offer</div>
          </div>
          <div className="infoCards">
            {offerCards.map((c) => (
              <div key={c.title} className="infoCard">
                <div className="infoCardTitle">{c.title}</div>
                <div className="infoCardDesc">{c.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel infoPanel">
          <div className="panelHeader">
            <div className="panelTitle">Why choose us</div>
          </div>
          <div className="infoWhy">
            {whyItems.map((it) => (
              <div key={it.title} className="infoWhyItem">
                <div className="infoWhyIcon" aria-hidden="true">
                  ✓
                </div>
                <div>
                  <div className="infoWhyTitle">{it.title}</div>
                  <div className="infoWhyDesc">{it.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="panel infoPanel">
          <div className="panelHeader">
            <div className="panelTitle">Privacy & security</div>
          </div>
          <div className="infoText">
            Your files are processed securely and automatically deleted after
            use.
          </div>
        </div>

        <div className="panel infoPanel infoCta">
          <div className="infoCtaTitle">Ready to get started?</div>
          <div className="infoCtaSub">
            Open the tools dashboard and start working with your PDFs.
          </div>
          <button type="button" className="primary" onClick={onStart}>
            Start Using Tools
          </button>
        </div>
      </div>
    </section>
  );
}

function ContactPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [nameError, setNameError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [messageError, setMessageError] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [success, setSuccess] = useState("");
  const [serverError, setServerError] = useState("");

  const submit = useCallback(async () => {
    const n = String(name || "").trim();
    const e = String(email || "").trim();
    const m = String(message || "").trim();

    setNameError("");
    setEmailError("");
    setMessageError("");
    setServerError("");
    setSuccess("");

    let ok = true;
    if (!n) {
      setNameError("Name is required");
      ok = false;
    }
    if (!isValidEmail(e)) {
      setEmailError("Please enter a valid email");
      ok = false;
    }
    if (!m) {
      setMessageError("Message is required");
      ok = false;
    }
    if (!ok) return;

    setIsSending(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: n, email: e, message: m }),
      });
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const data = ct.includes("application/json") ? await res.json() : null;
      if (!res.ok) {
        const msg = data?.message || "Failed to send message";
        setServerError(msg);
        return;
      }
      setSuccess("Thank you! We’ll get back to you soon.");
      setName("");
      setEmail("");
      setMessage("");
    } catch {
      setServerError("Failed to send message");
    } finally {
      setIsSending(false);
    }
  }, [email, message, name]);

  return (
    <section className="infoPageWrap">
      <div className="pageHero infoHero">
        <div className="pageHeroTitle">Contact Us</div>
        <div className="pageHeroSub">We’re here to help</div>
      </div>

      <div className="infoGrid">
        <div className="panel infoPanel">
          <div className="panelHeader">
            <div className="panelTitle">Send a message</div>
          </div>

          <div className="contactForm" role="form" aria-label="Contact form">
            <label className="field">
              <div className="fieldLabel">Name</div>
              <input
                className="textInput"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError("");
                  if (serverError) setServerError("");
                  if (success) setSuccess("");
                }}
                type="text"
                autoComplete="name"
                disabled={isSending}
              />
              {nameError ? <div className="formError">{nameError}</div> : null}
            </label>

            <label className="field">
              <div className="fieldLabel">Email</div>
              <input
                className="textInput"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailError) setEmailError("");
                  if (serverError) setServerError("");
                  if (success) setSuccess("");
                }}
                type="email"
                autoComplete="email"
                disabled={isSending}
              />
              {emailError ? (
                <div className="formError">{emailError}</div>
              ) : null}
            </label>

            <label className="field">
              <div className="fieldLabel">Message</div>
              <textarea
                className="textInput textArea"
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (messageError) setMessageError("");
                  if (serverError) setServerError("");
                  if (success) setSuccess("");
                }}
                rows={5}
                disabled={isSending}
              />
              {messageError ? (
                <div className="formError">{messageError}</div>
              ) : null}
            </label>

            {serverError ? (
              <div className="formError">{serverError}</div>
            ) : null}
            {success ? <div className="formSuccess">{success}</div> : null}

            <button
              type="button"
              className="primary"
              onClick={submit}
              disabled={isSending}
            >
              {isSending ? "Sending..." : "Send Message"}
            </button>
          </div>
        </div>

        <div className="panel infoPanel">
          <div className="panelHeader">
            <div className="panelTitle">Contact info</div>
          </div>
          <div className="infoText">
            <div className="contactInfoRow">
              <div className="contactInfoLabel">Email</div>
              <div className="contactInfoValue">support@yourdomain.com</div>
            </div>
            <div className="contactInfoHint">
              We usually respond within 24–48 hours.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Toast({ title, message, onClose }) {
  if (!title && !message) return null;
  return (
    <div className="toastWrap" role="status" aria-live="polite">
      <div className="toast">
        <div className="toastTop">
          <div className="toastTitle">{title}</div>
          <button
            type="button"
            className="toastClose"
            onClick={onClose}
            aria-label="Close message"
          >
            ×
          </button>
        </div>
        <div className="toastMsg">{message}</div>
      </div>
    </div>
  );
}

function ToolsDashboard({ onSelectTool }) {
  const icons = useMemo(() => Icons(), []);

  const iconByTool = useMemo(
    () => ({
      merge: icons.merge,
      split: icons.split,
      compress: icons.compress,
      pdfToWord: icons.pdfWord,
      pdfToExcel: icons.pdfExcel,
      pdfToImage: icons.pdfImage,
      imageToPdf: icons.imagePdf,
      txtToPdf: icons.textFile,
      pdfToTxt: icons.textFile,
      rotate: icons.rotatePdf,
      extractPages: icons.extractPages,
      removePages: icons.removePages,
      watermark: icons.watermark,
      crop: icons.crop,
      unlock: icons.unlock,
      protect: icons.lock,
      sign: icons.sign,
      edit: icons.edit,
      ocr: icons.ocr,
      compare: icons.compare,
      repair: icons.repair,
      scanToPdf: icons.scan,
      organize: icons.organize,
      redact: icons.shield,
      htmlToPdf: icons.browser,
      toPdfa: icons.pdfFile,
      wordToPdf: icons.pdfWord,
      excelToPdf: icons.pdfExcel,
      pptToPdf: icons.presentation,
      pdfToPpt: icons.presentation,
    }),
    [icons],
  );

  const badgeByTool = useMemo(
    () => ({
      merge: "badgeRose",
      split: "badgeRose",
      removePages: "badgeRose",
      extractPages: "badgeRose",
      organize: "badgeRose",
      scanToPdf: "badgeRose",

      compress: "badgeGreen",
      repair: "badgeGreen",
      ocr: "badgeGreen",

      imageToPdf: "badgeGold",
      wordToPdf: "badgeRoyal",
      pptToPdf: "badgeRed",
      excelToPdf: "badgeGreen",
      htmlToPdf: "badgeGold",

      pdfToImage: "badgeGold",
      pdfToWord: "badgeRoyal",
      pdfToPpt: "badgeRed",
      pdfToExcel: "badgeGreen",
      toPdfa: "badgeDarkBlue",

      txtToPdf: "badgeGold",
      pdfToTxt: "badgeGold",

      rotate: "badgePurple",
      pageNumbers: "badgePurple",
      watermark: "badgePurple",
      crop: "badgePurple",
      edit: "badgePurple",

      unlock: "badgeOxford",
      protect: "badgeOxford",
      sign: "badgeOxford",
      redact: "badgeOxford",
      compare: "badgeOxford",
    }),
    [],
  );

  const renderToolIcon = useCallback(
    (toolId) => {
      const badge = badgeByTool[toolId] || "badgeNeutral";
      const icon = iconByTool[toolId] || icons.tools;
      return <span className={`iconBadge ${badge}`}>{icon}</span>;
    },
    [badgeByTool, iconByTool, icons.tools],
  );

  const TOOL_DESCRIPTIONS = useMemo(
    () => ({
      merge: "Combine multiple PDFs into one file.",
      split: "Split a PDF into separate files.",
      compress: "Reduce PDF size while keeping quality.",
      organize: "Reorder, rotate, and manage pages.",
      removePages: "Delete unwanted pages from a PDF.",
      extractPages: "Extract selected pages into a new PDF.",
      scanToPdf: "Create a PDF from scanned images.",
      imageToPdf: "Convert images into a single PDF.",
      wordToPdf: "Convert Word documents into PDF.",
      pptToPdf: "Convert PowerPoint presentations into PDF.",
      excelToPdf: "Convert Excel sheets into PDF.",
      htmlToPdf: "Convert a web page or HTML file to PDF.",
      pdfToImage: "Convert PDF pages into images.",
      pdfToWord: "Convert PDF into editable Word.",
      pdfToPpt: "Convert PDF into PowerPoint slides.",
      pdfToExcel: "Convert PDF tables into Excel.",
      toPdfa: "Convert to archival PDF/A format.",
      txtToPdf: "Convert text files into a paginated PDF.",
      pdfToTxt: "Extract readable text from a PDF.",
      rotate: "Rotate pages in your PDF.",
      pageNumbers: "Add page numbers to your PDF.",
      watermark: "Add a watermark to protect content.",
      crop: "Crop PDF pages to remove margins.",
      edit: "Add text and elements to your PDF.",
      ocr: "Make scanned PDFs searchable.",
      repair: "Fix damaged or corrupted PDFs.",
      unlock: "Remove password protection from PDF.",
      protect: "Encrypt PDF with a password.",
      sign: "Sign PDF documents digitally.",
      redact: "Hide sensitive information securely.",
      compare: "Compare two PDFs and spot differences.",
    }),
    [],
  );

  const toolCards = useMemo(
    () => [
      "merge",
      "split",
      "compress",
      "organize",
      "removePages",
      "extractPages",
      "scanToPdf",
      "imageToPdf",
      "wordToPdf",
      "pptToPdf",
      "excelToPdf",
      "htmlToPdf",
      "txtToPdf",
      "pdfToImage",
      "pdfToWord",
      "pdfToPpt",
      "pdfToExcel",
      "toPdfa",
      "pdfToTxt",
      "rotate",
      "pageNumbers",
      "watermark",
      "crop",
      "edit",
      "ocr",
      "repair",
      "unlock",
      "protect",
      "sign",
      "redact",
      "compare",
    ],
    [],
  );

  return (
    <section className="toolDashboard">
      <div className="toolGrid">
        {toolCards.map((toolId) => (
          <div
            key={toolId}
            className="toolCard"
            onClick={() => onSelectTool(toolId)}
          >
            <div className="toolCardIcon">{renderToolIcon(toolId)}</div>
            <div className="toolCardTitle">{TOOL_LABELS[toolId]}</div>
            <div className="toolCardDesc">
              {TOOL_DESCRIPTIONS[toolId] || ""}
            </div>
            <button
              type="button"
              className="toolCardBtn"
              onClick={(e) => {
                e.stopPropagation();
                onSelectTool(toolId);
              }}
            >
              Open
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function NavBar({
  activeTool,
  setActiveTool,
  isAuthed,
  onLogout,
  onLoginClick,
  onRegisterClick,
  onNavigate,
  onShowToast,
}) {
  const icons = useMemo(() => Icons(), []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [megaOpen, setMegaOpen] = useState(false);
  const [productsOpen, setProductsOpen] = useState(false);
  const [productsClosing, setProductsClosing] = useState(false);
  const convertWrapRef = useRef(null);
  const navRef = useRef(null);
  const productsCloseTimerRef = useRef(null);
  const [mobileAccordion, setMobileAccordion] = useState({
    convert: false,
    all: false,
  });

  const [productsAccordion, setProductsAccordion] = useState({
    other: true,
    solutions: false,
    apps: false,
    links: false,
  });

  const go = useCallback(
    (tool) => {
      setActiveTool(tool);
      setMobileOpen(false);
      setConvertOpen(false);
      setMegaOpen(false);
      setProductsOpen(false);
    },
    [setActiveTool],
  );

  useEffect(() => {
    return () => {
      if (productsCloseTimerRef.current) {
        clearTimeout(productsCloseTimerRef.current);
      }
    };
  }, []);

  const closeProductsMenu = useCallback(() => {
    if (!productsOpen) return;
    setProductsClosing(true);
    if (productsCloseTimerRef.current) {
      clearTimeout(productsCloseTimerRef.current);
    }
    productsCloseTimerRef.current = setTimeout(() => {
      setProductsOpen(false);
      setProductsClosing(false);
    }, 180);
  }, [productsOpen]);

  const closeAllMenus = useCallback(() => {
    setConvertOpen(false);
    setMegaOpen(false);
    closeProductsMenu();
  }, [closeProductsMenu]);

  const openConvertMenu = useCallback(() => {
    setMegaOpen(false);
    closeProductsMenu();
    setConvertOpen(true);
  }, [closeProductsMenu]);

  const openMegaMenu = useCallback(() => {
    setConvertOpen(false);
    closeProductsMenu();
    setMegaOpen(true);
  }, [closeProductsMenu]);

  const toggleConvertMenu = useCallback(() => {
    setMegaOpen(false);
    closeProductsMenu();
    setConvertOpen((v) => !v);
  }, [closeProductsMenu]);

  const toggleMegaMenu = useCallback(() => {
    setConvertOpen(false);
    closeProductsMenu();
    setMegaOpen((v) => !v);
  }, [closeProductsMenu]);

  const toggleProductsMenu = useCallback(() => {
    setConvertOpen(false);
    setMegaOpen(false);
    if (productsOpen) {
      closeProductsMenu();
      return;
    }
    setProductsClosing(false);
    setProductsOpen(true);
  }, [closeProductsMenu, productsOpen]);

  const convertToItems = useMemo(
    () => [
      { id: "imageToPdf", label: "JPG to PDF" },
      { id: "wordToPdf", label: "Word to PDF" },
      { id: "pptToPdf", label: "PowerPoint to PDF" },
      { id: "excelToPdf", label: "Excel to PDF" },
      { id: "htmlToPdf", label: "HTML to PDF" },
      { id: "txtToPdf", label: "TXT to PDF" },
    ],
    [],
  );

  const convertFromItems = useMemo(
    () => [
      { id: "pdfToImage", label: "PDF to JPG" },
      { id: "pdfToWord", label: "PDF to Word" },
      { id: "pdfToPpt", label: "PDF to PowerPoint" },
      { id: "pdfToExcel", label: "PDF to Excel" },
      { id: "toPdfa", label: "PDF to PDF/A" },
      { id: "pdfToTxt", label: "PDF to TXT" },
    ],
    [],
  );

  useEffect(() => {
    if (!convertOpen && !megaOpen && !productsOpen) return;
    const onDown = (e) => {
      const el = navRef.current;
      if (!el) return;
      if (el.contains(e.target)) return;
      closeAllMenus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [closeAllMenus, convertOpen, megaOpen, productsOpen]);

  const productsColumns = useMemo(
    () => ({
      other: {
        title: "OTHER PRODUCTS",
        items: [
          {
            id: "pdf_editor",
            title: "PDF Editor",
            desc: "Edit PDFs online easily",
            icon: icons.edit,
          },
          {
            id: "image_tools",
            title: "Image Tools",
            desc: "Convert and edit images",
            icon: icons.imagePdf,
          },
          {
            id: "api_tools",
            title: "API / Developer Tools",
            desc: "Automate document workflows",
            icon: icons.browser,
          },
        ],
      },
      solutions: {
        title: "SOLUTIONS",
        items: [
          {
            id: "personal_use",
            title: "Personal Use",
            desc: "Simple tools for individuals",
            icon: icons.user,
          },
          {
            id: "business",
            title: "Business",
            desc: "PDF workflows for teams",
            icon: icons.organize,
          },
        ],
      },
      apps: {
        title: "APPLICATIONS",
        items: [
          {
            id: "desktop_app",
            title: "Desktop App",
            desc: "Windows & Mac support",
            icon: icons.pdfFile,
          },
          {
            id: "mobile_app",
            title: "Mobile App",
            desc: "Android & iOS support",
            icon: icons.presentation,
          },
        ],
      },
      links: {
        title: "LINKS",
        items: [
          { id: "pricing", title: "Pricing" },
          { id: "security", title: "Security" },
          { id: "features", title: "Features" },
          { id: "about", title: "About Us" },
          { id: "contact", title: "Contact Us" },
          { id: "help", title: "Help" },
          { id: "language", title: "Language" },
        ],
      },
    }),
    [icons],
  );

  const handleProductsItem = useCallback(
    (item) => {
      const id = item?.id;
      if (id === "pdf_editor") {
        onNavigate("/editor");
        closeAllMenus();
        return;
      }

      if (id === "mobile_app") {
        onShowToast(
          "📱 Mobile App – Coming Soon",
          "Android & iOS apps are under development",
        );
        closeAllMenus();
        return;
      }

      const title = item?.title || "Coming Soon";
      onShowToast("Coming Soon", `${title} is under development`);
      closeAllMenus();
    },
    [closeAllMenus, onNavigate, onShowToast],
  );

  const handleLink = useCallback(
    (it) => {
      const id = it?.id;
      if (id === "pricing") {
        onNavigate("/pricing");
        closeAllMenus();
        return;
      }
      if (id === "security") {
        onNavigate("/security");
        closeAllMenus();
        return;
      }
      if (id === "features") {
        onNavigate("/features");
        closeAllMenus();
        return;
      }
      if (id === "about") {
        onNavigate("/about");
        closeAllMenus();
        return;
      }
      if (id === "contact") {
        onNavigate("/contact");
        closeAllMenus();
        return;
      }
      if (id === "help") {
        onNavigate("/help");
        closeAllMenus();
        return;
      }
      if (id === "language") {
        onShowToast("Coming Soon", "Language selection is under development");
        closeAllMenus();
        return;
      }
      onShowToast("Coming Soon", "This page is under development");
      closeAllMenus();
    },
    [closeAllMenus, onNavigate, onShowToast],
  );

  const iconByTool = useMemo(
    () => ({
      merge: icons.merge,
      split: icons.split,
      compress: icons.compress,
      pdfToWord: icons.pdfWord,
      pdfToExcel: icons.pdfExcel,
      pdfToImage: icons.pdfImage,
      imageToPdf: icons.imagePdf,
      txtToPdf: icons.textFile,
      pdfToTxt: icons.textFile,
      rotate: icons.rotatePdf,
      extractPages: icons.extractPages,
      removePages: icons.removePages,
      watermark: icons.watermark,
      crop: icons.crop,
      unlock: icons.unlock,
      protect: icons.lock,
      sign: icons.sign,
      edit: icons.edit,
      ocr: icons.ocr,
      compare: icons.compare,
      repair: icons.repair,
      scanToPdf: icons.scan,
      organize: icons.organize,
      redact: icons.shield,
      htmlToPdf: icons.browser,
      toPdfa: icons.pdfFile,
      wordToPdf: icons.pdfWord,
      excelToPdf: icons.pdfExcel,
      pptToPdf: icons.presentation,
      pdfToPpt: icons.presentation,
    }),
    [icons],
  );

  const badgeByTool = useMemo(
    () => ({
      merge: "badgeRose",
      split: "badgeRose",
      removePages: "badgeRose",
      extractPages: "badgeRose",
      organize: "badgeRose",
      scanToPdf: "badgeRose",

      compress: "badgeGreen",
      repair: "badgeGreen",
      ocr: "badgeGreen",

      imageToPdf: "badgeGold",
      wordToPdf: "badgeRoyal",
      pptToPdf: "badgeRed",
      excelToPdf: "badgeGreen",
      htmlToPdf: "badgeGold",

      pdfToImage: "badgeGold",
      pdfToWord: "badgeRoyal",
      pdfToPpt: "badgeRed",
      pdfToExcel: "badgeGreen",
      toPdfa: "badgeDarkBlue",

      rotate: "badgePurple",
      pageNumbers: "badgePurple",
      watermark: "badgePurple",
      crop: "badgePurple",
      edit: "badgePurple",

      unlock: "badgeOxford",
      protect: "badgeOxford",
      sign: "badgeOxford",
      redact: "badgeOxford",
      compare: "badgeOxford",
    }),
    [],
  );

  const renderToolIcon = useCallback(
    (toolId, fallback) => {
      const badge = badgeByTool[toolId] || "badgeNeutral";
      const icon = iconByTool[toolId] || fallback;
      return <span className={`iconBadge ${badge}`}>{icon}</span>;
    },
    [badgeByTool, iconByTool],
  );

  const megaCategories = useMemo(
    () => [
      {
        title: "ORGANIZE PDF",
        items: [
          { id: "merge", label: "Merge PDF" },
          { id: "split", label: "Split PDF" },
          { id: "removePages", label: "Remove pages" },
          { id: "extractPages", label: "Extract pages" },
          { id: "organize", label: "Organize PDF" },
          { id: "scanToPdf", label: "Scan to PDF" },
        ],
      },
      {
        title: "OPTIMIZE PDF",
        items: [
          { id: "compress", label: "Compress PDF" },
          { id: "repair", label: "Repair PDF" },
          { id: "ocr", label: "OCR PDF" },
        ],
      },
      {
        title: "CONVERT TO PDF",
        items: [
          { id: "imageToPdf", label: "JPG to PDF" },
          { id: "wordToPdf", label: "Word to PDF" },
          { id: "pptToPdf", label: "PowerPoint to PDF" },
          { id: "excelToPdf", label: "Excel to PDF" },
          { id: "htmlToPdf", label: "HTML to PDF" },
          { id: "txtToPdf", label: "TXT to PDF" },
        ],
      },
      {
        title: "CONVERT FROM PDF",
        items: [
          { id: "pdfToImage", label: "PDF to JPG" },
          { id: "pdfToWord", label: "PDF to Word" },
          { id: "pdfToPpt", label: "PDF to PowerPoint" },
          { id: "pdfToExcel", label: "PDF to Excel" },
          { id: "toPdfa", label: "PDF to PDF/A" },
          { id: "pdfToTxt", label: "PDF to TXT" },
        ],
      },
      {
        title: "EDIT PDF",
        items: [
          { id: "rotate", label: "Rotate PDF" },
          { id: "pageNumbers", label: "Add page numbers" },
          { id: "watermark", label: "Add watermark" },
          { id: "crop", label: "Crop PDF" },
          { id: "edit", label: "Edit PDF" },
        ],
      },
      {
        title: "PDF SECURITY",
        items: [
          { id: "unlock", label: "Unlock PDF" },
          { id: "protect", label: "Protect PDF" },
          { id: "sign", label: "Sign PDF" },
          { id: "redact", label: "Redact PDF" },
          { id: "compare", label: "Compare PDF" },
        ],
      },
    ],
    [],
  );

  return (
    <header
      className="navBar"
      ref={navRef}
      onMouseLeave={() => {
        closeAllMenus();
      }}
    >
      <div className="navInner">
        <button
          type="button"
          className="navLogo"
          onClick={() => go("dashboard")}
        >
          <span className="navLogoMark">PDF</span>
          <span className="navLogoText">Tools</span>
        </button>

        <nav className="navCenter" aria-label="Primary">
          <button
            type="button"
            className={`navLink ${activeTool === "merge" ? "navLinkActive" : ""}`}
            onClick={() => go("merge")}
          >
            {renderToolIcon("merge", icons.merge)}
            <span>MERGE PDF</span>
          </button>
          <button
            type="button"
            className={`navLink ${activeTool === "split" ? "navLinkActive" : ""}`}
            onClick={() => go("split")}
          >
            {renderToolIcon("split", icons.split)}
            <span>SPLIT PDF</span>
          </button>
          <button
            type="button"
            className={`navLink ${activeTool === "compress" ? "navLinkActive" : ""}`}
            onClick={() => go("compress")}
          >
            {renderToolIcon("compress", icons.compress)}
            <span>COMPRESS PDF</span>
          </button>

          <div
            className="navDropdownWrap"
            onMouseEnter={openConvertMenu}
            ref={convertWrapRef}
          >
            <button
              type="button"
              className={`navLink ${convertOpen ? "navLinkActive" : ""}`}
              onClick={toggleConvertMenu}
            >
              {icons.convert}
              <span>CONVERT PDF</span>
              <span className="navChevron">{icons.arrowDown}</span>
            </button>
            {convertOpen ? (
              <div className="navDropdown convertMenu" role="menu">
                <div className="convertTitle">CONVERT PDF</div>
                <div className="convertGrid">
                  <div className="convertCol">
                    <div className="convertColTitle">CONVERT TO PDF</div>
                    <div className="convertColItems">
                      {convertToItems.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          className="navDropdownItem"
                          role="menuitem"
                          onClick={() => go(it.id)}
                        >
                          <span className="navDropdownIcon">
                            {renderToolIcon(it.id, icons.convert)}
                          </span>
                          <span>{it.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="convertCol">
                    <div className="convertColTitle">CONVERT FROM PDF</div>
                    <div className="convertColItems">
                      {convertFromItems.map((it) => (
                        <button
                          key={it.id}
                          type="button"
                          className="navDropdownItem"
                          role="menuitem"
                          onClick={() => go(it.id)}
                        >
                          <span className="navDropdownIcon">
                            {renderToolIcon(it.id, icons.convert)}
                          </span>
                          <span>{it.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <div className="navDropdownWrap" onMouseEnter={openMegaMenu}>
            <button
              type="button"
              className={`navLink ${megaOpen ? "navLinkActive" : ""}`}
              onClick={toggleMegaMenu}
            >
              {icons.tools}
              <span>ALL PDF TOOLS</span>
              <span className="navChevron">{icons.arrowDown}</span>
            </button>
            {megaOpen ? (
              <div className="megaMenu" role="menu">
                <div className="megaGrid">
                  {megaCategories.map((cat) => (
                    <div key={cat.title} className="megaCol">
                      <div className="megaTitle">{cat.title}</div>
                      <div className="megaItems">
                        {cat.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className="megaItem"
                            role="menuitem"
                            onClick={() => go(it.id)}
                          >
                            <span className="megaIcon">
                              {renderToolIcon(it.id, icons.tools)}
                            </span>
                            <span>{it.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </nav>

        <div className="navRight">
          {isAuthed ? (
            <button type="button" className="navGhost" onClick={onLogout}>
              {icons.lock}
              <span>Logout</span>
            </button>
          ) : (
            <>
              <button type="button" className="navGhost" onClick={onLoginClick}>
                {icons.user}
                <span>Login</span>
              </button>
              <button
                type="button"
                className="navPrimary"
                onClick={onRegisterClick}
              >
                <span>Sign Up</span>
              </button>
            </>
          )}
          <div className="navDotsWrap">
            <button
              type="button"
              className={`navDots ${productsOpen ? "navDotsActive" : ""}`}
              onClick={toggleProductsMenu}
              aria-label="Open menu"
            >
              {icons.tools}
            </button>

            {productsOpen ? (
              <>
                <div
                  className={`productMenuBackdrop ${productsClosing ? "productMenuBackdropClosing" : ""}`}
                  onClick={closeAllMenus}
                  role="presentation"
                />
                <div
                  className={`productMenu ${productsClosing ? "productMenuClosing" : ""}`}
                  role="menu"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="productMenuHeader">
                    <div className="productMenuHeaderTitle">Menu</div>
                    <button
                      type="button"
                      className="productMenuClose"
                      onClick={closeAllMenus}
                      aria-label="Close"
                    >
                      {icons.close}
                    </button>
                  </div>

                  <div className="productMenuGrid">
                    <div className="productMenuCol">
                      <div className="productMenuTitle">
                        {productsColumns.other.title}
                      </div>
                      <div className="productMenuCards">
                        {productsColumns.other.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className={`productCard ${it.id === "pdf_editor" ? "" : "productCardSoon"}`}
                            onClick={() => handleProductsItem(it)}
                            aria-label={it.title}
                          >
                            <span className="productCardIcon">{it.icon}</span>
                            <span className="productCardText">
                              <span className="productCardTitle">
                                {it.title}
                                {it.id !== "pdf_editor" ? (
                                  <span className="productSoonTag">
                                    Coming Soon
                                  </span>
                                ) : null}
                              </span>
                              <span className="productCardDesc">{it.desc}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="productMenuCol">
                      <div className="productMenuTitle">
                        {productsColumns.solutions.title}
                      </div>
                      <div className="productMenuCards">
                        {productsColumns.solutions.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className="productCard productCardSoon"
                            onClick={() => handleProductsItem(it)}
                            aria-label={it.title}
                          >
                            <span className="productCardIcon">{it.icon}</span>
                            <span className="productCardText">
                              <span className="productCardTitle">
                                {it.title}
                              </span>
                              <span className="productCardDesc">{it.desc}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="productMenuCol">
                      <div className="productMenuTitle">
                        {productsColumns.apps.title}
                      </div>
                      <div className="productMenuCards">
                        {productsColumns.apps.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className="productCard productCardSoon"
                            onClick={() => handleProductsItem(it)}
                            aria-label={it.title}
                          >
                            <span className="productCardIcon">{it.icon}</span>
                            <span className="productCardText">
                              <span className="productCardTitle">
                                {it.title}
                              </span>
                              <span className="productCardDesc">{it.desc}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="productMenuCol">
                      <div className="productMenuTitle">
                        {productsColumns.links.title}
                      </div>
                      <div className="productLinks">
                        {productsColumns.links.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className="productLinkItem"
                            onClick={() => handleLink(it)}
                            aria-label={it.title}
                          >
                            {it.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="productMenuMobile">
                    <button
                      type="button"
                      className="productAccordion"
                      aria-label={productsColumns.other.title}
                      aria-expanded={productsAccordion.other}
                      onClick={() =>
                        setProductsAccordion((s) => ({
                          ...s,
                          other: !s.other,
                        }))
                      }
                    >
                      <span>{productsColumns.other.title}</span>
                      <span className="productAccordionChevron">
                        {icons.arrowDown}
                      </span>
                    </button>
                    {productsAccordion.other ? (
                      <div className="productAccordionBody">
                        {productsColumns.other.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className={`productCard ${it.id === "pdf_editor" ? "" : "productCardSoon"}`}
                            onClick={() => handleProductsItem(it)}
                            aria-label={it.title}
                          >
                            <span className="productCardIcon">{it.icon}</span>
                            <span className="productCardText">
                              <span className="productCardTitle">
                                {it.title}
                              </span>
                              <span className="productCardDesc">{it.desc}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <button
                      type="button"
                      className="productAccordion"
                      aria-label={productsColumns.solutions.title}
                      aria-expanded={productsAccordion.solutions}
                      onClick={() =>
                        setProductsAccordion((s) => ({
                          ...s,
                          solutions: !s.solutions,
                        }))
                      }
                    >
                      <span>{productsColumns.solutions.title}</span>
                      <span className="productAccordionChevron">
                        {icons.arrowDown}
                      </span>
                    </button>
                    {productsAccordion.solutions ? (
                      <div className="productAccordionBody">
                        {productsColumns.solutions.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className="productCard productCardSoon"
                            onClick={() => handleProductsItem(it)}
                            aria-label={it.title}
                          >
                            <span className="productCardIcon">{it.icon}</span>
                            <span className="productCardText">
                              <span className="productCardTitle">
                                {it.title}
                              </span>
                              <span className="productCardDesc">{it.desc}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <button
                      type="button"
                      className="productAccordion"
                      aria-label={productsColumns.apps.title}
                      aria-expanded={productsAccordion.apps}
                      onClick={() =>
                        setProductsAccordion((s) => ({
                          ...s,
                          apps: !s.apps,
                        }))
                      }
                    >
                      <span>{productsColumns.apps.title}</span>
                      <span className="productAccordionChevron">
                        {icons.arrowDown}
                      </span>
                    </button>
                    {productsAccordion.apps ? (
                      <div className="productAccordionBody">
                        {productsColumns.apps.items.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            className="productCard productCardSoon"
                            onClick={() => handleProductsItem(it)}
                            aria-label={it.title}
                          >
                            <span className="productCardIcon">{it.icon}</span>
                            <span className="productCardText">
                              <span className="productCardTitle">
                                {it.title}
                              </span>
                              <span className="productCardDesc">{it.desc}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <button
                      type="button"
                      className="productAccordion"
                      aria-label={productsColumns.links.title}
                      aria-expanded={productsAccordion.links}
                      onClick={() =>
                        setProductsAccordion((s) => ({
                          ...s,
                          links: !s.links,
                        }))
                      }
                    >
                      <span>{productsColumns.links.title}</span>
                      <span className="productAccordionChevron">
                        {icons.arrowDown}
                      </span>
                    </button>
                    {productsAccordion.links ? (
                      <div className="productAccordionBody">
                        <div className="productLinks">
                          {productsColumns.links.items.map((it) => (
                            <button
                              key={it.id}
                              type="button"
                              className="productLinkItem"
                              onClick={() => handleLink(it)}
                              aria-label={it.title}
                            >
                              {it.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}

function isPdfFile(file) {
  if (!file) return false;
  const name = (file.name || "").toLowerCase();
  return file.type === "application/pdf" || name.endsWith(".pdf");
}

function OrganizePageThumb({
  item,
  index,
  isSelected,
  isProcessing,
  getPdfDoc,
  onToggleSelect,
  onDragStart,
  onDragEnd,
  onDrop,
  onRotateSingle,
  onDeleteSingle,
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const doc = getPdfDoc(item.doc);
      if (!doc) return;
      const page = await doc.getPage(item.page + 1);
      if (cancelled) return;

      const base = page.getViewport({ scale: 1, rotation: 0 });
      const desiredWidth = 120;
      const scale = desiredWidth / base.width;

      const viewport = page.getViewport({
        scale,
        rotation: item.rotate || 0,
      });

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [getPdfDoc, item.doc, item.page, item.rotate]);

  return (
    <div
      className={`thumbTile ${isSelected ? "thumbTileSelected" : ""}`}
      role="button"
      tabIndex={0}
      draggable
      onClick={onToggleSelect}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={onDrop}
    >
      <canvas ref={canvasRef} className="thumbCanvas" />
      <div className="thumbMeta">
        <div className="thumbLabel">
          {item.doc === 0
            ? `Main • p${item.page + 1}`
            : `Insert ${item.doc} • p${item.page + 1}`}
        </div>
        <div className="thumbActions">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRotateSingle();
            }}
            disabled={isProcessing}
          >
            Rotate
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteSingle();
            }}
            disabled={isProcessing}
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function MergePdfPage() {
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => files.length >= 2 && !isProcessing,
    [files.length, isProcessing],
  );

  const normalizePdfFiles = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    return list.filter((f) => {
      if (!f) return false;
      const name = (f.name || "").toLowerCase();
      return f.type === "application/pdf" || name.endsWith(".pdf");
    });
  }, []);

  const addFiles = useCallback(
    (incoming) => {
      const next = normalizePdfFiles(incoming);
      if (next.length === 0) {
        setError("Please select PDF files only.");
        return;
      }

      setError("");
      setFiles((prev) => [...prev, ...next]);
    },
    [normalizePdfFiles],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      addFiles(e.target.files);
      e.target.value = "";
    },
    [addFiles],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      addFiles(e.dataTransfer.files);
    },
    [addFiles],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const removeFile = useCallback((index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const moveFile = useCallback((from, to) => {
    setFiles((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[from];
      copy[from] = copy[to];
      copy[to] = tmp;
      return copy;
    });
  }, []);

  const reset = useCallback(() => {
    setFiles([]);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processMerge = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append("files", f, f.name));

      const res = await fetch("/api/pdf/merge", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = "merged.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to merge PDFs");
    }
  }, [canProcess, files, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop PDF files here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          multiple
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Selected files</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && files.length > 0}
          >
            Clear
          </button>
        </div>

        {files.length === 0 ? (
          <div className="emptyState">Add at least 2 PDF files to merge.</div>
        ) : (
          <ol className="fileList">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="fileRow">
                <div className="fileMeta">
                  <div className="fileName">{f.name}</div>
                  <div className="fileSize">{Math.ceil(f.size / 1024)} KB</div>
                </div>
                <div className="fileActions">
                  <button
                    type="button"
                    onClick={() => moveFile(i, i - 1)}
                    disabled={i === 0 || isProcessing}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={() => moveFile(i, i + 1)}
                    disabled={i === files.length - 1 || isProcessing}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    disabled={isProcessing}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processMerge}
            disabled={!canProcess}
          >
            {isProcessing ? "Merging..." : "Merge PDFs & Download"}
          </button>
          <div className="helperText">Combine multiple PDFs into one.</div>
        </div>
      </section>
    </>
  );
}

function OrganizePdfPage() {
  const mainInputRef = useRef(null);
  const insertInputRef = useRef(null);
  const uidRef = useRef(1);

  const [mainFile, setMainFile] = useState(null);
  const [insertFiles, setInsertFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const [mainPdfDoc, setMainPdfDoc] = useState(null);
  const [insertPdfDocs, setInsertPdfDocs] = useState([]);

  const [pages, setPages] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [lastSelectedIndex, setLastSelectedIndex] = useState(null);
  const [dragIndex, setDragIndex] = useState(null);

  const [insertPickIndex, setInsertPickIndex] = useState(0);
  const [insertPickPages, setInsertPickPages] = useState(() => new Set());

  const canProcess = useMemo(
    () => !!mainFile && pages.length > 0 && !isProcessing,
    [mainFile, pages.length, isProcessing],
  );

  const loadPdfFromFile = useCallback(async (file) => {
    const buf = await file.arrayBuffer();
    const task = pdfjsLib.getDocument({ data: buf });
    const doc = await task.promise;
    return doc;
  }, []);

  const getPdfDoc = useCallback(
    (docIndex) => {
      if (docIndex === 0) return mainPdfDoc;
      return insertPdfDocs[docIndex - 1] || null;
    },
    [insertPdfDocs, mainPdfDoc],
  );

  useEffect(() => {
    let cancelled = false;
    if (!mainFile) {
      setMainPdfDoc(null);
      setPages([]);
      setSelected(new Set());
      setLastSelectedIndex(null);
      return;
    }

    (async () => {
      try {
        const doc = await loadPdfFromFile(mainFile);
        if (cancelled) return;
        setMainPdfDoc(doc);
        const nextPages = [];
        for (let i = 0; i < doc.numPages; i += 1) {
          nextPages.push({
            id: uidRef.current++,
            doc: 0,
            page: i,
            rotate: 0,
          });
        }
        setPages(nextPages);
        setSelected(new Set());
        setLastSelectedIndex(null);
      } catch (e) {
        if (cancelled) return;
        setError(e?.message || "Failed to load PDF");
        setMainPdfDoc(null);
        setPages([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadPdfFromFile, mainFile]);

  useEffect(() => {
    let cancelled = false;
    if (!insertFiles || insertFiles.length === 0) {
      setInsertPdfDocs([]);
      setInsertPickIndex(0);
      setInsertPickPages(new Set());
      return;
    }

    (async () => {
      try {
        const docs = [];
        for (const f of insertFiles) {
          docs.push(await loadPdfFromFile(f));
        }
        if (cancelled) return;
        setInsertPdfDocs(docs);
        setInsertPickIndex(0);
        setInsertPickPages(new Set());
      } catch (e) {
        if (cancelled) return;
        setError(e?.message || "Failed to load insert PDFs");
        setInsertPdfDocs([]);
        setInsertPickPages(new Set());
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [insertFiles, loadPdfFromFile]);

  const onBrowseMain = useCallback(() => {
    if (!mainInputRef.current) return;
    mainInputRef.current.click();
  }, []);

  const onMainChange = useCallback((e) => {
    const f = e.target.files?.[0] || null;
    e.target.value = "";
    setError("");
    if (f && !isPdfFile(f)) {
      setError("Please select a PDF file only.");
      setMainFile(null);
      return;
    }
    setMainFile(f);
    setInsertFiles([]);
    setInsertPdfDocs([]);
    setInsertPickPages(new Set());
  }, []);

  const onDropMain = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      const f = e.dataTransfer.files?.[0] || null;
      setError("");
      if (f && !isPdfFile(f)) {
        setError("Please drop a PDF file only.");
        setMainFile(null);
        return;
      }
      setMainFile(f);
      setInsertFiles([]);
      setInsertPdfDocs([]);
      setInsertPickPages(new Set());
    },
    [setMainFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const onBrowseInserts = useCallback(() => {
    if (!insertInputRef.current) return;
    insertInputRef.current.click();
  }, []);

  const onInsertsChange = useCallback((e) => {
    const raw = Array.from(e.target.files || []).filter(Boolean);
    const list = raw.filter((f) => f && isPdfFile(f));
    e.target.value = "";
    setError("");
    if (raw.length === 0) return;
    if (list.length !== raw.length) setError("Please select PDF files only.");
    setInsertFiles(list);
  }, []);

  const clearAll = useCallback(() => {
    setMainFile(null);
    setInsertFiles([]);
    setInsertPdfDocs([]);
    setMainPdfDoc(null);
    setPages([]);
    setSelected(new Set());
    setLastSelectedIndex(null);
    setDragIndex(null);
    setInsertPickIndex(0);
    setInsertPickPages(new Set());
    setError("");
    setIsDragging(false);
    setIsProcessing(false);
  }, []);

  const toggleSelectIndex = useCallback(
    (idx, ev) => {
      setSelected((prev) => {
        const next = new Set(prev);

        if (ev?.shiftKey && lastSelectedIndex != null) {
          const a = Math.min(lastSelectedIndex, idx);
          const b = Math.max(lastSelectedIndex, idx);
          next.clear();
          for (let i = a; i <= b; i += 1) next.add(i);
          return next;
        }

        if (ev?.metaKey || ev?.ctrlKey) {
          if (next.has(idx)) next.delete(idx);
          else next.add(idx);
          return next;
        }

        next.clear();
        next.add(idx);
        return next;
      });

      setLastSelectedIndex(idx);
    },
    [lastSelectedIndex],
  );

  const deleteSelected = useCallback(() => {
    setPages((prev) => prev.filter((_, idx) => !selected.has(idx)));
    setSelected(new Set());
    setLastSelectedIndex(null);
  }, [selected]);

  const rotateSelected = useCallback(
    (delta) => {
      setPages((prev) =>
        prev.map((p, idx) => {
          if (!selected.has(idx)) return p;
          const r = (((p.rotate + delta) % 360) + 360) % 360;
          return { ...p, rotate: r };
        }),
      );
    },
    [selected],
  );

  const movePage = useCallback((from, to) => {
    setPages((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      return copy;
    });
    setSelected(new Set());
    setLastSelectedIndex(null);
  }, []);

  const insertPickedPages = useCallback(() => {
    if (!insertPdfDocs || insertPdfDocs.length === 0) return;
    const picked = Array.from(insertPickPages).sort((a, b) => a - b);
    if (picked.length === 0) return;
    const docIndex = insertPickIndex + 1;

    const newItems = picked.map((pageIndex) => ({
      id: uidRef.current++,
      doc: docIndex,
      page: pageIndex,
      rotate: 0,
    }));

    setPages((prev) => {
      const copy = [...prev];

      let insertAt = copy.length;
      if (selected.size > 0) {
        insertAt = Math.max(...Array.from(selected)) + 1;
        if (insertAt < 0) insertAt = 0;
        if (insertAt > copy.length) insertAt = copy.length;
      }

      copy.splice(insertAt, 0, ...newItems);
      return copy;
    });

    setInsertPickPages(new Set());
    setSelected(new Set());
    setLastSelectedIndex(null);
  }, [insertPdfDocs, insertPickIndex, insertPickPages, selected]);

  const processOrganize = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const plan = {
        pages: pages.map((p) => ({
          doc: p.doc,
          page: p.page,
          rotate: p.rotate || 0,
        })),
      };

      const formData = new FormData();
      formData.append("main", mainFile, mainFile.name);
      insertFiles.forEach((f) => formData.append("inserts", f, f.name));
      formData.append("plan", JSON.stringify(plan));

      const res = await fetch("/api/pdf/organize", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = "organized.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      clearAll();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to organize PDF");
    }
  }, [canProcess, clearAll, insertFiles, mainFile, pages]);

  const insertPageCount =
    insertPdfDocs && insertPdfDocs[insertPickIndex]
      ? insertPdfDocs[insertPickIndex].numPages
      : 0;

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowseMain}
        onDrop={onDropMain}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF here to organize</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={mainInputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onMainChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Organize</div>
          <button
            className="textButton"
            type="button"
            onClick={clearAll}
            disabled={isProcessing}
          >
            Clear
          </button>
        </div>

        {mainFile ? (
          <div className="selectedSingle">
            <div className="fileName">{mainFile.name}</div>
            <div className="fileSize">{Math.ceil(mainFile.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to start organizing.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processOrganize}
            disabled={!canProcess}
          >
            {isProcessing ? "Organizing..." : "Organize & Download"}
          </button>
          <div className="helperText">
            Reorder pages, delete pages, rotate pages, and insert pages from
            other PDFs.
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Page actions</div>
          <div className="fileActions">
            <button
              type="button"
              onClick={() => rotateSelected(-90)}
              disabled={selected.size === 0 || isProcessing}
            >
              Rotate Left
            </button>
            <button
              type="button"
              onClick={() => rotateSelected(90)}
              disabled={selected.size === 0 || isProcessing}
            >
              Rotate Right
            </button>
            <button
              type="button"
              onClick={deleteSelected}
              disabled={selected.size === 0 || isProcessing}
            >
              Delete Selected
            </button>
          </div>
        </div>

        <div className="thumbGrid">
          {pages.length === 0 ? (
            <div className="emptyState">No pages to show yet.</div>
          ) : (
            pages.map((p, idx) => (
              <OrganizePageThumb
                key={p.id}
                item={p}
                index={idx}
                isSelected={selected.has(idx)}
                isProcessing={isProcessing}
                getPdfDoc={getPdfDoc}
                onToggleSelect={(e) => toggleSelectIndex(idx, e)}
                onDragStart={() => setDragIndex(idx)}
                onDragEnd={() => setDragIndex(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragIndex == null) return;
                  movePage(dragIndex, idx);
                  setDragIndex(null);
                }}
                onRotateSingle={() => {
                  setPages((prev) =>
                    prev.map((page, i) => {
                      if (i !== idx) return page;
                      const r = (((page.rotate + 90) % 360) + 360) % 360;
                      return { ...page, rotate: r };
                    }),
                  );
                }}
                onDeleteSingle={() => {
                  setPages((prev) => prev.filter((_, i) => i !== idx));
                  setSelected(new Set());
                  setLastSelectedIndex(null);
                }}
              />
            ))
          )}
        </div>

        <div className="fieldHelp">
          Tip: drag and drop thumbnails to reorder. Hold Ctrl/Cmd for
          multi-select and Shift for range select.
        </div>
      </section>

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Insert pages from another PDF</div>
          <button
            className="textButton"
            type="button"
            onClick={onBrowseInserts}
            disabled={!mainFile || isProcessing}
          >
            Add Insert PDFs
          </button>
        </div>

        <input
          ref={insertInputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          multiple
          onChange={onInsertsChange}
        />

        {insertFiles.length === 0 ? (
          <div className="emptyState">
            Optional: add another PDF and insert pages from it.
          </div>
        ) : (
          <div className="formGrid">
            <label className="field">
              <div className="fieldLabel">Insert PDF</div>
              <select
                className="select"
                value={insertPickIndex}
                onChange={(e) => {
                  setInsertPickIndex(Number(e.target.value));
                  setInsertPickPages(new Set());
                }}
                disabled={isProcessing}
              >
                {insertFiles.map((f, i) => (
                  <option key={`${f.name}-${i}`} value={i}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="field">
              <div className="fieldLabel">Pages to insert</div>
              <div className="insertPagePick">
                {Array.from({ length: insertPageCount }, (_, i) => i).map(
                  (p) => (
                    <label
                      key={p}
                      className={`insertPageChip ${
                        insertPickPages.has(p) ? "insertPageChipActive" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={insertPickPages.has(p)}
                        onChange={() => {
                          setInsertPickPages((prev) => {
                            const next = new Set(prev);
                            if (next.has(p)) next.delete(p);
                            else next.add(p);
                            return next;
                          });
                        }}
                        disabled={isProcessing}
                      />
                      p{p + 1}
                    </label>
                  ),
                )}
              </div>
              <div className="fieldHelp">
                Inserts after the last selected page (or appends if nothing is
                selected).
              </div>
            </div>
          </div>
        )}

        <div className="actionRow">
          <button
            type="button"
            onClick={insertPickedPages}
            disabled={
              insertFiles.length === 0 ||
              insertPickPages.size === 0 ||
              isProcessing
            }
          >
            Insert Selected Pages
          </button>
          <div className="helperText">
            Insert pages without re-rendering: output preserves original page
            quality.
          </div>
        </div>
      </section>
    </>
  );
}

function EditPdfPage() {
  const inputRef = useRef(null);
  const imageInputRef = useRef(null);
  const pagesWrapRef = useRef(null);
  const pageCanvasRefs = useRef(new Map());
  const pageRenderTasksRef = useRef(new Map());
  const renderSeqRef = useRef(0);

  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [scale, setScale] = useState(1);

  const icons = useMemo(() => Icons(), []);

  const [activeTool, setActiveTool] = useState("select");
  const [annotateMode, setAnnotateMode] = useState("highlight");
  const [shapeMode, setShapeMode] = useState("rect");

  const [fontSize, setFontSize] = useState(18);
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [color, setColor] = useState("#111827");
  const [opacity, setOpacity] = useState(1);
  const [strokeWidth, setStrokeWidth] = useState(6);

  const [assets, setAssets] = useState([]);
  const [assetUrls, setAssetUrls] = useState([]);
  const assetUrlEntriesRef = useRef([]);
  const [objects, setObjects] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [pageDims, setPageDims] = useState(() => ({}));

  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const stateRef = useRef({ objects: [], assets: [] });
  const dragRef = useRef(null);
  const drawRef = useRef(null);
  const editFocusRef = useRef(null);

  useEffect(() => {
    stateRef.current = { objects, assets };
  }, [objects, assets]);

  useEffect(() => {
    const prev = assetUrlEntriesRef.current;
    const next = assets.map((f, idx) => {
      const existing = prev[idx];
      if (existing && existing.file === f) return existing;
      return { file: f, url: URL.createObjectURL(f) };
    });

    for (const entry of prev) {
      if (!entry) continue;
      const still = next.some((n) => n && n.url === entry.url);
      if (!still) URL.revokeObjectURL(entry.url);
    }

    assetUrlEntriesRef.current = next;
    setAssetUrls(next.map((e) => (e ? e.url : "")));

    return () => {
      for (const entry of assetUrlEntriesRef.current) {
        if (entry && entry.url) URL.revokeObjectURL(entry.url);
      }
      assetUrlEntriesRef.current = [];
    };
  }, [assets]);

  const canProcess = useMemo(() => {
    if (!file || isProcessing) return false;
    return objects.length > 0;
  }, [file, isProcessing, objects.length]);

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
      setPdfDoc(null);
      setPageCount(0);
      setScale(1);
      setAssets([]);
      setObjects([]);
      setSelectedId(null);
      setPageDims({});
      setUndoStack([]);
      setRedoStack([]);
      dragRef.current = null;
      drawRef.current = null;
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setIsDragging(false);
    setIsProcessing(false);
    setError("");
    setPdfDoc(null);
    setPageCount(0);
    setScale(1);
    setAssets([]);
    setObjects([]);
    setSelectedId(null);
    setPageDims({});
    setUndoStack([]);
    setRedoStack([]);
    dragRef.current = null;
    drawRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!file) return;
      try {
        setError("");
        const buf = await file.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: buf }).promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setPageCount(doc.numPages || 0);
        setSelectedId(null);
      } catch (e) {
        if (cancelled) return;
        setError(e?.message || "Failed to load PDF");
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [file]);

  const pushSnapshot = useCallback(() => {
    const cur = stateRef.current;
    setUndoStack((prev) => [...prev, cur]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const cur = stateRef.current;
      const next = prev.slice(0, -1);
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, cur]);
      setObjects(last.objects);
      setAssets(last.assets);
      setSelectedId(null);
      return next;
    });
  }, []);

  const redo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const cur = stateRef.current;
      const next = prev.slice(0, -1);
      const last = prev[prev.length - 1];
      setUndoStack((u) => [...u, cur]);
      setObjects(last.objects);
      setAssets(last.assets);
      setSelectedId(null);
      return next;
    });
  }, []);

  useEffect(() => {
    function onKeyDown(e) {
      if (!pdfDoc) return;
      const isCtrl = e.ctrlKey || e.metaKey;
      if (!isCtrl) return;
      const k = String(e.key || "").toLowerCase();
      if (k === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (k === "y") {
        e.preventDefault();
        redo();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pdfDoc, redo, undo]);

  const renderAllPages = useCallback(async () => {
    if (!pdfDoc) return;

    const seq = (renderSeqRef.current += 1);
    const nextDims = {};
    for (let p = 1; p <= (pdfDoc.numPages || 0); p += 1) {
      if (seq !== renderSeqRef.current) return;
      const canvas = pageCanvasRefs.current.get(p);
      if (!canvas) continue;
      const page = await pdfDoc.getPage(p);
      if (seq !== renderSeqRef.current) return;

      const pageRot = (((page.rotate || 0) % 360) + 360) % 360;
      const extraRotation = pageRot === 180 ? 180 : 0;
      const viewport = page.getViewport({ scale, rotation: extraRotation });
      const rotation = (((pageRot + extraRotation) % 360) + 360) % 360;
      const baseViewport = page.getViewport({ scale, rotation: -pageRot });
      const ctx = canvas.getContext("2d");

      const prevTask = pageRenderTasksRef.current.get(p);
      if (prevTask) {
        try {
          prevTask.cancel();
        } catch {}
      }

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${canvas.width}px`;
      canvas.style.height = `${canvas.height}px`;

      const task = page.render({ canvasContext: ctx, viewport });
      pageRenderTasksRef.current.set(p, task);
      try {
        await task.promise;
      } catch (e) {
        // ignore cancelled renders
        if (e?.name !== "RenderingCancelledException") throw e;
      } finally {
        if (pageRenderTasksRef.current.get(p) === task) {
          pageRenderTasksRef.current.delete(p);
        }
      }

      if (seq !== renderSeqRef.current) return;
      nextDims[p] = {
        w: canvas.width,
        h: canvas.height,
        bw: Math.floor(baseViewport.width),
        bh: Math.floor(baseViewport.height),
        rot: rotation,
      };
    }
    setPageDims((prev) => ({ ...prev, ...nextDims }));
  }, [pdfDoc, scale]);

  useEffect(() => {
    let cancelled = false;
    async function recalcScale() {
      if (!pdfDoc || !pagesWrapRef.current) return;
      const el = pagesWrapRef.current;
      const available = Math.max(320, el.clientWidth - 24);
      const page1 = await pdfDoc.getPage(1);
      if (cancelled) return;
      const pageRot = (((page1.rotate || 0) % 360) + 360) % 360;
      const extraRotation = pageRot === 180 ? 180 : 0;
      const vp1 = page1.getViewport({ scale: 1, rotation: extraRotation });
      const displayWidth = vp1.width;
      const rawScale = Math.max(
        0.2,
        Math.min(4, available / Math.max(1, displayWidth)),
      );
      const nextScale = Math.round(rawScale * 1000) / 1000;
      setScale((prev) =>
        Math.abs(prev - nextScale) < 0.001 ? prev : nextScale,
      );
    }
    recalcScale();
    function onResize() {
      recalcScale();
    }
    window.addEventListener("resize", onResize);
    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
    };
  }, [pdfDoc]);

  useEffect(() => {
    if (!pdfDoc || pageCount <= 0) return;
    const raf = window.requestAnimationFrame(() => {
      renderAllPages();
    });
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [pdfDoc, pageCount, renderAllPages, scale]);

  const getPointOnPage = useCallback((evt, page) => {
    const wrap = document.getElementById(`editor-page-${page}`);
    if (!wrap) return null;
    const rect = wrap.getBoundingClientRect();
    const xDisp = evt.clientX - rect.left;
    const yDisp = evt.clientY - rect.top;
    if (
      !(xDisp >= 0 && xDisp <= rect.width && yDisp >= 0 && yDisp <= rect.height)
    ) {
      return null;
    }

    const x = xDisp / Math.max(1, rect.width);
    const y = yDisp / Math.max(1, rect.height);
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
    return { x, y };
  }, []);

  const createTextObject = useCallback(
    (page, x, y) => {
      pushSnapshot();
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const w = 0.28;
      const h = 0.06;
      const obj = {
        id,
        kind: "text",
        page,
        x: Math.min(0.99, Math.max(0, x)),
        y: Math.min(0.99, Math.max(0, y)),
        w: Math.min(1, Math.max(0.02, w)),
        h: Math.min(1, Math.max(0.02, h)),
        text: "Text",
        fontSize,
        bold: isBold,
        italic: isItalic,
        color,
        opacity,
      };
      setObjects((prev) => [...prev, obj]);
      setSelectedId(id);
      setActiveTool("select");
    },
    [color, fontSize, isBold, isItalic, opacity, pushSnapshot],
  );

  const createImageObject = useCallback(
    (page, x, y, imageIndex) => {
      pushSnapshot();
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const obj = {
        id,
        kind: "image",
        page,
        x: Math.min(0.99, Math.max(0, x)),
        y: Math.min(0.99, Math.max(0, y)),
        w: 0.25,
        h: 0.25,
        opacity,
        imageIndex,
      };
      setObjects((prev) => [...prev, obj]);
      setSelectedId(id);
      setActiveTool("select");
    },
    [opacity, pushSnapshot],
  );

  const createRectImage = useCallback(
    async (wPx, hPx, fill, stroke, strokePx, mode) => {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.floor(wPx));
      c.height = Math.max(1, Math.floor(hPx));
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, c.width, c.height);

      const m = String(mode || "rect");
      if (m === "rect") {
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fillRect(0, 0, c.width, c.height);
        }
        if (stroke && strokePx > 0) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = strokePx;
          ctx.strokeRect(
            strokePx / 2,
            strokePx / 2,
            c.width - strokePx,
            c.height - strokePx,
          );
        }
      } else if (m === "circle") {
        const cx = c.width / 2;
        const cy = c.height / 2;
        const rX = Math.max(1, (c.width - strokePx) / 2);
        const rY = Math.max(1, (c.height - strokePx) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rX, rY, 0, 0, Math.PI * 2);
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (stroke && strokePx > 0) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = strokePx;
          ctx.stroke();
        }
      } else if (m === "line" || m === "arrow") {
        ctx.strokeStyle = stroke || "#111827";
        ctx.lineWidth = Math.max(1, strokePx);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const pad = Math.max(2, ctx.lineWidth);
        const x1 = pad;
        const y1 = c.height - pad;
        const x2 = c.width - pad;
        const y2 = pad;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        if (m === "arrow") {
          const ang = Math.atan2(y2 - y1, x2 - x1);
          const head = Math.max(8, ctx.lineWidth * 4);
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(
            x2 - head * Math.cos(ang - Math.PI / 7),
            y2 - head * Math.sin(ang - Math.PI / 7),
          );
          ctx.lineTo(
            x2 - head * Math.cos(ang + Math.PI / 7),
            y2 - head * Math.sin(ang + Math.PI / 7),
          );
          ctx.closePath();
          ctx.fillStyle = stroke || "#111827";
          ctx.fill();
        }
      }
      const blob = await new Promise((resolve) =>
        c.toBlob(resolve, "image/png"),
      );
      return blob;
    },
    [],
  );

  const createShapeObject = useCallback(
    async (page, x1, y1, x2, y2) => {
      const minX = Math.min(x1, x2);
      const minY = Math.min(y1, y2);
      const maxX = Math.max(x1, x2);
      const maxY = Math.max(y1, y2);
      const w = Math.max(0.01, maxX - minX);
      const h = Math.max(0.01, maxY - minY);
      const dims = pageDims[page];
      if (!dims) return;

      const wPx = dims.w * w;
      const hPx = dims.h * h;
      const fill =
        activeTool === "whiteout" ? "rgba(255,255,255,1)" : "rgba(0,0,0,0)";
      const stroke = activeTool === "whiteout" ? null : color;
      const mode = activeTool === "whiteout" ? "rect" : shapeMode;
      const blob = await createRectImage(
        wPx,
        hPx,
        fill,
        stroke,
        strokeWidth,
        mode,
      );
      if (!blob) return;
      const f = new File([blob], `shape-${Date.now()}.png`, {
        type: "image/png",
      });

      pushSnapshot();
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const imageIndex = assets.length;
      setAssets((prev) => [...prev, f]);
      const obj = {
        id,
        kind: "image",
        page,
        x: minX,
        y: minY,
        w,
        h,
        opacity: 1,
        imageIndex,
      };
      setObjects((prev) => [...prev, obj]);
      setSelectedId(id);
      setActiveTool("select");
    },
    [
      activeTool,
      assets.length,
      color,
      createRectImage,
      shapeMode,
      pageDims,
      pushSnapshot,
      strokeWidth,
    ],
  );

  const commitObjectUpdate = useCallback((id, patch) => {
    setObjects((prev) =>
      prev.map((o) => (o.id === id ? { ...o, ...patch } : o)),
    );
  }, []);

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    pushSnapshot();
    setObjects((prev) => prev.filter((o) => o.id !== selectedId));
    setSelectedId(null);
  }, [pushSnapshot, selectedId]);

  const onPagePointerDown = useCallback(
    (e, page) => {
      if (!pdfDoc || isProcessing) return;
      const p = getPointOnPage(e, page);
      if (!p) return;

      if (activeTool === "text") {
        createTextObject(page, p.x, p.y);
        return;
      }

      if (activeTool === "annotate") {
        pushSnapshot();
        const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const sw =
          annotateMode === "highlight"
            ? 18
            : annotateMode === "underline"
              ? 2
              : strokeWidth;
        const op =
          annotateMode === "highlight" ? Math.min(0.4, opacity) : opacity;
        const obj = {
          id,
          kind: "path",
          page,
          mode: annotateMode,
          color,
          opacity: op,
          strokeWidth: sw,
          paths: [[{ x: p.x, y: p.y }]],
        };
        setObjects((prev) => [...prev, obj]);
        setSelectedId(id);
        drawRef.current = { id, page };
        return;
      }

      if (activeTool === "shapes" || activeTool === "whiteout") {
        drawRef.current = { kind: "rect", page, start: p };
        return;
      }
    },
    [
      activeTool,
      annotateMode,
      color,
      createTextObject,
      getPointOnPage,
      isProcessing,
      opacity,
      pdfDoc,
      pushSnapshot,
      strokeWidth,
    ],
  );

  const onPagePointerMove = useCallback(
    (e, page) => {
      const d = drawRef.current;
      if (!d) return;
      if (d.page !== page) return;
      const p = getPointOnPage(e, page);
      if (!p) return;

      if (d.id) {
        setObjects((prev) =>
          prev.map((o) => {
            if (o.id !== d.id) return o;
            const nextPaths = Array.isArray(o.paths) ? [...o.paths] : [[]];
            const first = nextPaths[0] ? [...nextPaths[0]] : [];
            first.push({ x: p.x, y: p.y });
            nextPaths[0] = first;
            return { ...o, paths: nextPaths };
          }),
        );
        return;
      }
    },
    [commitObjectUpdate, getPointOnPage],
  );

  const onPagePointerUp = useCallback(
    async (e, page) => {
      const d = drawRef.current;
      drawRef.current = null;
      if (!d) return;
      if (d.page !== page) return;

      if (d.id) {
        setActiveTool("select");
        return;
      }

      if (d.kind === "rect") {
        const end = getPointOnPage(e, page);
        if (!end) return;
        await createShapeObject(page, d.start.x, d.start.y, end.x, end.y);
      }
    },
    [createShapeObject, getPointOnPage],
  );

  const onBrowseImage = useCallback(() => {
    if (!imageInputRef.current) return;
    imageInputRef.current.click();
  }, []);

  const onImageChange = useCallback(
    (e) => {
      const list = Array.from(e.target.files || []);
      if (list.length === 0) return;
      const f = list[0];
      if (!f) return;
      setError("");
      const idx = assets.length;
      pushSnapshot();
      setAssets((prev) => [...prev, f]);
      setActiveTool("images");
      if (pageCount > 0) {
        setSelectedId(null);
      }
      e.target.value = "";
      dragRef.current = { pendingImageIndex: idx };
    },
    [assets.length, pageCount, pushSnapshot],
  );

  const processEdit = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");
    try {
      const toBasePoint = (page, x, y) => {
        const dims = pageDims[page];
        if (!dims) return { x, y };
        const rot = (((dims.rot || 0) % 360) + 360) % 360;
        if (!rot) return { x, y };

        const w = Math.max(1, dims.w || 1);
        const h = Math.max(1, dims.h || 1);
        const bw = Math.max(1, dims.bw || w);
        const bh = Math.max(1, dims.bh || h);

        const xDisp = x * w;
        const yDisp = y * h;

        let bx = xDisp;
        let by = yDisp;
        if (rot === 90) {
          bx = yDisp;
          by = bh - xDisp;
        } else if (rot === 180) {
          bx = bw - xDisp;
          by = bh - yDisp;
        } else if (rot === 270) {
          bx = bw - yDisp;
          by = xDisp;
        }

        return {
          x: bx / bw,
          y: by / bh,
        };
      };

      const toBaseRect = (page, x, y, w, h) => {
        const p1 = toBasePoint(page, x, y);
        const p2 = toBasePoint(page, x + w, y + h);
        const minX = Math.min(p1.x, p2.x);
        const minY = Math.min(p1.y, p2.y);
        const maxX = Math.max(p1.x, p2.x);
        const maxY = Math.max(p1.y, p2.y);
        return {
          x: Math.min(0.999, Math.max(0, minX)),
          y: Math.min(0.999, Math.max(0, minY)),
          w: Math.max(0.001, maxX - minX),
          h: Math.max(0.001, maxY - minY),
        };
      };

      const all = [];
      for (const o of objects) {
        if (o.kind === "text") {
          const rect = toBaseRect(o.page, o.x, o.y, o.w, o.h);
          all.push({
            type: "text",
            page: o.page,
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
            text: o.text || "Text",
            fontSize: o.fontSize || fontSize,
            color: o.color || color,
            opacity: typeof o.opacity === "number" ? o.opacity : opacity,
          });
        } else if (o.kind === "image") {
          const rect = toBaseRect(o.page, o.x, o.y, o.w, o.h);
          all.push({
            type: "image",
            page: o.page,
            x: rect.x,
            y: rect.y,
            w: rect.w,
            h: rect.h,
            opacity: typeof o.opacity === "number" ? o.opacity : 1,
            imageIndex: o.imageIndex,
          });
        } else if (o.kind === "path") {
          const rawPaths = Array.isArray(o.paths) ? o.paths : [];
          const paths = rawPaths.map((path) =>
            (path || []).map((pt) => {
              const pBase = toBasePoint(o.page, pt.x, pt.y);
              return { x: pBase.x, y: pBase.y };
            }),
          );
          let minX = 1;
          let minY = 1;
          let maxX = 0;
          let maxY = 0;
          for (const path of paths) {
            for (const p of path || []) {
              minX = Math.min(minX, p.x);
              minY = Math.min(minY, p.y);
              maxX = Math.max(maxX, p.x);
              maxY = Math.max(maxY, p.y);
            }
          }
          all.push({
            type: "highlightMarker",
            page: o.page,
            x: Math.min(0.999, Math.max(0, minX)),
            y: Math.min(0.999, Math.max(0, minY)),
            w: Math.max(0.001, maxX - minX),
            h: Math.max(0.001, maxY - minY),
            color: o.color || color,
            opacity: typeof o.opacity === "number" ? o.opacity : opacity,
            strokeWidth: o.strokeWidth || strokeWidth,
            paths,
          });
        }
      }

      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("edits", JSON.stringify(all));
      assets.forEach((img) => formData.append("images", img, img.name));

      const res = await fetch("/api/pdf/edit", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "edited.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to edit PDF");
    }
  }, [
    assets,
    canProcess,
    color,
    file,
    fontSize,
    objects,
    opacity,
    reset,
    pageDims,
    strokeWidth,
  ]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      {!pdfDoc ? null : (
        <div className="editorShell">
          <div className="editorToolbar">
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "text" ? "active" : ""}`}
              onClick={() => setActiveTool("text")}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">
                {icons.edit || icons.tools}
              </span>
              Text
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "links" ? "active" : ""}`}
              onClick={() => setActiveTool("links")}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">{icons.tools}</span>
              Links
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "images" ? "active" : ""}`}
              onClick={() => {
                setActiveTool("images");
                onBrowseImage();
              }}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">
                {icons.imagePdf || icons.tools}
              </span>
              Images
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "forms" ? "active" : ""}`}
              onClick={() => setActiveTool("forms")}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">{icons.tools}</span>
              Forms
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "sign" ? "active" : ""}`}
              onClick={() => {
                setActiveTool("sign");
                onBrowseImage();
              }}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">
                {icons.sign || icons.tools}
              </span>
              Sign
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "whiteout" ? "active" : ""}`}
              onClick={() => setActiveTool("whiteout")}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">{icons.tools}</span>
              Whiteout
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "annotate" ? "active" : ""}`}
              onClick={() => setActiveTool("annotate")}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">
                {icons.edit || icons.tools}
              </span>
              Annotate
            </button>
            <button
              type="button"
              className={`editorToolBtn ${activeTool === "shapes" ? "active" : ""}`}
              onClick={() => setActiveTool("shapes")}
              disabled={isProcessing}
            >
              <span className="editorToolIcon">
                {icons.crop || icons.tools}
              </span>
              Shapes
            </button>

            <div className="editorToolbarSpacer" />

            <button
              type="button"
              className="editorToolBtn"
              onClick={undo}
              disabled={isProcessing || undoStack.length === 0}
            >
              <span className="editorToolIcon">
                {icons.rotatePdf || icons.tools}
              </span>
              Undo
            </button>
            <button
              type="button"
              className="editorToolBtn"
              onClick={redo}
              disabled={isProcessing || redoStack.length === 0}
            >
              <span className="editorToolIcon">
                {icons.rotatePdf || icons.tools}
              </span>
              Redo
            </button>
          </div>

          <div className="editorOptions">
            {activeTool === "text" ? (
              <>
                <label className="editorOpt">
                  <span>Size</span>
                  <input
                    className="input"
                    type="number"
                    min={6}
                    max={200}
                    value={fontSize}
                    onChange={(e) => setFontSize(Number(e.target.value || 18))}
                    disabled={isProcessing}
                  />
                </label>
                <button
                  type="button"
                  className={`editorMiniBtn ${isBold ? "active" : ""}`}
                  onClick={() => setIsBold((v) => !v)}
                  disabled={isProcessing}
                >
                  B
                </button>
                <button
                  type="button"
                  className={`editorMiniBtn ${isItalic ? "active" : ""}`}
                  onClick={() => setIsItalic((v) => !v)}
                  disabled={isProcessing}
                >
                  I
                </button>
                <label className="editorOpt">
                  <span>Color</span>
                  <input
                    className="input"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    disabled={isProcessing}
                  />
                </label>
              </>
            ) : activeTool === "annotate" ? (
              <>
                <label className="editorOpt">
                  <span>Mode</span>
                  <select
                    className="select"
                    value={annotateMode}
                    onChange={(e) => setAnnotateMode(e.target.value)}
                    disabled={isProcessing}
                  >
                    <option value="highlight">Highlight</option>
                    <option value="underline">Underline</option>
                    <option value="pen">Free draw</option>
                  </select>
                </label>
                <label className="editorOpt">
                  <span>Color</span>
                  <input
                    className="input"
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    disabled={isProcessing}
                  />
                </label>
                <label className="editorOpt">
                  <span>Stroke</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={60}
                    value={strokeWidth}
                    onChange={(e) =>
                      setStrokeWidth(Number(e.target.value || 6))
                    }
                    disabled={isProcessing}
                  />
                </label>
              </>
            ) : activeTool === "shapes" || activeTool === "whiteout" ? (
              <>
                <label className="editorOpt">
                  <span>Shape</span>
                  <select
                    className="select"
                    value={shapeMode}
                    onChange={(e) => setShapeMode(e.target.value)}
                    disabled={isProcessing || activeTool === "whiteout"}
                  >
                    <option value="rect">Rectangle</option>
                    <option value="circle">Circle</option>
                    <option value="line">Line</option>
                    <option value="arrow">Arrow</option>
                  </select>
                </label>
                {activeTool === "whiteout" ? null : (
                  <label className="editorOpt">
                    <span>Color</span>
                    <input
                      className="input"
                      type="color"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      disabled={isProcessing}
                    />
                  </label>
                )}
                <label className="editorOpt">
                  <span>Stroke</span>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={60}
                    value={strokeWidth}
                    onChange={(e) =>
                      setStrokeWidth(Number(e.target.value || 6))
                    }
                    disabled={isProcessing}
                  />
                </label>
              </>
            ) : null}

            <div className="editorOptionsSpacer" />

            <label className="editorOpt">
              <span>Opacity</span>
              <input
                className="input"
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                disabled={isProcessing}
              />
            </label>
            <button
              type="button"
              className="editorMiniBtn"
              onClick={deleteSelected}
              disabled={isProcessing || !selectedId}
            >
              Delete
            </button>
          </div>

          <div className="editorCanvasWrap" ref={pagesWrapRef}>
            <div className="editorPages">
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
                <div
                  key={`p-${p}`}
                  id={`editor-page-${p}`}
                  className="editorPage"
                  style={{
                    width: `${pageDims[p]?.w || 0}px`,
                    height: `${pageDims[p]?.h || 0}px`,
                  }}
                  onPointerDown={(e) => {
                    if (activeTool === "images" || activeTool === "sign") {
                      const pending = dragRef.current?.pendingImageIndex;
                      if (typeof pending === "number" && pending >= 0) {
                        const pt = getPointOnPage(e, p);
                        if (pt) createImageObject(p, pt.x, pt.y, pending);
                        dragRef.current = null;
                        return;
                      }
                    }
                    onPagePointerDown(e, p);
                  }}
                  onPointerMove={(e) => onPagePointerMove(e, p)}
                  onPointerUp={(e) => onPagePointerUp(e, p)}
                  onClick={() => {
                    setSelectedId(null);
                    setActiveTool("select");
                  }}
                >
                  <div className="pdf-page">
                    <canvas
                      ref={(el) => {
                        if (el) pageCanvasRefs.current.set(p, el);
                        else pageCanvasRefs.current.delete(p);
                      }}
                      className="editorPdfCanvas"
                      style={{ pointerEvents: "none", userSelect: "none" }}
                    />
                  </div>
                  <div className="text-layer editorOverlay">
                    {objects
                      .filter((o) => o.page === p)
                      .map((o) => {
                        const sel = o.id === selectedId;
                        if (o.kind === "text") {
                          return (
                            <div
                              key={o.id}
                              className={`editorObj editorText ${sel ? "selected" : ""}`}
                              style={{
                                left: `${o.x * 100}%`,
                                top: `${o.y * 100}%`,
                                width: `${o.w * 100}%`,
                                height: `${o.h * 100}%`,
                                color: o.color,
                                opacity: o.opacity,
                                fontSize: o.fontSize,
                                fontWeight: o.bold ? 800 : 500,
                                fontStyle: o.italic ? "italic" : "normal",
                              }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setSelectedId(o.id);
                                pushSnapshot();
                                const start = getPointOnPage(e, p);
                                if (!start) return;
                                dragRef.current = {
                                  kind: "move",
                                  id: o.id,
                                  page: p,
                                  start,
                                  base: { x: o.x, y: o.y },
                                };
                              }}
                              onPointerMove={(e) => {
                                const d = dragRef.current;
                                if (!d || d.id !== o.id || d.kind !== "move")
                                  return;
                                const cur = getPointOnPage(e, p);
                                if (!cur) return;
                                const dx = cur.x - d.start.x;
                                const dy = cur.y - d.start.y;
                                commitObjectUpdate(o.id, {
                                  x: Math.min(
                                    0.999,
                                    Math.max(0, d.base.x + dx),
                                  ),
                                  y: Math.min(
                                    0.999,
                                    Math.max(0, d.base.y + dy),
                                  ),
                                });
                              }}
                              onPointerUp={() => {
                                const d = dragRef.current;
                                if (!d || d.id !== o.id) return;
                                dragRef.current = null;
                              }}
                            >
                              <div
                                className="editorTextInner"
                                contentEditable
                                dir="ltr"
                                suppressContentEditableWarning
                                style={{
                                  direction: "ltr",
                                  writingMode: "horizontal-tb",
                                  unicodeBidi: "plaintext",
                                  textAlign: "left",
                                }}
                                ref={(el) => {
                                  if (!el) return;
                                  if (editFocusRef.current === o.id) return;
                                  const next = o.text || "";
                                  if (el.textContent !== next) {
                                    el.textContent = next;
                                  }
                                }}
                                onFocus={(e) => {
                                  e.stopPropagation();
                                  if (editFocusRef.current !== o.id) {
                                    pushSnapshot();
                                    editFocusRef.current = o.id;
                                  }
                                }}
                                onBlur={() => {
                                  if (editFocusRef.current === o.id) {
                                    editFocusRef.current = null;
                                  }
                                }}
                                onClick={(e) => e.stopPropagation()}
                                onInput={(e) => {
                                  const text =
                                    e.currentTarget.textContent || "";
                                  commitObjectUpdate(o.id, { text });
                                }}
                              />
                              {sel ? (
                                <div className="editorHandles">
                                  <div
                                    className="editorHandle br"
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      pushSnapshot();
                                      const start = getPointOnPage(e, p);
                                      if (!start) return;
                                      if (e.currentTarget.setPointerCapture) {
                                        e.currentTarget.setPointerCapture(
                                          e.pointerId,
                                        );
                                      }
                                      dragRef.current = {
                                        kind: "resize",
                                        id: o.id,
                                        page: p,
                                        start,
                                        base: { w: o.w, h: o.h },
                                      };
                                    }}
                                    onPointerMove={(e) => {
                                      const d = dragRef.current;
                                      if (
                                        !d ||
                                        d.id !== o.id ||
                                        d.kind !== "resize"
                                      )
                                        return;
                                      const cur = getPointOnPage(e, p);
                                      if (!cur) return;
                                      const dw = cur.x - d.start.x;
                                      const dh = cur.y - d.start.y;
                                      const maxW = Math.max(0.03, 1 - o.x);
                                      const maxH = Math.max(0.03, 1 - o.y);
                                      commitObjectUpdate(o.id, {
                                        w: Math.min(
                                          maxW,
                                          Math.max(0.03, d.base.w + dw),
                                        ),
                                        h: Math.min(
                                          maxH,
                                          Math.max(0.03, d.base.h + dh),
                                        ),
                                      });
                                    }}
                                    onPointerUp={() => {
                                      const d = dragRef.current;
                                      if (!d || d.id !== o.id) return;
                                      dragRef.current = null;
                                    }}
                                  />
                                </div>
                              ) : null}
                            </div>
                          );
                        }

                        if (o.kind === "image") {
                          const f = assets[o.imageIndex];
                          const src = assetUrls[o.imageIndex] || "";
                          return (
                            <div
                              key={o.id}
                              className={`editorObj editorImage ${sel ? "selected" : ""}`}
                              style={{
                                left: `${o.x * 100}%`,
                                top: `${o.y * 100}%`,
                                width: `${o.w * 100}%`,
                                height: `${o.h * 100}%`,
                                opacity: o.opacity,
                              }}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setSelectedId(o.id);
                                const start = getPointOnPage(e, p);
                                if (!start) return;
                                pushSnapshot();
                                dragRef.current = {
                                  kind: "move",
                                  id: o.id,
                                  page: p,
                                  start,
                                  base: { x: o.x, y: o.y },
                                };
                              }}
                              onPointerMove={(e) => {
                                const d = dragRef.current;
                                if (!d || d.id !== o.id || d.kind !== "move")
                                  return;
                                const cur = getPointOnPage(e, p);
                                if (!cur) return;
                                const dx = cur.x - d.start.x;
                                const dy = cur.y - d.start.y;
                                commitObjectUpdate(o.id, {
                                  x: Math.min(
                                    0.999,
                                    Math.max(0, d.base.x + dx),
                                  ),
                                  y: Math.min(
                                    0.999,
                                    Math.max(0, d.base.y + dy),
                                  ),
                                });
                              }}
                              onPointerUp={() => {
                                const d = dragRef.current;
                                if (!d || d.id !== o.id) return;
                                dragRef.current = null;
                              }}
                            >
                              {src ? (
                                <img
                                  src={src}
                                  alt=""
                                  draggable={false}
                                  style={{
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "contain",
                                  }}
                                />
                              ) : null}
                              {sel ? (
                                <div className="editorHandles">
                                  <div
                                    className="editorHandle br"
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      pushSnapshot();
                                      const start = getPointOnPage(e, p);
                                      if (!start) return;
                                      if (e.currentTarget.setPointerCapture) {
                                        e.currentTarget.setPointerCapture(
                                          e.pointerId,
                                        );
                                      }
                                      dragRef.current = {
                                        kind: "resize",
                                        id: o.id,
                                        page: p,
                                        start,
                                        base: { w: o.w, h: o.h },
                                      };
                                    }}
                                    onPointerMove={(e) => {
                                      const d = dragRef.current;
                                      if (
                                        !d ||
                                        d.id !== o.id ||
                                        d.kind !== "resize"
                                      )
                                        return;
                                      const cur = getPointOnPage(e, p);
                                      if (!cur) return;
                                      const dw = cur.x - d.start.x;
                                      const dh = cur.y - d.start.y;
                                      const maxW = Math.max(0.03, 1 - o.x);
                                      const maxH = Math.max(0.03, 1 - o.y);
                                      commitObjectUpdate(o.id, {
                                        w: Math.min(
                                          maxW,
                                          Math.max(0.03, d.base.w + dw),
                                        ),
                                        h: Math.min(
                                          maxH,
                                          Math.max(0.03, d.base.h + dh),
                                        ),
                                      });
                                    }}
                                    onPointerUp={() => {
                                      const d = dragRef.current;
                                      if (!d || d.id !== o.id) return;
                                      dragRef.current = null;
                                    }}
                                  />
                                </div>
                              ) : null}
                            </div>
                          );
                        }

                        if (o.kind === "path") {
                          const paths = Array.isArray(o.paths) ? o.paths : [];
                          return (
                            <svg
                              key={o.id}
                              className="editorPathSvg"
                              viewBox="0 0 1 1"
                              preserveAspectRatio="none"
                              style={{ pointerEvents: "none" }}
                            >
                              {paths.map((path, idx) => (
                                <polyline
                                  key={`${o.id}-${idx}`}
                                  fill="none"
                                  stroke={o.color}
                                  strokeOpacity={o.opacity}
                                  strokeWidth={
                                    (o.strokeWidth || 6) /
                                    Math.max(1, pageDims[p]?.w || 900)
                                  }
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  points={(path || [])
                                    .map((pt) => `${pt.x},${pt.y}`)
                                    .join(" ")}
                                />
                              ))}
                            </svg>
                          );
                        }
                        return null;
                      })}
                  </div>
                  <div className="editorPageMeta">Page {p}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="editorApplyBar">
            <button
              className="primary"
              type="button"
              onClick={processEdit}
              disabled={!canProcess}
            >
              {isProcessing ? "Applying..." : "Apply changes"}
            </button>
          </div>
        </div>
      )}

      <input
        ref={imageInputRef}
        className="fileInput"
        type="file"
        accept="image/*"
        onChange={onImageChange}
      />
    </>
  );
}

function HtmlToPdfPage() {
  const inputRef = useRef(null);
  const [mode, setMode] = useState("file");
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(() => {
    if (isProcessing) return false;
    if (mode === "file") return !!file;
    return url.trim().length > 0;
  }, [file, isProcessing, mode, url]);

  const normalizeSingleHtml = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const type = (first.type || "").toLowerCase();
    const ok =
      name.endsWith(".html") ||
      name.endsWith(".htm") ||
      type === "text/html" ||
      type === "application/xhtml+xml";
    return ok ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSingleHtml(incoming);
      if (!f) {
        setError("Please select an HTML file (.html/.htm).");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSingleHtml],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setUrl("");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      if (mode === "file") {
        formData.append("file", file, file.name);
      } else {
        formData.append("url", url.trim());
      }

      const res = await fetch("/api/pdf/html-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = dlUrl;
      a.download = "html.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert HTML to PDF");
    }
  }, [canProcess, file, mode, reset, url]);

  return (
    <>
      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">HTML source</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Mode</div>
            <select
              className="select"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setError("");
              }}
              disabled={isProcessing}
            >
              <option value="file">Upload HTML file</option>
              <option value="url">Use URL</option>
            </select>
          </label>

          {mode === "url" ? (
            <label className="field">
              <div className="fieldLabel">URL</div>
              <input
                className="input"
                value={url}
                placeholder="https://example.com/page"
                onChange={(e) => setUrl(e.target.value)}
                disabled={isProcessing}
              />
            </label>
          ) : null}
        </div>
      </section>

      {mode === "file" ? (
        <section
          className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
          onClick={onBrowse}
          onDrop={onDrop}
          onDragOver={onDragOver}
          onDragEnter={onDragEnter}
          onDragLeave={onDragLeave}
          role="button"
          tabIndex={0}
        >
          <div className="dropzoneTitle">Drag & drop an HTML file here</div>
          <div className="dropzoneHint">or click to select</div>
          <input
            ref={inputRef}
            className="fileInput"
            type="file"
            accept="text/html,application/xhtml+xml,.html,.htm"
            onChange={onInputChange}
          />
        </section>
      ) : null}

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
        </div>

        {mode === "file" ? (
          file ? (
            <div className="selectedSingle">
              <div className="fileName">{file.name}</div>
              <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
            </div>
          ) : (
            <div className="emptyState">Upload an HTML file to convert.</div>
          )
        ) : (
          <div className="emptyState">Enter a URL to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Rendering..." : "Convert to PDF & Download"}
          </button>
          <div className="helperText">Supports HTML + CSS (best-effort).</div>
        </div>
      </section>
    </>
  );
}

function ToPdfaPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/to-pdfa", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "pdfa.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert to PDF/A");
    }
  }, [canProcess, file, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">PDF/A conversion</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">
            Upload a PDF to convert to PDF/A (validated).
          </div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to PDF/A & Download"}
          </button>
          <div className="helperText">
            If conversion fails, you'll see validation errors from the PDF/A
            checker.
          </div>
        </div>
      </section>
    </>
  );
}

function ScanToPdfPage() {
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => files.length >= 1 && !isProcessing,
    [files.length, isProcessing],
  );

  const normalizeImageFiles = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    return list.filter((f) => {
      if (!f) return false;
      const name = (f.name || "").toLowerCase();
      const type = (f.type || "").toLowerCase();
      return (
        type === "image/jpeg" ||
        type === "image/jpg" ||
        type === "image/png" ||
        name.endsWith(".jpg") ||
        name.endsWith(".jpeg") ||
        name.endsWith(".png")
      );
    });
  }, []);

  const addFiles = useCallback(
    (incoming) => {
      const next = normalizeImageFiles(incoming);
      if (next.length === 0) {
        setError("Please select JPG/PNG images only.");
        return;
      }
      setError("");
      setFiles((prev) => [...prev, ...next]);
    },
    [normalizeImageFiles],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      addFiles(e.target.files);
      e.target.value = "";
    },
    [addFiles],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      addFiles(e.dataTransfer.files);
    },
    [addFiles],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const removeFile = useCallback((index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const moveFile = useCallback((from, to) => {
    setFiles((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[from];
      copy[from] = copy[to];
      copy[to] = tmp;
      return copy;
    });
  }, []);

  const reset = useCallback(() => {
    setFiles([]);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append("images", f, f.name));

      const res = await fetch("/api/pdf/scan-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "scanned.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert images to PDF");
    }
  }, [canProcess, files, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop camera images here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="image/jpeg,image/png,.jpg,.jpeg,.png"
          multiple
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Selected images</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && files.length > 0}
          >
            Clear
          </button>
        </div>

        {files.length === 0 ? (
          <div className="emptyState">Add at least 1 image to scan.</div>
        ) : (
          <ol className="fileList">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="fileRow">
                <div className="fileMeta">
                  <div className="fileName">{f.name}</div>
                  <div className="fileSize">{Math.ceil(f.size / 1024)} KB</div>
                </div>
                <div className="fileActions">
                  <button
                    type="button"
                    onClick={() => moveFile(i, i - 1)}
                    disabled={i === 0 || isProcessing}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={() => moveFile(i, i + 1)}
                    disabled={i === files.length - 1 || isProcessing}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    disabled={isProcessing}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Creating..." : "Create PDF & Download"}
          </button>
          <div className="helperText">
            Photos will be resized and compressed to reduce PDF size.
          </div>
        </div>
      </section>
    </>
  );
}

function RepairPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processRepair = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/repair", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "repaired.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to repair PDF");
    }
  }, [canProcess, file, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Repair settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">
            Upload a corrupted PDF to attempt repair.
          </div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processRepair}
            disabled={!canProcess}
          >
            {isProcessing ? "Repairing..." : "Repair & Download"}
          </button>
          <div className="helperText">
            Attempts to load and rewrite the PDF. If it's fully unreadable, the
            server will return an error.
          </div>
        </div>
      </section>
    </>
  );
}

function OcrPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processOcr = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/ocr", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "ocr.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to OCR PDF");
    }
  }, [canProcess, file, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">OCR settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">
            Upload a scanned PDF to convert it into searchable text.
          </div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processOcr}
            disabled={!canProcess}
          >
            {isProcessing ? "Running OCR..." : "OCR & Download"}
          </button>
          <div className="helperText">
            Requires Tesseract installed (or set TESSERACT_PATH). Multi-page
            PDFs may take a while.
          </div>
        </div>
      </section>
    </>
  );
}

function RedactPdfPage() {
  const inputRef = useRef(null);
  const canvasRef = useRef(null);
  const wrapperRef = useRef(null);

  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [scale, setScale] = useState(1);

  const [redactionsByPage, setRedactionsByPage] = useState(() => ({}));
  const [dragRect, setDragRect] = useState(null);
  const dragStartRef = useRef(null);

  const canProcess = useMemo(
    () => !!file && Object.keys(redactionsByPage).length > 0 && !isProcessing,
    [file, redactionsByPage, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
      setPdfDoc(null);
      setPageCount(0);
      setActivePage(1);
      setRedactionsByPage({});
      setDragRect(null);
      dragStartRef.current = null;
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setIsDragging(false);
    setIsProcessing(false);
    setError("");
    setPdfDoc(null);
    setPageCount(0);
    setActivePage(1);
    setScale(1);
    setRedactionsByPage({});
    setDragRect(null);
    dragStartRef.current = null;
  }, []);

  const renderPage = useCallback(async () => {
    if (!pdfDoc || !canvasRef.current) return;
    const page = await pdfDoc.getPage(activePage);
    const viewport = page.getViewport({ scale });

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);

    await page.render({ canvasContext: ctx, viewport }).promise;

    const list = redactionsByPage[activePage] || [];
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    for (const r of list) {
      ctx.fillRect(
        r.x * canvas.width,
        r.y * canvas.height,
        r.w * canvas.width,
        r.h * canvas.height,
      );
    }
    if (dragRect) {
      ctx.fillStyle = "rgba(0,0,0,0.20)";
      ctx.fillRect(
        dragRect.x * canvas.width,
        dragRect.y * canvas.height,
        dragRect.w * canvas.width,
        dragRect.h * canvas.height,
      );
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.lineWidth = 2;
      ctx.strokeRect(
        dragRect.x * canvas.width,
        dragRect.y * canvas.height,
        dragRect.w * canvas.width,
        dragRect.h * canvas.height,
      );
    }
    ctx.restore();
  }, [pdfDoc, activePage, scale, redactionsByPage, dragRect]);

  useEffect(() => {
    renderPage();
  }, [renderPage]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!file) return;
      try {
        setError("");
        const buf = await file.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: buf }).promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setPageCount(doc.numPages || 0);
        setActivePage(1);
      } catch (e) {
        if (cancelled) return;
        setError(e?.message || "Failed to load PDF");
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [file]);

  useEffect(() => {
    function onResize() {
      if (!pdfDoc || !wrapperRef.current) return;
      const el = wrapperRef.current;
      const w = Math.max(200, el.clientWidth - 2);
      pdfDoc.getPage(activePage).then((page) => {
        const vp1 = page.getViewport({ scale: 1 });
        const nextScale = w / vp1.width;
        setScale(nextScale);
      });
    }
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [pdfDoc, activePage]);

  const getCanvasPoint = useCallback((evt) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (evt.clientX - rect.left) / rect.width;
    const y = (evt.clientY - rect.top) / rect.height;
    const clampedX = Math.min(1, Math.max(0, x));
    const clampedY = Math.min(1, Math.max(0, y));
    return { x: clampedX, y: clampedY };
  }, []);

  const onMouseDown = useCallback(
    (e) => {
      if (!pdfDoc || isProcessing) return;
      const p = getCanvasPoint(e);
      if (!p) return;
      dragStartRef.current = p;
      setDragRect({ x: p.x, y: p.y, w: 0, h: 0 });
    },
    [pdfDoc, isProcessing, getCanvasPoint],
  );

  const onMouseMove = useCallback(
    (e) => {
      const start = dragStartRef.current;
      if (!start) return;
      const p = getCanvasPoint(e);
      if (!p) return;
      const x1 = Math.min(start.x, p.x);
      const y1 = Math.min(start.y, p.y);
      const x2 = Math.max(start.x, p.x);
      const y2 = Math.max(start.y, p.y);
      setDragRect({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
    },
    [getCanvasPoint],
  );

  const onMouseUp = useCallback(() => {
    const start = dragStartRef.current;
    if (!start || !dragRect) {
      dragStartRef.current = null;
      setDragRect(null);
      return;
    }

    dragStartRef.current = null;
    const minSize = 0.01;
    if (dragRect.w < minSize || dragRect.h < minSize) {
      setDragRect(null);
      return;
    }

    setRedactionsByPage((prev) => {
      const cur = prev[activePage] || [];
      return {
        ...prev,
        [activePage]: [...cur, dragRect],
      };
    });
    setDragRect(null);
  }, [dragRect, activePage]);

  const clearPage = useCallback(() => {
    setRedactionsByPage((prev) => {
      const next = { ...prev };
      delete next[activePage];
      return next;
    });
  }, [activePage]);

  const removeOne = useCallback((page, index) => {
    setRedactionsByPage((prev) => {
      const cur = prev[page] || [];
      const nextList = cur.filter((_, i) => i !== index);
      const next = { ...prev };
      if (nextList.length === 0) {
        delete next[page];
      } else {
        next[page] = nextList;
      }
      return next;
    });
  }, []);

  const processRedact = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const all = [];
      for (const [pageStr, list] of Object.entries(redactionsByPage)) {
        const p = Number(pageStr);
        for (const r of list) {
          all.push({ page: p, x: r.x, y: r.y, w: r.w, h: r.h });
        }
      }

      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("redactions", JSON.stringify(all));

      const res = await fetch("/api/pdf/redact", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "redacted.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to redact PDF");
    }
  }, [canProcess, redactionsByPage, file, reset]);

  const activeList = redactionsByPage[activePage] || [];

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Redact</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {!pdfDoc ? (
          <div className="emptyState">
            Upload a PDF to select redaction areas.
          </div>
        ) : (
          <>
            <div className="actionRow" style={{ gap: 8, alignItems: "center" }}>
              <button
                className="secondary"
                type="button"
                onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                disabled={isProcessing || activePage <= 1}
              >
                Prev
              </button>
              <div className="helperText">
                Page {activePage} / {pageCount}
              </div>
              <button
                className="secondary"
                type="button"
                onClick={() => setActivePage((p) => Math.min(pageCount, p + 1))}
                disabled={isProcessing || activePage >= pageCount}
              >
                Next
              </button>
              <button
                className="textButton"
                type="button"
                onClick={clearPage}
                disabled={isProcessing || activeList.length === 0}
              >
                Clear Page
              </button>
            </div>

            <div ref={wrapperRef} style={{ width: "100%", overflow: "auto" }}>
              <canvas
                ref={canvasRef}
                style={{ width: "100%", display: "block", cursor: "crosshair" }}
                onMouseDown={onMouseDown}
                onMouseMove={onMouseMove}
                onMouseUp={onMouseUp}
                onMouseLeave={onMouseUp}
              />
            </div>

            {activeList.length > 0 ? (
              <div className="panel" style={{ marginTop: 12 }}>
                <div className="panelHeader">
                  <div className="panelTitle">
                    Selected areas (page {activePage})
                  </div>
                </div>
                <div className="fileList">
                  {activeList.map((r, idx) => (
                    <div className="fileRow" key={`${idx}-${r.x}-${r.y}`}>
                      <div className="fileName">
                        #{idx + 1} x:{r.x.toFixed(3)} y:{r.y.toFixed(3)} w:
                        {r.w.toFixed(3)} h:{r.h.toFixed(3)}
                      </div>
                      <button
                        className="danger"
                        type="button"
                        onClick={() => removeOne(activePage, idx)}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="helperText" style={{ marginTop: 8 }}>
                Drag on the page to draw a redaction rectangle.
              </div>
            )}

            <div className="actionRow" style={{ marginTop: 12 }}>
              <button
                className="primary"
                type="button"
                onClick={processRedact}
                disabled={!canProcess}
              >
                {isProcessing ? "Redacting..." : "Redact & Download"}
              </button>
              <div className="helperText">
                This permanently removes content by rasterizing pages.
              </div>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function ComparePdfPage() {
  const inputARef = useRef(null);
  const inputBRef = useRef(null);
  const wrapperRef = useRef(null);
  const canvasRef = useRef(null);

  const [file1, setFile1] = useState(null);
  const [file2, setFile2] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const [diffBlob, setDiffBlob] = useState(null);
  const [diffDoc, setDiffDoc] = useState(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState(1);
  const [scale, setScale] = useState(1);

  const canProcess = useMemo(
    () => !!file1 && !!file2 && !isProcessing,
    [file1, file2, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const onBrowseA = useCallback(() => {
    inputARef.current?.click();
  }, []);

  const onBrowseB = useCallback(() => {
    inputBRef.current?.click();
  }, []);

  const onChangeA = useCallback(
    (e) => {
      const f = normalizeSinglePdf(e.target.files);
      if (!f) {
        setError("Please select a PDF file for PDF #1.");
      } else {
        setError("");
        setFile1(f);
        setDiffBlob(null);
        setDiffDoc(null);
        setPageCount(0);
        setActivePage(1);
      }
      e.target.value = "";
    },
    [normalizeSinglePdf],
  );

  const onChangeB = useCallback(
    (e) => {
      const f = normalizeSinglePdf(e.target.files);
      if (!f) {
        setError("Please select a PDF file for PDF #2.");
      } else {
        setError("");
        setFile2(f);
        setDiffBlob(null);
        setDiffDoc(null);
        setPageCount(0);
        setActivePage(1);
      }
      e.target.value = "";
    },
    [normalizeSinglePdf],
  );

  const reset = useCallback(() => {
    setFile1(null);
    setFile2(null);
    setIsProcessing(false);
    setError("");
    setDiffBlob(null);
    setDiffDoc(null);
    setPageCount(0);
    setActivePage(1);
    setScale(1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadDiff() {
      if (!diffBlob) return;
      try {
        const buf = await diffBlob.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: buf }).promise;
        if (cancelled) return;
        setDiffDoc(doc);
        setPageCount(doc.numPages || 0);
        setActivePage(1);
      } catch (e) {
        if (cancelled) return;
        setError(e?.message || "Failed to load diff PDF");
      }
    }
    loadDiff();
    return () => {
      cancelled = true;
    };
  }, [diffBlob]);

  useEffect(() => {
    function onResize() {
      if (!diffDoc || !wrapperRef.current) return;
      const el = wrapperRef.current;
      const w = Math.max(200, el.clientWidth - 2);
      diffDoc.getPage(activePage).then((page) => {
        const vp1 = page.getViewport({ scale: 1 });
        const nextScale = w / vp1.width;
        setScale(nextScale);
      });
    }
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [diffDoc, activePage]);

  const renderPage = useCallback(async () => {
    if (!diffDoc || !canvasRef.current) return;
    const page = await diffDoc.getPage(activePage);
    const viewport = page.getViewport({ scale });
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
  }, [diffDoc, activePage, scale]);

  useEffect(() => {
    renderPage();
  }, [renderPage]);

  const processCompare = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");
    setDiffBlob(null);
    setDiffDoc(null);
    setPageCount(0);
    setActivePage(1);

    try {
      const formData = new FormData();
      formData.append("file1", file1, file1.name);
      formData.append("file2", file2, file2.name);

      const res = await fetch("/api/pdf/compare", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      setDiffBlob(blob);
      setIsProcessing(false);
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to compare PDFs");
    }
  }, [canProcess, file1, file2]);

  const downloadDiff = useCallback(() => {
    if (!diffBlob) return;
    const url = URL.createObjectURL(diffBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "diff.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [diffBlob]);

  return (
    <>
      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Compare PDFs</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">PDF #1</div>
            <button
              className="secondary"
              type="button"
              onClick={onBrowseA}
              disabled={isProcessing}
            >
              {file1 ? "Change" : "Choose PDF"}
            </button>
            <input
              ref={inputARef}
              className="fileInput"
              type="file"
              accept="application/pdf,.pdf"
              onChange={onChangeA}
            />
            {file1 ? (
              <div className="fieldHelp">Selected: {file1.name}</div>
            ) : null}
          </label>

          <label className="field">
            <div className="fieldLabel">PDF #2</div>
            <button
              className="secondary"
              type="button"
              onClick={onBrowseB}
              disabled={isProcessing}
            >
              {file2 ? "Change" : "Choose PDF"}
            </button>
            <input
              ref={inputBRef}
              className="fileInput"
              type="file"
              accept="application/pdf,.pdf"
              onChange={onChangeB}
            />
            {file2 ? (
              <div className="fieldHelp">Selected: {file2.name}</div>
            ) : null}
          </label>
        </div>

        <div className="actionRow" style={{ marginTop: 8 }}>
          <button
            className="primary"
            type="button"
            onClick={processCompare}
            disabled={!canProcess}
          >
            {isProcessing ? "Comparing..." : "Compare"}
          </button>
          <div className="helperText">
            Generates a diff PDF (side-by-side, differences highlighted).
          </div>
        </div>

        {diffDoc ? (
          <>
            <div
              className="actionRow"
              style={{ gap: 8, alignItems: "center", marginTop: 12 }}
            >
              <button
                className="secondary"
                type="button"
                onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                disabled={isProcessing || activePage <= 1}
              >
                Prev
              </button>
              <div className="helperText">
                Page {activePage} / {pageCount}
              </div>
              <button
                className="secondary"
                type="button"
                onClick={() => setActivePage((p) => Math.min(pageCount, p + 1))}
                disabled={isProcessing || activePage >= pageCount}
              >
                Next
              </button>
              <button
                className="secondary"
                type="button"
                onClick={downloadDiff}
                disabled={!diffBlob}
              >
                Download diff
              </button>
            </div>

            <div
              ref={wrapperRef}
              style={{ width: "100%", overflow: "auto", marginTop: 8 }}
            >
              <canvas
                ref={canvasRef}
                style={{ width: "100%", display: "block" }}
              />
            </div>
          </>
        ) : diffBlob ? (
          <div className="helperText" style={{ marginTop: 8 }}>
            Diff generated. Loading preview...
          </div>
        ) : null}
      </section>
    </>
  );
}

function ExcelToPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSingleExcel = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const ok = name.endsWith(".xls") || name.endsWith(".xlsx");
    return ok ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSingleExcel(incoming);
      if (!f) {
        setError("Please select a .xls or .xlsx file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSingleExcel],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404) return "Feature not available or route missing.";
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/excel-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert Excel to PDF");
    }
  }, [canProcess, file, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop an Excel file here</div>
        <div className="dropzoneHint">or click to select (.xls/.xlsx)</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept=".xls,.xlsx"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one Excel file to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to PDF & Download"}
          </button>
          <div className="helperText">Uses LibreOffice in headless mode.</div>
        </div>
      </section>
    </>
  );
}

function PdfToExcelPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const [statusText, setStatusText] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
    setStatusText("");
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404) return "Feature temporarily unavailable";
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");
    setStatusText("Converting PDF to Excel using intelligent OCR extraction");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/pdf-to-excel", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setStatusText("");
      setError(err?.message || "Excel conversion failed");
    }
  }, [canProcess, file, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {statusText && !error ? (
        <div className="helperText">{statusText}</div>
      ) : null}
      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to XLSX & Download"}
          </button>
          <div className="helperText">Uses intelligent OCR extraction.</div>
        </div>
      </section>
    </>
  );
}

function PptToPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePpt = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const ok = name.endsWith(".ppt") || name.endsWith(".pptx");
    return ok ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePpt(incoming);
      if (!f) {
        setError("Please select a .ppt or .pptx file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePpt],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404)
      return "Feature not available or server route missing";
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/ppt-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "PowerPoint conversion failed");
    }
  }, [canProcess, file, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PowerPoint file here</div>
        <div className="dropzoneHint">or click to select (.ppt/.pptx)</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept=".ppt,.pptx"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">
            Upload one PowerPoint file to convert.
          </div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to PDF & Download"}
          </button>
          <div className="helperText">Uses LibreOffice in headless mode.</div>
        </div>
      </section>
    </>
  );
}

function PdfToPptPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404)
      return "Feature not available or server route missing";
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/pdf-to-ppt", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.pptx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "PowerPoint conversion failed");
    }
  }, [canProcess, file, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to PPTX & Download"}
          </button>
          <div className="helperText">Uses LibreOffice in headless mode.</div>
        </div>
      </section>
    </>
  );
}

function WordToPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSingleWord = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const ok = name.endsWith(".doc") || name.endsWith(".docx");
    return ok ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSingleWord(incoming);
      if (!f) {
        setError("Please select a .doc or .docx file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSingleWord],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404) return "Feature not available or route missing.";
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/word-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert Word to PDF");
    }
  }, [canProcess, file, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a Word file here</div>
        <div className="dropzoneHint">or click to select (.doc/.docx)</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept=".doc,.docx"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one Word document to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to PDF & Download"}
          </button>
          <div className="helperText">
            Requires LibreOffice installed on the server.
          </div>
        </div>
      </section>
    </>
  );
}

function PdfToWordPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const readErrorMessage = useCallback(async (res) => {
    if (res.status === 404) return "Feature not available or route missing.";
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    try {
      if (ct.includes("application/json")) {
        const data = await res.json();
        return data?.message || data?.error || JSON.stringify(data);
      }
      const text = await res.text();
      return text || `Request failed (${res.status})`;
    } catch {
      return `Request failed (${res.status})`;
    }
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);

      const res = await fetch("/api/pdf/pdf-to-word", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error(await readErrorMessage(res));
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "converted.docx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert PDF to Word");
    }
  }, [canProcess, file, readErrorMessage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Convert</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to DOCX & Download"}
          </button>
          <div className="helperText">
            Requires LibreOffice installed on the server.
          </div>
        </div>
      </section>
    </>
  );
}

function ImageToPdfPage() {
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => files.length >= 1 && !isProcessing,
    [files.length, isProcessing],
  );

  const normalizeImageFiles = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    return list.filter((f) => {
      if (!f) return false;
      const name = (f.name || "").toLowerCase();
      const type = (f.type || "").toLowerCase();
      return (
        type === "image/jpeg" ||
        type === "image/jpg" ||
        type === "image/png" ||
        name.endsWith(".jpg") ||
        name.endsWith(".jpeg") ||
        name.endsWith(".png")
      );
    });
  }, []);

  const addFiles = useCallback(
    (incoming) => {
      const next = normalizeImageFiles(incoming);
      if (next.length === 0) {
        setError("Please select JPG/PNG images only.");
        return;
      }
      setError("");
      setFiles((prev) => [...prev, ...next]);
    },
    [normalizeImageFiles],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      addFiles(e.target.files);
      e.target.value = "";
    },
    [addFiles],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      addFiles(e.dataTransfer.files);
    },
    [addFiles],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const removeFile = useCallback((index) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const moveFile = useCallback((from, to) => {
    setFiles((prev) => {
      if (to < 0 || to >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[from];
      copy[from] = copy[to];
      copy[to] = tmp;
      return copy;
    });
  }, []);

  const reset = useCallback(() => {
    setFiles([]);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      files.forEach((f) => formData.append("images", f, f.name));

      const res = await fetch("/api/pdf/image-to-pdf", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "images.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert images to PDF");
    }
  }, [canProcess, files, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop JPG/PNG images here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="image/jpeg,image/png,.jpg,.jpeg,.png"
          multiple
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Selected images</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && files.length > 0}
          >
            Clear
          </button>
        </div>

        {files.length === 0 ? (
          <div className="emptyState">Add at least 1 image to convert.</div>
        ) : (
          <ol className="fileList">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="fileRow">
                <div className="fileMeta">
                  <div className="fileName">{f.name}</div>
                  <div className="fileSize">{Math.ceil(f.size / 1024)} KB</div>
                </div>
                <div className="fileActions">
                  <button
                    type="button"
                    onClick={() => moveFile(i, i - 1)}
                    disabled={i === 0 || isProcessing}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    onClick={() => moveFile(i, i + 1)}
                    disabled={i === files.length - 1 || isProcessing}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFile(i)}
                    disabled={isProcessing}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ol>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing ? "Converting..." : "Convert to PDF & Download"}
          </button>
          <div className="helperText">Images will be placed on A4 pages.</div>
        </div>
      </section>
    </>
  );
}

function PdfToImagePage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [format, setFormat] = useState("png");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const process = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("format", format);

      const res = await fetch("/api/pdf/pdf-to-image", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "images.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to convert PDF to images");
    }
  }, [canProcess, file, format, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Export</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Format</div>
            <select
              className="select"
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              disabled={isProcessing}
            >
              <option value="png">PNG</option>
              <option value="jpg">JPG</option>
            </select>
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to convert.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={process}
            disabled={!canProcess}
          >
            {isProcessing
              ? "Converting..."
              : "Convert to Images & Download ZIP"}
          </button>
          <div className="helperText">
            Output will be a ZIP containing images per page.
          </div>
        </div>
      </section>
    </>
  );
}

function ExtractPagesPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pagesSpec, setPagesSpec] = useState("1,3,5-7");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !!pagesSpec.trim() && !isProcessing,
    [file, pagesSpec, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
    setPagesSpec("1,3,5-7");
  }, []);

  const processExtract = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("pages", pagesSpec);

      const res = await fetch("/api/pdf/extract-pages", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "extracted-pages.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to extract pages");
    }
  }, [canProcess, file, pagesSpec, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Extract settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Pages</div>
            <input
              className="textInput"
              value={pagesSpec}
              onChange={(e) => setPagesSpec(e.target.value)}
              disabled={isProcessing}
              placeholder="1,3,5-7"
            />
            <div className="fieldHelp">Format hint: 1,3,5-7</div>
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to extract pages.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processExtract}
            disabled={!canProcess}
          >
            {isProcessing ? "Extracting..." : "Extract Pages & Download"}
          </button>
          <div className="helperText">
            Extract selected pages into a new PDF.
          </div>
        </div>
      </section>
    </>
  );
}

function RemovePagesPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [pagesSpec, setPagesSpec] = useState("1,3,5-7");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !!pagesSpec.trim() && !isProcessing,
    [file, pagesSpec, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
    setPagesSpec("1,3,5-7");
  }, []);

  const processRemove = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("pages", pagesSpec);

      const res = await fetch("/api/pdf/remove-pages", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "removed-pages.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to remove pages");
    }
  }, [canProcess, file, pagesSpec, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Remove settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Pages to remove</div>
            <input
              className="textInput"
              value={pagesSpec}
              onChange={(e) => setPagesSpec(e.target.value)}
              disabled={isProcessing}
              placeholder="1,3,5-7"
            />
            <div className="fieldHelp">Format hint: 1,3,5-7</div>
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to remove pages.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processRemove}
            disabled={!canProcess}
          >
            {isProcessing ? "Removing..." : "Remove Pages & Download"}
          </button>
          <div className="helperText">Remove selected pages from the PDF.</div>
        </div>
      </section>
    </>
  );
}

function RotatePdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [angle, setAngle] = useState("90");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !!angle && !isProcessing,
    [file, angle, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setAngle("90");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processRotate = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("angle", angle);

      const res = await fetch("/api/pdf/rotate", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "rotated.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to rotate PDF");
    }
  }, [canProcess, file, angle, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Rotation settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Angle</div>
            <select
              className="select"
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
              disabled={isProcessing}
            >
              <option value="90">90° clockwise</option>
              <option value="180">180°</option>
              <option value="270">270° clockwise</option>
            </select>
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to rotate.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processRotate}
            disabled={!canProcess}
          >
            {isProcessing ? "Rotating..." : "Rotate & Download"}
          </button>
          <div className="helperText">
            Rotate all pages by the selected angle.
          </div>
        </div>
      </section>
    </>
  );
}

function PageNumbersPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [position, setPosition] = useState("bottom-center");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !!position && !isProcessing,
    [file, position, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setPosition("bottom-center");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processAddNumbers = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("position", position);

      const res = await fetch("/api/pdf/page-numbers", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "page-numbers.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to add page numbers");
    }
  }, [canProcess, file, position, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Page number settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Position</div>
            <select
              className="select"
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              disabled={isProcessing}
            >
              <option value="bottom-left">Bottom Left</option>
              <option value="bottom-center">Bottom Center</option>
              <option value="bottom-right">Bottom Right</option>
              <option value="top-left">Top Left</option>
              <option value="top-center">Top Center</option>
              <option value="top-right">Top Right</option>
            </select>
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to add page numbers.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processAddNumbers}
            disabled={!canProcess}
          >
            {isProcessing ? "Processing..." : "Add Page Numbers & Download"}
          </button>
          <div className="helperText">Add page numbers to each page.</div>
        </div>
      </section>
    </>
  );
}

function WatermarkPdfPage() {
  const pdfInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [wmImage, setWmImage] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [text, setText] = useState("CONFIDENTIAL");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && (!text.trim() ? !!wmImage : true) && !isProcessing,
    [file, text, wmImage, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const normalizeSingleImage = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isImg =
      (first.type || "").startsWith("image/") ||
      name.endsWith(".png") ||
      name.endsWith(".jpg") ||
      name.endsWith(".jpeg");
    return isImg ? first : null;
  }, []);

  const setSinglePdf = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowsePdf = useCallback(() => {
    if (!pdfInputRef.current) return;
    pdfInputRef.current.click();
  }, []);

  const onPdfChange = useCallback(
    (e) => {
      setSinglePdf(e.target.files);
      e.target.value = "";
    },
    [setSinglePdf],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSinglePdf(e.dataTransfer.files);
    },
    [setSinglePdf],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const onBrowseImage = useCallback(() => {
    if (!imageInputRef.current) return;
    imageInputRef.current.click();
  }, []);

  const onImageChange = useCallback(
    (e) => {
      const img = normalizeSingleImage(e.target.files);
      if (!img) {
        setError("Please select a PNG or JPG image.");
      } else {
        setError("");
        setWmImage(img);
      }
      e.target.value = "";
    },
    [normalizeSingleImage],
  );

  const clearImage = useCallback(() => {
    setWmImage(null);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setWmImage(null);
    setText("CONFIDENTIAL");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processWatermark = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      if (text.trim()) {
        formData.append("text", text);
      }
      if (wmImage) {
        formData.append("image", wmImage, wmImage.name);
      }

      const res = await fetch("/api/pdf/watermark", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "watermarked.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to watermark PDF");
    }
  }, [canProcess, file, text, wmImage, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowsePdf}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={pdfInputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onPdfChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Watermark settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Watermark text</div>
            <input
              className="textInput"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={isProcessing}
              placeholder="CONFIDENTIAL"
            />
            <div className="fieldHelp">
              Leave blank if you want to use image watermark only.
            </div>
          </label>

          <label className="field">
            <div className="fieldLabel">Watermark image (optional)</div>
            <div className="actionRow" style={{ gap: 8 }}>
              <button
                className="secondary"
                type="button"
                onClick={onBrowseImage}
                disabled={isProcessing}
              >
                {wmImage ? "Change image" : "Choose image"}
              </button>
              {wmImage ? (
                <button
                  className="textButton"
                  type="button"
                  onClick={clearImage}
                  disabled={isProcessing}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <input
              ref={imageInputRef}
              className="fileInput"
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              onChange={onImageChange}
            />
            {wmImage ? (
              <div className="fieldHelp">Selected: {wmImage.name}</div>
            ) : (
              <div className="fieldHelp">Supported: PNG, JPG</div>
            )}
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to watermark.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processWatermark}
            disabled={!canProcess}
          >
            {isProcessing ? "Applying..." : "Watermark & Download"}
          </button>
          <div className="helperText">
            Adds a semi-transparent diagonal watermark on each page.
          </div>
        </div>
      </section>
    </>
  );
}

function CropPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [top, setTop] = useState("20");
  const [right, setRight] = useState("20");
  const [bottom, setBottom] = useState("20");
  const [left, setLeft] = useState("20");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setTop("20");
    setRight("20");
    setBottom("20");
    setLeft("20");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processCrop = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("top", top);
      formData.append("right", right);
      formData.append("bottom", bottom);
      formData.append("left", left);

      const res = await fetch("/api/pdf/crop", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "cropped.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to crop PDF");
    }
  }, [canProcess, file, top, right, bottom, left, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Crop margins</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Top</div>
            <input
              className="textInput"
              type="number"
              step="1"
              value={top}
              onChange={(e) => setTop(e.target.value)}
              disabled={isProcessing}
            />
          </label>
          <label className="field">
            <div className="fieldLabel">Right</div>
            <input
              className="textInput"
              type="number"
              step="1"
              value={right}
              onChange={(e) => setRight(e.target.value)}
              disabled={isProcessing}
            />
          </label>
          <label className="field">
            <div className="fieldLabel">Bottom</div>
            <input
              className="textInput"
              type="number"
              step="1"
              value={bottom}
              onChange={(e) => setBottom(e.target.value)}
              disabled={isProcessing}
            />
          </label>
          <label className="field">
            <div className="fieldLabel">Left</div>
            <input
              className="textInput"
              type="number"
              step="1"
              value={left}
              onChange={(e) => setLeft(e.target.value)}
              disabled={isProcessing}
            />
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to crop.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processCrop}
            disabled={!canProcess}
          >
            {isProcessing ? "Cropping..." : "Crop & Download"}
          </button>
          <div className="helperText">
            Margins are in PDF points (72 points = 1 inch).
          </div>
        </div>
      </section>
    </>
  );
}

function UnlockPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [password, setPassword] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setPassword("");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processUnlock = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("password", password);

      const res = await fetch("/api/pdf/unlock", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "unlocked.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to unlock PDF");
    }
  }, [canProcess, file, password, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Unlock settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Password</div>
            <input
              className="textInput"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isProcessing}
              placeholder="Enter password (leave empty if none)"
            />
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">
            Upload one password-protected PDF to unlock.
          </div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processUnlock}
            disabled={!canProcess}
          >
            {isProcessing ? "Unlocking..." : "Unlock & Download"}
          </button>
          <div className="helperText">
            Removes password protection from the PDF.
          </div>
        </div>
      </section>
    </>
  );
}

function ProtectPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [password, setPassword] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !!password.trim() && !isProcessing,
    [file, password, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setPassword("");
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processProtect = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("password", password);

      const res = await fetch("/api/pdf/protect", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "protected.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to protect PDF");
    }
  }, [canProcess, file, password, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Protect settings</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Password</div>
            <input
              className="textInput"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isProcessing}
              placeholder="Set a password"
            />
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">
            Upload one PDF to protect with a password.
          </div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processProtect}
            disabled={!canProcess}
          >
            {isProcessing ? "Protecting..." : "Protect & Download"}
          </button>
          <div className="helperText">Adds password protection to the PDF.</div>
        </div>
      </section>
    </>
  );
}

function SignPdfPage() {
  const pdfInputRef = useRef(null);
  const sigInputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [signature, setSignature] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !!signature && !isProcessing,
    [file, signature, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const normalizeSingleImage = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isImg =
      (first.type || "").startsWith("image/") ||
      name.endsWith(".png") ||
      name.endsWith(".jpg") ||
      name.endsWith(".jpeg");
    return isImg ? first : null;
  }, []);

  const setSinglePdf = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowsePdf = useCallback(() => {
    if (!pdfInputRef.current) return;
    pdfInputRef.current.click();
  }, []);

  const onPdfChange = useCallback(
    (e) => {
      setSinglePdf(e.target.files);
      e.target.value = "";
    },
    [setSinglePdf],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSinglePdf(e.dataTransfer.files);
    },
    [setSinglePdf],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const onBrowseSig = useCallback(() => {
    if (!sigInputRef.current) return;
    sigInputRef.current.click();
  }, []);

  const onSigChange = useCallback(
    (e) => {
      const img = normalizeSingleImage(e.target.files);
      if (!img) {
        setError("Please select a PNG or JPG signature image.");
      } else {
        setError("");
        setSignature(img);
      }
      e.target.value = "";
    },
    [normalizeSingleImage],
  );

  const clearSig = useCallback(() => {
    setSignature(null);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setSignature(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processSign = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("signature", signature, signature.name);

      const res = await fetch("/api/pdf/sign", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const t = await res.text();
        throw new Error(t || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "signed.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to sign PDF");
    }
  }, [canProcess, file, signature, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowsePdf}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={pdfInputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onPdfChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Signature</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Signature image</div>
            <div className="actionRow" style={{ gap: 8 }}>
              <button
                className="secondary"
                type="button"
                onClick={onBrowseSig}
                disabled={isProcessing}
              >
                {signature ? "Change image" : "Choose image"}
              </button>
              {signature ? (
                <button
                  className="textButton"
                  type="button"
                  onClick={clearSig}
                  disabled={isProcessing}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <input
              ref={sigInputRef}
              className="fileInput"
              type="file"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              onChange={onSigChange}
            />
            {signature ? (
              <div className="fieldHelp">Selected: {signature.name}</div>
            ) : (
              <div className="fieldHelp">Supported: PNG, JPG</div>
            )}
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to sign.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processSign}
            disabled={!canProcess}
          >
            {isProcessing ? "Signing..." : "Sign & Download"}
          </button>
          <div className="helperText">
            Places the signature on the last page (bottom-right).
          </div>
        </div>
      </section>
    </>
  );
}

function SplitPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [mode, setMode] = useState("all");
  const [ranges, setRanges] = useState("1-3,4-6");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
  }, []);

  const processSplit = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("mode", mode);
      if (mode === "ranges") {
        formData.append("ranges", ranges);
      }

      const res = await fetch("/api/pdf/split", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = url;
      a.download = "split-result.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      reset();
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to split PDF");
    }
  }, [canProcess, file, mode, ranges, reset]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Split options</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Mode</div>
            <select
              className="select"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              disabled={isProcessing}
            >
              <option value="all">Split all pages</option>
              <option value="ranges">Split by ranges</option>
            </select>
          </label>

          <label
            className={`field ${mode === "ranges" ? "" : "fieldDisabled"}`}
          >
            <div className="fieldLabel">Ranges</div>
            <input
              className="textInput"
              value={ranges}
              onChange={(e) => setRanges(e.target.value)}
              disabled={mode !== "ranges" || isProcessing}
              placeholder="1-3,4-6"
            />
            <div className="fieldHelp">
              Example: 1-3,4-6 (pages are 1-based)
            </div>
          </label>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to split.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processSplit}
            disabled={!canProcess}
          >
            {isProcessing ? "Splitting..." : "Split & Download ZIP"}
          </button>
          <div className="helperText">
            Output will be a ZIP containing PDFs.
          </div>
        </div>
      </section>
    </>
  );
}

function CompressPdfPage() {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [level, setLevel] = useState("medium");
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const [resultBlob, setResultBlob] = useState(null);

  const canProcess = useMemo(
    () => !!file && !isProcessing,
    [file, isProcessing],
  );

  const normalizeSinglePdf = useCallback((incoming) => {
    const list = Array.from(incoming || []);
    const first = list[0];
    if (!first) return null;
    const name = (first.name || "").toLowerCase();
    const isPdf = first.type === "application/pdf" || name.endsWith(".pdf");
    return isPdf ? first : null;
  }, []);

  const setSingleFile = useCallback(
    (incoming) => {
      const f = normalizeSinglePdf(incoming);
      if (!f) {
        setError("Please select a PDF file.");
        return;
      }
      setError("");
      setResultBlob(null);
      setFile(f);
    },
    [normalizeSinglePdf],
  );

  const onBrowse = useCallback(() => {
    if (!inputRef.current) return;
    inputRef.current.click();
  }, []);

  const onInputChange = useCallback(
    (e) => {
      setSingleFile(e.target.files);
      e.target.value = "";
    },
    [setSingleFile],
  );

  const onDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      setSingleFile(e.dataTransfer.files);
    },
    [setSingleFile],
  );

  const onDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const onDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const onDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const reset = useCallback(() => {
    setFile(null);
    setError("");
    setIsProcessing(false);
    setIsDragging(false);
    setResultBlob(null);
  }, []);

  const processCompress = useCallback(async () => {
    if (!canProcess) return;
    setIsProcessing(true);
    setError("");
    setResultBlob(null);

    try {
      const formData = new FormData();
      formData.append("file", file, file.name);
      formData.append("level", level);

      const res = await fetch("/api/pdf/compress", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `Request failed (${res.status})`);
      }

      const blob = await res.blob();
      setResultBlob(blob);
      setIsProcessing(false);
    } catch (err) {
      setIsProcessing(false);
      setError(err?.message || "Failed to compress PDF");
    }
  }, [canProcess, file, level]);

  const downloadResult = useCallback(() => {
    if (!resultBlob) return;

    const url = URL.createObjectURL(resultBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file ? `compressed-${file.name}` : "compressed.pdf";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [file, resultBlob]);

  return (
    <>
      <section
        className={`dropzone ${isDragging ? "dropzoneActive" : ""}`}
        onClick={onBrowse}
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        role="button"
        tabIndex={0}
      >
        <div className="dropzoneTitle">Drag & drop a PDF file here</div>
        <div className="dropzoneHint">or click to select</div>
        <input
          ref={inputRef}
          className="fileInput"
          type="file"
          accept="application/pdf,.pdf"
          onChange={onInputChange}
        />
      </section>

      {error ? <div className="errorBanner">{error}</div> : null}

      <section className="panel">
        <div className="panelHeader">
          <div className="panelTitle">Compression</div>
          <button
            className="textButton"
            type="button"
            onClick={reset}
            disabled={isProcessing && !!file}
          >
            Clear
          </button>
        </div>

        <div className="formGrid">
          <label className="field">
            <div className="fieldLabel">Level</div>
            <select
              className="select"
              value={level}
              onChange={(e) => {
                setLevel(e.target.value);
                setResultBlob(null);
              }}
              disabled={isProcessing}
            >
              <option value="low">Low (largest output)</option>
              <option value="medium">Medium</option>
              <option value="high">High (smallest output)</option>
            </select>
          </label>

          <div className="field">
            <div className="fieldLabel">Size</div>
            {file ? (
              <div className="fieldHelp">
                Before: {Math.ceil(file.size / 1024)} KB
                <br />
                After:{" "}
                {resultBlob ? Math.ceil(resultBlob.size / 1024) + " KB" : "—"}
              </div>
            ) : (
              <div className="fieldHelp">Upload a PDF to see sizes.</div>
            )}
          </div>
        </div>

        {file ? (
          <div className="selectedSingle">
            <div className="fileName">{file.name}</div>
            <div className="fileSize">{Math.ceil(file.size / 1024)} KB</div>
          </div>
        ) : (
          <div className="emptyState">Upload one PDF to compress.</div>
        )}

        <div className="actionRow">
          <button
            className="primary"
            type="button"
            onClick={processCompress}
            disabled={!canProcess}
          >
            {isProcessing ? "Compressing..." : "Compress"}
          </button>
          <div className="helperText">
            {resultBlob ? (
              <button type="button" onClick={downloadResult}>
                Download Compressed PDF
              </button>
            ) : (
              "After compression, download will be available here."
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function App() {
  const [activeTool, setActiveTool] = useState("dashboard");
  const [authToken, setAuthToken] = useState(() => getStoredToken());
  const isAuthed = !!authToken;

  // Sync auth state from localStorage on mount and across tabs
  useEffect(() => {
    const syncAuth = () => {
      const stored = getStoredToken();
      if (stored && stored !== authToken) {
        setAuthToken(stored);
      }
    };
    syncAuth();
    window.addEventListener("storage", syncAuth);
    return () => window.removeEventListener("storage", syncAuth);
  }, [authToken]);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState("login");
  const pendingAuthRef = useRef(null);
  const [verifyEmailToken, setVerifyEmailToken] = useState("");

  const [toast, setToast] = useState({ title: "", message: "" });
  const toastTimerRef = useRef(null);

  const icons = useMemo(() => Icons(), []);

  const activeTitle = TOOL_LABELS[activeTool] || "PDF Tools";

  const openAuthModal = useCallback((tab) => {
    setAuthModalTab(tab === "signup" ? "signup" : "login");
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    const p = pendingAuthRef.current;
    pendingAuthRef.current = null;
    if (p && p.reject) {
      p.reject(new Error("AUTH_REQUIRED"));
    }
  }, []);

  const ensureAuthenticated = useCallback(
    async (preferTab) => {
      if (isAuthenticated()) return true;

      const existing = pendingAuthRef.current;
      if (existing && existing.promise) {
        openAuthModal(preferTab);
        return await existing.promise;
      }

      const promise = new Promise((resolve, reject) => {
        pendingAuthRef.current = { resolve, reject, promise: null };
        openAuthModal(preferTab);
      });
      pendingAuthRef.current = { ...(pendingAuthRef.current || {}), promise };
      return await promise;
    },
    [openAuthModal],
  );

  const syncToolFromPath = useCallback(() => {
    const path = window.location.pathname || "/";
    if (path === "/verify-email") {
      const qs = new URLSearchParams(window.location.search || "");
      setVerifyEmailToken(qs.get("token") || "");
      setActiveTool("verifyEmail");
      return;
    }
    if (path === "/login") {
      window.history.replaceState({}, "", "/dashboard");
      setActiveTool("dashboard");
      openAuthModal("login");
      return;
    }
    if (path === "/register") {
      window.history.replaceState({}, "", "/dashboard");
      setActiveTool("dashboard");
      openAuthModal("signup");
      return;
    }
    if (path === "/editor") {
      setActiveTool("edit");
      return;
    }
    if (path === "/txt-to-pdf") {
      setActiveTool("txtToPdf");
      return;
    }
    if (path === "/pdf-to-txt") {
      setActiveTool("pdfToTxt");
      return;
    }
    if (path === "/pricing") {
      setActiveTool("pricing");
      return;
    }
    if (path === "/security") {
      setActiveTool("security");
      return;
    }
    if (path === "/features") {
      setActiveTool("features");
      return;
    }
    if (path === "/about") {
      setActiveTool("about");
      return;
    }
    if (path === "/contact") {
      setActiveTool("contact");
      return;
    }
    if (path === "/help") {
      setActiveTool("help");
      return;
    }
    if (path === "/language") {
      setActiveTool("language");
      return;
    }
    if (path === "/" || path === "/dashboard") {
      setActiveTool("dashboard");
    }
  }, [openAuthModal]);

  useEffect(() => {
    syncToolFromPath();
    window.addEventListener("popstate", syncToolFromPath);
    return () => window.removeEventListener("popstate", syncToolFromPath);
  }, [syncToolFromPath]);

  const setToolWithRoute = useCallback((toolId) => {
    const next = toolId || "dashboard";
    if (next === "edit") {
      if (window.location.pathname !== "/editor") {
        window.history.pushState({}, "", "/editor");
      }
      setActiveTool("edit");
      return;
    }
    if (next === "txtToPdf") {
      if (window.location.pathname !== "/txt-to-pdf") {
        window.history.pushState({}, "", "/txt-to-pdf");
      }
      setActiveTool("txtToPdf");
      return;
    }
    if (next === "pdfToTxt") {
      if (window.location.pathname !== "/pdf-to-txt") {
        window.history.pushState({}, "", "/pdf-to-txt");
      }
      setActiveTool("pdfToTxt");
      return;
    }
    if (
      next === "pricing" ||
      next === "security" ||
      next === "features" ||
      next === "about" ||
      next === "contact" ||
      next === "help" ||
      next === "language"
    ) {
      const path = `/${next}`;
      if (window.location.pathname !== path) {
        window.history.pushState({}, "", path);
      }
      setActiveTool(next);
      return;
    }
    if (
      window.location.pathname !== "/" &&
      window.location.pathname !== "/dashboard"
    ) {
      window.history.pushState({}, "", "/dashboard");
    }
    setActiveTool(next);
  }, []);

  const onNavigate = useCallback(
    (path) => {
      const p = String(path || "/dashboard");
      if (p === "/editor") {
        setToolWithRoute("edit");
        return;
      }
      if (p === "/txt-to-pdf") {
        setToolWithRoute("txtToPdf");
        return;
      }
      if (p === "/pdf-to-txt") {
        setToolWithRoute("pdfToTxt");
        return;
      }
      if (p === "/pricing") {
        setToolWithRoute("pricing");
        return;
      }
      if (p === "/security") {
        setToolWithRoute("security");
        return;
      }
      if (p === "/features") {
        setToolWithRoute("features");
        return;
      }
      if (p === "/about") {
        setToolWithRoute("about");
        return;
      }
      if (p === "/contact") {
        setToolWithRoute("contact");
        return;
      }
      if (p === "/help") {
        setToolWithRoute("help");
        return;
      }
      setToolWithRoute("dashboard");
    },
    [setToolWithRoute],
  );

  const closeToast = useCallback(() => {
    setToast({ title: "", message: "" });
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback((title, message) => {
    const t = String(title || "");
    const m = String(message || "");
    setToast({ title: t, message: m });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast({ title: "", message: "" });
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const doLogin = useCallback((token) => {
    const t = String(token || "").trim();
    setAuthToken(t);
    setStoredToken(t);
    setAuthModalOpen(false);

    const p = pendingAuthRef.current;
    pendingAuthRef.current = null;
    if (p && p.resolve) {
      p.resolve(true);
    }
  }, []);

  const doLogout = useCallback(() => {
    setAuthToken("");
    setStoredToken("");
  }, []);

  const openLoginModal = useCallback(() => {
    openAuthModal("login");
  }, [openAuthModal]);

  const openRegisterModal = useCallback(() => {
    openAuthModal("signup");
  }, [openAuthModal]);

  useEffect(() => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input?.url || "";
      if (!url.startsWith("/api/pdf")) return original(input, init);

      let token = getStoredToken();
      if (!token) {
        await ensureAuthenticated("login");
        token = getStoredToken();
        if (!token) throw new Error("AUTH_REQUIRED");
      }

      const headers = new Headers((init && init.headers) || undefined);
      if (!headers.has("Authorization")) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      return original(input, { ...(init || {}), headers });
    };
    return () => {
      window.fetch = original;
    };
  }, [ensureAuthenticated]);

  const openEditorRoute = useCallback(() => {
    setToolWithRoute("edit");
  }, [setToolWithRoute]);

  return (
    <div className="app">
      <NavBar
        activeTool={activeTool}
        setActiveTool={setToolWithRoute}
        isAuthed={isAuthed}
        onLogout={doLogout}
        onLoginClick={openLoginModal}
        onRegisterClick={openRegisterModal}
        onNavigate={onNavigate}
        onShowToast={showToast}
      />

      <main className="content">
        {activeTool === "verifyEmail" ? (
          <VerifyEmailPage
            token={verifyEmailToken}
            onAuthed={doLogin}
            onDone={() => setToolWithRoute("dashboard")}
          />
        ) : activeTool === "dashboard" ? (
          <div
            className="pageHero pageHeroEditor"
            onClick={openEditorRoute}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openEditorRoute();
              }
            }}
          >
            <div className="pageHeroTitle pageHeroTitleRow">
              <span className="pageHeroTitleIcon">{icons.edit}</span>
              PDF Editor
            </div>
            <div className="pageHeroSub">
              Edit PDFs directly like Sejda – add text, images & annotations.
            </div>
          </div>
        ) : (
          <div className="pageHero">
            <div className="pageHeroTitle">{activeTitle}</div>
            <div className="pageHeroSub">
              iLovePDF-style tools with a modern neumorphic UI.
            </div>
          </div>
        )}
        {activeTool === "dashboard" ? (
          <ToolsDashboard onSelectTool={setToolWithRoute} />
        ) : activeTool === "pricing" ? (
          <InfoPage
            title="Pricing"
            subtitle="Pricing page is under development."
            onBack={() => setToolWithRoute("dashboard")}
          />
        ) : activeTool === "security" ? (
          <InfoPage
            title="Security"
            subtitle="Security details page is under development."
            onBack={() => setToolWithRoute("dashboard")}
          />
        ) : activeTool === "features" ? (
          <InfoPage
            title="Features"
            subtitle="Features page is under development."
            onBack={() => setToolWithRoute("dashboard")}
          />
        ) : activeTool === "about" ? (
          <AboutPage onStart={() => setToolWithRoute("dashboard")} />
        ) : activeTool === "contact" ? (
          <ContactPage />
        ) : activeTool === "help" ? (
          <InfoPage
            title="Help"
            subtitle="Help page is under development."
            onBack={() => setToolWithRoute("dashboard")}
          />
        ) : activeTool === "language" ? (
          <InfoPage
            title="Language"
            subtitle="Language selection is under development."
            onBack={() => setToolWithRoute("dashboard")}
          />
        ) : activeTool === "merge" ? (
          <MergePdfPage />
        ) : activeTool === "organize" ? (
          <OrganizePdfPage />
        ) : activeTool === "redact" ? (
          <RedactPdfPage />
        ) : activeTool === "edit" ? (
          <EditPdfPage />
        ) : activeTool === "compare" ? (
          <ComparePdfPage />
        ) : activeTool === "ocr" ? (
          <OcrPdfPage />
        ) : activeTool === "toPdfa" ? (
          <ToPdfaPage />
        ) : activeTool === "htmlToPdf" ? (
          <HtmlToPdfPage />
        ) : activeTool === "txtToPdf" ? (
          <TxtToPdfPage onToast={showToast} />
        ) : activeTool === "repair" ? (
          <RepairPdfPage />
        ) : activeTool === "extractPages" ? (
          <ExtractPagesPage />
        ) : activeTool === "removePages" ? (
          <RemovePagesPage />
        ) : activeTool === "rotate" ? (
          <RotatePdfPage />
        ) : activeTool === "pageNumbers" ? (
          <PageNumbersPage />
        ) : activeTool === "watermark" ? (
          <WatermarkPdfPage />
        ) : activeTool === "crop" ? (
          <CropPdfPage />
        ) : activeTool === "unlock" ? (
          <UnlockPdfPage />
        ) : activeTool === "protect" ? (
          <ProtectPdfPage />
        ) : activeTool === "sign" ? (
          <SignPdfPage />
        ) : activeTool === "split" ? (
          <SplitPdfPage />
        ) : activeTool === "compress" ? (
          <CompressPdfPage />
        ) : activeTool === "imageToPdf" ? (
          <ImageToPdfPage />
        ) : activeTool === "scanToPdf" ? (
          <ScanToPdfPage />
        ) : activeTool === "pdfToImage" ? (
          <PdfToImagePage />
        ) : activeTool === "wordToPdf" ? (
          <WordToPdfPage />
        ) : activeTool === "pdfToWord" ? (
          <PdfToWordPage />
        ) : activeTool === "excelToPdf" ? (
          <ExcelToPdfPage />
        ) : activeTool === "pdfToExcel" ? (
          <PdfToExcelPage />
        ) : activeTool === "pptToPdf" ? (
          <PptToPdfPage />
        ) : activeTool === "pdfToTxt" ? (
          <PdfToTxtPage onToast={showToast} />
        ) : (
          <PdfToPptPage />
        )}
      </main>

      <AuthModal
        open={authModalOpen}
        tab={authModalTab}
        onTabChange={setAuthModalTab}
        onClose={closeAuthModal}
        onAuthed={doLogin}
      />

      <Toast title={toast.title} message={toast.message} onClose={closeToast} />

      <Footer onNavigate={onNavigate} />
    </div>
  );
}

export default App;
