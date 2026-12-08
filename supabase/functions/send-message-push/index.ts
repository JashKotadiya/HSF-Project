import { createClient } from "npm:@supabase/supabase-js@2";
import * as webPush from "npm:web-push@4.0.0";
import { timingSafeEqual } from "node:crypto";
import { messagePushWorker } from "./worker.ts";

const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const workerSecret = Deno.env.get("MESSAGE_PUSH_WORKER_SECRET") ?? "";
const vapidDetails = {
  subject: Deno.env.get("MESSAGE_PUSH_VAPID_SUBJECT") ?? "",
  publicKey: Deno.env.get("MESSAGE_PUSH_VAPID_PUBLIC_KEY") ?? "",
  privateKey: Deno.env.get("MESSAGE_PUSH_VAPID_PRIVATE_KEY") ?? "",
};
const encoder = new TextEncoder();
const expected = encoder.encode(workerSecret);

const handler = messagePushWorker({
  authenticate: async secret => {
    const supplied = encoder.encode(secret);
    return expected.length >= 32 && supplied.length === expected.length && timingSafeEqual(supplied, expected);
  },
  claim: async () => {
    // Check the deployment configuration before consuming any attempts.
    webPush.setVapidDetails(vapidDetails.subject, vapidDetails.publicKey, vapidDetails.privateKey);
    const { data, error } = await client.rpc("claim_message_push_deliveries");
    if (error) throw error;
    return data;
  },
  send: async (subscription, payload, topic) => {
    const { endpoint, method, headers, body } = webPush.generateRequestDetails(subscription, payload, {
      vapidDetails, TTL: 300, topic,
    });
    const response = await fetch(endpoint, {
      method, headers, body: body ? new Uint8Array(body) : undefined,
      redirect: "manual", signal: AbortSignal.timeout(10000),
    });
    await response.body?.cancel();
    return { status: response.status, retryAfter: response.headers.get("Retry-After") };
  },
  finish: async (job, outcome, delay) => {
    const { error } = await client.rpc("finish_message_push_delivery", {
      p_message_id: job.message_id, p_subscription_id: job.subscription_id,
      p_lease: job.lease, p_outcome: outcome, p_delay_seconds: delay,
    });
    if (error) throw error;
  },
});

Deno.serve(handler);
