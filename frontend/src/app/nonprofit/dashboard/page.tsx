"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import supabase from "@/lib/supabase";
import { useAuth } from "@/components/auth/AuthProvider";
import PageHeader from "@/components/layout/PageHeader";

interface Post {
  id: string;
  title: string;
  content: string;
  status: "Draft" | "Active" | "Closed";
  poster_name?: string;
  created_at: string;
}

type ApplicantCounts = Record<string, { total: number; pending: number }>;

async function loadPosts(uid: string) {
  const { data, error } = await supabase
    .from("posts")
    .select("*")
    .eq("user_id", uid)
    .order("created_at", { ascending: false });
  if (error || !data) return { error: error?.message ?? "Unknown error" };

  const ids = data.map((p) => p.id);
  const { data: apps } = ids.length
    ? await supabase.from("applications").select("project_id, status").in("project_id", ids)
    : { data: [] };
  const counts: ApplicantCounts = {};
  for (const app of apps ?? []) {
    const entry = (counts[app.project_id] ??= { total: 0, pending: 0 });
    entry.total += 1;
    if (app.status === "pending") entry.pending += 1;
  }
  return { posts: data as Post[], counts };
}

export default function NonprofitDashboard() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const emailName = user?.email?.split("@")[0] ?? "";
  const userName = emailName ? emailName.charAt(0).toUpperCase() + emailName.slice(1) : "User";

  const [posts, setPosts] = useState<Post[]>([]);
  const [applicantCounts, setApplicantCounts] = useState<ApplicantCounts>({});
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchPosts = useCallback((uid: string) => {
    return loadPosts(uid).then((result) => {
      if ("error" in result) {
        setActionError(`Couldn't load your projects: ${result.error}`);
      } else {
        setPosts(result.posts);
        setApplicantCounts(result.counts);
      }
      setLoading(false);
    }).catch(() => {
      setActionError("Couldn't load your projects.");
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (userId) void fetchPosts(userId);
  }, [userId, fetchPosts]);

  const handleStatusChange = async (postId: string, newStatus: Post["status"]) => {
    setActionError(null);
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, status: newStatus } : p)));

    const { error } = await supabase
      .from("posts")
      .update({ status: newStatus })
      .eq("id", postId);

    if (error && userId) {
      setActionError(`Couldn't update the project status: ${error.message}`);
      void fetchPosts(userId);
    }
  };

  const handleDelete = async (postId: string) => {
    const confirmDelete = window.confirm("Are you sure you want to delete this project?");
    if (!confirmDelete) return;

    setActionError(null);
    setPosts((prev) => prev.filter((p) => p.id !== postId));

    const { error } = await supabase.from("posts").delete().eq("id", postId);
    if (error && userId) {
      setActionError(`Couldn't delete the project: ${error.message}`);
      void fetchPosts(userId);
    }
  };

  const activePosts = posts.filter((p) => p.status === "Active");
  const draftPosts = posts.filter((p) => p.status === "Draft");
  const closedPosts = posts.filter((p) => p.status === "Closed");

  const pendingApplicants = Object.values(applicantCounts).reduce((sum, c) => sum + c.pending, 0);

  const stats = [
    { label: "Live projects", value: activePosts.length },
    { label: "Drafts", value: draftPosts.length },
    { label: "Completed", value: closedPosts.length },
    { label: "Applicants to review", value: pendingApplicants },
  ];

  return (
    <div className="hsf-page">
      <PageHeader
        eyebrow={`Welcome back, ${userName}`}
        title="My Projects"
        subtitle="Create, publish, and manage your organization's volunteer projects."
        actions={
          <>
            <Link
              href="/nonprofit/dashboard/applicants"
              className="application-action application-action-secondary"
            >
              Applicants{pendingApplicants > 0 ? ` (${pendingApplicants} new)` : ""}
            </Link>
            <Link
              href="/nonprofit/dashboard/edit/new"
              className="application-action application-action-primary"
            >
              + Create Project
            </Link>
          </>
        }
      >
        <div className="hsf-header-metrics grid-cols-2 md:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label}>
              <p className="hsf-heading hsf-metric text-2xl font-semibold text-[#1A1A1A]">{loading ? "–" : s.value}</p>
              <p className="mt-1 text-xs font-medium text-[rgba(26,26,26,0.6)]">{s.label}</p>
            </div>
          ))}
        </div>
      </PageHeader>

      <main className="mx-auto max-w-7xl px-6 py-12">
        {actionError && (
          <div className="mb-6 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {actionError}
          </div>
        )}
        {loading ? (
          <div className="divide-y divide-[#D9E2EC] border-t border-[#D9E2EC]">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-24 animate-pulse bg-[#F7F8FB]" />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="hsf-empty px-6 py-14 sm:px-8">
            <h3 className="hsf-heading text-base font-semibold text-[#1A1A1A]">No projects found</h3>
            <p className="mt-1 text-sm text-[#5B6B7C]">Create your first project to get started.</p>
            <Link
              href="/nonprofit/dashboard/edit/new"
              className="application-action application-action-primary mt-6"
            >
              Create Project
            </Link>
          </div>
        ) : (
          <div className="space-y-10">
            {activePosts.length > 0 && (
              <PostSection
                title={`Live Projects (${activePosts.length})`}
                posts={activePosts}
                applicantCounts={applicantCounts}
                onStatusChange={handleStatusChange}
                onDelete={handleDelete}
              />
            )}
            {draftPosts.length > 0 && (
              <PostSection
                title={`Drafts (${draftPosts.length})`}
                posts={draftPosts}
                applicantCounts={applicantCounts}
                onStatusChange={handleStatusChange}
                onDelete={handleDelete}
              />
            )}
            {closedPosts.length > 0 && (
              <PostSection
                title={`Completed (${closedPosts.length})`}
                posts={closedPosts}
                applicantCounts={applicantCounts}
                onStatusChange={handleStatusChange}
                onDelete={handleDelete}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function PostSection({
  title,
  posts,
  applicantCounts,
  onStatusChange,
  onDelete,
}: {
  title: string;
  posts: Post[];
  applicantCounts: ApplicantCounts;
  onStatusChange: (id: string, status: Post["status"]) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section>
      <h2 className="hsf-heading mb-2 text-base font-semibold text-[#1A1A1A]">{title}</h2>
      <div className="hsf-panel">
        {posts.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            applicants={applicantCounts[post.id] ?? { total: 0, pending: 0 }}
            onStatusChange={(status) => onStatusChange(post.id, status)}
            onDelete={() => onDelete(post.id)}
          />
        ))}
      </div>
    </section>
  );
}

function PostCard({
  post,
  applicants,
  onStatusChange,
  onDelete,
}: {
  post: Post;
  applicants: { total: number; pending: number };
  onStatusChange: (status: Post["status"]) => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const statusLabel =
    post.status === "Active" ? "Live" : post.status === "Closed" ? "Completed" : "Draft";

  return (
    <article className="hsf-row px-4 py-5 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-[#5B6B7C]">
            {statusLabel}
            {" · "}
            {new Date(post.created_at).toLocaleDateString()}
            {" · "}
            {applicants.total} {applicants.total === 1 ? "applicant" : "applicants"}
            {applicants.pending > 0 ? ` · ${applicants.pending} to review` : ""}
          </p>
          <h3 className="hsf-heading mt-1 text-lg font-semibold text-[#1A1A1A] line-clamp-2">
            <Link href={`/nonprofit/dashboard/post/${post.id}`} className="hover:text-[#114160]">
              {post.title}
            </Link>
          </h3>
          <p className="mt-2 max-w-[65ch] text-sm text-[#5B6B7C] line-clamp-2">
            {post.content || "No description provided."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href={`/nonprofit/dashboard/applicants?project=${post.id}`}
            className="application-action application-action-primary"
          >
            View applicants
          </Link>
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              aria-label="Project actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
              className="application-action application-action-secondary px-3"
            >
              More
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-full z-10 mt-1 w-48 rounded-xl border border-[#D9E2EC] bg-white py-1 shadow-lg">
                <Link href={`/nonprofit/dashboard/post/${post.id}`} className="block px-4 py-2 text-sm text-[#1A1A1A] hover:bg-[#F7F8FB]">View Project</Link>
                <Link href={`/nonprofit/dashboard/edit/${post.id}`} className="block px-4 py-2 text-sm text-[#1A1A1A] hover:bg-[#F7F8FB]">Edit Project</Link>
                {post.status === "Closed" && (
                  <Link href={`/nonprofit/dashboard/post/${post.id}`} className="block px-4 py-2 text-sm text-[#1A1A1A] hover:bg-[#F7F8FB]">Report outcome</Link>
                )}
                <button onClick={() => { onStatusChange("Draft"); setMenuOpen(false); }} className="block w-full px-4 py-2 text-left text-sm text-[#1A1A1A] hover:bg-[#F7F8FB]">Set as Draft</button>
                <button onClick={() => { onStatusChange("Active"); setMenuOpen(false); }} className="block w-full px-4 py-2 text-left text-sm text-[#1A1A1A] hover:bg-[#F7F8FB]">Set as Active</button>
                <button onClick={() => { onStatusChange("Closed"); setMenuOpen(false); }} className="block w-full px-4 py-2 text-left text-sm text-[#1A1A1A] hover:bg-[#F7F8FB]">Set as Completed</button>
                <button onClick={() => { onDelete(); setMenuOpen(false); }} className="block w-full px-4 py-2 text-left text-sm text-[#9B1C1C] hover:bg-[#FDF2F2]">Delete Post</button>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
