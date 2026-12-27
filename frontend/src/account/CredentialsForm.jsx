import React, { useEffect, useId, useRef, useState } from "react";
import { CircleCheck, Eye, EyeOff } from "lucide-react";

const serviceError = "The account service is unavailable. Try again shortly.";

function responseError(status, registering) {
  if (status === 401) return "Check your email and password and try again.";
  if (status === 409) return "This email already has an account. Sign in instead.";
  if (status === 422) {
    return registering
      ? "Enter a valid email and a password of 15 to 128 characters."
      : "Enter a valid email and your password.";
  }
  if (status === 429) return "Too many attempts. Wait a moment and try again.";
  return serviceError;
}

export function CredentialsForm({ mode, onAuthenticated }) {
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState(null);
  const [pending, setPending] = useState(false);
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");
  const request = useRef(null);
  const emailInput = useRef(null);
  const passwordInput = useRef(null);
  const passwordId = useId();
  const hintId = `${passwordId}-hint`;
  const registering = mode === "register";
  const passwordReady = registering && password.length >= 15 && password.length <= 128 && Boolean(password.trim());

  useEffect(() => () => request.current?.abort(), []);

  function showError(message, field = null) {
    setError(message);
    setErrorField(field);
  }

  function clearError() {
    if (!error) return;
    setError("");
    setErrorField(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (request.current) return;

    const fields = new FormData(event.currentTarget);
    const email = fields.get("email").trim();
    const submittedPassword = fields.get("password");
    const length = [...submittedPassword].length;

    if (!email) {
      showError("Enter your email address.", "email");
      emailInput.current.focus();
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showError("Enter a valid email address.", "email");
      emailInput.current.focus();
      return;
    }

    if (!submittedPassword) {
      showError(registering ? "Use 15 to 128 characters for your password." : "Enter your password.", "password");
      passwordInput.current.focus();
      return;
    }

    if (length > 128 || (registering && (length < 15 || !submittedPassword.trim()))) {
      showError(
        registering
          ? "Use 15 to 128 characters and avoid a password made only of spaces."
          : "Use no more than 128 characters.",
        "password",
      );
      passwordInput.current.focus();
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    clearError();

    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: submittedPassword }),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);

      if (controller.signal.aborted) return;
      if (response.ok && typeof result?.access_token === "string" && result.access_token) {
        onAuthenticated({ email, token: result.access_token });
      } else {
        showError(
          responseError(response.status, registering),
          response.status === 409 || response.status === 422 ? "email" : response.status === 401 ? "password" : null,
        );
        if (response.status === 422) emailInput.current.focus();
        if (response.status === 409) emailInput.current.select();
        if (response.status === 401) passwordInput.current.focus();
      }
    } catch {
      if (!controller.signal.aborted) showError(serviceError);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const VisibilityIcon = visible ? EyeOff : Eye;

  return (
    <form className="account-form" onSubmit={submit} onInput={clearError} aria-busy={pending} noValidate>
      <label>Email
        <input ref={emailInput} name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} readOnly={pending} required aria-invalid={errorField === "email" || undefined} />
      </label>
      <div className="credential-field">
        <label htmlFor={passwordId}>Password</label>
        <div className="password-field">
          <input
            ref={passwordInput}
            id={passwordId}
            name="password"
            type={visible ? "text" : "password"}
            autoComplete={registering ? "new-password" : "current-password"}
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={registering ? hintId : undefined}
            aria-invalid={errorField === "password" || undefined}
            readOnly={pending}
            required
            onChange={(event) => setPassword(event.target.value)}
          />
          <button className="password-toggle" type="button" aria-label={visible ? "Hide password" : "Show password"} aria-controls={passwordId} onClick={() => setVisible(!visible)}><VisibilityIcon size={19} aria-hidden="true" /></button>
        </div>
        {registering && <p className={`field-hint${passwordReady ? " is-met" : ""}`} id={hintId}>{passwordReady && <CircleCheck size={15} aria-hidden="true" />}Use 15 to 128 characters.</p>}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-lime" type="submit" disabled={pending}>
        {pending ? (registering ? "Creating account…" : "Signing in…") : (registering ? "Create account" : "Sign in")}
      </button>
    </form>
  );
}
