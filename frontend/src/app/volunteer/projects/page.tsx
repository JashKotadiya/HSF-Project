"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import supabase from "@/lib/supabase";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";
import type { Application } from "@/lib/applications";
import type { Project } from "@/lib/projects";
import { APPLICATION_STATUS_UPDATED } from "@/lib/applicationUpdates";
import { buildProgress, fetchMilestones, type MilestoneEvent } from "@/lib/applicationProgress";
import { messagingAPI } from "@/lib/messaging";
import ApplicationProgress, { type ConversationState, type ProjectState } from "@/components/applications/ApplicationProgress";

type MyApplication = Pick<Application, "id" | "project_id" | "status" | "created_at"> & {
  viewed_at?: string | null;
  project?: Pick<Project, "id" | "title" | "organization_name" | "status">;
  /** "failed" means the project read failed, not that the project is gone. */
  projectState: ProjectState;
  sharedContactEmail?: string | null;
};

type ApplicationRow = Omit<MyApplication, "project" | "projectState" | "sharedContactEmail">;

type Loaded = {
  userId: string;
  applications: MyApplication[];
  /** Saved milestones from #96, or null while that history isn't available. */
  milestones: MilestoneEvent[] | null;
  historyFailed: boolean;
  projectDetailsFailed: boolean;
  /** Application IDs that already have a conversation, or null if unknown. */
  conversationIds: string[] | null;
  contactError: string | null;
};

const SECTIONS = [
  { status: "approved", title: "Current projects", empty: "You haven't been approved for a project yet." },
  { status: "pending", title: "Applications under review", empty: "No applications waiting for a decision." },
  { status: "rejected", title: "Not selected", empty: "" },
] as const;

export default function VolunteerProjectsPage() {
  const { user } = useAuth();
  const userId = user?.id;
  // Everything below is tagged with the account it belongs to, so another
  // account's applications are never shown after switching users.
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ userId: string; message: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState<{ userId: string; ids: string[] } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let latestRequest = 0;
    const load = async () => {
      const request = ++latestRequest;
      const current = () => active && request === latestRequest;
      try {
        const { data: apps, error: appsError } = await supabase
          .from("applications")
          .select("id, project_id, status, created_at, viewed_at")
          .eq("volunteer_id", userId)
          .order("created_at", { ascending: false });

        if (!current()) return;
        if (appsError) throw new Error(appsError.message);

        const rows = (apps ?? []) as ApplicationRow[];
        const projectIds = [...new Set(rows.map((a) => a.project_id))];
        const [{ data: projects, error: projectsError }, contactEntries, history, conversations] = await Promise.all([
          projectIds.length
            ? supabase.from("posts").select("id, title, organization_name, status").in("id", projectIds)
            : Promise.resolve({ data: [] as NonNullable<MyApplication["project"]>[], error: null }),
          Promise.all(
            rows.map(async (app) => {
              const { data, error: contactError } = await supabase.rpc("get_application_contact_email", {
                p_application_id: String(app.id),
              });
              if (contactError) return [app.id, null, contactError.message] as const;
              const email = Array.isArray(data) ? (data[0]?.contact_email ?? null) : null;
              return [app.id, email, null] as const;
            })
          ),
          rows.length
            ? fetchMilestones().then((milestones) => ({ milestones, failed: false }), () => ({ milestones: null, failed: true }))
            : Promise.resolve({ milestones: [] as MilestoneEvent[], failed: false }),
          rows.length
            ? messagingAPI.list().then(
                (list) => list.filter((conversation) => conversation.id).map((conversation) => conversation.application_id),
                () => null
              )
            : Promise.resolve([] as string[]),
        ]);

        if (!current()) return;
        const byId = new Map(((projects ?? []) as NonNullable<MyApplication["project"]>[]).map((p) => [p.id, p] as const));
        const contacts = new Map<string, string | null>(contactEntries.map(([id, email]) => [id, email ?? null] as const));
        const contactError = contactEntries.find(([, , message]) => message)?.[2] ?? null;
        setLoaded((previous) => {
          // A failed project read keeps the details from the last successful
          // load for this account instead of treating the projects as gone.
          const known = new Map(
            previous?.userId === userId
              ? previous.applications.flatMap((a) => (a.project ? [[a.project_id, a.project] as const] : []))
              : []
          );
          return {
            userId,
            applications: rows.map((a) => {
              const project = projectsError ? known.get(a.project_id) : byId.get(a.project_id);
              const projectState: ProjectState = project ? "loaded" : projectsError ? "failed" : "missing";
              return { ...a, project, projectState, sharedContactEmail: contacts.get(a.id) ?? null };
            }),
            milestones: history.failed && previous?.userId === userId ? previous.milestones : history.milestones,
            historyFailed: history.failed,
            projectDetailsFailed: Boolean(projectsError),
            conversationIds: conversations,
            contactError,
          };
        });
        setFailure(null);
      } catch (loadError) {
        if (!current()) return;
        setFailure({ userId, message: loadError instanceof Error ? loadError.message : "Please try again." });
      }
    };
    const onVisible = () => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void load();
    };
    void load();
    window.addEventListener(APPLICATION_STATUS_UPDATED, load);
    window.addEventListener("focus", load);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      window.removeEventListener(APPLICATION_STATUS_UPDATED, load);
      window.removeEventListener("focus", load);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, revision]);

  const view = loaded && loaded.userId === userId ? loaded : null;
  const failed = failure && failure.userId === userId ? failure : null;
  const loading = !view && !failed;
  const applications = view?.applications ?? [];
  const openIds = expanded && expanded.userId === userId ? expanded.ids : [];
  const retry = () => {
    setFailure(null);
    setRevision((value) => value + 1);
  };
  const toggle = (id: string) => {
    if (!userId) return;
    setExpanded({ userId, ids: openIds.includes(id) ? openIds.filter((open) => open !== id) : [...openIds, id] });
  };

  useEffect(() => {
    if (!view || typeof document === "undefined") return;
    const active = view.applications.find(app => location.hash === `#application-${encodeURIComponent(app.id)}`);
    if (active) document.getElementById(`application-${active.id}`)?.scrollIntoView();
  }, [view]);

  const counts = {
    approved: applications.filter((a) => a.status === "approved").length,
    pending: applications.filter((a) => a.status === "pending").length,
  };

  return (
    <main className="hsf-page">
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
        <div className="hsf-header-metrics max-w-md grid-cols-2">
          {[
            { label: "Current projects", value: counts.approved },
            { label: "Under review", value: counts.pending },
          ].map((s) => (
            <div key={s.label}>
              <p className="hsf-heading hsf-metric text-2xl font-semibold text-[#1A1A1A]">{loading ? "–" : s.value}</p>
              <p className="mt-1 text-xs font-medium text-[rgba(26,26,26,0.6)]">{s.label}</p>
            </div>
          ))}
        </div>
      </PageHeader>

      <div className="mx-auto max-w-7xl space-y-10 px-6 py-12">
        {failed && view && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="min-w-0 flex-1 basis-60">
              Couldn&apos;t refresh your applications, so the progress shown is from the last successful load.
            </p>
            <button type="button" onClick={retry} className="application-action application-action-secondary">Try again</button>
          </div>
        )}
        {view?.contactError && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            Couldn&apos;t load shared contact emails: {view.contactError}
          </div>
        )}
        {view?.historyFailed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="min-w-0 flex-1 basis-60">
              {view.milestones?.length
                ? "Couldn't refresh your application history. Timelines show the last loaded events, and the current status is shown separately."
                : "Couldn't load your full application history. Progress is based on each application's saved status."}
            </p>
            <button type="button" onClick={retry} className="application-action application-action-secondary">Try again</button>
          </div>
        )}
        {view?.projectDetailsFailed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <p className="min-w-0 flex-1 basis-60">
              {applications.some((a) => a.projectState === "failed")
                ? "Couldn't load project details. You can still see your application progress."
                : "Couldn't refresh project details, so they're from the last successful load."}
            </p>
            <button type="button" onClick={retry} className="application-action application-action-secondary">Try again</button>
          </div>
        )}

        {failed && !view ? (
          <div role="alert" className="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-amber-300 bg-white px-6 py-16 text-center">
            <h2 className="text-lg font-semibold text-[#1A1A1A]">Couldn&apos;t load your applications</h2>
            <p className="mt-2 max-w-md text-sm text-[#5B6B7C] [overflow-wrap:anywhere]">{failed.message}</p>
            <button type="button" onClick={retry} className="application-action application-action-primary mt-6">Try again</button>
          </div>
        ) : loading ? (
          <div role="status" aria-label="Loading your applications" className="divide-y divide-[#D9E2EC] border-t border-[#D9E2EC]">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse bg-[#F7F8FB]" />
            ))}
          </div>
        ) : applications.length === 0 ? (
          <div className="hsf-empty px-6 py-14 sm:px-8">
            <h2 className="text-lg font-semibold text-[#1A1A1A]">You haven&apos;t applied to any projects yet</h2>
            <p className="mt-2 max-w-md text-sm text-[#5B6B7C]">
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
                <h2 className="hsf-heading mb-2 text-base font-semibold text-[#1A1A1A]">
                  {section.title} ({items.length})
                </h2>
                {items.length === 0 ? (
                  <p className="border-t border-[#D9E2EC] py-6 text-sm text-[#5B6B7C]">
                    {section.empty}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {items.map((app) => (
                      <ApplicationCard
                        key={app.id}
                        app={app}
                        milestones={view?.milestones ?? null}
                        conversation={!view?.conversationIds ? "unknown" : view.conversationIds.includes(app.id) ? "exists" : "none"}
                        expanded={openIds.includes(app.id)}
                        onToggle={() => toggle(app.id)}
                        onRetry={retry}
                      />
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

function ApplicationCard({
  app,
  milestones,
  conversation,
  expanded,
  onToggle,
  onRetry,
}: {
  app: MyApplication;
  milestones: MilestoneEvent[] | null;
  conversation: ConversationState;
  expanded: boolean;
  onToggle: () => void;
  onRetry: () => void;
}) {
  const project = app.project;
  const isOpen = project?.status === "Active";
  const progress = buildProgress(app, milestones);
  const organization = project?.organization_name?.trim();

  return (
    <article id={`application-${app.id}`} className="scroll-mt-40 rounded-xl border border-[#D9DFF0] bg-white px-4 py-4 sm:px-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <h3 className="hsf-heading text-lg font-semibold text-[#092130] [overflow-wrap:anywhere]">
            {project?.title || (app.projectState === "failed" ? "Project details couldn't load" : "Project no longer available")}
          </h3>
          {organization && organization.toLowerCase() !== project?.title.trim().toLowerCase() && (
            <p className="mt-0.5 text-sm text-[#5B6B7C] [overflow-wrap:anywhere]">{organization}</p>
          )}
          <p className="mt-2 text-sm font-medium text-[#304B62]">
            {progress.headline}{project && !isOpen ? " · Project closed" : ""}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {app.projectState === "failed" && (
            <button type="button" onClick={onRetry} className="application-action application-action-secondary">
              Reload project details
            </button>
          )}
          {project && isOpen && (
            <Link href={`/projects/${project.id}`} className="application-action application-action-secondary">
              View Project
            </Link>
          )}
        </div>
      </div>
      <ApplicationProgress
        applicationId={app.id}
        progress={progress}
        project={project}
        projectState={app.projectState}
        conversation={conversation}
        contactEmail={app.sharedContactEmail}
        expanded={expanded}
        onToggle={onToggle}
      />
    </article>
  );
}
