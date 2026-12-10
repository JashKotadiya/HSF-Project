import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { getSkills, Project } from "@/lib/projects";
import StatusBadge from "@/components/applications/StatusBadge";
import type { ApplicationStatus } from "@/lib/applications";

export default function ProjectCard({ project, applicationStatus, checkingApplication, applicationError, detailsHref, recommended = false, matchReasons = [] }: {
  project: Project;
  applicationStatus?: ApplicationStatus;
  checkingApplication?: boolean;
  applicationError?: boolean;
  detailsHref?: string;
  recommended?: boolean;
  matchReasons?: readonly string[];
}) {
  const { id, title, content, cause, location, created_at } = project;
  const organizationName = project.organization_name || "Partner Organization";
  const skills = getSkills(project);

  const timeAgo = created_at
    ? formatDistanceToNow(new Date(created_at), { addSuffix: true })
    : "Recently";

  const actionHref = applicationStatus ? "/volunteer/projects" : detailsHref ?? `/projects/${id}`;
  const actionLabel = applicationStatus
    ? "View My Application"
    : checkingApplication || applicationError
      ? "View Details"
      : "View & Apply";

  return (
    <article className={recommended
      ? "px-4 py-4 sm:px-5"
      : "hsf-panel px-4 py-5 transition-colors hover:border-[#B5A4F1] sm:px-6"}>
      <div className="flex items-start gap-3 sm:gap-5">
        {project.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={project.logo_url}
            src={project.logo_url}
            alt=""
            width={96}
            height={96}
            loading="lazy"
            decoding="async"
            onError={(event) => { event.currentTarget.hidden = true; }}
            className="size-16 shrink-0 rounded-2xl border border-[#D9DFF0] bg-[#F8FAFC] object-cover sm:size-24"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:gap-4 sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs font-medium text-[#5B6B7C] line-clamp-1">
                {organizationName}
              </span>
              <span className="text-xs text-[#5B6B7C]">{timeAgo}</span>
              {(location || cause) && (
                <span className="text-xs text-[#5B6B7C] [overflow-wrap:anywhere]">
                  {[location || "Remote", cause].filter(Boolean).join(" · ")}
                </span>
              )}
            </div>

            <h3 className="hsf-heading text-xl font-semibold text-[#092130] line-clamp-2 [overflow-wrap:anywhere]">
              {title}
            </h3>

            {(applicationStatus || checkingApplication) && (
              <div className="mt-1 flex items-center gap-2">
                {applicationStatus ? (
                  <>
                    <span className="text-xs text-[#5B6B7C]">Your application</span>
                    <StatusBadge status={applicationStatus} />
                  </>
                ) : (
                  <p role="status" className="text-xs text-[#5B6B7C]">Checking your application...</p>
                )}
              </div>
            )}

            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-[#5B6B7C] line-clamp-2">
              {content || "No description provided yet."}
            </p>

            {skills.length > 0 && (
              <p className="mt-2 text-xs text-[#5B6B7C]">
                {skills.slice(0, 4).join(" · ")}
                {skills.length > 4 ? ` · +${skills.length - 4} more` : ""}
              </p>
            )}
            {matchReasons.length > 0 && (
              <ul aria-label="Why this project was recommended" className="mt-2 flex flex-wrap gap-x-4 gap-y-0.5 text-xs leading-5 text-[#4C5D72]">
                {matchReasons.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            )}
          </div>

          <div className="shrink-0 sm:pt-1">
            <Link
              href={actionHref}
              className={`application-action ${applicationStatus ? "application-action-secondary" : "application-action-primary"}`}
            >
              {actionLabel}
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}
