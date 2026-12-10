import supabase from "@/lib/supabase";
import type { ApplicationStatus } from "@/lib/applications";

/**
 * Application progress for volunteers (#97), built only from persisted data.
 *
 * Milestones come from the proposed #96 RPC `list_my_application_milestones`
 * (see docs/application-progress-timeline.md). Until it is installed, progress
 * falls back to the saved `created_at`, `viewed_at` and `status` fields and says
 * plainly when a date was never recorded. Nothing here is optimistic, so a
 * decision that failed to save never appears as a timeline event.
 */

export const MILESTONES_RPC = "list_my_application_milestones";

export type MilestoneEvent = {
  event_id: string;
  application_id: string;
  kind: "submitted" | "viewed" | "decision";
  status: ApplicationStatus;
  occurred_at: string | null;
};

export type ProgressApplication = {
  id: string;
  status: ApplicationStatus;
  created_at: string | null;
  viewed_at?: string | null;
};

export type TimelineStepType =
  | "submitted"
  | "viewed"
  | "reviewed"
  | "approved"
  | "rejected"
  | "reopened"
  | "awaiting-review"
  | "awaiting-decision";

export type TimelineStep = {
  id: string;
  type: TimelineStepType;
  label: string;
  detail: string;
  at: string | null;
  /** Shown instead of a timestamp for a recorded step whose date is unknown. */
  missingDate: string | null;
  upcoming: boolean;
};

export type ApplicationProgress = { headline: string; steps: TimelineStep[] };

const STATUSES: ApplicationStatus[] = ["pending", "approved", "rejected"];
const KINDS: MilestoneEvent["kind"][] = ["submitted", "viewed", "decision"];

function validDate(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

export function isMilestoneEvent(value: unknown): value is MilestoneEvent {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<MilestoneEvent>;
  return typeof event.event_id === "string" && typeof event.application_id === "string"
    && KINDS.includes(event.kind as MilestoneEvent["kind"])
    && STATUSES.includes(event.status as ApplicationStatus)
    && (event.occurred_at === null || validDate(event.occurred_at) !== null);
}

/**
 * Returns the caller's saved milestones, or null when the #96 RPC is not
 * installed yet. Other failures throw so the page can offer a retry.
 */
export async function fetchMilestones(): Promise<MilestoneEvent[] | null> {
  const { data, error } = await supabase.rpc(MILESTONES_RPC);
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error || !Array.isArray(data) || !data.every(isMilestoneEvent)) {
    throw new Error("Couldn't load your application history.");
  }
  return data;
}

export function formatMilestoneDate(value: string) {
  return new Date(value).toLocaleString("en-US", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

const DECISION_COPY: Record<ApplicationStatus, { type: TimelineStepType; label: string; detail: string }> = {
  approved: { type: "approved", label: "Approved", detail: "The organization approved your application." },
  rejected: { type: "rejected", label: "Not selected", detail: "The organization decided not to move forward with this application." },
  pending: { type: "reopened", label: "Moved back to review", detail: "An earlier decision was withdrawn. The application is waiting for a new decision." },
};

function step(id: string, type: TimelineStepType, label: string, detail: string, at: string | null, missingDate: string | null): TimelineStep {
  return { id, type, label, detail, at: validDate(at), missingDate: validDate(at) ? null : missingDate, upcoming: false };
}

function submitted(id: string, at: string | null) {
  return step(id, "submitted", "Application submitted", "You sent your application to the organization.", at,
    "The submission date wasn't recorded for this application.");
}

function viewed(id: string, at: string | null) {
  return step(id, "viewed", "Organization viewed your application", "The organization opened your application for the first time.", at,
    "The date of the first view wasn't recorded.");
}

function decision(id: string, status: ApplicationStatus, at: string | null) {
  const copy = DECISION_COPY[status];
  return step(id, copy.type, copy.label, copy.detail, at,
    status === "pending"
      ? "The date it moved back to review wasn't recorded."
      : "The decision date isn't available.");
}

const isDecision = (item: TimelineStep) => item.type === "approved" || item.type === "rejected" || item.type === "reopened";

function laterThan(a: string | null, b: string | null) {
  return a !== null && b !== null && Date.parse(a) > Date.parse(b);
}

/** Recorded steps for one application, ordered, reconciled with its saved status. */
function recordedSteps(app: ProgressApplication, events: MilestoneEvent[]): TimelineStep[] {
  const steps: TimelineStep[] = [];
  // The application and its history are read separately and may reflect different updates.
  const lastDecision = events.findLast(event => event.kind === "decision");
  const useDecisionHistory = lastDecision?.status === app.status;
  let sawView = false;
  for (const event of events) {
    if (event.kind === "submitted") {
      if (!steps.some(item => item.type === "submitted")) steps.push(submitted(event.event_id, event.occurred_at));
    } else if (event.kind === "viewed") {
      // Only the first view is a milestone; repeated views are not progress.
      if (!sawView) steps.push(viewed(event.event_id, event.occurred_at));
      sawView = true;
    } else if (useDecisionHistory) {
      steps.push(decision(event.event_id, event.status, event.occurred_at));
    }
  }

  if (!steps.some(item => item.type === "submitted")) steps.unshift(submitted(`${app.id}:submitted`, app.created_at ?? null));
  const savedView = validDate(app.viewed_at);
  if (!sawView && savedView) {
    const before = steps.findIndex(item => isDecision(item) && laterThan(item.at, savedView));
    steps.splice(before === -1 ? steps.length : before, 0, viewed(`${app.id}:viewed`, savedView));
  }

  if (!useDecisionHistory && app.status !== "pending") {
    steps.push(decision(`${app.id}:status:${app.status}`, app.status, null));
  }

  // A decision implies a review even when no view was recorded.
  if (!steps.some(item => item.type === "viewed")) {
    const firstOutcome = steps.findIndex(item => item.type === "approved" || item.type === "rejected");
    if (firstOutcome !== -1) {
      steps.splice(firstOutcome, 0, step(`${app.id}:reviewed`, "reviewed", "Reviewed by the organization",
        "The organization reviewed your application before deciding.", null,
        "The date the organization first viewed it wasn't recorded."));
    }
  }
  return steps;
}

export function buildProgress(app: ProgressApplication, milestones: MilestoneEvent[] | null): ApplicationProgress {
  const events = (milestones ?? []).filter(event => event.application_id === app.id);
  const steps = recordedSteps(app, events);
  const reviewed = steps.some(item => item.type === "viewed" || item.type === "reviewed");
  const reopened = app.status === "pending" && steps.some(isDecision);

  if (app.status === "pending") {
    if (!reviewed) {
      steps.push({ ...step(`${app.id}:awaiting-review`, "awaiting-review", "Waiting for the organization to review",
        "The organization hasn't opened your application yet.", null, null), upcoming: true });
    }
    steps.push({ ...step(`${app.id}:awaiting-decision`, "awaiting-decision", "Decision not made yet",
      "You'll see the decision here once the organization saves it.", null, null), upcoming: true });
  }

  const headline = app.status === "approved" ? "Accepted"
    : app.status === "rejected" ? "Not selected"
    : reopened ? "Waiting for a new decision"
    : reviewed ? "The organization is reviewing your application"
    : "Waiting for the organization to review";

  return { headline, steps };
}
