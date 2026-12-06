// send-status-email: the rejection email to the applicant, plus the optional
// "received" and "viewed" emails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFunction, createBackend, RELAY_URL, RELAY_SECRET } from './helpers/edge-function.mjs';

const SECRET = 'test-status-webhook-secret';
const APP_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const VOLUNTEER_ID = '44444444-4444-4444-8444-444444444444';
const ATTACKER = 'attacker@evil.example.test';

const users = { [VOLUNTEER_ID]: 'volunteer@example.test' };
const application = (overrides = {}) => ({
  id: APP_ID, project_id: PROJECT_ID, volunteer_id: VOLUNTEER_ID, status: 'pending',
  applicant_name: 'Real Volunteer', applicant_email: null, viewed_at: null,
  ...overrides,
});

const baseEnv = {
  SUPABASE_URL: 'https://database.example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  EMAIL_PROVIDER: 'gmail',
  GMAIL_RELAY_URL: RELAY_URL,
  GMAIL_RELAY_SECRET: RELAY_SECRET,
  STATUS_WEBHOOK_SECRET: SECRET,
};

function setup({ env = {}, app = application(), deliveries = [], backend: backendOptions = {} } = {}) {
  const backend = createBackend({
    tables: { applications: app ? [app] : [], email_deliveries: deliveries },
    users,
    ...backendOptions,
  });
  const handler = loadFunction('send-status-email', { env: { ...baseEnv, ...env }, fetch: backend.fetch });
  return { backend, handler };
}

const event = (type, record, old_record = null) => ({ type, table: 'applications', schema: 'public', record, old_record });
const call = (handler, payload, { headers = { 'x-webhook-secret': SECRET }, method = 'POST' } = {}) =>
  handler(new Request('https://functions.example.test/send-status-email', {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: method === 'GET' ? undefined : JSON.stringify(payload),
  }));
const reject = handler => call(handler, event('UPDATE', application({ status: 'rejected' }), application()));
const view = handler => call(handler, event('UPDATE', application({ viewed_at: '2026-11-01T00:00:00Z' }), application()));
const sentKinds = backend => backend.rows('email_deliveries').filter(row => row.sent_at).map(row => row.kind).sort();

// ---- Who may call the function (#37) ----------------------------------------

test('a request without the webhook secret is rejected before anything is contacted', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected' }) });
  for (const headers of [{}, { 'x-webhook-secret': 'wrong' }, { 'x-webhook-secret': `${SECRET}x` }, { Authorization: 'Bearer some-user-jwt' }]) {
    const response = await call(handler, event('UPDATE', application({ status: 'rejected' }), application()), { headers });
    assert.equal(response.status, 401);
  }
  assert.equal(backend.requests.length, 0);
});

test('a fabricated recipient in the event is never emailed', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected' }) });
  const forged = application({ status: 'rejected', applicant_email: ATTACKER, volunteer_id: '99999999-9999-4999-8999-999999999999', applicant_name: '<b>Forged</b>' });
  const response = await call(handler, event('UPDATE', forged, application()));
  assert.equal(response.status, 200);
  assert.deepEqual(backend.emails.map(email => email.to), ['volunteer@example.test']);
  assert.ok(backend.emails[0].html.includes('Real Volunteer'));
  assert.ok(!backend.emails[0].html.includes('Forged'));
});

test('with no secret configured, every request is refused', async () => {
  const { backend, handler } = setup({ env: { STATUS_WEBHOOK_SECRET: undefined, MATCH_WEBHOOK_SECRET: undefined } });
  const response = await reject(handler);
  assert.equal(response.status, 503);
  assert.equal(backend.requests.length, 0);
});

test('MATCH_WEBHOOK_SECRET is accepted when STATUS_WEBHOOK_SECRET is not set', async () => {
  const { backend, handler } = setup({ env: { STATUS_WEBHOOK_SECRET: undefined, MATCH_WEBHOOK_SECRET: SECRET }, app: application({ status: 'rejected' }) });
  const response = await reject(handler);
  assert.equal(response.status, 200);
  assert.equal(backend.emails.length, 1);
});

test('malformed events and other methods are rejected without contacting anything', async () => {
  const { backend, handler } = setup();
  assert.equal((await call(handler, null, { method: 'GET' })).status, 405);
  for (const payload of [
    { ...event('UPDATE', application({ status: 'rejected' })), table: 'posts' },
    { ...event('UPDATE', application({ status: 'rejected' })), schema: 'private' },
    event('DELETE', application()),
    event('UPDATE', { status: 'rejected' }),
    event('UPDATE', { id: 'not-a-uuid', status: 'rejected' }),
  ]) {
    assert.equal((await call(handler, payload)).status, 400);
  }
  assert.equal(backend.requests.length, 0);
});

// ---- The rejection email ----------------------------------------------------

test('a rejection emails the applicant through the Gmail relay and records it', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected' }) });
  const response = await reject(handler);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'sent');
  const [email] = backend.emails;
  assert.equal(email.provider, 'gmail');
  assert.equal(email.to, 'volunteer@example.test');
  assert.equal(email.subject, 'An update on your application');
  assert.ok(email.html.includes('Hi Real Volunteer'));
  assert.ok(email.html.includes('not selected this time'));
  assert.deepEqual(sentKinds(backend), ['status_rejected']);
});

test('the rejection email is sent whatever DISABLED_EMAILS says', async () => {
  for (const DISABLED_EMAILS of [undefined, '', 'received,viewed,match_confirmation,rejected']) {
    const { backend, handler } = setup({ env: { DISABLED_EMAILS }, app: application({ status: 'rejected' }) });
    await reject(handler);
    assert.equal(backend.emails.length, 1, String(DISABLED_EMAILS));
  }
});

test('a repeated rejection event sends the email once', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected' }) });
  assert.equal(await (await reject(handler)).text(), 'sent');
  assert.equal(await (await reject(handler)).text(), 'no new email');
  assert.equal(backend.emails.length, 1);
});

test('simultaneous duplicate rejection events send the email once', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected' }) });
  await Promise.all([reject(handler), reject(handler), reject(handler)]);
  assert.equal(backend.emails.length, 1);
});

test('a status email accepted by Gmail is not sent again after a failed record write and lease expiry', async () => {
  const tableFailures = ['PATCH email_deliveries.sent_at'];
  const { backend, handler } = setup({ app: application({ status: 'rejected' }), backend: { tableFailures } });
  assert.equal((await reject(handler)).status, 500);
  assert.equal(backend.emails.length, 1);
  const [claim] = backend.rows('email_deliveries');
  assert.ok(claim.dispatch_started_at);
  assert.equal(claim.sent_at, null);
  claim.claimed_at = new Date(Date.now() - 6 * 60_000).toISOString();
  tableFailures.length = 0;
  assert.equal(await (await reject(handler)).text(), 'no new email');
  assert.equal(backend.emails.length, 1);
});

test('a lost Gmail relay response leaves an uncertain delivery held for review', async () => {
  const { backend, handler } = setup({
    app: application({ status: 'rejected' }),
    backend: { relayReply: () => { throw new TypeError('Relay connection closed'); } },
  });
  assert.equal((await reject(handler)).status, 500);
  const [claim] = backend.rows('email_deliveries');
  assert.ok(claim.dispatch_started_at);
  assert.equal(claim.sent_at, null);
  claim.claimed_at = new Date(Date.now() - 6 * 60_000).toISOString();
  assert.equal(await (await reject(handler)).text(), 'no new email');
  assert.equal(backend.requests.filter(request => request.url.href === RELAY_URL).length, 1);
});

test('an expired claim cannot authorize a send after a different worker takes over', async () => {
  const replacement = new Date(Date.now() + 60_000).toISOString();
  const { backend, handler } = setup({
    app: application({ status: 'rejected' }),
    backend: { beforeRequest: ({ url, method, rows }) => {
      if (method === 'PATCH' && url.pathname.endsWith('/email_deliveries')) {
        rows.email_deliveries[0].claimed_at = replacement;
      }
    } },
  });
  assert.equal(await (await reject(handler)).text(), 'no new email');
  assert.equal(backend.emails.length, 0);
  assert.equal(backend.rows('email_deliveries')[0].claimed_at, replacement);
});

test('a failed send (such as the daily limit) reports an error, and a retry sends it once', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected' }), backend: { emailFailures: [0] } });
  const failed = await reject(handler);
  assert.equal(failed.status, 500);
  assert.equal(await failed.text(), 'error');
  assert.equal(backend.rows('email_deliveries').length, 0, 'the claim is released');

  assert.equal((await reject(handler)).status, 200);
  assert.equal((await reject(handler)).status, 200);
  assert.equal(backend.emails.length, 1);
  assert.deepEqual(sentKinds(backend), ['status_rejected']);
});

test('an event claiming a rejection that is not stored sends nothing and claims nothing', async () => {
  const { backend, handler } = setup({ app: application({ status: 'approved' }) });
  const response = await reject(handler);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'ignored');
  assert.equal(backend.emails.length, 0);
  assert.equal(backend.rows('email_deliveries').length, 0);
});

test('a rejection reversed after the claim but before sending sends nothing and leaves no claim', async () => {
  let claimed = false;
  const { backend, handler } = setup({
    app: application({ status: 'rejected' }),
    backend: {
      beforeRequest: ({ url, method, rows }) => {
        if (url.pathname.endsWith('/email_deliveries') && method === 'POST') claimed = true;
        else if (claimed && url.pathname.endsWith('/applications')) rows.applications[0].status = 'pending';
      },
    },
  });
  await reject(handler);
  assert.equal(backend.emails.length, 0);
  assert.equal(backend.rows('email_deliveries').length, 0);
});

test('an application that no longer exists sends nothing', async () => {
  const { backend, handler } = setup({ app: null });
  const response = await reject(handler);
  assert.equal(response.status, 404);
  assert.equal(backend.emails.length, 0);
});

test('a volunteer account that cannot be found sends nothing and claims nothing', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected', volunteer_id: '77777777-7777-4777-8777-777777777777' }) });
  const response = await reject(handler);
  assert.equal(response.status, 500);
  assert.equal(backend.emails.length, 0);
  assert.equal(backend.rows('email_deliveries').length, 0);
});

test('test mode redirects the rejection email to the override address', async () => {
  const { backend, handler } = setup({ env: { TEST_EMAIL_OVERRIDE: 'tester@example.test' }, app: application({ status: 'rejected' }) });
  await reject(handler);
  assert.equal(backend.emails[0].to, 'tester@example.test');
  assert.ok(backend.emails[0].html.includes('Test mode: intended for volunteer@example.test'));
});

test('HTML in the stored applicant name is escaped', async () => {
  const { backend, handler } = setup({ app: application({ status: 'rejected', applicant_name: '<img src=x onerror=alert(1)>' }) });
  await reject(handler);
  assert.ok(backend.emails[0].html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(!backend.emails[0].html.includes('<img'));
});

// ---- The "received" and "viewed" emails (on unless turned off) ----------------------------

test('DISABLED_EMAILS=received,viewed makes a new application and a first view send nothing and touch nothing', async () => {
  const { backend, handler } = setup({ env: { DISABLED_EMAILS: 'received,viewed' }, app: application({ viewed_at: '2026-11-01T00:00:00Z' }) });
  for (const response of [await call(handler, event('INSERT', application())), await view(handler)]) {
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'ignored');
  }
  assert.equal(backend.requests.length, 0);
});

test('by default a new application sends "We received your application" once', async () => {
  const { backend, handler } = setup();
  await call(handler, event('INSERT', application()));
  await call(handler, event('INSERT', application()));
  assert.deepEqual(backend.emails.map(email => email.subject), ['We received your application']);
  assert.deepEqual(sentKinds(backend), ['status_received']);
});

test('by default a first view sends "Your application was viewed" once, only for a stored first view', async () => {
  const notViewed = setup();
  await view(notViewed.handler);
  assert.equal(notViewed.backend.emails.length, 0, 'the stored application was never viewed');

  const { backend, handler } = setup({ app: application({ viewed_at: '2026-11-01T00:00:00Z' }) });
  await view(handler);
  await view(handler);
  assert.deepEqual(backend.emails.map(email => email.subject), ['Your application was viewed']);
  assert.deepEqual(sentKinds(backend), ['status_viewed']);
});

test('other updates (approval, edits) are ignored', async () => {
  const { backend, handler } = setup({ app: application({ status: 'approved' }) });
  for (const payload of [
    event('UPDATE', application({ status: 'approved' }), application()),
    event('UPDATE', application({ applicant_name: 'New name' }), application()),
    event('UPDATE', application({ status: 'rejected' }), application({ status: 'rejected' })),
  ]) {
    assert.equal(await (await call(handler, payload)).text(), 'ignored');
  }
  assert.equal(backend.requests.length, 0);
});
