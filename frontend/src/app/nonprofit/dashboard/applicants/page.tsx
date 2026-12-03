"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import supabase from "@/lib/supabase";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";
import StatusBadge from "@/components/applications/StatusBadge";
import EmailApplicantForm from "@/components/applications/EmailApplicantForm";
import {
  Application,
  ApplicationStatus,
  RESUME_BUCKET,
  SETUP_HINT,
  STATUS_LABELS,
} from "@/lib/applications";

type ProjectSummary = { id: string; title: string };
const STATUS_FILTERS: (ApplicationStatus | "all")[] = ["all", "pending", "approved", "rejected"];

export default function ApplicantsPage() {
  return (
    <Suspense>
      <ApplicantsDashboard />
    </Suspense>
  );
}

const VIEW_ERROR =
  "Couldn't record that you viewed this application, so the volunteer may not be notified. Click the applicant again to retry.";

function ApplicantsDashboard() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [sharedContacts, setSharedContacts] = useState<Record<string, string | null>>({});
  const [contactLookupError, setContactLookupError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [projectFilter, setProjectFilter] = useState(searchParams.get("project") ?? "all");
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | "all">("pending");
  const [searchTerm, setSearchTerm] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const updatingRef = useRef<string | null>(null);

  const viewedIds = useRef(new Set<string>()); // views saved successfully
  const viewingIds = useRef(new Set<string>()); // saves currently in progress

  useEffect(() => {
    if (!userId) return;
    const load = async () => {
      setLoading(true);
      setError(null);

      const { data: myProjects, error: projectsError } = await supabase
        .from("posts")
        .select("id, title")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (projectsError) {
        setError(`Couldn't load your projects: ${projectsError.message}`);
        setProjects([]);
        setApplications([]);
        setLoading(false);
        return;
      }

      const projectList = (myProjects ?? []) as ProjectSummary[];
      setProjects(projectList);

      if (projectList.length > 0) {
        const { data: apps, error: appsError } = await supabase
          .from("applications")
          .select("id, project_id, volunteer_id, status, created_at, resume_path, answers, applicant_name, viewed_at")
          .in("project_id", projectList.map((p) => p.id))
          .order("created_at", { ascending: false });
        if (appsError) setError(`${appsError.message}. ${SETUP_HINT}`);
        const rows = (apps ?? []) as Application[];
        setApplications(rows);

        let contactErrorMessage: string | null = null;
        const contacts = await Promise.all(
          rows.map(async (app) => {
            const { data, error: contactError } = await supabase.rpc(
              "get_application_contact_email",
              { p_application_id: String(app.id) }
            );
            if (contactError) {
              contactErrorMessage = contactError.message;
              return [app.id, null] as const;
            }
            const email = Array.isArray(data) ? (data[0]?.contact_email ?? null) : null;
            return [app.id, email] as const;
          })
        );
        setSharedContacts(Object.fromEntries(contacts));
        setContactLookupError(
          contactErrorMessage
            ? `Couldn't load shared contact emails: ${contactErrorMessage}`
            : null
        );
      } else {
        setApplications([]);
        setSharedContacts({});
        setContactLookupError(null);
      }
      setLoading(false);
    };
    void load();
  }, [userId, retryCount]);

  const projectTitles = useMemo(
    () => new Map(projects.map((p) => [p.id, p.title])),
    [projects]
  );

  const inProject = applications.filter(
    (a) => projectFilter === "all" || a.project_id === projectFilter
  );
  const term = searchTerm.toLowerCase();
  const visible = inProject.filter(
    (a) =>
      (statusFilter === "all" || a.status === statusFilter) &&
      (!term ||
        (a.applicant_name ?? "").toLowerCase().includes(term) ||
        (projectTitles.get(a.project_id) ?? "").toLowerCase().includes(term))
  );
  const selected = applications.find((a) => a.id === selectedId) ?? null;

  const markViewed = async (app: Application) => {
    if (app.status !== "pending") return;
    if (viewedIds.current.has(app.id) || viewingIds.current.has(app.id)) return;
    viewingIds.current.add(app.id);
    try {
      const { error: viewError } = await supabase
        .from("applications")
        .update({ viewed_at: new Date().toISOString() })
        .eq("id", app.id)
        .is("viewed_at", null);
      if (viewError) throw viewError;
      viewedIds.current.add(app.id);
      setActionError((prev) => (prev === VIEW_ERROR ? null : prev));
    } catch (err) {
      console.error("Couldn't record view:", err);
      setActionError(VIEW_ERROR);
    } finally {
      viewingIds.current.delete(app.id);
    }
  };

  const updateStatus = async (app: Application, status: ApplicationStatus) => {
    if (updatingRef.current || app.status === status) return;
    const applicantName = app.applicant_name || "this volunteer";
    const projectTitle = projectTitles.get(app.project_id) ?? "this project";
    if (status === "approved" && !window.confirm(`Approve ${applicantName} for "${projectTitle}"?`)) return;

    updatingRef.current = app.id;
    setUpdatingId(app.id);
    setActionError(null);
    setActionMessage(null);
    try {
      const { data, error: updateError } = await supabase
        .from("applications")
        .update({ status })
        .eq("id", app.id)
        .select("id, status")
        .single();
      if (updateError) throw updateError;
      if (!data || data.id !== app.id || !["pending", "approved", "rejected"].includes(data.status)) {
        throw new Error("Couldn't confirm the saved decision. Please refresh and try again.");
      }
      setApplications((prev) => prev.map((a) => (a.id === app.id ? { ...a, status: data.status as ApplicationStatus } : a)));
      setActionMessage(`Decision saved for ${applicantName}: ${STATUS_LABELS[data.status as ApplicationStatus]}.`);
    } catch (error) {
      const message = (error as { message?: string })?.message;
      setActionError(message || "Couldn't save the decision. Please try again.");
    } finally {
      updatingRef.current = null;
      setUpdatingId(null);
    }
  };

  const downloadResume = async (app: Application) => {
    setActionError(null);
    if (!app.resume_path) return;
    const { data, error: urlError } = await supabase.storage
      .from(RESUME_BUCKET)
      .createSignedUrl(app.resume_path, 60);
    if (urlError || !data) {
      setActionError(urlError?.message ?? "Couldn't open the resume.");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  const countFor = (status: ApplicationStatus | "all") =>
    status === "all" ? inProject.length : inProject.filter((a) => a.status === status).length;

  return (
    <main className="min-h-screen bg-[#F8FAFC]">
      <PageHeader
        eyebrow="My Projects"
        title="Applicants"
        subtitle="Volunteers who applied to your projects. Review their answers and resumes, then approve or reject."
        backHref="/nonprofit/dashboard"
        backLabel="Back to my projects"
      />

      <div className="mx-auto max-w-7xl px-6 py-12">
        {loading ? (
          <div className="h-96 animate-pulse rounded-xl bg-white" />
        ) : error && projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-white py-20 text-center">
            <h2 className="text-lg font-semibold text-[#092130]">Couldn&apos;t load applicants</h2>
            <p role="alert" className="mt-2 max-w-md text-sm text-red-700">
              {error}
            </p>
            <p className="mt-2 max-w-md text-sm text-[#475569]">
              This is a temporary problem loading your projects. Your listings were not removed.
            </p>
            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="mt-6 rounded-md bg-[#114160] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#092130]"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {error && (
              <div className="mb-6 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                {error}
              </div>
            )}

            <div className="mb-6 flex flex-col gap-4 rounded-xl border border-[#E2E8F0] bg-white p-4 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap gap-2">
                {STATUS_FILTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                      statusFilter === s
                        ? "bg-[#114160] text-white"
                        : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                    }`}
                  >
                    {s === "all" ? "All" : STATUS_LABELS[s]} ({countFor(s)})
                  </button>
                ))}
              </div>
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] outline-none focus:border-[#114160]"
              >
                <option value="all">All projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>

            {projects.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white py-20 text-center">
                <h2 className="text-lg font-semibold text-[#092130]">No projects yet</h2>
                <p className="mt-2 text-sm text-[#475569]">Create a project so volunteers can apply to it.</p>
                <Link
                  href="/nonprofit/dashboard/edit/new"
                  className="mt-6 rounded-md bg-[#114160] px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-[#092130]"
                >
                  + Create Project
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
                <aside className="w-full shrink-0 rounded-xl border border-[#E2E8F0] bg-white p-6 lg:sticky lg:top-24 lg:w-80">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by name or project..."
                className="mb-4 w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] outline-none transition focus:border-[#114160] focus:ring-1 focus:ring-[#114160]"
              />
              <ul className="-mx-2 space-y-1">
                {visible.map((app) => (
                  <li key={app.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(app.id);
                        setActionError(null);
                        setActionMessage(null);
                        void markViewed(app);
                      }}
                      className={`w-full rounded-md border-l-4 px-3 py-3 text-left transition ${
                        selectedId === app.id
                          ? "border-[#4A0E99] bg-[#F8FAFC]"
                          : "border-transparent hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#092130] line-clamp-1">
                          {app.applicant_name || "Volunteer"}
                        </p>
                        <StatusBadge status={app.status} />
                      </div>
                      <p className="mt-0.5 text-xs font-medium text-[#475569] line-clamp-1">
                        {projectTitles.get(app.project_id) ?? "Project"}
                      </p>
                    </button>
                  </li>
                ))}
                {visible.length === 0 && (
                  <li className="px-3 py-6 text-center text-sm text-[#94A3B8]">No applicants here yet.</li>
                )}
              </ul>
            </aside>

            <section className="min-h-[28rem] flex-1 rounded-xl border border-[#E2E8F0] bg-white p-8">
              {!selected ? (
                <div className="flex h-full min-h-[24rem] flex-col items-center justify-center text-center">
                  <h3 className="text-lg font-semibold text-[#092130]">Select an applicant</h3>
                  <p className="mt-2 max-w-xs text-sm text-[#475569]">
                    Click a name in the list to view their answers and resume.
                  </p>
                </div>
              ) : (
                <div className="space-y-8">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#D3E6F2] text-xl font-bold text-[#114160]">
                        {(selected.applicant_name || "V").charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <h2 className="text-2xl font-bold text-[#092130]">
                          {selected.applicant_name || "Volunteer"}
                        </h2>
                        <p className="text-sm font-semibold text-[#114160]">
                          {projectTitles.get(selected.project_id) ?? "Project"}
                        </p>
                        <div className="mt-2 space-y-2">
                          {contactLookupError ? (
                            <p role="alert" className="text-sm text-red-700">
                              {contactLookupError}
                            </p>
                          ) : sharedContacts[selected.id] ? (
                            <>
                              <p className="break-all text-sm text-[#475569]">
                                {sharedContacts[selected.id]}
                              </p>
                              <a
                                href={`mailto:${sharedContacts[selected.id]}`}
                                className="inline-flex rounded-md bg-[#114160] px-3 py-2 text-sm font-semibold text-white hover:bg-[#092130]"
                              >
                                Email contact
                              </a>
                            </>
                          ) : (
                            <p className="text-sm text-[#64748B]">
                              Contact email not shared
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <StatusBadge status={selected.status} />
                      <p className="mt-2 text-xs text-[#64748B]">
                        Applied {new Date(selected.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-[#E2E8F0] pt-6">
                    <h3 className="mb-4 text-lg font-bold text-[#092130]">Answers</h3>
                    {selected.answers?.length ? (
                      <div className="space-y-4">
                        {selected.answers.map((answer, i) => (
                          <div key={i} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
                            <p className="mb-2 text-sm font-semibold text-[#092130]">{answer.q}</p>
                            <p className="whitespace-pre-line text-sm leading-6 text-[#475569]">{answer.a}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm italic text-[#94A3B8]">No answers recorded.</p>
                    )}
                  </div>

                  {actionError && (
                    <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</div>
                  )}
                  {actionMessage && (
                    <div role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700">{actionMessage}</div>
                  )}
                  {updatingId === selected.id && (
                    <p role="status" className="text-sm text-[#475569]">Saving decision...</p>
                  )}

                  <div aria-label="Application decision and resume actions" className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-6 sm:grid-cols-2 xl:grid-cols-3">
                    <button
                      type="button"
                      disabled={updatingId !== null || selected.status === "approved"}
                      onClick={() => updateStatus(selected, "approved")}
                      className="min-h-11 rounded-lg bg-[#114160] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#092130] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2182BF] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={updatingId !== null || selected.status === "rejected"}
                      onClick={() => updateStatus(selected, "rejected")}
                      className="min-h-11 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={!selected.resume_path}
                      onClick={() => downloadResume(selected)}
                      className="message-action min-h-11"
                    >
                      Download Resume
                    </button>
                  </div>

                  <EmailApplicantForm key={selected.id} applicationId={selected.id} />
                </div>
              )}
            </section>
          </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
