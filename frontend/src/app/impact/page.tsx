"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/layout/PageHeader";
import CardSurface from "@/components/ui/CardSurface";
import { useAuth } from "@/components/auth/AuthProvider";
import supabase from "@/lib/supabase";
import ConsultationReport from "@/app/impact/ConsultationReport";

const consultationsEnabled = process.env.NEXT_PUBLIC_CONSULTATION_REPORTING_ENABLED === "true";

type Counts = { completed_projects: number; responses_received: number; useful_outcomes: number };
type Result = { kind: "loading" | "error" | "denied" } | { kind: "ready"; counts: Counts };

export default function ImpactPage() {
  const { user, loading } = useAuth();
  return (
    <main className="hsf-page">
      <PageHeader title="HSF Impact" subtitle={consultationsEnabled
        ? "Project outcomes and consultations recorded by HSF."
        : "What organizations report receiving from completed projects."} />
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
        <h2 id="outcomes-heading" className="text-xl font-bold text-[#1A1A1A]">Completed project outcomes</h2>
        <button type="button" onClick={refresh} className="min-h-11 font-semibold text-[#114160] underline">Refresh report</button>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2">
        {[
          { label: "Confirmed useful outcomes", value: responses_received === 0 ? "No responses yet" : useful_outcomes.toLocaleString(), feature: true },
          { label: "Responses received", value: `${responses_received.toLocaleString()} of ${completed_projects.toLocaleString()}`, feature: false },
          { label: "Awaiting response", value: (completed_projects - responses_received).toLocaleString(), feature: false },
        ].map(({ label, value, feature }) => {
          const body = (
            <>
              <dt className="text-sm font-semibold tracking-tight text-[#114160]">{label}</dt>
              <dd className={`hsf-heading hsf-metric mt-3 text-[#092130] ${feature ? "text-4xl font-medium" : "text-2xl font-medium"}`}>{value}</dd>
            </>
          );
          return feature ? (
            <CardSurface key={label} still className="hsf-impact-feature p-7 sm:col-span-2">
              {body}
            </CardSurface>
          ) : (
            <div key={label} className="hsf-panel p-6">
              {body}
            </div>
          );
        })}
      </dl>
      {completed_projects === 0 && <p className="text-sm text-[#5B6B7C]">There are no completed projects to report yet.</p>}
      <p className="text-sm text-[#5B6B7C]">
        Each completed project counts once. Organizations self-report whether they received something useful. Unanswered projects have an unknown outcome.
      </p>
      {consultationsEnabled && <ConsultationReport />}
    </section>
  );
}
