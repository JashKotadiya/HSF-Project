import Link from "next/link";
import { messageLink } from "@/lib/messaging";
import { formatMilestoneDate, type ApplicationProgress as Progress, type StageState, type TimelineStepType } from "@/lib/applicationProgress";

export type ConversationState = "exists" | "none" | "unknown";

// Each state has its own shape as well as color, so progress never depends on color alone.
function Shape({ kind }: { kind: StageState | TimelineStepType }) {
  const common = { "aria-hidden": true, focusable: false, viewBox: "0 0 20 20", className: "h-5 w-5 shrink-0" } as const;
  if (kind === "rejected") {
    return (
      <svg {...common} className={`${common.className} text-slate-600`}>
        <rect x="2" y="2" width="16" height="16" rx="3" fill="currentColor" />
        <path d="M7 7l6 6M13 7l-6 6" stroke="white" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (kind === "reopened") {
    return (
      <svg {...common} className={`${common.className} text-amber-700`}>
        <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M13 8H8.5a2.5 2.5 0 000 5H12M10 6l-2 2 2 2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (kind === "current" || kind === "viewed") {
    return (
      <svg {...common} className={`${common.className} text-amber-700`}>
        <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="10" cy="10" r="4" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "waiting" || kind === "awaiting-review" || kind === "awaiting-decision") {
    return (
      <svg {...common} className={`${common.className} text-slate-400`}>
        <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" />
      </svg>
    );
  }
  const tone = kind === "approved" ? "text-emerald-700" : "text-[#114160]";
  return (
    <svg {...common} className={`${common.className} ${tone}`}>
      <circle cx="10" cy="10" r="9" fill="currentColor" />
      <path d="M6 10.5l2.5 2.5L14 7.5" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** "missing": the project read succeeded without it. "failed": the read itself failed. */
export type ProjectState = "loaded" | "missing" | "failed";

export default function ApplicationProgress({
  applicationId,
  progress,
  project,
  projectState = project ? "loaded" : "missing",
  conversation,
  expanded,
  onToggle,
}: {
  applicationId: string;
  progress: Progress;
  project?: { id: string; title?: string | null; status?: string | null } | null;
  projectState?: ProjectState;
  conversation: ConversationState;
  expanded: boolean;
  onToggle: () => void;
}) {
  const timelineId = `application-timeline-${applicationId}`;
  const projectOpen = project?.status === "Active";

  return (
    <div className="mt-4 border-t border-[#E2E8F0] pt-4">
      <p className="mb-2 text-xs font-semibold uppercase text-[#64748B]">Application progress</p>
      <p className="mb-3 text-sm font-medium text-[#092130] [overflow-wrap:anywhere]">{progress.headline}</p>
      <ol aria-label="Application progress steps" className="grid grid-cols-3 gap-2">
        {progress.stages.map(stage => (
          <li key={stage.key} className="flex min-w-0 flex-col items-start gap-1">
            <Shape kind={stage.state} />
            <span className="text-xs font-medium leading-snug text-[#475569] [overflow-wrap:anywhere]">
              {stage.label}
              <span className="sr-only">: {stage.stateText}</span>
            </span>
          </li>
        ))}
      </ol>

      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={timelineId}
        onClick={onToggle}
        className="mt-3 text-sm font-semibold text-[#114160] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2182BF]"
      >
        {expanded ? "Hide timeline" : "Show timeline"}
        {project?.title && <span className="sr-only">: {project.title}</span>}
      </button>

      {expanded && (
        <section id={timelineId} aria-label="Application timeline" className="mt-3 rounded-lg bg-[#F8FAFC] p-4">
          <ol className="space-y-4">
            {progress.steps.map(item => (
              <li key={item.id} className="flex gap-3">
                <Shape kind={item.type} />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className={`text-sm font-semibold ${item.upcoming ? "text-[#64748B]" : "text-[#092130]"}`}>
                    {item.upcoming && <span className="sr-only">Next: </span>}
                    {item.label}
                  </p>
                  <p className="text-xs text-[#475569]">{item.detail}</p>
                  {item.at ? (
                    <p className="mt-0.5 text-xs text-[#64748B]"><time dateTime={item.at}>{formatMilestoneDate(item.at)}</time></p>
                  ) : item.missingDate ? (
                    <p className="mt-0.5 text-xs italic text-[#64748B]">{item.missingDate}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-[#E2E8F0] pt-3 text-sm">
            {project && projectOpen ? (
              <Link href={`/projects/${project.id}`} className="font-semibold text-[#114160] underline">
                Open project page<span className="sr-only">: {project.title || "project"}</span>
              </Link>
            ) : (
              <span className="text-[#64748B]">
                {project
                  ? "The project is closed, so its page is no longer available."
                  : projectState === "failed"
                    ? "Couldn't load project details. Try again to see the project link."
                    : "This project is no longer available."}
              </span>
            )}
            {conversation === "exists" ? (
              <Link href={messageLink(applicationId)} className="font-semibold text-[#114160] underline">
                Open conversation<span className="sr-only">{project?.title ? `: ${project.title}` : ""}</span>
              </Link>
            ) : (
              <span className="text-[#64748B]">
                {conversation === "none" ? "No conversation yet." : "Couldn't check for a conversation."}
              </span>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
