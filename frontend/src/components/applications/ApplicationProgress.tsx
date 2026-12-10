import Link from "next/link";
import { messageLink } from "@/lib/messaging";
import { formatMilestoneDate, type ApplicationProgress as Progress } from "@/lib/applicationProgress";

export type ConversationState = "exists" | "none" | "unknown";

/** "missing": the project read succeeded without it. "failed": the read itself failed. */
export type ProjectState = "loaded" | "missing" | "failed";

export default function ApplicationProgress({
  applicationId,
  progress,
  project,
  projectState = project ? "loaded" : "missing",
  conversation,
  contactEmail,
  expanded,
  onToggle,
}: {
  applicationId: string;
  progress: Progress;
  project?: { id: string; title?: string | null; status?: string | null } | null;
  projectState?: ProjectState;
  conversation: ConversationState;
  contactEmail?: string | null;
  expanded: boolean;
  onToggle: () => void;
}) {
  const timelineId = `application-timeline-${applicationId}`;
  const projectOpen = project?.status === "Active";

  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={timelineId}
        onClick={onToggle}
        className="hsf-link min-h-10 text-sm underline underline-offset-4"
      >
        {expanded ? "Hide application details" : "Application details"}
        {project?.title && <span className="sr-only">: {project.title}</span>}
      </button>

      <section id={timelineId} aria-label="Application history" hidden={!expanded} className="mt-2 border-t border-[#D9DFF0] pt-3">
        {expanded && (
          <>
            <ol className="divide-y divide-[#D9DFF0]">
              {progress.steps.map(item => (
                <li key={item.id} className="py-2 [overflow-wrap:anywhere]">
                  <p className={`text-sm font-semibold ${item.upcoming ? "text-[#4C5D72]" : "text-[#092130]"}`}>
                    {item.upcoming && <span className="sr-only">Next: </span>}
                    {item.label}
                  </p>
                  <p className="text-xs text-[#4C5D72]">{item.detail}</p>
                  {item.at ? (
                    <p className="mt-0.5 text-xs text-[#4C5D72]"><time dateTime={item.at}>{formatMilestoneDate(item.at)}</time></p>
                  ) : item.missingDate ? (
                    <p className="mt-0.5 text-xs italic text-[#4C5D72]">{item.missingDate}</p>
                  ) : null}
                </li>
              ))}
            </ol>

            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-[#D9DFF0] pt-3 text-sm">
              {!projectOpen && (
                <span className="text-[#4C5D72]">
                  {project
                    ? "The project is closed, so its page is no longer available."
                    : projectState === "failed"
                      ? "Couldn't load project details. Try again to see the project link."
                      : "This project is no longer available."}
                </span>
              )}
              {conversation === "exists" ? (
                <Link href={messageLink(applicationId)} className="font-semibold text-[#114160] underline">
                  View messages<span className="sr-only">{project?.title ? `: ${project.title}` : ""}</span>
                </Link>
              ) : (
                <span className="text-[#4C5D72]">
                  {conversation === "none" ? "No conversation yet." : "Couldn't check for a conversation."}
                </span>
              )}
              {contactEmail && (
                <a href={`mailto:${contactEmail}`} className="hsf-link underline underline-offset-4">Email the organization</a>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
