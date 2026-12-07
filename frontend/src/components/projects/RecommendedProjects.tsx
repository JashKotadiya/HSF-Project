"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ProjectCard from "@/components/projects/ProjectCard";
import { useAuth } from "@/components/auth/AuthProvider";
import supabase from "@/lib/supabase";
import type { ApplicationStatus } from "@/lib/applications";
import {
  RECOMMENDATION_PAGE_SIZE,
  type RecommendationSignals,
  type RecommendedProject,
} from "@/lib/recommendations";

export default function RecommendedProjects({
  applicationStatuses,
  checkingApplications,
  applicationError,
}: {
  applicationStatuses?: Record<string, ApplicationStatus>;
  checkingApplications?: boolean;
  applicationError?: boolean;
}) {
  const { user, role, loading: authLoading } = useAuth();
  const userId = user?.id;
  const enabled = !authLoading && role === "volunteer" && !!userId;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    userId: string;
    rows: RecommendedProject[];
    signals: RecommendationSignals | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !userId) return;
    let cancelled = false;
    let latest = 0;
    const load = async () => {
      const request = ++latest;
      setState((current) =>
        current?.userId === userId
          ? { ...current, loading: true, error: null }
          : { userId, rows: [], signals: null, loading: true, error: null },
      );
      try {
        const [recommendations, signals] = await Promise.all([
          supabase.rpc("recommend_projects", {
            p_limit: RECOMMENDATION_PAGE_SIZE,
            p_offset: 0,
          }),
          supabase.rpc("get_my_recommendation_signals"),
        ]);
        if (recommendations.error) throw recommendations.error;
        if (signals.error) throw signals.error;
        if (cancelled || request !== latest) return;
        const signalRow = Array.isArray(signals.data) ? signals.data[0] : signals.data;
        const rows = ((recommendations.data as RecommendedProject[] | null) ?? []).map((row) => ({
          ...row,
          score: Number(row.score ?? 0),
          cause_score: Number(row.cause_score ?? 0),
          skill_score: Number(row.skill_score ?? 0),
          peer_score: Number(row.peer_score ?? 0),
          reasons: Array.isArray(row.reasons) ? row.reasons : [],
        }));
        setState({
          userId,
          rows,
          signals: (signalRow as RecommendationSignals | null) ?? null,
          loading: false,
          error: null,
        });

        // Image availability should not delay or hide recommendations.
        const ids = rows.filter((row) => !row.logo_url).map((row) => row.id);
        if (ids.length === 0) return;
        const images = await Promise.resolve(
          supabase.from("posts").select("id, logo_url").in("id", ids).eq("status", "Active"),
        ).catch(() => null);
        if (!images?.data || images.error || cancelled || request !== latest) return;

        const byId = new Map(images.data.map((image) => [image.id, image.logo_url]));
        setState((current) => current?.userId === userId ? {
          ...current,
          rows: current.rows.map((row) => {
            const logo = byId.get(row.id);
            return !row.logo_url && typeof logo === "string" ? { ...row, logo_url: logo } : row;
          }),
        } : current);
      } catch (error) {
        if (cancelled || request !== latest) return;
        const missing =
          error &&
          typeof error === "object" &&
          "code" in error &&
          (error.code === "PGRST202" || error.code === "42883");
        setState({
          userId,
          rows: [],
          signals: null,
          loading: false,
          error: missing
            ? "Recommendations are not available yet. Please try again after the matching SQL is applied."
            : "Couldn't load recommendations. Please try again.",
        });
      }
    };
    void load();
    const refresh = () => {
      const visible =
        typeof document === "undefined" || document.visibilityState === "visible";
      if (visible) void load();
    };
    window.addEventListener("focus", refresh);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", refresh);
    }
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", refresh);
      }
    };
  }, [enabled, userId, revision]);

  if (!enabled) return null;
  const current = state?.userId === userId ? state : null;
  const loading = !current || current.loading;
  const rows = current?.rows ?? [];
  const signals = current?.signals;
  const error = current?.error;

  return (
    <section aria-label="Recommended for you" className="mb-10">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="hsf-heading text-xl font-semibold text-[#1A1A1A]">Recommended for you</h2>
        </div>
        <button
          type="button"
          onClick={() => setRevision((value) => value + 1)}
          className="hsf-link text-sm"
        >
          Refresh
        </button>
      </div>

      {signals?.cold_start && (
        <div className="mb-4 text-sm text-[#4C5D72]">
          Add skills and cause interests on your{" "}
          <Link href="/volunteer/profile" className="hsf-link">
            profile
          </Link>{" "}
          to get more relevant recommendations.
        </div>
      )}

      {loading && <p role="status" className="text-sm text-[#5B6B7C]">Loading recommendations...</p>}

      {error && (
        <div role="alert" className="border border-[#F1C6C6] bg-white px-3 py-2 text-sm text-[#9B1C1C]">
          <p>{error}</p>
          <button type="button" onClick={() => setRevision((value) => value + 1)} className="mt-2 hsf-link">
            Retry recommendations
          </button>
        </div>
      )}

      {!loading && !error && rows.length === 0 && (
        <p className="text-sm text-[#5B6B7C]">
          No personalized openings right now. Browse all Active projects below, or update your profile interests.
        </p>
      )}

      {!loading && !error && rows.length > 0 && (
        <div className="divide-y divide-[#D9DFF0] rounded-xl border border-[#D9DFF0] bg-white">
          {rows.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              recommended
              matchReasons={project.score > 0 ? project.reasons : []}
              applicationStatus={applicationStatuses?.[project.id]}
              checkingApplication={checkingApplications}
              applicationError={applicationError}
            />
          ))}
        </div>
      )}
    </section>
  );
}
