"use client";

import { useState, type FormEvent } from "react";
import { BookOpen } from "lucide-react";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "Login failed. Please try again.");
        return;
      }
      window.location.href = "/";
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4 text-[var(--text)]">
      <form
        onSubmit={submit}
        className="card-soft w-full max-w-sm rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6"
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-2)]">
          <BookOpen size={26} className="text-[var(--shelf)]" aria-hidden />
        </span>
        <h1 className="mt-4 text-center font-serif text-2xl font-semibold">Book Logger</h1>
        <p className="mt-1 text-center text-sm text-[var(--dim)]">
          Enter your password to open your shelves.
        </p>
        <label className="mt-5 block text-sm font-medium" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
        />
        {error && <p className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-full bg-[var(--accent)] px-5 py-2.5 font-semibold text-[var(--on-accent)] shadow-md disabled:opacity-50"
        >
          {busy ? "Checking..." : "Log in"}
        </button>
      </form>
    </main>
  );
}
