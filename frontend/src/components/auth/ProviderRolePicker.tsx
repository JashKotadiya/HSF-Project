"use client";

import { useState } from "react";
import supabase from "@/lib/supabase";
import { completeProviderSignup } from "@/lib/providerAccount";
import { dashboardPathForRole, type AppRole } from "@/lib/roles";

export default function ProviderRolePicker() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function chooseRole(role: AppRole) {
    setError(null);
    setBusy(true);
    try {
      const savedRole = await completeProviderSignup(supabase, role);
      window.location.replace(dashboardPathForRole(savedRole));
    } catch {
      setError("We couldn’t save your account type. Try again.");
      setBusy(false);
    }
  }

  async function signOut() {
    setError(null);
    setBusy(true);
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) {
      setError("We couldn’t sign you out. Try again.");
      setBusy(false);
      return;
    }
    window.location.replace("/");
  }

  return (
    <main className="hsf-shell py-12 sm:py-20">
      <section className="mx-auto max-w-lg rounded-2xl border border-[#DDD8ED] bg-white p-6 shadow-sm sm:p-8">
        <h1 className="hsf-heading mb-4 text-3xl font-semibold text-[#092130]">Choose your HSF account type</h1>
        <p>Choose how you’ll use HSF to finish setting up your account. Each email has one account type.</p>
        {error && <p role="alert" className="mt-4 text-sm text-[#9B1C1C]">{error}</p>}
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          <button type="button" className="application-action application-action-secondary" disabled={busy} onClick={() => chooseRole("volunteer")}>I am a Volunteer</button>
          <button type="button" className="application-action application-action-secondary" disabled={busy} onClick={() => chooseRole("nonprofit")}>I am an Organization</button>
        </div>
        <button type="button" className="hsf-link mt-6" disabled={busy} onClick={signOut}>Use a different account</button>
      </section>
    </main>
  );
}
