import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend, loadFunction } from './helpers/edge-function.mjs';

const secret = 'a-controlled-test-worker-secret-that-is-long';
const recipient = '11111111-1111-4111-8111-111111111111';
const job = {
  id: 'job', lease: 'lease', recipient_id: recipient, application_id: 'application',
  project_title: 'Tutoring & <supplies>', decision_status: null,
};
const env = {
  SUPABASE_URL: 'https://database.example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  RESEND_API_KEY: 'test-resend-key',
  NOTIFICATION_EMAIL_WORKER_SECRET: secret,
  HSF_NOTIFICATION_SITE_URL: 'https://hsf.example.test',
};

function setup({ jobs = [job], started = true, email = 'private@example.test', extraEnv = {}, ...options } = {}) {
  const finishes = [];
  const backend = createBackend({
    ...options,
    users: { [recipient]: { email, email_confirmed_at: '2026-01-01T00:00:00Z' } },
    rpc: {
      claim_notification_email_jobs: () => jobs,
      start_notification_email: () => started,
      finish_notification_email: ({ p_outcome }) => { finishes.push(p_outcome); },
    },
  });
  const handler = loadFunction('send-notification-emails', { env: { ...env, ...extraEnv }, fetch: backend.fetch });
  const run = (value = secret) => handler(new Request('https://functions.example.test/send-notification-emails', {
    method: 'POST',
    headers: { 'x-notification-email-worker-secret': value },
    body: JSON.stringify({ to: 'ignored@example.test', application_id: 'ignored' }),
  }));
  return { backend, finishes, run };
}

test('only an authenticated scheduler with a configured site can access the queue', async () => {
  const { backend, run } = setup();
  assert.equal((await run(secret.slice(1))).status, 401);
  assert.equal(backend.requests.length, 0);
  const unconfigured = setup({ extraEnv: { HSF_NOTIFICATION_SITE_URL: '' } });
  assert.equal((await unconfigured.run()).status, 503);
  assert.equal(unconfigured.backend.requests.length, 0);
});

test('message email comes from a saved job and uses the verified private address and exact conversation link', async () => {
  const { backend, finishes, run } = setup();
  assert.equal((await run()).status, 200);
  assert.deepEqual(finishes, ['sent']);
  assert.equal(backend.emails[0].to, 'private@example.test');
  assert.equal(backend.emails[0].reply_to, undefined);
  assert.match(backend.emails[0].html, /Tutoring &amp; &lt;supplies&gt;/);
  assert.match(backend.emails[0].html, /https:\/\/hsf\.example\.test\/messages\?application=application/);
  assert.match(backend.emails[0].html, /reply on HSF/);
});

test('organization email links back to the decision in the signed-in account', async () => {
  const { backend, finishes, run } = setup({ jobs: [{ ...job, application_id: null, decision_status: 'declined' }] });
  assert.equal((await run()).status, 200);
  assert.deepEqual(finishes, ['sent']);
  assert.match(backend.emails[0].html, /declined/);
  assert.match(backend.emails[0].html, /\?next=%2Fnonprofit%2Fregistration/);
});

test('an expired lease cannot dispatch and a confirmed provider rejection schedules a retry', async () => {
  const expired = setup({ started: false });
  await expired.run();
  assert.equal(expired.backend.emails.length, 0);
  assert.deepEqual(expired.finishes, []);
  const rejected = setup({ emailFailures: [0] });
  await rejected.run();
  assert.equal(rejected.backend.emails.length, 0);
  assert.deepEqual(rejected.finishes, ['retry']);
});

test('an uncertain provider response is recorded without scheduling a retry', async () => {
  const { finishes, run } = setup({
    extraEnv: {
      EMAIL_PROVIDER: 'gmail',
      GMAIL_RELAY_URL: 'https://script.google.com/macros/s/test-relay/exec',
      GMAIL_RELAY_SECRET: 'test-relay-secret',
    },
    relayReply: () => new Response('Unclear provider outcome', { status: 502 }),
  });
  assert.equal((await run()).status, 200);
  assert.deepEqual(finishes, ['uncertain']);
});
