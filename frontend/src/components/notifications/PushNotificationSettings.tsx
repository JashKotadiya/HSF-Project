"use client";

import { useEffect, useRef, useState } from "react";
import { disablePush, enablePush, PushError, readPushState, type PushState } from "@/lib/pushNotifications";

const STATUS_TEXT: Record<PushState, string> = {
  unsupported:
    "This browser can't show message notifications. You'll still see new messages here. On iPhone or iPad, add this site to your Home Screen and open it from there.",
  insecure: "Notifications need a secure (HTTPS) connection. Messaging still works normally.",
  unconfigured: "Message notifications aren't available on this site yet. Messaging still works normally.",
  blocked:
    "Notifications are blocked for this site. To use them, allow notifications for this site in your browser's settings, then select Check again.",
  off: "Notifications are off on this device.",
  on: "Notifications are on for this device.",
  expired: "Notifications stopped working on this device. Turn them on again to keep getting alerts.",
};

const BUTTON = "rounded-md px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2182BF] disabled:cursor-not-allowed disabled:opacity-60";
const PRIMARY = `${BUTTON} bg-[#114160] text-white hover:bg-[#092130]`;
const SECONDARY = `${BUTTON} border border-[#D9E2EC] bg-white text-[#1A1A1A] hover:bg-[#F7F8FB]`;

/** Opt-in control for message push on this device. Messaging never depends on it. */
export default function PushNotificationSettings({ userId }: { userId: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastAction = useRef<"check" | "enable" | "disable">("check");

  async function run(action: "check" | "enable" | "disable") {
    lastAction.current = action;
    setBusy(true);
    setError(null);
    try {
      setState(
        action === "enable" ? await enablePush(userId) : action === "disable" ? await disablePush() : await readPushState()
      );
    } catch (err) {
      setError(err instanceof PushError ? err.message : "Something went wrong with notifications. Try again.");
      // Show the real state after a failure instead of guessing.
      setState(await readPushState().catch(() => null));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      readPushState().then((next) => {
        if (active) { setState(next); setError(null); }
      }).catch(() => {
        if (active) {
          lastAction.current = "check";
          setState(null);
          setError("We couldn't check notification settings. Check your connection and try again.");
        }
      });
    };
    refresh();
    // Another tab or the browser may change things: recheck when the tab comes back or the worker says so.
    const onMessage = (event: MessageEvent) => event.data?.type === "hsf-push-changed" && refresh();
    document.addEventListener("visibilitychange", refresh);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [userId]);

  return (
    <section aria-labelledby="push-heading" className="hsf-panel mb-6 p-6">
      <h2 id="push-heading" className="text-base font-medium tracking-tight text-[#1A1A1A]">Message notifications</h2>
      <p className="mt-1 text-sm text-[#5B6B7C]">
        Get a notification on this device when someone sends you a message. It only says you have a new
        message, not what it says. You can turn it off here at any time, and messaging works the same either way.
      </p>

      <p role="status" aria-live="polite" className="mt-3 text-sm font-medium text-[#1A1A1A]">
        {state === null ? (error ? "" : "Checking notification settings…") : STATUS_TEXT[state]}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-[#B91C1C]">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-3" aria-busy={busy}>
        {(state === "off" || state === "expired") && (
          <button type="button" disabled={busy} onClick={() => run("enable")} className={PRIMARY}>
            {busy ? "Working…" : state === "expired" ? "Turn on again" : "Enable notifications"}
          </button>
        )}
        {state === "on" && (
          <button type="button" disabled={busy} onClick={() => run("disable")} className={SECONDARY}>
            {busy ? "Working…" : "Turn off on this device"}
          </button>
        )}
        {(state === "blocked" || state === "unconfigured") && !error && (
          <button type="button" disabled={busy} onClick={() => run("check")} className={SECONDARY}>Check again</button>
        )}
        {error && (
          <button type="button" disabled={busy} onClick={() => run(lastAction.current)} className={SECONDARY}>Try again</button>
        )}
      </div>
    </section>
  );
}
