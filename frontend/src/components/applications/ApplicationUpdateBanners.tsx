"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/auth/AuthProvider";
import StatusBadge from "@/components/applications/StatusBadge";
import {
  APPLICATION_STATUS_UPDATED,
  fetchApplicationUpdates,
  isApplicationUpdate,
  mergeApplicationUpdates,
  type ApplicationUpdate,
  type UpdateFeed,
} from "@/lib/applicationUpdates";
import { messageLink } from "@/lib/messaging";

function readFeed(key: string): UpdateFeed | null {
  try {
    const raw = localStorage.getItem(key);
    const cache = raw ? JSON.parse(raw) : null;
    if (typeof cache?.cursor === "string" && Array.isArray(cache.pending)
      && cache.pending.length <= 50 && cache.pending.every(isApplicationUpdate)
      && Array.isArray(cache.seen) && cache.seen.length <= 100
      && cache.seen.every((id: unknown) => typeof id === "string")) return cache;
  } catch {
    // Continue with an in-memory baseline when storage is unavailable.
  }
  return null;
}

function updateText(event: ApplicationUpdate) {
  if (event.kind === "viewed") return "The organization viewed your application.";
  if (event.status === "approved") return "Your application was approved.";
  if (event.status === "rejected") return "Your application was not selected.";
  return "Your application is back under review.";
}

export default function ApplicationUpdateBanners() {
  const { user, role, loading } = useAuth();
  if (loading || role !== "volunteer" || !user) return null;
  return <Updates key={user.id} storageKey={`hsf-application-updates-v1:${user.id}`} />;
}

function Updates({ storageKey }: { storageKey: string }) {
  const feed = useRef<UpdateFeed | null>(null);
  const [updates, setUpdates] = useState<ApplicationUpdate[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    let unavailable = false;
    feed.current = readFeed(storageKey) ?? feed.current;

    function syncStorage(event: StorageEvent) {
      if (event.key !== storageKey || !event.newValue) return;
      const shared = readFeed(storageKey);
      if (shared) {
        const previous = feed.current;
        feed.current = shared;
        setUpdates(shared.pending);
        // A different tab may have advanced our cursor before we can poll.
        // Refresh the timeline for new events, but not for dismissals.
        if (previous && shared.seen.some(id => !previous.seen.includes(id))) {
          window.dispatchEvent(new Event(APPLICATION_STATUS_UPDATED));
        }
      }
    }

    async function refresh() {
      if (inFlight || unavailable || document.visibilityState !== "visible") return;
      inFlight = true;
      const requestedCursor = feed.current?.cursor ?? null;
      try {
        const page = await fetchApplicationUpdates(requestedCursor, controller.signal);
        if (controller.signal.aborted) return;
        if (!page) { unavailable = true; return; }
        feed.current = readFeed(storageKey) ?? feed.current;
        if ((feed.current?.cursor ?? null) !== requestedCursor) return;
        const changed = page.cursor !== requestedCursor || page.events.length > 0;
        if (changed || !feed.current) {
          const previous = feed.current;
          feed.current = mergeApplicationUpdates(feed.current, page);
          try { localStorage.setItem(storageKey, JSON.stringify(feed.current)); } catch { /* In-memory fallback. */ }
          if (previous && page.events.some(event => !previous.seen.includes(event.event_id))) {
            window.dispatchEvent(new Event(APPLICATION_STATUS_UPDATED));
          }
        }
        setUpdates(feed.current.pending);
      } catch {
        // Keep existing updates and retry on the next poll or return to the app.
      } finally {
        inFlight = false;
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", syncStorage);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", syncStorage);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [storageKey]);

  function dismiss(id: string) {
    const current = readFeed(storageKey) ?? feed.current;
    if (!current) return;
    const next = { ...current, pending: current.pending.filter(event => event.event_id !== id) };
    feed.current = next;
    setUpdates(next.pending);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* In-memory fallback. */ }
  }

  const latest = updates.at(-1);
  return (
    <div className={updates.length ? "mx-auto max-w-7xl px-4 py-4 sm:px-6" : "sr-only"}>
      <p role="status" aria-atomic="true" className="sr-only">
        {latest && `${updates.length} application ${updates.length === 1 ? "update" : "updates"}. ${latest.project_title ?? "Project"}. ${updateText(latest)}`}
      </p>
      {updates.length > 0 && (
        <section aria-label="Application updates" className="max-h-[min(20rem,50dvh)] space-y-2 overflow-y-auto p-1">
          {[...updates].reverse().map(event => (
            <article key={event.event_id} className="hsf-card flex flex-wrap items-center gap-3 p-6">
              <div className="min-w-0 flex-1 basis-52 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-[#1A1A1A]">{event.project_title || "Project"}</p>
                  <StatusBadge status={event.status} />
                </div>
                <p className="mt-1 text-sm text-[#5B6B7C]">{updateText(event)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {event.status === "approved" && <Link href={messageLink(event.application_id)} className="application-action application-action-primary">Message organization</Link>}
                <Link href={`/volunteer/projects#application-${encodeURIComponent(event.application_id)}`} className="application-action application-action-secondary">View application</Link>
                <button type="button" onClick={() => dismiss(event.event_id)} className="application-action application-action-secondary" aria-label={`Dismiss update for ${event.project_title || "project"}`}>Dismiss</button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
