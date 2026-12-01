"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import supabase from "@/lib/supabase";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";
import StatusBadge from "@/components/applications/StatusBadge";
import type { Application } from "@/lib/applications";
import type { Project } from "@/lib/projects";
import { APPLICATION_STATUS_UPDATED } from "@/lib/applicationUpdates";

type MyApplication = Pick<Application, "id" | "project_id" | "status" | "created_at"> & {
  project?: Pick<Project, "id" | "title" | "organization_name" | "location" | "status">;
  sharedContactEmail?: string | null;
};

const SECTIONS = [
  { status: "approved", title: "Current projects", empty: "You haven't been approved for a project yet." },
  { status: "pending", title: "Applications under review", empty: "No applications waiting for a decision." },
  { status: "rejected", title: "Not selected", empty: "" },
] as const;

export default function VolunteerProjectsPage() {
  const { user } = useAuth();
  const userId = user?.id;
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<MyApplication[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let latestRequest = 0;
    const load = async () => {
      const request = ++latestRequest;
      const { data: apps, error: appsError } = await supabase
        .from("applications")
        .select("id, project_id, status, created_at")
        .eq("volunteer_id", userId)
        .order("created_at", { ascending: false });

      if (!active || request !== latestRequest) return;
      if (appsError) {
        setError(appsError.message);
        setLoading(false);
        return;
      }

      const projectIds = [...new Set((apps ?? []).map((a) => a.project_id))];
      const { data: projects } = projectIds.length
        ? await supabase
            .from("posts")
            .select("id, title, organization_name, location, status")
            .in("id", projectIds)
        : { data: [] };

      const byId = new Map((projects ?? []).map((p) => [p.id, p]));
      let contactErrorMessage: string | null = null;
      const contactEntries = await Promise.all(
        (apps ?? []).map(async (app) => {
          const { data, error: contactError } =
            await supabase.rpc("get_application_contact_email", {
              p_application_id: String(app.id),
            });

          if (contactError) {
            contactErrorMessage = contactError.message;
            return [app.id, null] as const;
          }

          const email = Array.isArray(data)
            ? (data[0]?.contact_email ?? null)
            : null;

          return [app.id, email] as const;
        })
      );

      const contacts = new Map(contactEntries);

      if (!active || request !== latestRequest) return;
      setApplications(
        (apps ?? []).map((a) => ({
          ...(a as MyApplication),
          project: byId.get(a.project_id),
          sharedContactEmail: contacts.get(a.id) ?? null,
        }))
      );
      setError(contactErrorMessage ? `Couldn't load shared contact emails: ${contactErrorMessage}` : null);
      setLoading(false);
    };
    void load();
    window.addEventListener(APPLICATION_STATUS_UPDATED, load);
    return () => {
      active = false;
      window.removeEventListener(APPLICATION_STATUS_UPDATED, load);
    };
  }, [userId]);

  useEffect(() => {
    if (loading || typeof document === "undefined") return;
    const active = applications.find(app => location.hash === `#application-${encodeURIComponent(app.id)}`);
    if (active) document.getElementById(`application-${active.id}`)?.scrollIntoView();
  }, [applications, loading]);

  const counts = {
    approved: applications.filter((a) => a.status === "approved").length,
    pending: applications.filter((a) => a.status === "pending").length,
  };

  return (
    <main className="min-h-screen bg-[#F8FAFC]">
      <PageHeader
        title="My Projects"
        subtitle="Projects you're part of and the applications you've sent."
        actions={
          <Link
            href="/projects"
            className="application-action application-action-secondary"
          >
            Browse Projects
          </Link>
        }
      >
        <div className="mt-10 grid grid-cols-2 gap-4 md:w-1/2">
          {[
            { label: "Current projects", value: counts.approved },
            { label: "Under review", value: counts.pending },
          ].map((s) => (
            <div key={s.label} className="rounded-xl border border-white/15 bg-white/10 px-5 py-4">
              <p className="text-3xl font-extrabold">{loading ? "–" : s.value}</p>
              <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-[#D3E6F2]">{s.label}</p>
            </div>
          ))}
        </div>
      </PageHeader>

      <div className="mx-auto max-w-7xl space-y-10 px-6 py-12">
        {error && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Couldn&apos;t load your applications: {error}
          </div>
        )}

        {loading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-xl bg-white" />
            ))}
          </div>
        ) : applications.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white py-20 text-center">
            <h2 className="text-lg font-semibold text-[#092130]">You haven&apos;t applied to any projects yet</h2>
            <p className="mt-2 max-w-md text-sm text-[#475569]">
              Browse open opportunities and apply to the ones that match your skills.
            </p>
            <Link
              href="/projects"
              className="application-action application-action-primary mt-6"
            >
              Browse Projects
            </Link>
          </div>
        ) : (
          SECTIONS.map((section) => {
            const items = applications.filter((a) => a.status === section.status);
            if (items.length === 0 && !section.empty) return null;
            return (
              <section key={section.status}>
                <h2 className="mb-4 text-lg font-bold text-[#475569]">
                  {section.title} ({items.length})
                </h2>
                {items.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-6 py-8 text-center text-sm text-[#94A3B8]">
                    {section.empty}
                  </p>
                ) : (
                  <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                    {items.map((app) => (
                      <ApplicationCard key={app.id} app={app} />
                    ))}
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </main>
  );
}

function ApplicationCard({ app }: { app: MyApplication }) {
  const project = app.project;
  const isOpen = project?.status === "Active";

  return (
    <div id={`application-${app.id}`} className="flex scroll-mt-40 flex-col rounded-xl border border-[#E2E8F0] bg-white transition hover:shadow-md">
      <div className="flex-1 p-6">
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B] line-clamp-1">
            {project?.organization_name || "Partner Organization"}
          </span>
          <StatusBadge status={app.status} />
        </div>
        <h3 className="mb-2 text-xl font-bold text-[#092130] line-clamp-2">
          {project?.title || "Project no longer available"}
        </h3>
        <p className="text-xs text-[#64748B]">
          Applied {new Date(app.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
          {project?.location ? ` · ${project.location}` : ""}
        </p>

        <div className="mt-4 border-t border-[#E2E8F0] pt-4">
          <p className="mb-2 text-xs font-semibold uppercase text-[#64748B]">
            Organization contact
          </p>

          {app.sharedContactEmail ? (
            <div className="space-y-2">
              <p className="break-all text-sm text-[#475569]">
                {app.sharedContactEmail}
              </p>
              <a
                href={`mailto:${app.sharedContactEmail}`}
                className="application-action application-action-secondary"
              >
                Email contact
              </a>
            </div>
          ) : (
            <p className="text-sm text-[#64748B]">
              Contact email not shared
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-4">
        <span className="text-xs font-medium text-[#64748B]">
          {project ? (isOpen ? "Open project" : "Project closed") : "Removed"}
        </span>
        {project && isOpen && (
          <Link
            href={`/projects/${project.id}`}
            className="application-action application-action-secondary"
          >
            View Project
          </Link>
        )}
      </div>
    </div>
  );
}
