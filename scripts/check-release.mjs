// No tokens, user records, external redirects or data writes.
import assert from "node:assert/strict";

function target(name) {
  const message = "Set " + name + " to an HTTPS origin or local development origin";
  let url;
  try {
    url = new URL(process.env[name]);
  } catch {
    throw new Error(message);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.href !== url.origin + "/" ||
      !(url.protocol === "https:" || (local && url.protocol === "http:"))) throw new Error(message);
  return url.origin;
}

async function check() {
  const site = target("HSF_SITE_URL");
  const api = target("HSF_API_URL");
  const request = (url, options = {}) => fetch(url, {
    redirect: "error", signal: AbortSignal.timeout(10000), ...options,
  });
  const home = await request(site);
  assert.equal(home.status, 200, "Homepage did not respond with 200");
  assert.match(home.headers.get("content-type") || "", /text\/html/i);
  assert.match(await home.text(), /Human Service Forum|HSF/i, "Check the deployed site identity");
  console.log("PASS HSF home page");

  const worker = await request(site + "/message-push-sw.js");
  assert.equal(worker.status, 200);
  assert.match(worker.headers.get("content-type") || "", /javascript/i);
  assert.match(worker.headers.get("cache-control") || "", /no-cache|no-store/i);
  console.log("PASS message service worker and cache headers");

  const posts = api + "/posts";
  const preflight = await request(posts, {
    method: "OPTIONS",
    headers: { Origin: site, "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "authorization" },
  });
  assert.ok(preflight.ok, "Browser preflight failed");
  assert.equal(preflight.headers.get("access-control-allow-origin"), site);
  const denied = await request(posts, { headers: { Origin: site } });
  assert.equal(denied.status, 401, "Anonymous /posts must return 401");
  assert.equal(denied.headers.get("access-control-allow-origin"), site);
  console.log("PASS API origin and anonymous request rejection");
}

check().catch(error => {
  console.error("Release check failed.", error.message);
  process.exitCode = 1;
});
