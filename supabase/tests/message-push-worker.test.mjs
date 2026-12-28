// Exercise the actual Deno entry point and web-push package with an in-memory
// subscription. Run without network permission so a fixture cannot leave the test.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { generateVAPIDKeys } from "npm:web-push@4.0.0";

Deno.test("push boots, serves only its public key and sends an encrypted request for a claimed job", async () => {
  const keys = generateVAPIDKeys();
  const device = generateVAPIDKeys();
  const secret = randomBytes(32).toString("hex");
  const base = "https://hsf.example.test/functions/v1/send-message-push";
  const env = {
    SUPABASE_URL: "https://hsf.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "test-only",
    MESSAGE_PUSH_WORKER_SECRET: secret,
    MESSAGE_PUSH_VAPID_SUBJECT: "mailto:notifications@example.test",
    MESSAGE_PUSH_VAPID_PUBLIC_KEY: keys.publicKey,
    MESSAGE_PUSH_VAPID_PRIVATE_KEY: keys.privateKey,
  };
  const job = {
    message_id: "11111111-2222-4333-8444-555555555555", application_id: "private-application",
    subscription_id: "device", lease: "lease", attempts: 1,
    endpoint: "https://fcm.googleapis.com/fcm/send/test-only",
    p256dh: device.publicKey, auth_secret: randomBytes(16).toString("base64url"),
  };
  const original = { serve: Deno.serve, get: Deno.env.get, fetch };
  const calls = [];
  let handler;
  try {
    Deno.env.get = key => env[key];
    Deno.serve = callback => { handler = callback; };
    globalThis.fetch = async (url, init) => {
      const href = String(url);
      calls.push({ href, ...init });
      if (href.endsWith("/rpc/claim_message_push_deliveries")) return Response.json([job]);
      if (href.endsWith("/rpc/finish_message_push_delivery")) return Response.json(null);
      if (href === job.endpoint) return new Response(null, { status: 201 });
      throw new Error("Unexpected outbound request");
    };
    await import("../functions/send-message-push/index.ts");
    const key = await handler(new Request(base + "/public-key"));
    assert.equal(key.headers.get("Access-Control-Allow-Origin"), "*");
    assert.deepEqual(await key.json(), { publicKey: keys.publicKey });
    assert.equal((await handler(new Request(base, { method: "POST" }))).status, 401);
    assert.equal(calls.length, 0);
    const response = await handler(new Request(base, {
      method: "POST", headers: { "x-push-worker-secret": secret },
    }));
    assert.equal(response.status, 200);
    assert.equal(calls.length, 3);
    const [, push, finish] = calls;
    assert.equal(push.href, job.endpoint);
    assert.equal(push.redirect, "manual");
    assert.equal(new Headers(push.headers).get("Content-Encoding"), "aes128gcm");
    assert.ok(push.body.byteLength > 0);
    assert.ok(!new TextDecoder().decode(push.body).includes(job.application_id));
    assert.equal(JSON.parse(finish.body).p_outcome, "sent");
  } finally {
    Deno.serve = original.serve;
    Deno.env.get = original.get;
    globalThis.fetch = original.fetch;
  }
});
