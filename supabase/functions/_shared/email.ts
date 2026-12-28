// One place that sends every notification email, for all Edge Functions.
//
// EMAIL_PROVIDER picks how mail goes out:
//   * "resend" (default): Resend's API. Without a verified domain, Resend only delivers
//     to the Resend account owner, so this is only useful for testing.
//   * "gmail": the Google Apps Script relay in supabase/gmail-relay/. Mail is sent from
//     whichever Gmail account deployed the relay; no domain or DNS setup is needed.
// TEST_EMAIL_OVERRIDE, when set, redirects every email to that one address with a note
// saying who it was meant for, whichever provider is used.
//
// See docs/email-setup.md for setup.

const PROVIDER = (Deno.env.get("EMAIL_PROVIDER") ?? "resend").trim().toLowerCase();
const TEST_EMAIL_OVERRIDE = Deno.env.get("TEST_EMAIL_OVERRIDE");

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") ?? "HSF <onboarding@resend.dev>";

const GMAIL_RELAY_URL = Deno.env.get("GMAIL_RELAY_URL");
const GMAIL_RELAY_SECRET = Deno.env.get("GMAIL_RELAY_SECRET");
// The sender name people see. The address is always the relay's Gmail account.
const FROM_NAME = Deno.env.get("FROM_NAME") ?? "HSF";

// Every email is sent by default. These ones can be turned off by naming them in
// DISABLED_EMAILS (comma-separated), for example to save the Gmail relay's daily limit.
// The essential emails cannot be turned off: new application (to the owner), accepted
// and rejected (to the applicant), and messages an owner writes with "Email applicant".
//   received            "We received your application" (to the applicant)
//   viewed              "Your application was viewed" (to the applicant)
//   match_confirmation  "Match confirmed" copy to the owner after they accept someone
export type OptionalEmail = "received" | "viewed" | "match_confirmation";

const DISABLED_EMAILS = new Set(
  (Deno.env.get("DISABLED_EMAILS") ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean),
);

export const optionalEmailEnabled = (name: OptionalEmail) => !DISABLED_EMAILS.has(name);

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Message = { to: string; subject: string; html: string; reply_to?: string };

export class EmailNotSentError extends Error {}

// Scheduled jobs must not use up attempts during a missing or incomplete deployment.
export function emailProviderConfigured() {
  if (PROVIDER === "gmail") return Boolean(GMAIL_RELAY_URL?.trim() && GMAIL_RELAY_SECRET?.trim());
  return PROVIDER === "resend" && Boolean(RESEND_API_KEY?.trim());
}

async function sendWithResend(message: Message, signal?: AbortSignal) {
  if (!RESEND_API_KEY) throw new EmailNotSentError("RESEND_API_KEY is not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM_EMAIL, ...message }),
  });
  if (!res.ok) {
    const error = `Resend ${res.status}: ${await res.text().catch(() => "send failed")}`;
    if ([400, 401, 403, 404, 405, 422, 429].includes(res.status)) throw new EmailNotSentError(error);
    throw new Error(error);
  }
}

async function sendWithGmailRelay(message: Message, signal?: AbortSignal) {
  if (!GMAIL_RELAY_URL || !GMAIL_RELAY_SECRET) {
    throw new EmailNotSentError("EMAIL_PROVIDER is gmail, but GMAIL_RELAY_URL or GMAIL_RELAY_SECRET is not set");
  }
  // Apps Script answers every request with HTTP 200 (after a redirect, which fetch
  // follows), so success is only what the relay's JSON reply says.
  const res = await fetch(GMAIL_RELAY_URL, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: GMAIL_RELAY_SECRET, name: FROM_NAME, ...message }),
  });
  const text = await res.text();
  let result: { ok?: boolean; sent?: boolean; error?: string } | null = null;
  try {
    result = JSON.parse(text);
  } catch {
    // Usually a Google sign-in or error page: the web app is not deployed with
    // access "Anyone", or the URL is not the /exec deployment URL.
    throw new Error(`Gmail relay ${res.status}: the reply was not JSON; check the relay URL and that its access is "Anyone"`);
  }
  if (!res.ok || result?.ok !== true) {
    const error = `Gmail relay ${res.status}: ${result?.error ?? "send failed"}`;
    if (res.ok && result?.ok === false && result.sent === false) throw new EmailNotSentError(error);
    throw new Error(error);
  }
}

// Subjects include user-entered text such as project titles. Keep them on one line and
// within the relay's 200-character limit, so a long title cannot make an email fail.
const SUBJECT_MAX = 200;
const cleanSubject = (subject: string) => {
  const line = subject.replace(/\s+/g, " ").trim();
  return line.length > SUBJECT_MAX ? `${line.slice(0, SUBJECT_MAX - 1).trimEnd()}…` : line;
};

export async function sendEmail(to: string, subject: string, html: string, replyTo?: string, signal?: AbortSignal) {
  const message: Message = {
    to: TEST_EMAIL_OVERRIDE ?? to,
    subject: cleanSubject(subject),
    html: TEST_EMAIL_OVERRIDE
      ? `<p><i>[Test mode: intended for ${esc(to)}]</i></p>${html}`
      : html,
    ...(replyTo ? { reply_to: replyTo } : {}),
  };
  if (PROVIDER === "gmail") return await sendWithGmailRelay(message, signal);
  if (PROVIDER === "resend") return await sendWithResend(message, signal);
  throw new EmailNotSentError(`Unknown EMAIL_PROVIDER "${PROVIDER}"; use "gmail" or "resend"`);
}
