type Delivery = {
  message_id: string;
  subscription_id: string;
  lease: string;
  attempts: number;
  application_id: string;
  endpoint: string;
  p256dh: string;
  auth_secret: string;
};

type Outcome = "sent" | "expired" | "retry" | "failed";
type PushResult = { status: number; retryAfter: string | null };
type Dependencies = {
  authenticate: (secret: string) => Promise<boolean>;
  claim: () => Promise<Delivery[]>;
  send: (subscription: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, topic: string) => Promise<PushResult>;
  finish: (delivery: Delivery, outcome: Outcome, delay: number) => Promise<void>;
};

function trustedEndpoint(endpoint: string) {
  if (!URL.canParse(endpoint)) return false;
  const url = new URL(endpoint);
  const host = url.hostname;
  const allowed = host === "fcm.googleapis.com"
    || host === "updates.push.services.mozilla.com"
    || host === "push.apple.com"
    || host.endsWith(".push.apple.com")
    || host === "notify.windows.com"
    || host.endsWith(".notify.windows.com");
  return allowed && url.protocol === "https:" && !url.port && !url.username && !url.password && !url.hash;
}

function delaySeconds(attempts: number, retryAfter: string | null) {
  const backoff = 60 * 2 ** (attempts - 1);
  if (!retryAfter) return backoff;
  const specified = /^\d+$/.test(retryAfter)
    ? Number(retryAfter)
    : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
  return Number.isFinite(specified) ? Math.min(86400, Math.max(backoff, specified)) : backoff;
}

export function messagePushWorker({ authenticate, claim, send, finish }: Dependencies) {
  async function deliver(job: Delivery) {
    const topic = job.message_id.replaceAll("-", "");
    const payload = JSON.stringify({
      title: "New message",
      body: "Open HSF to read your message.",
      url: `/messages?application=${encodeURIComponent(job.application_id)}`,
      tag: topic,
    });
    let outcome: Outcome = "failed";
    let delay = 0;
    if (trustedEndpoint(job.endpoint)) {
      try {
        const { status, retryAfter } = await send({
          endpoint: job.endpoint,
          keys: { p256dh: job.p256dh, auth: job.auth_secret },
        }, payload, topic);
        if (status >= 200 && status < 300) outcome = "sent";
        else if (status === 404 || status === 410) outcome = "expired";
        else if (status === 408 || status === 425 || status === 429 || status >= 500) {
          outcome = "retry";
          delay = delaySeconds(job.attempts, retryAfter);
        }
      } catch {
        outcome = "retry";
        delay = delaySeconds(job.attempts, null);
      }
    }
    await finish(job, outcome, delay);
  }

  return async (request: Request) => {
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (!await authenticate(request.headers.get("x-push-worker-secret") ?? "")) {
      return new Response("Unauthorized", { status: 401 });
    }
    try {
      // The scheduler cannot supply an event, recipient, or destination.
      const jobs = await claim();
      const results = await Promise.allSettled(jobs.map(deliver));
      if (results.some(result => result.status === "rejected")) {
        console.error("Could not record one or more push delivery results");
        return new Response("Delivery state unavailable", { status: 503 });
      }
      return Response.json({ processed: jobs.length });
    } catch {
      console.error("Could not claim push deliveries");
      return new Response("Delivery queue unavailable", { status: 503 });
    }
  };
}
