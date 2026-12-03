"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/layout/PageHeader";
import { useAuth } from "@/components/auth/AuthProvider";
import supabase from "@/lib/supabase";

type Counts = { completed_projects: number; responses_received: number; useful_outcomes: number };
type Result = { kind: "loading" | "error" | "denied" } | { kind: "ready"; counts: Counts };

export default function ImpactPage() {
  const { user, loading } = useAuth();
  return (
    <main className="min-h-screen bg-[#F8FAFC]">
      <PageHeader title="HSF Impact" subtitle="What organizations report receiving from completed projects." />
      <div className="mx-auto max-w-5xl px-6 py-10">
        {loading ? <p role="status">Checking your account...</p> : user ? (
          <ProjectOutcomes key={user.id} />
        ) : (
          <p><Link href="/" className="font-semibold text-[#114160] underline">Sign in</Link> to open HSF reporting.</p>
        )}
      </div>
    </main>
  );
}

function ProjectOutcomes() {
  const [state, setState] = useState<Result>({ kind: "loading" });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.rpc("get_project_outcome_metrics").single();
      if (!active) return;
      if (error?.code === "42501") {
        setState({ kind: "denied" });
        return;
      }
      const counts = data as Counts | null;
      if (error || !counts || ![counts.completed_projects, counts.responses_received, counts.useful_outcomes]
        .every(value => Number.isSafeInteger(value) && value >= 0)
        || counts.responses_received > counts.completed_projects || counts.useful_outcomes > counts.responses_received) {
        setState({ kind: "error" });
        return;
      }
      setState({ kind: "ready", counts });
    }
    void load();
    return () => { active = false; };
  }, [revision]);

  function refresh() {
    setState({ kind: "loading" });
    setRevision(value => value + 1);
  }

  if (state.kind === "loading") return <p role="status">Loading project outcomes...</p>;
  if (state.kind === "denied") return <p role="alert">This report is available to HSF reporting staff.</p>;
  if (state.kind !== "ready") return (
    <div className="space-y-3">
      <p role="alert">Couldn&apos;t load project outcomes.</p>
      <button type="button" onClick={refresh} className="min-h-11 font-semibold text-[#114160] underline">Retry</button>
    </div>
  );

  const { completed_projects, responses_received, useful_outcomes } = state.counts;
  return (
    <section aria-labelledby="outcomes-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="outcomes-heading" className="text-xl font-bold text-[#092130]">Completed project outcomes</h2>
        <button type="button" onClick={refresh} className="min-h-11 font-semibold text-[#114160] underline">Refresh report</button>
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Confirmed useful outcomes", value: responses_received === 0 ? "No responses yet" : useful_outcomes.toLocaleString() },
          { label: "Responses received", value: `${responses_received.toLocaleString()} of ${completed_projects.toLocaleString()}` },
          { label: "Awaiting response", value: (completed_projects - responses_received).toLocaleString() },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-xl border border-[#E2E8F0] bg-white p-5">
            <dt className="text-sm font-semibold text-[#475569]">{label}</dt>
            <dd className="mt-2 text-2xl font-bold text-[#092130]">{value}</dd>
          </div>
        ))}
      </dl>
      {completed_projects === 0 && <p className="text-sm text-[#475569]">There are no completed projects to report yet.</p>}
      <p className="text-sm text-[#475569]">
        Each completed project counts once. Organizations self-report whether they received something useful. Unanswered projects have an unknown outcome.
      </p>
    </section>
  );
}
