"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { openRecoverySession, saveRecoveredPassword } from "@/lib/emailAuth";

type RecoverySession = Awaited<ReturnType<typeof openRecoverySession>>;

export default function ResetPasswordPage() {
  const verification = useRef<Promise<RecoverySession> | null>(null);
  const [client, setClient] = useState<RecoverySession>();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!verification.current) {
      const hash = window.location.hash;
      window.history.replaceState(null, "", window.location.pathname);
      verification.current = openRecoverySession(hash).catch(() => null);
    }
    let active = true;
    void verification.current.then(result => { if (active) setClient(result); });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!client || busy || saved) return;
    if (!password || password !== confirmation) {
      setError("Enter the same new password in both fields.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await saveRecoveredPassword(client, password);
      setPassword("");
      setConfirmation("");
      setClient(null);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn’t save your password. Try again or request a new reset link.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="hsf-shell py-12 sm:py-20">
      <section className="mx-auto max-w-lg rounded-2xl border border-[#DDD8ED] bg-white p-6 shadow-sm sm:p-8">
        <h1 className="hsf-heading mb-4 text-3xl font-semibold text-[#092130]">Reset your password</h1>
        {saved ? (
          <p role="status">Your password was updated. Choose the account type you used at sign-up when you sign in with your new password.</p>
        ) : client === undefined ? (
          <p role="status">Checking your password reset link…</p>
        ) : !client ? (
          <p role="alert">This reset link is missing, invalid, or has expired. Go back to sign-in and choose Forgot password? to request a new link.</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <p>Enter a new password for your HSF account.</p>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-[#9B1C1C]">{error}</p>}
            <div>
              <label htmlFor="new-password" className="mb-2 block text-sm font-semibold">New password</label>
              <input id="new-password" type="password" autoComplete="new-password" className="hsf-input" required disabled={busy} value={password} onChange={event => setPassword(event.target.value)} />
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-2 block text-sm font-semibold">Confirm new password</label>
              <input id="confirm-password" type="password" autoComplete="new-password" className="hsf-input" required disabled={busy} value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            </div>
            <button type="submit" className="application-action application-action-primary w-full" disabled={busy}>
              {busy ? "Saving…" : "Save new password"}
            </button>
          </form>
        )}
        <Link href="/" className="hsf-link mt-6 inline-block">Back to sign-in</Link>
      </section>
    </main>
  );
}
