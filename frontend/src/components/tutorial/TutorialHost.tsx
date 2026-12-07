"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import type { AppRole } from "@/lib/roles";
import { stepsForRole } from "@/lib/tutorial/steps";
import { browserStorage, readStatus, writeStatus, type TourStatus, type TourStorage } from "@/lib/tutorial/progress";
import { findTarget, neighborIndex, placeCard, type Rect } from "@/lib/tutorial/tour";

// How long to wait for a step's control to appear (the page may still be loading) before
// the step is skipped.
const TARGET_WAIT_MS = 2500;
const TARGET_POLL_MS = 100;
const RECHECK_MS = 250;
const CARD = { width: 360, height: 240 };
const HIGHLIGHT_PADDING = 4;

const primaryButton =
  "rounded-md bg-[#4A0E99] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#3a0b78] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A0E99] disabled:opacity-50 motion-reduce:transition-none";
const secondaryButton =
  "rounded-md border border-[#D9E2EC] bg-white px-4 py-2 text-sm font-semibold text-[#1A1A1A] transition hover:bg-[#F7F8FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A0E99] disabled:opacity-50 motion-reduce:transition-none";

const toRect = (element: Element): Rect => {
  const box = element.getBoundingClientRect();
  return { top: box.top, left: box.left, width: box.width, height: box.height };
};

const sameRect = (a: Rect, b: Rect) =>
  a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;

/**
 * Optional guided tour (issue #99). Mounted once in the root layout. It offers the tour
 * once an account is ready, runs it as a card that points at real controls, and keeps a
 * Help button on screen so the tour can be replayed or read as text at any time.
 *
 * The tour only ever points at things. It never clicks, submits, approves or sends
 * anything, and the page stays fully usable while it is open.
 */
export default function TutorialHost() {
  const { loading, user, role } = useAuth();
  if (loading || !user || !role) return null;
  // Keyed by account, so signing in as someone else starts from that person's own progress.
  return <Tour key={user.id} userId={user.id} role={role} />;
}

const currentViewport = () =>
  typeof window === "undefined" ? { width: 1024, height: 768 } : { width: window.innerWidth, height: window.innerHeight };

function Tour({ userId, role }: { userId: string; role: AppRole }) {
  const steps = useMemo(() => stepsForRole(role), [role]);
  const pathname = usePathname();
  const router = useRouter();

  // This component is only rendered once an account is known, which happens in the browser
  // after the page has loaded, so it is safe to read storage for the first state. Someone
  // who has not finished or skipped this version of the tour is offered it.
  const [storage] = useState<TourStorage | null>(browserStorage);
  const [phase, setPhase] = useState<"closed" | "offer" | "tour">(() =>
    readStatus(storage, userId) === null ? "offer" : "closed",
  );
  const [index, setIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  // The control the current step points at, once it has been found on the page.
  const [resolved, setResolved] = useState<{ id: string; rect: Rect } | null>(null);
  const [viewport, setViewport] = useState(currentViewport);

  const opener = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const direction = useRef<1 | -1>(1);
  const pushedFor = useRef<string | null>(null);

  useEffect(() => {
    const update = () => setViewport(currentViewport());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Leave the tour or the offer. A status is remembered for this account and version; if
  // storage is unavailable the tour simply is not remembered between visits.
  const close = useCallback(
    (status: TourStatus | null) => {
      if (status) writeStatus(storage, userId, status);
      restoreFocus.current = true;
      setMenuOpen(false);
      setPhase("closed");
    },
    [storage, userId],
  );

  const start = () => {
    opener.current = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null);
    direction.current = 1;
    pushedFor.current = null;
    setMenuOpen(false);
    setIndex(0);
    setResolved(null);
    setPhase("tour");
  };

  const go = (dir: 1 | -1) => {
    const next = neighborIndex(steps.length, index, dir);
    if (next === null) {
      if (dir === 1) close("completed");
      return;
    }
    direction.current = dir;
    setIndex(next);
  };

  // Each step: go to its page, wait for its control, scroll it into view. A control that
  // never appears (no projects yet, no applicant selected) skips the step.
  useEffect(() => {
    if (phase !== "tour") return;
    const step = steps[index];
    if (!step) return;

    const moveOn = () => {
      const next = neighborIndex(steps.length, index, direction.current);
      if (next === null) {
        if (direction.current === 1) close("completed");
        return;
      }
      setIndex(next);
    };

    if (step.path && pathname !== step.path && pushedFor.current !== step.id) {
      pushedFor.current = step.id;
      router.push(step.path);
    }
    // A step with no control to point at needs nothing more: it is shown centered.
    if (!step.target) return;

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
    const found = () => {
      const element = findTarget(document, step.target);
      if (!element) return false;
      element.scrollIntoView?.({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
      setResolved({ id: step.id, rect: toRect(element) });
      return true;
    };
    if (found()) return;

    let waited = 0;
    const timer = window.setInterval(() => {
      waited += TARGET_POLL_MS;
      if (found()) window.clearInterval(timer);
      else if (waited >= TARGET_WAIT_MS) {
        window.clearInterval(timer);
        moveOn();
      }
    }, TARGET_POLL_MS);
    return () => window.clearInterval(timer);
  }, [phase, index, pathname, steps, router, close]);

  // Keep the highlight on its control while the page scrolls or resizes.
  const step = steps[index];
  const resolvedRect = step?.target && resolved?.id === step.id ? resolved.rect : null;
  const ready = !!step && (!step.target || resolvedRect !== null);

  useEffect(() => {
    const target = step?.target;
    const stepId = step?.id;
    if (phase !== "tour" || !ready || !target || !stepId) return;
    const update = () => {
      const element = findTarget(document, target);
      if (!element) return;
      const rect = toRect(element);
      // Only re-render when the control actually moved.
      setResolved(prev =>
        prev && prev.id === stepId && sameRect(prev.rect, rect) ? prev : { id: stepId, rect },
      );
    };
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    // Content that loads late (a "1 new" badge, a list) can push the control sideways
    // without any scroll or resize, so look again a few times a second.
    const timer = window.setInterval(update, RECHECK_MS);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      window.clearInterval(timer);
    };
  }, [phase, step, ready]);

  // Move keyboard and screen reader focus to the card for each step.
  useEffect(() => {
    if (phase === "tour" && ready) card.current?.focus({ preventScroll: true });
  }, [phase, index, ready]);

  // When the tour ends, give focus back to where it was, or to the Help button.
  useEffect(() => {
    if (phase !== "closed" || !restoreFocus.current) return;
    restoreFocus.current = false;
    const back = opener.current && document.contains(opener.current) ? opener.current : launcher.current;
    back?.focus();
  }, [phase]);

  // Escape skips the tour, or closes the Help menu.
  useEffect(() => {
    if (phase !== "tour" && !menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (phase === "tour") close("dismissed");
      else {
        setMenuOpen(false);
        launcher.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, menuOpen, close]);

  const touring = phase === "tour" && ready;
  const position = placeCard(touring && step.target ? resolvedRect : null, viewport, CARD);
  const isLast = index === steps.length - 1;

  const cardPlacement =
    position.mode === "docked"
      ? position.edge === "top"
        ? "fixed inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))]"
        : "fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))]"
      : position.mode === "center"
        ? "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        : "fixed";

  return (
    <>
      {touring && resolvedRect && step.target && (
        <div
          aria-hidden="true"
          data-tour-highlight
          className="pointer-events-none fixed z-[65] rounded-lg ring-4 ring-[#A792FF] shadow-[0_0_0_9999px_rgba(9,33,48,0.45)] transition-[top,left,width,height] duration-150 motion-reduce:transition-none"
          style={{
            top: resolvedRect.top - HIGHLIGHT_PADDING,
            left: resolvedRect.left - HIGHLIGHT_PADDING,
            width: resolvedRect.width + HIGHLIGHT_PADDING * 2,
            height: resolvedRect.height + HIGHLIGHT_PADDING * 2,
          }}
        />
      )}

      {touring && (
        <div
          ref={card}
          role="dialog"
          aria-modal="false"
          aria-labelledby="tour-title"
          aria-describedby="tour-body"
          tabIndex={-1}
          data-tour-card
          data-layout={position.mode}
          data-edge={position.mode === "docked" ? position.edge : undefined}
          className={`${cardPlacement} z-[70] w-[min(22.5rem,calc(100vw-1rem))] rounded-[12px] border border-[rgba(9,33,48,0.08)] bg-white p-6 text-[#1A1A1A] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_16px_40px_rgba(9,33,48,0.1)] outline-none`}
          style={position.mode === "anchored" ? { top: position.top, left: position.left } : undefined}
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5B6B7C]">
            Step {index + 1} of {steps.length}
          </p>
          <h2 id="tour-title" className="mt-1 text-lg font-bold text-[#1A1A1A]">
            {step.title}
          </h2>
          <p id="tour-body" className="mt-2 text-sm text-[#334155]">
            {step.body}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => go(-1)} disabled={index === 0} className={secondaryButton}>
              Back
            </button>
            <button type="button" onClick={() => go(1)} className={primaryButton}>
              {isLast ? "Finish" : "Next"}
            </button>
            <button type="button" onClick={() => close("dismissed")} className={secondaryButton}>
              Skip tour
            </button>
          </div>
          <p className="mt-3 text-xs text-[#5B6B7C]">
            <Link href="/help/tutorial" className="underline hover:text-[#1A1A1A]">
              Read this guide as text
            </Link>
          </p>
        </div>
      )}

      <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-[60] flex flex-col items-start gap-2 sm:left-6">
        {phase === "offer" && (
          <section
            aria-label="Guided tour offer"
            data-tour-offer
            className="w-[min(20rem,calc(100vw-2rem))] rounded-[12px] border border-[rgba(9,33,48,0.08)] bg-white p-6 text-[#1A1A1A] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_16px_40px_rgba(9,33,48,0.1)]"
          >
            <h2 className="text-base font-bold text-[#1A1A1A]">New here? Take a quick tour</h2>
            <p className="mt-1 text-sm text-[#5B6B7C]">
              See the main tasks in a few short steps. It never changes anything for you.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={start} className={primaryButton}>
                Start tour
              </button>
              <button type="button" onClick={() => close("dismissed")} className={secondaryButton}>
                Skip
              </button>
            </div>
            <p className="mt-3 text-xs text-[#5B6B7C]">
              <Link href="/help/tutorial" className="underline hover:text-[#1A1A1A]">
                Read the guide as text instead
              </Link>
            </p>
          </section>
        )}

        {menuOpen && (
          <div id="tour-help-menu" role="group" aria-label="Tour and help options" className="flex w-60 flex-col gap-1 rounded-[12px] border border-[rgba(9,33,48,0.08)] bg-white p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_16px_40px_rgba(9,33,48,0.1)]">
            <button type="button" onClick={start} className="rounded-md px-3 py-2 text-left text-sm font-semibold text-[#1A1A1A] hover:bg-[#F7F8FB] focus-visible:outline-2 focus-visible:outline-[#4A0E99]">
              Take the guided tour
            </button>
            <Link
              href="/help/tutorial"
              onClick={() => setMenuOpen(false)}
              className="rounded-md px-3 py-2 text-sm font-semibold text-[#1A1A1A] hover:bg-[#F7F8FB] focus-visible:outline-2 focus-visible:outline-[#4A0E99]"
            >
              Read the guide as text
            </Link>
          </div>
        )}

        <button
          ref={launcher}
          type="button"
          data-tour-launcher
          aria-expanded={menuOpen}
          aria-controls="tour-help-menu"
          onClick={() => setMenuOpen(!menuOpen)}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#D9E2EC] bg-white px-4 py-2 text-sm font-semibold text-[#1A1A1A] shadow-lg transition hover:bg-[#F7F8FB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4A0E99] motion-reduce:transition-none"
        >
          <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-[#114160] text-xs text-white">
            ?
          </span>
          Tour &amp; help
        </button>
      </div>
    </>
  );
}
