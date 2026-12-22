"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";

const titles = {
  login: "Sign in",
  register: "Create an account",
  "verify-email": "Verify your email",
  "resend-verification": "Resend verification email",
  "forgot-password": "Request a password reset",
  "reset-password": "Set a new password"
};
export type Screen = keyof typeof titles;

export function AuthForm({ screen }: { screen: Screen }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const needsToken = screen === "verify-email" || screen === "reset-password";
  const needsPassword = screen === "login" || screen === "register" || screen === "reset-password";
  useEffect(() => {
    if (!needsToken) return;
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    setToken(value);
    if (!value) setError("Open the link from your ChatWiz email to continue.");
  }, [needsToken]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api<{ message: string }>(`/auth/${screen}`, "POST", {
        ...values,
        ...(needsToken ? { token } : {}),
        ...(screen === "register" ? { privacyAcknowledged: values.privacyAcknowledged === "on" } : {})
      });
      if (needsToken) {
        window.history.replaceState(null, "", window.location.pathname);
        setToken("");
      }
      if (screen === "login") {
        router.replace("/");
      }
      setMessage(result.message);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel stack">
    <h1>{titles[screen]}</h1>
    <form onSubmit={submit}>
      {screen === "register" && <>
        <label>Display name<input name="displayName" autoComplete="nickname" maxLength={60} required /></label>
        <label>Handle<input name="handle" autoComplete="username" pattern="[A-Za-z0-9_]{3,24}" required /></label>
      </>}
      {!needsToken && <label>Email<input name="email" type="email" autoComplete={screen === "login" ? "username" : "email"} required /></label>}
      {needsPassword && <label>Password
        <input name="password" type="password" autoComplete={screen === "login" ? "current-password" : "new-password"} minLength={screen === "login" ? undefined : 12} maxLength={128} required />
        {screen !== "login" && <small>Use at least 12 characters.</small>}
      </label>}
      {screen === "register" && <label className="check"><input name="privacyAcknowledged" type="checkbox" required />
        <span>I have read the <Link className="text-link" href="/privacy">privacy notice</Link>.</span>
      </label>}
      <button className="button" disabled={busy || (needsToken && !token)}>{busy ? "Please wait…" : titles[screen]}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="status" role="status">{message}</p>}
    {screen === "login" ? <>
      <Link className="text-link" href="/forgot-password">Forgot password?</Link>
      <Link className="text-link" href="/resend-verification">Resend verification email</Link>
      <Link className="text-link" href="/register">How to join</Link>
    </> : <Link className="text-link" href="/login">Back to sign in</Link>}
  </section>;
}
