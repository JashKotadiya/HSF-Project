import { createClient } from "npm:@supabase/supabase-js@2";
import { esc, type OptionalEmail, optionalEmailEnabled, sendEmail } from "../_shared/email.ts";
import { createDeliveries, type Delivery } from "../_shared/deliveries.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
const { deliverOnce } = createDeliveries(supabase);
// Shared with the database webhook, which sends it in the x-webhook-secret header.
const WEBHOOK_SECRET = Deno.env.get("STATUS_WEBHOOK_SECRET") ?? Deno.env.get("MATCH_WEBHOOK_SECRET");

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

// Private delivery address: the volunteer's account email, looked up from the account
// record, never taken from the event or from applications.applicant_email.
async function accountEmail(userId: string) {
  const { data, error } = await supabase.auth.admin.getUserById(userId);
  if (error) throw error;
  return data?.user?.email;
}

type Application = {
  id: string;
  volunteer_id: string;
  applicant_name: string | null;
  status: string;
  viewed_at: string | null;
};

async function loadApplication(id: string): Promise<Application | null> {
  const { data, error } = await supabase
    .from("applications")
    .select("id, volunteer_id, applicant_name, status, viewed_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

type Template = {
  kind: Delivery;
  // Not sent when named in DISABLED_EMAILS; the rejection email is always sent.
  optional?: OptionalEmail;
  subject: string;
  message: string;
  // Whether the stored application still matches the event, checked before sending.
  stillTrue: (app: Application) => boolean;
};

// "approved" is handled by the send-match-emails function, so it's not here.
const templates: Record<"received" | "viewed" | "rejected", Template> = {
  received: {
    kind: "status_received",
    optional: "received",
    subject: "We received your application",
    message: "Thanks for applying! Your application has been received.",
    stillTrue: () => true,
  },
  viewed: {
    kind: "status_viewed",
    optional: "viewed",
    subject: "Your application was viewed",
    message: "An organization has viewed your application.",
    stillTrue: (app) => Boolean(app.viewed_at),
  },
  rejected: {
    kind: "status_rejected",
    subject: "An update on your application",
    message: "Thank you for applying. Unfortunately you were not selected this time.",
    stillTrue: (app) => app.status === "rejected",
  },
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply("method not allowed", 405);

  // Fail closed: with no secret configured nobody can be verified.
  if (!WEBHOOK_SECRET) {
    console.error("STATUS_WEBHOOK_SECRET is not set");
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

  // The event only says which email might be due. Whether it is still true is
  // checked against the stored application below.
  let key: keyof typeof templates | null = null;
  if (payload.type === "INSERT") {
    key = "received";
  } else if (payload.record?.status !== payload.old_record?.status && payload.record?.status === "rejected") {
    key = "rejected";
  } else if (payload.record?.viewed_at && !payload.old_record?.viewed_at) {
    key = "viewed";
  }
  if (!key) return reply("ignored");

  const template = templates[key];
  // Turned off: nothing is looked up, claimed or sent.
  if (template.optional && !optionalEmailEnabled(template.optional)) return reply("ignored");

  try {
    const app = await loadApplication(id);
    if (!app) return reply("application not found", 404);
    if (!template.stillTrue(app)) return reply("ignored");

    const volunteerEmail = await accountEmail(app.volunteer_id);
    if (!volunteerEmail) return reply("missing email address", 400);

    const sent = await deliverOnce(
      app.id,
      template.kind,
      async () => {
        await sendEmail(
          volunteerEmail,
          template.subject,
          `<p>Hi ${esc(app.applicant_name ?? "there")},</p><p>${esc(template.message)}</p>`,
        );
        return true;
      },
      // Checked again after the claim, just before sending.
      async () => {
        const current = await loadApplication(app.id);
        return current !== null && template.stillTrue(current);
      },
    );
    return reply(sent ? "sent" : "already sent");
  } catch (err) {
    console.error(err);
    return reply("error", 500);
  }
});
