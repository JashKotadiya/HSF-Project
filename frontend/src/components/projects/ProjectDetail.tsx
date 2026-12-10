"use client";

import { useState } from "react";
import CardSurface from "@/components/ui/CardSurface";
import { getMilestones, getSkills, Project } from "@/lib/projects";

const TABS = ["Project details", "Project plan", "About the org"] as const;

function Section({ title, text }: { title: string; text?: string | null }) {
  if (!text?.trim()) return null;
  return (
    <div>
      <h3 className="mb-2 text-lg font-bold text-[#1A1A1A]">{title}</h3>
      <p className="whitespace-pre-line text-sm leading-7 text-[#5B6B7C]">{text}</p>
    </div>
  );
}

function Bullets({ text }: { text?: string | null }) {
  const lines = (text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return <p className="text-sm italic text-[#94A3B8]">Not specified</p>;
  }
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-[#5B6B7C]">
      {lines.map((line, i) => (
        <li key={i}>{line}</li>
      ))}
    </ul>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="hsf-pill">
      {children}
    </span>
  );
}

/** Full project view; `action` is rendered in the sidebar (Apply, Edit, etc.). */
export default function ProjectDetail({
  project,
  action,
}: {
  project: Project;
  action?: React.ReactNode;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Project details");
  const skills = getSkills(project);
  const milestones = getMilestones(project);
  const orgName = project.organization_name || "Partner Organization";

  const hasDetails = [
    project.what_we_need,
    project.what_we_have_in_place,
    project.additional_details,
    project.how_this_will_help,
  ].some((t) => t?.trim());

  return (
    <div className="mx-auto max-w-7xl px-6 py-12">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
        <CardSurface feature still className="min-w-0 flex-1">
          <div className="flex gap-6 overflow-x-auto border-b border-[#D9E2EC] px-6">
            {TABS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`-mb-px whitespace-nowrap border-b-2 py-4 text-sm font-semibold transition ${
                  tab === t
                    ? "border-[#114160] text-[#1A1A1A]"
                    : "border-transparent text-[#5B6B7C] hover:text-[#1A1A1A]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="space-y-8 p-6">
            {tab === "Project details" &&
              (hasDetails ? (
                <>
                  <Section title="What we need" text={project.what_we_need} />
                  <Section title="What we have in place" text={project.what_we_have_in_place} />
                  <Section title="Additional details" text={project.additional_details} />
                  <Section title="How this will help" text={project.how_this_will_help} />
                </>
              ) : (
                <Section title="About this project" text={project.content || "No details provided yet."} />
              ))}

            {tab === "Project plan" &&
              (milestones.length === 0 ? (
                <p className="text-sm italic text-[#94A3B8]">No milestones defined yet.</p>
              ) : (
                <ol className="space-y-6">
                  {milestones.map((m, idx) => (
                    <li key={idx} className="flex gap-4">
                      <span className="hsf-icon-well hsf-pill-metric">{idx + 1}</span>
                      <div className="min-w-0">
                        <h3 className="mb-2 text-base font-medium tracking-tight text-[#1A1A1A]">{m.title}</h3>
                        {m.details && <Bullets text={m.details} />}
                      </div>
                    </li>
                  ))}
                </ol>
              ))}

            {tab === "About the org" && (
              <>
                <div className="grid gap-6 sm:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#5B6B7C]">Cause</p>
                    {project.cause ? <Chip>{project.cause}</Chip> : <p className="text-sm italic text-[#94A3B8]">Not specified</p>}
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#5B6B7C]">Posted by</p>
                    <p className="text-sm font-semibold text-[#1A1A1A]">{project.poster_name || orgName}</p>
                  </div>
                </div>
                <Section title="Our mission" text={project.org_mission} />
                {project.org_fun_fact?.trim() && (
                  <div className="rounded-[8px] bg-[#EDE9FF]/70 p-5">
                    <h3 className="mb-2 text-sm font-medium tracking-tight text-[#1A1A1A]">Fun fact</h3>
                    <p className="whitespace-pre-line text-sm text-[#1A1A1A]">{project.org_fun_fact}</p>
                  </div>
                )}
              </>
            )}
          </div>
        </CardSurface>

        <aside className="w-full shrink-0 space-y-6 lg:sticky lg:top-24 lg:w-80">
          <div className="hsf-card hsf-card-still space-y-5 p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-[#D3E6F2] text-lg font-bold text-[#114160]">
                {project.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={project.logo_url} alt={`${orgName} logo`} className="h-full w-full object-cover" />
                ) : (
                  orgName.charAt(0).toUpperCase()
                )}
</div>
              <div>
                <p className="font-semibold text-[#1A1A1A]">{orgName}</p>
                <p className="text-sm text-[#5B6B7C]">{project.location || "Remote"}</p>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#5B6B7C]">Skills needed</p>
              <div className="flex flex-wrap gap-2">
                {skills.length > 0 ? skills.map((s) => <Chip key={s}>{s}</Chip>) : <Chip>General Support</Chip>}
              </div>
            </div>

            <p className="text-sm text-[#5B6B7C]">
              Posted {new Date(project.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
            </p>

            {action}
          </div>

          <div className="hsf-card hsf-card-still space-y-4 p-6">
            <h3 className="text-base font-medium tracking-tight text-[#1A1A1A]">The right volunteer</h3>
            <div>
              <p className="mb-2 text-sm font-semibold text-[#1A1A1A]">Skills & experience</p>
              <Bullets text={project.volunteer_experience} />
            </div>
            <div className="border-t border-[#D9E2EC] pt-4">
              <p className="mb-2 text-sm font-semibold text-[#1A1A1A]">Availability</p>
              <Bullets text={project.volunteer_availability} />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
