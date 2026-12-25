"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import supabase, { getProviderAvailability } from "@/lib/supabase";
import { dashboardPathForRole } from "@/lib/roles";
import { useAuth } from "@/components/auth/AuthProvider";
import { signInWithRole } from "@/lib/signInWithRole";
import { loginPathFor, safeReturnPath } from "@/lib/returnPath";
import { requestEmailLink } from "@/lib/emailAuth";
import { signInProviders, startProviderSignIn } from "@/lib/providerSignIn";

type Tab = "volunteer" | "organization";
type Mode = "login" | "signup" | "magic" | "recovery";
const signupEmailGuidance = "Check your email for a confirmation link if this is a new account. If you already use this email, sign in with the account type you originally chose.";

const emailForms = {
  magic: {
    title: "Passwordless sign-in",
    description: "Enter the email on your HSF account. We’ll send you a one-time magic link that signs you in without a password.",
    submit: "Send magic link",
  },
  recovery: {
    title: "Reset your password",
    description: "Enter the email on your account to get a reset link. Your account type stays the same.",
    submit: "Send reset link",
  },
};

export default function AuthPortal() {
  const router = useRouter();
  const { loading: authLoading, user, role } = useAuth();

  const [activeTab, setActiveTab] = useState<Tab>("volunteer");
  const [authMode, setAuthMode] = useState<Mode>("login");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const emailForm = authMode === "magic" || authMode === "recovery" ? emailForms[authMode] : null;
  const [availability, setAvailability] = useState<Awaited<ReturnType<typeof getProviderAvailability>> | null>();
  const providers = signInProviders.map(provider => ({ ...provider, enabled: availability?.[provider.id] === true }));
  const providersAwaitingSetup = providers.filter(provider => !provider.enabled).map(provider => provider.label);

  useEffect(() => {
    if (authLoading || user) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    let active = true;
    void getProviderAvailability(controller.signal).then(
      result => { if (active) setAvailability(result); },
      () => { if (active) setAvailability(null); },
    ).finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [authLoading, user]);

  function changeMode(mode: Mode) {
    setAuthMode(mode);
    setPassword("");
    setError(null);
    setMessage(null);
  }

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
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(window.location.search);
      const fragment = new URLSearchParams(window.location.hash?.slice(1));
      if (![query, fragment].some(params => params.has("error") || params.has("error_description"))) return;
      setError("This email link is invalid or has expired. Request a new link and try again.");
      window.history.replaceState(null, "", loginPathFor(returnPath));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [returnPath]);

  async function handleProviderSignIn(provider: (typeof providers)[number]) {
    if (loading || !provider.enabled) return;
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const signupRole = authMode === "signup" ? (activeTab === "organization" ? "nonprofit" : "volunteer") : undefined;
      const url = await startProviderSignIn(provider.id, window.location.origin, window.sessionStorage, returnPath, signupRole);
      window.location.assign(url);
    } catch {
      setError(`Couldn’t connect to ${provider.label}. Try again or use your email and password.`);
      setLoading(false);
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setMessage(null);
    setLoading(true);

    const actualRole = activeTab === "organization" ? "nonprofit" : "volunteer";

    try {
      if (authMode === "magic" || authMode === "recovery") {
        setMessage(await requestEmailLink(authMode, email, window.location.origin));
        setLoading(false);
      } else if (authMode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { role: actualRole } },
        });
        if (signUpError && signUpError.code !== "user_already_exists" && signUpError.code !== "email_exists") {
          throw signUpError;
        }

        // With email confirmation on, there's no session yet; the profile is
        // created on first sign-in (or by the DB trigger).
        if (!data.session) {
          setMessage(signupEmailGuidance);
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

  const providerOptions = (
    <>
      <div className="grid gap-2">
        {providers.map(provider => (
          <button
            key={provider.id}
            type="button"
            disabled={loading || !provider.enabled}
            aria-describedby={provider.enabled ? undefined : "provider-setup-status"}
            onClick={() => handleProviderSignIn(provider)}
            className="application-action application-action-secondary w-full"
          >
            {`${authMode === "signup" ? "Sign up" : "Sign in"} with ${provider.label}`}
          </button>
        ))}
      </div>
      {providersAwaitingSetup.length > 0 && (
        <p id="provider-setup-status" role="status" className="text-xs leading-relaxed text-[#536273]">
          {availability === undefined ? "Checking sign-in options…"
            : availability === null ? "Couldn’t check Google sign-in. Refresh the page or use email."
            : `${providersAwaitingSetup.join(" and ")} ${authMode === "signup" ? "sign-up" : "sign-in"} will be available after setup.`}
        </p>
      )}
    </>
  );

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
          {!emailForm && <div className="hsf-auth-roles grid grid-cols-2 gap-1" aria-label="Account type" role="group">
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
          </div>}

          <div className="mb-6">
            <h2 className="hsf-heading text-3xl font-semibold text-[#092130]">
              {emailForm?.title ?? (authMode === "login" ? "Welcome back" : "Create an account")}
            </h2>
            <p className="mt-1 text-sm text-[rgba(26,26,26,0.6)]">
              {emailForm?.description ?? (activeTab === "volunteer"
                ? "Find a cause you care about and start making a difference."
                : "Find the right talent to drive your mission forward.")}
            </p>
            {!emailForm && (
              <p className="mt-2 text-sm text-[#536273]">
                {authMode === "signup"
                  ? "Each email has one account type. Use a different email if you need a second account."
                  : "Choose the account type you used at sign-up. Each email has one account type."}
              </p>
            )}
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

            {!emailForm && <div>
              <label htmlFor="auth-password" className="mb-2 block text-sm font-semibold text-[#1A1A1A]">Password</label>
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
            </div>}

            <button
              type="submit"
              disabled={loading}
              className="application-action application-action-primary !min-h-12 w-full"
            >
              {emailForm ? (loading ? "Sending..." : emailForm.submit) : loading
                ? authMode === "login" ? "Signing in..." : "Creating account..."
                : authMode === "login" ? "Sign In" : "Sign Up"}
            </button>
          </form>

          <div className="mt-6 text-sm text-[rgba(26,26,26,0.6)]">
            {emailForm ? (
              <button type="button" disabled={loading} onClick={() => changeMode("login")} className="hsf-link">
                Back to password sign-in
              </button>
            ) : authMode === "login" ? (
              <>
                <div role="group" aria-labelledby="other-sign-in-options" className="grid gap-2 border-t border-[#DDD8ED] pt-4">
                  <p id="other-sign-in-options" className="text-sm font-semibold text-[#092130]">Other sign-in options</p>
                  <button type="button" disabled={loading} onClick={() => changeMode("magic")} className="application-action application-action-secondary w-full">
                    Sign in without a password (magic link)
                  </button>
                  {providerOptions}
                  <button type="button" disabled={loading} onClick={() => changeMode("recovery")} className="application-action application-action-secondary w-full">
                    Forgot password?
                  </button>
                </div>
                <p className="mt-4">
                  Don&apos;t have an account?{" "}
                  <button type="button" disabled={loading} onClick={() => changeMode("signup")} className="hsf-link">
                    Sign up
                  </button>
                </p>
              </>
            ) : (
              <>
                <div role="group" aria-labelledby="other-signup-options" className="grid gap-2 border-t border-[#DDD8ED] pt-4">
                  <p id="other-signup-options" className="text-sm font-semibold text-[#092130]">Other ways to sign up</p>
                  {providerOptions}
                </div>
                <p className="mt-4">
                  Already have an account?{" "}
                  <button type="button" disabled={loading} onClick={() => changeMode("login")} className="hsf-link">Log in</button>
                </p>
              </>
            )}
          </div>

        </div>
      </div>
    </main>
  );
}
