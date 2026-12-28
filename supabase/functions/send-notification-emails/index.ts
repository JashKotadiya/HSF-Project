import { createClient } from "npm:@supabase/supabase-js@2";
import { timingSafeEqual } from "node:crypto";
import { emailProviderConfigured, EmailNotSentError, esc, sendEmail } from "../_shared/email.ts";

const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const encoder = new TextEncoder();
const secret = encoder.encode(Deno.env.get("NOTIFICATION_EMAIL_WORKER_SECRET") ?? "");

type EmailJob = {
  id: string;
  lease: string;
  recipient_id: string;
  application_id: string | null;
  project_title: string | null;
  decision_status: "approved" | "declined" | null;
};
type Outcome = "sent" | "retry" | "uncertain" | "skipped";

async function deliver(job: EmailJob, origin: string): Promise<Outcome | null> {
  const { data, error } = await client.auth.admin.getUserById(job.recipient_id);
  if (error?.status === 404) return "skipped";
  if (error) return "retry";
  const recipient = data.user;
  if (!recipient?.email || !recipient.email_confirmed_at) return "skipped";

  const path = job.application_id
    ? `/messages?application=${encodeURIComponent(job.application_id)}`
    : `/?next=${encodeURIComponent("/nonprofit/registration")}`;
  const link = new URL(path, origin).href;
  const subject = job.application_id ? "New message on Human Service Forum" : "Your HSF organization registration";
  const html = job.application_id
    ? `<p>You have a new message about <strong>${esc(job.project_title || "your project")}</strong>.</p>
       <p><a href="${link}">Open the conversation</a> to read the message and reply on HSF.</p>
       <p>Replies to this email won’t appear in your conversation.</p>`
    : `<p>HSF has reviewed your organization registration. The result is <strong>${esc(job.decision_status ?? "")}</strong>.</p>
       <p><a href="${link}">Sign in to view your registration and any next steps</a>.</p>`;

  const { data: started, error: startError } = await client.rpc("start_notification_email", {
    p_id: job.id, p_lease: job.lease,
  });
  if (startError) throw startError;
  if (started !== true) return null;

  try {
    await sendEmail(recipient.email, subject, html, undefined, AbortSignal.timeout(10000));
    return "sent";
  } catch (error) {
    return error instanceof EmailNotSentError ? "retry" : "uncertain";
  }
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const supplied = encoder.encode(request.headers.get("x-notification-email-worker-secret") ?? "");
  if (secret.length < 32 || supplied.length !== secret.length || !timingSafeEqual(secret, supplied)) {
    return new Response("Unauthorized", { status: 401 });
  }

  if (!emailProviderConfigured()) return new Response("Configure notification email delivery", { status: 503 });
  const configuredUrl = Deno.env.get("HSF_NOTIFICATION_SITE_URL") ?? "";
  if (!URL.canParse(configuredUrl)) return new Response("Configure the HTTPS website origin", { status: 503 });
  const url = new URL(configuredUrl);
  // Local links are only useful in a controlled test inbox, never in a live notification.
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const testInbox = Deno.env.get("TEST_EMAIL_OVERRIDE")?.trim();
  const validOrigin = local ? Boolean(testInbox) && ["http:", "https:"].includes(url.protocol) : url.protocol === "https:";
  if (!validOrigin || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    return new Response("Configure the HTTPS website origin", { status: 503 });
  }

  try {
    const { data, error } = await client.rpc("claim_notification_email_jobs");
    if (error) throw error;
    const outcomes = await Promise.allSettled(((data ?? []) as EmailJob[]).map(async (job) => {
      const outcome = await deliver(job, url.origin);
      if (!outcome) return null;
      const { error: finishError } = await client.rpc("finish_notification_email", {
        p_id: job.id, p_lease: job.lease, p_outcome: outcome,
      });
      if (finishError) throw finishError;
      return outcome;
    }));
    const errors = outcomes.filter((result) => result.status === "rejected").length;
    return Response.json({
      sent: outcomes.filter((result) => result.status === "fulfilled" && result.value === "sent").length,
      retry: outcomes.filter((result) => result.status === "fulfilled" && result.value === "retry").length,
      skipped: outcomes.filter((result) => result.status === "fulfilled" && result.value === "skipped").length,
      uncertain: outcomes.filter((result) => result.status === "fulfilled" && result.value === "uncertain").length,
      errors,
    }, { status: errors ? 500 : 200 });
  } catch {
    return new Response("Could not process notification emails", { status: 500 });
  }
});
