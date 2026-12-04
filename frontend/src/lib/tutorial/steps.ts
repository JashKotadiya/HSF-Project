import type { AppRole } from "@/lib/roles";

/**
 * Guided tour content (issues #98 and #99).
 *
 * The reviewed wording, the full walkthroughs behind it and the review checklist live in
 * docs/tutorial-content.md. Change the text there and here together. It is kept in this
 * one file on purpose, so wording can change without touching any tour code. Write it
 * plainly, with no emojis and no em dashes.
 *
 * Change TOUR_VERSION when the tour changes enough that people who already finished
 * or skipped it should be offered it again. Saved progress is scoped to the account
 * and to this version.
 */
export const TOUR_VERSION = 1;

export type TourStep = {
  id: string;
  title: string;
  body: string;
  /** Page the step belongs to. The tour goes there when this step is reached. */
  path?: string;
  /** CSS selector of the real control to point at. A step without one is shown centered. */
  target?: string;
  /** Page name and link, shown next to the step in the text version of the guide. */
  where?: { label: string; href: string };
};

const WELCOME_BODY =
  "This short tour shows the main things you can do here. It never applies, messages or changes anything for you. You can skip it now and replay it any time from Tour & help.";

const HELP_STEP: TourStep = {
  id: "help",
  title: "Tour and help, any time",
  body: "Open Tour & help to replay this tour or read the same guide as plain text.",
  target: "[data-tour-launcher]",
};

const VOLUNTEER_STEPS: TourStep[] = [
  {
    id: "volunteer-welcome",
    title: "Welcome to Human Service Forum",
    body: WELCOME_BODY,
  },
  {
    id: "volunteer-profile",
    title: "Build your profile",
    body: "Add your skills here and choose Save profile. In Interests / Cause Areas farther down, choose the causes you care about and select Save interests.",
    path: "/volunteer/profile",
    target: "#skills",
    where: { label: "My Profile", href: "/volunteer/profile" },
  },
  {
    id: "volunteer-contact",
    title: "Contact sharing is optional",
    body: "You can add a contact email and choose whether organizations reviewing your applications can see it. Sharing is off by default. Your login email stays private and is only used to send you notifications.",
    path: "/volunteer/profile",
    target: "#volunteer-contact-email",
    where: { label: "My Profile", href: "/volunteer/profile" },
  },
  {
    id: "volunteer-browse",
    title: "Find a project",
    body: "Search by title, organization or skill, then narrow the results by cause area and skills needed. Turn on Use my interests to filter by the interests saved on your profile.",
    path: "/projects",
    target: "#search",
    where: { label: "Browse Projects", href: "/projects" },
  },
  {
    id: "volunteer-apply",
    title: "Open a project and apply",
    body: "Open a project to read its details, then choose Apply now. You enter your name, answer a few questions and upload your resume (PDF, DOC or DOCX). Nothing is sent until you submit the form yourself.",
    path: "/projects",
    target: 'a[href^="/projects/"]',
    where: { label: "Browse Projects", href: "/projects" },
  },
  {
    id: "volunteer-track",
    title: "Track your applications",
    body: "A new application shows as Under review. You get an email when the organization decides. Approved projects move to Current projects. Choose Show timeline on a card to see each step so far.",
    path: "/volunteer/projects",
    target: 'nav a[href="/volunteer/projects"]',
    where: { label: "My Projects", href: "/volunteer/projects" },
  },
  {
    id: "volunteer-messages",
    title: "Message the organization",
    body: "Open Messages and choose New message, then pick an application. You can message while an application is under review, so you do not need to wait for approval. Conversations for applications that were not selected are read-only.",
    target: 'nav a[href="/messages"]',
    where: { label: "Messages", href: "/messages" },
  },
  HELP_STEP,
];

const ORGANIZATION_STEPS: TourStep[] = [
  {
    id: "organization-welcome",
    title: "Welcome to Human Service Forum",
    body: WELCOME_BODY,
  },
  {
    id: "organization-settings",
    title: "Describe your organization",
    body: "Add your organization's name, mission and description. Volunteers see them on your project pages. Choose Save Changes to keep them.",
    path: "/nonprofit/settings",
    target: "#organization-name",
    where: { label: "Settings", href: "/nonprofit/settings" },
  },
  {
    id: "organization-contact",
    title: "Contact sharing is optional",
    body: "You can add a contact email and choose whether volunteers who apply to your projects can see it. Sharing is off by default. Your login email stays private and is only used to send you notifications.",
    path: "/nonprofit/settings",
    target: "#contact-email",
    where: { label: "Settings", href: "/nonprofit/settings" },
  },
  {
    id: "organization-projects",
    title: "Create a project",
    body: "Choose Create Project, fill in the details, set Status to Active and choose Save Project. Only Active projects appear to volunteers and accept applications. Drafts stay private until you make them Active.",
    path: "/nonprofit/dashboard",
    target: 'a[href="/nonprofit/dashboard/edit/new"]',
    where: { label: "My Projects", href: "/nonprofit/dashboard" },
  },
  {
    id: "organization-applicants",
    title: "Review applicants",
    body: "This page lists everyone who applied to your projects. You can filter by project or search by name. A new application stays pending until you decide.",
    path: "/nonprofit/dashboard/applicants",
    target: 'nav a[href="/nonprofit/dashboard/applicants"]',
    where: { label: "Applicants", href: "/nonprofit/dashboard/applicants" },
  },
  {
    id: "organization-decision",
    title: "Approve or reject",
    body: "Select an applicant in this list to read their answers and resume, then choose Approve or Reject. You are asked to confirm before an approval is saved, and the volunteer gets an email about either decision. The tour never makes a decision for you.",
    path: "/nonprofit/dashboard/applicants",
    target: "main aside ul li button",
    where: { label: "Applicants", href: "/nonprofit/dashboard/applicants" },
  },
  {
    id: "organization-messages",
    title: "Message a volunteer",
    body: "Open Messages and choose New message, then pick an applicant. You can message before you decide. Email applicant on the Applicants page sends a one-time email instead.",
    target: 'nav a[href="/messages"]',
    where: { label: "Messages", href: "/messages" },
  },
  HELP_STEP,
];

export function stepsForRole(role: AppRole): TourStep[] {
  return role === "nonprofit" ? ORGANIZATION_STEPS : VOLUNTEER_STEPS;
}

export const ROLE_LABELS: Record<AppRole, string> = {
  volunteer: "For volunteers",
  nonprofit: "For organizations",
};
