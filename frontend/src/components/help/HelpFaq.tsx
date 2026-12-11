import Link from "next/link";
import type { ReactNode } from "react";

type Question = { question: string; answer: ReactNode };
type Group = { title: string; questions: Question[] };

const groups: Group[] = [
  {
    title: "For volunteers",
    questions: [
      {
        question: "How do I find a project that fits me?",
        answer: <>Use <Link href="/projects" className="hsf-link">Browse Projects</Link> to search by title, organization, or skill and filter by cause area or skills needed. Save cause areas in <Link href="/volunteer/profile" className="hsf-link">My Profile</Link>, then turn on <strong>Use my interests</strong> in Browse Projects to filter with them.</>,
      },
      {
        question: "How do I apply to a project?",
        answer: <>Open an Active project from <Link href="/projects" className="hsf-link">Browse Projects</Link> and choose <strong>Apply</strong>. Enter your name, answer the short questions, upload a PDF, DOC, or DOCX resume, and submit. You can apply once per project.</>,
      },
      {
        question: "Where can I check my application status?",
        answer: <>Open <Link href="/volunteer/projects" className="hsf-link">My Projects</Link> to see applications under review, current projects, and applications that were not selected. Open an application&apos;s details to see its available history.</>,
      },
      {
        question: "Why are there separate Save profile and Save interests buttons?",
        answer: <>Skills and experience belong to your profile; cause areas are saved separately. On <Link href="/volunteer/profile" className="hsf-link">My Profile</Link>, choose <strong>Save profile</strong> for profile changes and <strong>Save interests</strong> for cause-area selections.</>,
      },
    ],
  },
  {
    title: "For organizations",
    questions: [
      {
        question: "How do I publish a project?",
        answer: <>From <Link href="/nonprofit/dashboard" className="hsf-link">My Projects</Link>, choose <strong>Create Project</strong>, fill in the details, set its status to <strong>Active</strong>, and save it. Drafts stay private; only Active projects appear to volunteers and accept applications.</>,
      },
      {
        question: "How do I review applicants?",
        answer: <>Open <Link href="/nonprofit/dashboard/applicants" className="hsf-link">Applicants</Link>, select an application to read its answers and resume, then choose <strong>Approve</strong> or <strong>Reject</strong>. Approval asks for confirmation before it is saved.</>,
      },
    ],
  },
  {
    title: "For everyone",
    questions: [
      {
        question: "Can we message before an application is approved?",
        answer: <>Yes. Open <Link href="/messages" className="hsf-link">Messages</Link> and choose <strong>New message</strong> to select an application. Messaging is available while an application is pending or approved. A rejected application&apos;s conversation remains readable but cannot receive new messages.</>,
      },
      {
        question: "Is my contact email shared automatically?",
        answer: <>No. Contact sharing is optional and off by default. Volunteers can change it in <Link href="/volunteer/profile" className="hsf-link">My Profile</Link>; organizations can change it in <Link href="/nonprofit/settings" className="hsf-link">Settings</Link>. Your login email is not shown as a shared contact address.</>,
      },
    ],
  },
];

export default function HelpFaq() {
  return (
    <section aria-labelledby="common-questions-heading">
      <h2 id="common-questions-heading" className="hsf-heading text-2xl font-semibold text-[#1A1A1A]">Common questions</h2>
      <p className="mt-2 text-sm text-[#5B6B7C]">Open a question for a quick answer and a link to the right page.</p>
      <div className="mt-6 space-y-8">
        {groups.map(group => (
          <div key={group.title}>
            <h3 className="mb-3 text-base font-semibold text-[#1A1A1A]">{group.title}</h3>
            <div className="space-y-3">
              {group.questions.map(({ question, answer }) => (
                <details key={question} className="hsf-card hsf-card-still overflow-hidden">
                  <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-[#1A1A1A] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#4A0E99]">{question}</summary>
                  <div className="border-t border-[#D9DFF0] px-5 py-4 text-sm leading-6 text-[#4C5D72]">{answer}</div>
                </details>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
