// The shared sender (supabase/functions/_shared/email.ts): EMAIL_PROVIDER, the Gmail
// relay, TEST_EMAIL_OVERRIDE and DISABLED_EMAILS, exercised through send-match-emails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFunction, createBackend, RELAY_URL, RELAY_SECRET } from './helpers/edge-function.mjs';

const SECRET = 'test-webhook-secret-value';
const APP_ID = '11111111-1111-4111-8111-111111111111';
const PROJECT_ID = '22222222-2222-4222-8222-222222222222';
const OWNER_ID = '33333333-3333-4333-8333-333333333333';
const VOLUNTEER_ID = '44444444-4444-4444-8444-444444444444';

const users = { [OWNER_ID]: 'owner@example.test', [VOLUNTEER_ID]: 'volunteer@example.test' };
const project = { id: PROJECT_ID, title: 'Community website', user_id: OWNER_ID, organization_name: 'Helping Hands', poster_name: null };
const application = (overrides = {}) => ({
  id: APP_ID, project_id: PROJECT_ID, volunteer_id: VOLUNTEER_ID, status: 'pending', applicant_name: 'Real Volunteer',
  ...overrides,
});

const resendEnv = {
  SUPABASE_URL: 'https://database.example.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  RESEND_API_KEY: 'test-resend-key',
  FROM_EMAIL: 'HSF <noreply@example.test>',
  SITE_URL: 'https://hsf.example.test',
  MATCH_WEBHOOK_SECRET: SECRET,
};
const gmailEnv = { ...resendEnv, EMAIL_PROVIDER: 'gmail', GMAIL_RELAY_URL: RELAY_URL, GMAIL_RELAY_SECRET: RELAY_SECRET };

function setup({ env = gmailEnv, app = application(), profiles = [], backend: backendOptions = {} } = {}) {
  const backend = createBackend({
    tables: { applications: [app], posts: [project], profiles, email_deliveries: [] },
    users,
    ...backendOptions,
  });
  const handler = loadFunction('send-match-emails', { env, fetch: backend.fetch });
  return { backend, handler };
}

const event = (type, record, old_record = null) => ({ type, table: 'applications', schema: 'public', record, old_record });
const call = (handler, payload) =>
  handler(new Request('https://functions.example.test/send-match-emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': SECRET },
    body: JSON.stringify(payload),
  }));
const approve = handler => call(handler, event('UPDATE', application({ status: 'approved' }), application()));
const hosts = backend => [...new Set(backend.requests.map(request => request.url.hostname))];
const sentKinds = backend => backend.rows('email_deliveries').filter(row => row.sent_at).map(row => row.kind).sort();
const relayRequests = backend => backend.requests.filter(request => request.url.href === RELAY_URL);

// ---- Which emails are sent by default ---------------------------------------

test('by default an approval emails the volunteer and sends the owner a match confirmation', async () => {
  for (const DISABLED_EMAILS of [undefined, '', 'received,viewed']) {
    const { backend, handler } = setup({ env: { ...gmailEnv, DISABLED_EMAILS }, app: application({ status: 'approved' }) });
    const response = await approve(handler);
    assert.equal(response.status, 200);
    assert.deepEqual(backend.emails.map(email => email.to).sort(), ['owner@example.test', 'volunteer@example.test'], String(DISABLED_EMAILS));
    assert.deepEqual(sentKinds(backend), ['match_organization', 'match_volunteer']);
  }
});

test('DISABLED_EMAILS=match_confirmation emails only the volunteer and never claims the owner copy', async () => {
  const { backend, handler } = setup({
    env: { ...gmailEnv, DISABLED_EMAILS: ' Match_Confirmation , viewed ' },
    app: application({ status: 'approved' }),
  });
  await approve(handler);
  assert.deepEqual(backend.emails.map(email => email.to), ['volunteer@example.test']);
  assert.deepEqual(sentKinds(backend), ['match_volunteer']);
  assert.equal(backend.rows('email_deliveries').length, 1, 'the turned-off email is never claimed');
});

test('a new application always notifies the owner, whatever DISABLED_EMAILS says', async () => {
  for (const DISABLED_EMAILS of [undefined, '', 'received,viewed,match_confirmation']) {
    const { backend, handler } = setup({ env: { ...gmailEnv, DISABLED_EMAILS } });
    await call(handler, event('INSERT', application()));
    assert.deepEqual(backend.emails.map(email => email.to), ['owner@example.test'], String(DISABLED_EMAILS));
  }
});

// ---- The Gmail relay --------------------------------------------------------

test('with EMAIL_PROVIDER=gmail the email goes to the relay with its secret and sender name, never to Resend', async () => {
  const { backend, handler } = setup();
  const response = await call(handler, event('INSERT', application()));
  assert.equal(response.status, 200);
  assert.ok(!hosts(backend).includes('api.resend.com'));
  const [request] = relayRequests(backend);
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.get('Content-Type'), 'application/json');
  assert.equal(request.body.secret, RELAY_SECRET);
  assert.equal(request.body.name, 'HSF');
  assert.equal(request.body.to, 'owner@example.test');
  assert.equal(request.body.subject, 'New applicant for Community website');
  assert.ok(request.body.html.includes('applied to'));
  assert.equal(request.body.from, undefined, 'the sending address is always the relay account');
  assert.equal(request.body.reply_to, undefined);
});

test('FROM_NAME sets the sender name, and a shared contact becomes the reply-to', async () => {
  const { backend, handler } = setup({
    env: { ...gmailEnv, FROM_NAME: 'Human Service Forum' },
    app: application({ status: 'approved' }),
    profiles: [{ id: OWNER_ID, contact_email: 'team@helping.example.test', share_contact_email: true }],
  });
  await approve(handler);
  const [request] = relayRequests(backend);
  assert.equal(request.body.name, 'Human Service Forum');
  assert.equal(request.body.to, 'volunteer@example.test');
  assert.equal(request.body.reply_to, 'team@helping.example.test');
});

test('a very long or multi-line project title still produces a valid one-line subject', async () => {
  const longTitle = `Website\nredesign ${'very '.repeat(80)}long`;
  const backend = createBackend({
    tables: { applications: [application()], posts: [{ ...project, title: longTitle }], profiles: [], email_deliveries: [] },
    users,
  });
  const handler = loadFunction('send-match-emails', { env: gmailEnv, fetch: backend.fetch });
  const response = await call(handler, event('INSERT', application()));
  assert.equal(response.status, 200);
  const { subject } = backend.emails[0];
  assert.ok(subject.startsWith('New applicant for Website redesign very very'));
  assert.ok(subject.length <= 200, `subject is ${subject.length} characters`);
  assert.ok(subject.endsWith('…'));
  assert.ok(!/[\r\n]/.test(subject));
});

test('test mode redirects relay emails to the override address too', async () => {
  const { backend, handler } = setup({ env: { ...gmailEnv, TEST_EMAIL_OVERRIDE: 'tester@example.test' } });
  await call(handler, event('INSERT', application()));
  assert.deepEqual(backend.emails.map(email => email.to), ['tester@example.test']);
  assert.ok(backend.emails[0].html.includes('Test mode: intended for owner@example.test'));
});

test('a relay reply of ok:false (such as the daily limit) is a failure, and a retry sends it', async () => {
  const { backend, handler } = setup({ backend: { emailFailures: [0] } });
  const failed = await call(handler, event('INSERT', application()));
  assert.equal(failed.status, 500);
  assert.equal(await failed.text(), 'error');
  assert.equal(backend.emails.length, 0);
  assert.equal(backend.rows('email_deliveries').length, 0, 'the claim is released for a retry');

  const retried = await call(handler, event('INSERT', application()));
  assert.equal(retried.status, 200);
  assert.deepEqual(backend.emails.map(email => email.to), ['owner@example.test']);
  assert.deepEqual(sentKinds(backend), ['new_application_organization']);
});

test('a wrong relay secret is reported as a failure, not as sent', async () => {
  const { backend, handler } = setup({ env: { ...gmailEnv, GMAIL_RELAY_SECRET: 'not-the-relay-secret' } });
  const response = await call(handler, event('INSERT', application()));
  assert.equal(response.status, 500);
  assert.equal(backend.emails.length, 0);
  assert.equal(backend.rows('email_deliveries').length, 0);
});

for (const [name, reply] of [
  ['a Google sign-in page (web app not shared with "Anyone")', () => new Response('<html>Sign in</html>', { status: 200, headers: { 'Content-Type': 'text/html' } })],
  ['an HTTP error from Google', () => new Response('Not found', { status: 404 })],
  ['JSON without ok:true', () => Response.json({ sent: 'maybe' })],
]) {
  test(`${name} leaves the delivery unconfirmed`, async () => {
    const { backend, handler } = setup({ backend: { relayReply: reply } });
    const response = await call(handler, event('INSERT', application()));
    assert.equal(response.status, 500);
    assert.equal(await response.text(), 'error', 'no internal details are returned');
    const [claim] = backend.rows('email_deliveries');
    assert.ok(claim.dispatch_started_at);
    assert.equal(claim.sent_at, null);
  });
}

for (const [name, env] of [
  ['no relay URL', { ...gmailEnv, GMAIL_RELAY_URL: undefined }],
  ['no relay secret', { ...gmailEnv, GMAIL_RELAY_SECRET: undefined }],
  ['an unknown provider', { ...gmailEnv, EMAIL_PROVIDER: 'carrier-pigeon' }],
]) {
  test(`${name} sends nothing and leaves the email retryable`, async () => {
    const { backend, handler } = setup({ env });
    const response = await call(handler, event('INSERT', application()));
    assert.equal(response.status, 500);
    assert.equal(relayRequests(backend).length, 0);
    assert.ok(!hosts(backend).includes('api.resend.com'));
    assert.equal(backend.rows('email_deliveries').length, 0);
  });
}

test('without EMAIL_PROVIDER, email still goes through Resend exactly as before', async () => {
  const { backend, handler } = setup({ env: resendEnv });
  await call(handler, event('INSERT', application()));
  assert.equal(relayRequests(backend).length, 0);
  const [email] = backend.emails;
  assert.equal(email.provider, 'resend');
  assert.equal(email.from, 'HSF <noreply@example.test>');
  assert.equal(email.headers.get('Authorization'), 'Bearer test-resend-key');
  assert.equal(email.to, 'owner@example.test');
});

test('the relay secret never appears in a response', async () => {
  for (const options of [{}, { backend: { emailFailures: [0] } }]) {
    const { handler } = setup(options);
    const response = await call(handler, event('INSERT', application()));
    assert.ok(!(await response.text()).includes(RELAY_SECRET));
  }
});
