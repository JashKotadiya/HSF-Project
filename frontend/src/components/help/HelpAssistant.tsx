"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { FunctionsHttpError } from "@supabase/supabase-js";
import supabase from "@/lib/supabase";
import { useAuth } from "@/components/auth/AuthProvider";
import CardSurface from "@/components/ui/CardSurface";
import { quickAnswer } from "@/lib/help/quickAnswers";

const MAX_QUESTION_LENGTH = 500;
const UNAVAILABLE = "The help assistant isn't available right now. Please try again later.";

type HelpLink = { label: string; path: string };
type Outcome =
  /** `quickFor` is the question that was answered from the guide, without the AI. */
  | { kind: "answer"; supported: boolean; answer: string; links: HelpLink[]; quickFor?: string }
  | { kind: "error"; message: string };

/**
 * Everything typed, asked or answered here belongs to one signed-in account. `token` tells
 * one such session from the next, so a reply to an earlier session can never land in a later one.
 */
type Session = { token: number; userId: string; question: string; asking: boolean; outcome: Outcome | null };

/** Where each kind of account can go next, whether or not the assistant could answer. */
const QUICK_LINKS: Record<"volunteer" | "nonprofit", HelpLink[]> = {
  volunteer: [
    { label: "Browse Projects", path: "/projects" },
    { label: "My Projects", path: "/volunteer/projects" },
    { label: "My Profile", path: "/volunteer/profile" },
  ],
  nonprofit: [
    { label: "My Projects", path: "/nonprofit/dashboard" },
    { label: "Applicants", path: "/nonprofit/dashboard/applicants" },
    { label: "Settings", path: "/nonprofit/settings" },
  ],
};

/** Only pages inside this app are ever shown as links, whatever the server sends. */
const isInternalPath = (path: unknown): path is string =>
  typeof path === "string" && /^\/(?!\/)[A-Za-z0-9/_-]*$/.test(path);

function LinkList({ title, links }: { title: string; links: HelpLink[] }) {
  if (links.length === 0) return null;
  return (
    <div>
      {title && <p className="mb-2 text-sm font-semibold text-[#5B6B7C]">{title}</p>}
      <ul className="flex flex-wrap gap-2">
        {links.map((link) => (
          <li key={`${link.path}-${link.label}`}>
            <Link
              href={link.path}
              className="inline-block rounded-md border border-[#A792FF] px-3 py-1.5 text-sm font-semibold text-[#4A0E99] transition hover:bg-[#EDE9FF]"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * PROTOTYPE (issue #106): an AI assistant that explains how to use HSF. It is read-only:
 * it cannot message anyone, apply, approve, or change an account, and it is sent only the
 * typed question (see supabase/functions/help-assistant). Simple questions never reach it:
 * they are answered here from fixed wording (see lib/help/quickAnswers).
 */
export default function HelpAssistant({ compact = false, questionId = "help-question" }: { compact?: boolean; questionId?: string }) {
  const { loading, user, role } = useAuth();
  const userId = user?.id ?? null;
  const [session, setSession] = useState<Session | null>(null);
  // Which session has a question in flight: one at a time, even if Ask is pressed twice
  // before the page updates. `tokens` hands out a new number for each new session.
  const pending = useRef<number | null>(null);
  const tokens = useRef(0);

  // Sign-out or a different account: forget the previous session's question and answer.
  // A reply that is still on its way finds no matching session and is dropped.
  if (session && session.userId !== userId) setSession(null);
  const mine = session && session.userId === userId ? session : null;
  const question = mine?.question ?? "";
  const asking = mine?.asking ?? false;
  const outcome = mine?.outcome ?? null;

  const quickLinks = QUICK_LINKS[role ?? "volunteer"];
  const trimmed = question.trim();

  const change = (value: string) => {
    if (!userId) return;
    const token = ++tokens.current; // used only when this starts a new session
    setSession((previous) =>
      previous && previous.userId === userId
        ? { ...previous, question: value }
        : { token, userId, question: value, asking: false, outcome: null },
    );
  };

  const ask = () => {
    if (!mine || !trimmed || pending.current === mine.token) return;
    const quick = quickAnswer(trimmed, role);
    if (!quick) return askAI(trimmed);
    const { token } = mine;
    setSession((previous) =>
      previous && previous.token === token
        ? { ...previous, outcome: { kind: "answer", supported: true, ...quick, quickFor: trimmed } }
        : previous,
    );
  };

  const askAI = async (asked: string) => {
    if (!mine || pending.current === mine.token) return;
    const { token } = mine;
    // Changes only the session this question was asked in.
    const update = (apply: (current: Session) => Session) =>
      setSession((previous) => (previous && previous.token === token ? apply(previous) : previous));
    pending.current = token;
    update((current) => ({ ...current, asking: true, outcome: null }));

    const { data, error } = await supabase.functions.invoke("help-assistant", { body: { question: asked } });
    if (pending.current === token) pending.current = null;
    const finish = (result: Outcome) => update((current) => ({ ...current, asking: false, outcome: result }));

    if (error) {
      let message = UNAVAILABLE;
      if (error instanceof FunctionsHttpError) {
        try {
          const body = await error.context.json();
          if (typeof body?.error === "string") message = body.error;
        } catch {
          // keep the generic message
        }
      }
      finish({ kind: "error", message });
      return;
    }

    if (typeof data?.answer !== "string" || !data.answer) {
      finish({ kind: "error", message: UNAVAILABLE });
      return;
    }
    const links = Array.isArray(data.links)
      ? (data.links as HelpLink[]).filter((link) => typeof link?.label === "string" && isInternalPath(link?.path))
      : [];
    finish({ kind: "answer", supported: data.supported === true, answer: data.answer, links });
  };

  if (loading) {
    return <div className="h-48 animate-pulse rounded-[12px] bg-[#F7F8FB]" />;
  }

  if (!user) {
    return (
      <CardSurface feature still className="p-7">
        <h2 className="text-xl font-medium tracking-tight text-[#1A1A1A]">AI help</h2>
        <p className="mt-2 text-sm text-[rgba(26,26,26,0.62)]">Sign in to ask the help assistant how to use Human Service Forum.</p>
        <Link href="/" className="application-action application-action-primary mt-4">
          Sign in
        </Link>
      </CardSurface>
    );
  }

  return (
    <div className={compact ? "flex min-h-full flex-1 flex-col" : "space-y-6"}>
      <CardSurface as="section" feature still className={compact ? "flex flex-1 flex-col gap-4 p-4 sm:p-5" : "space-y-4 p-7"}>
        <div className="flex items-center gap-3">
          <h2 className="text-xl font-medium tracking-tight text-[#1A1A1A]">AI help</h2>
          <span className="hsf-pill">Prototype</span>
        </div>
        <p className="text-sm text-[rgba(26,26,26,0.62)]">
          Ask how to use Human Service Forum. Common questions are answered straight from our help guide. Other answers
          are written by an AI from the same guide and can be wrong.
        </p>
        <p className="text-sm text-[rgba(26,26,26,0.62)]">
          Other questions are sent to Google&apos;s Gemini service to write the answer. Don&apos;t include personal
          information, passwords or private messages. This assistant can&apos;t send messages, apply to projects, approve applicants or
          change your account.
        </p>

        <label htmlFor={questionId} className="block text-sm font-semibold text-[#1A1A1A]">
          Your question
        </label>
        <textarea
          id={questionId}
          value={question}
          onChange={(e) => change(e.target.value)}
          maxLength={MAX_QUESTION_LENGTH}
          rows={3}
          placeholder="For example: How do I apply to a project?"
          className={compact ? "hsf-input min-h-24 flex-1 resize-y" : "hsf-input"}
        />
        <button
          type="button"
          onClick={ask}
          disabled={asking || !trimmed}
          className="application-action application-action-primary"
        >
          {asking ? "Thinking…" : "Ask"}
        </button>

        <div aria-live="polite" className="space-y-4">
          {outcome?.kind === "answer" && (
            <>
              <p className="whitespace-pre-wrap text-sm text-[#1A1A1A]">{outcome.answer}</p>
              <LinkList title="Related pages" links={outcome.links} />
              {outcome.quickFor && (
                <p className="text-sm text-[rgba(26,26,26,0.62)]">
                  Answered from the help guide, without AI. Not what you meant?{" "}
                  <button type="button" onClick={() => askAI(outcome.quickFor!)} className="hsf-link">
                    Ask the AI instead
                  </button>
                </p>
              )}
              {!outcome.quickFor && (!outcome.supported || outcome.links.length === 0) && <LinkList title="Where to go next" links={quickLinks} />}
            </>
          )}
          {outcome?.kind === "error" && (
            <>
              <p className="text-sm text-red-600">{outcome.message}</p>
              <LinkList title="Where to go next" links={quickLinks} />
            </>
          )}
        </div>
      </CardSurface>

      {!compact && <section className="hsf-card hsf-card-still p-6">
        <h2 className="text-lg font-medium tracking-tight text-[#1A1A1A]">Need to reach a person?</h2>
        <p className="mt-2 text-sm text-[rgba(26,26,26,0.62)]">
          This assistant is separate from your conversations with volunteers and organizations, and it can&apos;t see them.
          {role === "nonprofit"
            ? " To message an applicant, open Messages and choose New message."
            : " To message an organization about an application, open Messages and choose New message."}
        </p>
        <div className="mt-4">
          <LinkList
            title=""
            links={[{ label: "Messages", path: "/messages" }]}
          />
        </div>
      </section>}
    </div>
  );
}
