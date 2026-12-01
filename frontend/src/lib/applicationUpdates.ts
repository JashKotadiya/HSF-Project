import supabase from "@/lib/supabase";
import type { ApplicationStatus } from "@/lib/applications";

export const APPLICATION_STATUS_UPDATED = "hsf:application-status-updated";

export type ApplicationUpdate = {
  event_id: string;
  application_id: string;
  project_title: string | null;
  kind: "viewed" | "decision";
  status: ApplicationStatus;
};

export type UpdateFeed = { cursor: string; pending: ApplicationUpdate[]; seen: string[] };

export function isApplicationUpdate(value: unknown): value is ApplicationUpdate {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<ApplicationUpdate>;
  return typeof event.event_id === "string" && typeof event.application_id === "string"
    && (typeof event.project_title === "string" || event.project_title === null)
    && (event.kind === "viewed" || event.kind === "decision")
    && (event.status === "pending" || event.status === "approved" || event.status === "rejected");
}

export async function fetchApplicationUpdates(cursor: string | null, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("list_my_application_status_updates", {
    p_cursor: cursor,
  }).abortSignal(signal);
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error || typeof data?.next_cursor !== "string" || !Array.isArray(data.events)
    || data.events.length > 25 || !data.events.every(isApplicationUpdate)) {
    throw new Error("Couldn't check for application updates.");
  }
  return { cursor: data.next_cursor, events: data.events as ApplicationUpdate[] };
}

export function mergeApplicationUpdates(previous: UpdateFeed | null, page: { cursor: string; events: ApplicationUpdate[] }): UpdateFeed {
  // The initial request only establishes a baseline. Keep the latest update per
  // application so an approval is replaced by a later reversal.
  const pending = new Map((previous?.pending ?? []).map(event => [event.application_id, event]));
  const seen = new Set(previous?.seen ?? []);
  if (previous) {
    for (const event of page.events) {
      if (seen.has(event.event_id)) continue;
      seen.add(event.event_id);
      pending.delete(event.application_id);
      pending.set(event.application_id, event);
    }
  }
  return { cursor: page.cursor, pending: Array.from(pending.values()).slice(-50), seen: Array.from(seen).slice(-100) };
}
