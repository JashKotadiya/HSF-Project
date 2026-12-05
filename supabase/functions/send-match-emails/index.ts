import { createClient } from "npm:@supabase/supabase-js@2";
import { esc, optionalEmailEnabled, sendEmail } from "../_shared/email.ts";
import { createDeliveries, type Step } from "../_shared/deliveries.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
const { runDeliveries } = createDeliveries(supabase);
const SITE_URL = Deno.env.get("SITE_URL") ?? "http://localhost:3000";
// Shared with the database webhook, which sends it in the x-webhook-secret header.
// The Edge Function gateway only checks that a caller holds *a* valid token, so
// this is what proves a request came from our webhook.
const WEBHOOK_SECRET = Deno.env.get("MATCH_WEBHOOK_SECRET");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reply = (message: string, status = 200) => new Response(message, { status });

// Compares without stopping at the first different character.
function safeEqual(a: string, b: string) {
  const encoder = new TextEncoder();
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

// Private delivery address: the account's login email, looked up from the account
// record. It is used only to deliver a notification, never shown to anyone else, and
// never taken from the event or from applications.applicant_email.
async function accountEmail(userId: string) {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error) throw error;
  return data?.user?.email;
}

// Optional contact address: only what the account holder chose to share. A blank
// address, or one they have not turned sharing on for, counts as none.
async function sharedContact(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("contact_email, share_contact_email")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  const email = data?.contact_email?.trim();
  return data?.share_contact_email === true && email ? email : null;
}

// What an email says about the other person's contact: their shared address, or that there is none.
const contactLine = (who: string, contact: string | null) =>
  contact
    ? `<p>Contact email: <a href="mailto:${esc(contact)}">${esc(contact)}</a></p>`
    : `<p>${who} hasn't shared a contact email.</p>`;

type Application = {
  id: string;
  project_id: string;
  volunteer_id: string;
  status: string;
  applicant_name: string | null;
};

// Everything below is read from the database; the event only supplies the id.
async function loadApplication(id: string): Promise<Application | null> {
  const { data, error } = await supabase
    .from("applications")
    .select("id, project_id, volunteer_id, status, applicant_name")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function loadContext(app: Application) {
  const { data: post, error } = await supabase
    .from("posts")
    .select("id, title, user_id, organization_name, poster_name")
    .eq("id", app.project_id)
    .maybeSingle();
  if (error) throw error;
  if (!post) throw new Error("post not found");

  const nonprofitEmail = await accountEmail(post.user_id);
  const volunteerEmail = await accountEmail(app.volunteer_id);
  if (!nonprofitEmail || !volunteerEmail) throw new Error("missing email address");

  return {
    post,
    // where each notification is delivered (private)
    nonprofitEmail,
    volunteerEmail,
    // what each person has chosen to share with the other (usually nothing)
    nonprofitContact: await sharedContact(post.user_id),
    volunteerContact: await sharedContact(app.volunteer_id),
    project: esc(post.title || "your project"),
    orgName: esc(post.organization_name || post.poster_name || "the organization"),
    volName: esc(app.applicant_name || "the volunteer"),
  };
}

// Loads something once, only when first needed. A failed load is not remembered.
function lazy<T>(load: () => Promise<T>) {
  let value: T | undefined;
  return async () => (value ??= await load());
}

// A volunteer applied: tell the organization. The volunteer's address is included only
// if they chose to share one. If the organization shared a contact address, the
// volunteer is told it too, so sharing works in both directions while pending.
async function notifyNewApplicant(app: Application) {
  const context = lazy(() => loadContext(app));
  const sent = await runDeliveries(app.id, [
    {
      kind: "new_application_organization",
      send: async () => {
        const c = await context();
        const link = `${SITE_URL}/nonprofit/dashboard/applicants?project=${c.post.id}`;
        await sendEmail(
          c.nonprofitEmail,
          `New applicant for ${c.post.title}`,
          `<p><b>${c.volName}</b> applied to <b>${c.project}</b>.</p>
           ${contactLine("The volunteer", c.volunteerContact)}
           <p><a href="${esc(link)}">Review the application</a></p>`,
          c.volunteerContact ?? undefined,
        );
        return true;
      },
    },
    {
      kind: "new_application_volunteer",
      send: async () => {
        const c = await context();
        if (!c.nonprofitContact) return false; // nothing shared, so nothing to send
        await sendEmail(
          c.volunteerEmail,
          `Contact for your application to ${c.post.title}`,
          `<p>${c.orgName} shared a contact email for your application to <b>${c.project}</b>.</p>
           ${contactLine("The organization", c.nonprofitContact)}`,
          c.nonprofitContact,
        );
        return true;
      },
    },
  ]);
  return reply(sent > 0 ? "notified" : "already notified");
}

// An application was approved: tell the volunteer, and pass along whatever contact
// address the organization has chosen to share. The organization also gets its own
// "match confirmed" copy, unless DISABLED_EMAILS includes match_confirmation. Each email is
// tracked separately, so a retry sends only the one that is still missing. Before
// sending, the stored status is checked again, so an event cannot make us announce an
// approval that is not (or no longer) real.
async function sendMatch(app: Application) {
  const context = lazy(() => loadContext(app));
  const stillApproved = async () => (await loadApplication(app.id))?.status === "approved";
  const steps: Step[] = [
    {
      kind: "match_volunteer",
      send: async () => {
        const c = await context();
        await sendEmail(
          c.volunteerEmail,
          `You're matched: ${c.post.title}`,
          `<p>Great news! ${c.orgName} approved your application for <b>${c.project}</b>.</p>
           ${contactLine("The organization", c.nonprofitContact)}`,
          c.nonprofitContact ?? undefined,
        );
        return true;
      },
    },
  ];
  if (optionalEmailEnabled("match_confirmation")) {
    steps.push({
      kind: "match_organization",
      send: async () => {
        const c = await context();
        await sendEmail(
          c.nonprofitEmail,
          `Match confirmed: ${c.post.title}`,
          `<p>You approved ${c.volName} for <b>${c.project}</b>.</p>
           ${contactLine("The volunteer", c.volunteerContact)}`,
          c.volunteerContact ?? undefined,
        );
        return true;
      },
    });
  }
  const sent = await runDeliveries(app.id, steps, stillApproved);
  return reply(sent > 0 ? "sent" : "already sent");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply("method not allowed", 405);

  // Fail closed: with no secret configured nobody can be verified.
  if (!WEBHOOK_SECRET) {
    console.error("MATCH_WEBHOOK_SECRET is not set");
    return reply("not configured", 503);
  }
  if (!safeEqual(req.headers.get("x-webhook-secret") ?? "", WEBHOOK_SECRET)) {
    return reply("unauthorized", 401);
  }

  let payload;
  try {
    payload = await req.json();
  } catch {
    return reply("invalid request", 400);
  }

  const id = payload?.record?.id;
  if (
    payload?.schema !== "public" ||
    payload?.table !== "applications" ||
    (payload?.type !== "INSERT" && payload?.type !== "UPDATE") ||
    typeof id !== "string" ||
    !UUID.test(id)
  ) {
    return reply("invalid request", 400);
  }

  // Only a change *to* approved starts a delivery. Updates to an application that
  // was already approved include this function's own bookkeeping (recording or
  // releasing a delivery), which the webhook reports back as new events. Acting on
  // those would turn one failed send into an endless loop of retries. The previous
  // status is only used to skip work: what is sent still depends on the stored row.
  if (payload.type === "UPDATE" && payload.old_record?.status === "approved") {
    return reply("ignored");
  }

  try {
    const app = await loadApplication(id);
    if (!app) return reply("application not found", 404);

    if (payload.type === "INSERT") return await notifyNewApplicant(app);
    if (app.status === "approved") return await sendMatch(app);
    return reply("ignored");
  } catch (err) {
    console.error(err);
    return reply("error", 500);
  }
});