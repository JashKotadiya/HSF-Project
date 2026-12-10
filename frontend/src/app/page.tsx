"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import supabase from "@/lib/supabase";
import { dashboardPathForRole } from "@/lib/roles";
import { useAuth } from "@/components/auth/AuthProvider";
import { signInWithRole } from "@/lib/signInWithRole";
import { safeReturnPath } from "@/lib/returnPath";

type Tab = "volunteer" | "organization";
type Mode = "login" | "signup";

export default function AuthPortal() {
  const router = useRouter();
  const { loading: authLoading, user, role } = useAuth();

  const [activeTab, setActiveTab] = useState<Tab>("volunteer");
  const [authMode, setAuthMode] = useState<Mode>("login");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // Supabase redirects back here with ?error=... when an email/OAuth link fails.
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    return params.get("error_description") ?? params.get("error");
  });
  const [message, setMessage] = useState<string | null>(null);

  // Where to go after sign-in, e.g. the conversation a notification pointed to.
  const [returnPath] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    return safeReturnPath(new URLSearchParams(window.location.search).get("next"));
  });

  // Signed-in users (including right after login/signup) go back where they were headed, or to their area.
  useEffect(() => {
    if (user && role) router.replace(returnPath ?? dashboardPathForRole(role));
  }, [user, role, router, returnPath]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");

    if (params.has("error") || params.has("error_description")) {
      window.history.replaceState(null, "", "/");
      return;
    }

    if (code) {
      void supabase.auth.exchangeCodeForSession(window.location.href).then(({ error: exchangeError }) => {
        if (exchangeError) setError(exchangeError.message);
        window.history.replaceState(null, "", "/");
      }).catch(() => setError("Couldn't finish signing in. Try again."));
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setMessage(null);
    setLoading(true);

    const actualRole = activeTab === "organization" ? "nonprofit" : "volunteer";

    try {
      if (authMode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { role: actualRole } },
        });
        if (signUpError) throw signUpError;

        // With email confirmation on, there's no session yet; the profile is
        // created on first sign-in (or by the DB trigger).
        if (!data.session) {
          setMessage(
            "Check your email to confirm your account. After you confirm, sign in once — your profile will be created automatically if it does not exist yet."
          );
          setLoading(false);
        }
      } else {
        await signInWithRole(email, password, actualRole);
      }
      // On success the auth provider picks up the session and the effect above redirects.
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      setLoading(false);
    }
  };

  if (authLoading || user) {
    return (
      <div className="flex min-h-[calc(100dvh-4rem)] items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#114160] border-t-transparent" />
      </div>
    );
  }

  return (
    <main className="hsf-auth-page">
      <div className="hsf-auth-shell">
        <header className="hsf-auth-intro">
          <div className="hsf-auth-copy">
            <p className="text-sm font-semibold text-[#EDE9FF]">Human Service Forum</p>
            <h1 className="hsf-heading mt-4 font-semibold">
              Join. Connect.<br className="hidden lg:block" /> Grow.
            </h1>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#D3E6F2] sm:text-base">
              The professional community for human services.
            </p>
          </div>
        </header>

        <div className="hsf-auth-form">
          <div className="hsf-auth-roles grid grid-cols-2 gap-1" aria-label="Account type" role="group">
            <button
              type="button"
              disabled={loading}
              onClick={() => { setActiveTab("volunteer"); setError(null); setMessage(null); }}
              aria-pressed={activeTab === "volunteer"}
              className="hsf-auth-role"
            >
              I am a Volunteer
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => { setActiveTab("organization"); setError(null); setMessage(null); }}
              aria-pressed={activeTab === "organization"}
              className="hsf-auth-role"
            >
              I am an Organization
            </button>
          </div>

          <div className="mb-6">
            <h2 className="hsf-heading text-3xl font-semibold text-[#092130]">
              {authMode === "login" ? "Welcome back" : "Create an account"}
            </h2>
            <p className="mt-1 text-sm text-[rgba(26,26,26,0.6)]">
              {activeTab === "volunteer"
                ? "Find a cause you care about and start making a difference."
                : "Find the right talent to drive your mission forward."}
            </p>
          </div>

          {error && (
            <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#9B1C1C]">
              {error}
            </div>
          )}
          {message && (
            <p role="status" className="mb-5 rounded-lg bg-[#D3E6F2] px-4 py-3 text-sm text-[#114160]">
              {message}
            </p>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="auth-email" className="mb-2 block text-sm font-semibold text-[#1A1A1A]">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                disabled={loading}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="hsf-input"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="mb-2 block text-sm font-semibold text-[#1A1A1A]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                autoComplete={authMode === "login" ? "current-password" : "new-password"}
                disabled={loading}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="hsf-input"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="application-action application-action-primary !min-h-12 w-full"
            >
              {loading
                ? authMode === "login" ? "Signing in..." : "Creating account..."
                : authMode === "login" ? "Sign In" : "Sign Up"}
            </button>
          </form>

          <div className="mt-6 text-sm text-[rgba(26,26,26,0.6)]">
            {authMode === "login" ? (
              <>
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => { setAuthMode("signup"); setError(null); }}
                  className="hsf-link"
                >
                  Sign up
                </button>
              </>
            ) : (
              <>
                Already have an account?{" "}
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => { setAuthMode("login"); setError(null); }}
                  className="hsf-link"
                >
                  Log in
                </button>
              </>
            )}
          </div>

        </div>
      </div>
    </main>
  );
}
