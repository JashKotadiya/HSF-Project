// The Google Apps Script relay (supabase/gmail-relay/Code.gs), run with stand-ins for
// the Apps Script services it uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const source = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../../supabase/gmail-relay/Code.gs'),
  'utf8',
);
const SECRET = 'relay-secret-for-tests';

function load({ secret = SECRET, quota = 100, sendError } = {}) {
  const props = new Map(secret ? [['RELAY_SECRET', secret]] : []);
  const sent = [];
  const logs = [];
  let remaining = quota;
  const context = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: key => props.get(key) ?? null,
        setProperty: (key, value) => props.set(key, value),
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => remaining,
      sendEmail: message => {
        assert.ok(message.body, 'MailApp requires a plain-text body');
        if (sendError) throw new Error(sendError);
        sent.push(JSON.parse(JSON.stringify(message))); // copied out of the sandbox
        remaining--;
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: text => ({ text, setMimeType(type) { this.type = type; return this; } }),
    },
    Utilities: { getUuid: () => crypto.randomUUID() },
    Logger: { log: line => logs.push(line) },
  });
  vm.runInContext(source, context, { filename: 'Code.gs' });
  const post = body => {
    const output = context.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } });
    assert.equal(output.type, 'application/json');
    return JSON.parse(output.text);
  };
  return { context, post, sent, logs, props };
}

const valid = (overrides = {}) => ({
  secret: SECRET,
  to: 'volunteer@example.test',
  subject: 'An update on your application',
  html: '<p>Hi there</p>',
  name: 'HSF',
  ...overrides,
});

test('a valid request sends one email and reports the remaining quota', () => {
  const relay = load({ quota: 100 });
  const html = '<p>Hi there</p><p>Research &amp; planning<br>Bring the &lt;draft&gt;</p>';
  assert.deepEqual(relay.post(valid({ html, reply_to: 'team@helping.example.test' })), { ok: true, remaining: 99 });
  assert.deepEqual(relay.sent, [{
    to: 'volunteer@example.test',
    subject: 'An update on your application',
    body: 'Hi there\nResearch & planning\nBring the <draft>',
    htmlBody: html,
    name: 'HSF',
    replyTo: 'team@helping.example.test',
  }]);
});

test('without reply_to or name, no reply-to is set and the sender name is HSF', () => {
  const relay = load();
  const request = valid();
  delete request.name;
  assert.equal(relay.post(request).ok, true);
  assert.equal(relay.sent[0].name, 'HSF');
  assert.equal('replyTo' in relay.sent[0], false);
});

test('a missing, wrong or partial secret sends nothing', () => {
  const relay = load();
  for (const secret of [undefined, '', 'wrong', SECRET.slice(0, -1), `${SECRET}x`, SECRET.toUpperCase()]) {
    assert.deepEqual(relay.post(valid({ secret })), { ok: false, sent: false, error: 'unauthorized' }, String(secret));
  }
  assert.equal(relay.sent.length, 0);
});

test('before setup() has run, every request is refused', () => {
  const relay = load({ secret: null });
  assert.deepEqual(relay.post(valid({ secret: '' })), { ok: false, sent: false, error: 'not configured: run setup()' });
  assert.equal(relay.sent.length, 0);
});

test('a body that is not a JSON object is rejected', () => {
  const relay = load();
  for (const body of ['', '{not json', 'null', '42']) {
    assert.deepEqual(relay.post(body), { ok: false, sent: false, error: 'invalid request' }, body);
  }
  assert.deepEqual(JSON.parse(relay.context.doPost(undefined).text), { ok: false, sent: false, error: 'invalid request' });
  assert.equal(relay.sent.length, 0);
});

test('only one plain recipient address is accepted', () => {
  const relay = load();
  for (const to of ['', 'not-an-email', 'a@example.test, b@example.test', 'a@example.test;b@example.test', 'Name <a@example.test>', 'a @example.test']) {
    assert.deepEqual(relay.post(valid({ to })), { ok: false, sent: false, error: 'invalid recipient' }, to);
  }
  assert.deepEqual(relay.post(valid({ reply_to: 'nope' })), { ok: false, sent: false, error: 'invalid reply_to' });
  assert.equal(relay.sent.length, 0);
});

test('empty, oversized or multi-line subjects, bodies and names are rejected', () => {
  const relay = load();
  assert.equal(relay.post(valid({ subject: '   ' })).error, 'invalid subject');
  assert.equal(relay.post(valid({ subject: 'x'.repeat(201) })).error, 'invalid subject');
  assert.equal(relay.post(valid({ subject: 'Hi\r\nBcc: someone@example.test' })).error, 'invalid subject');
  assert.equal(relay.post(valid({ html: ' ' })).error, 'invalid html');
  assert.equal(relay.post(valid({ html: 'x'.repeat(200001) })).error, 'invalid html');
  assert.equal(relay.post(valid({ name: '' })).error, 'invalid name');
  assert.equal(relay.post(valid({ name: 'HSF\nBcc: x' })).error, 'invalid name');
  assert.equal(relay.sent.length, 0);
});

test('when the daily limit is used up, nothing is sent and the caller is told why', () => {
  const relay = load({ quota: 1 });
  assert.equal(relay.post(valid()).ok, true);
  assert.deepEqual(relay.post(valid()), { ok: false, sent: false, error: 'daily email limit reached' });
  assert.equal(relay.sent.length, 1);
});

test('a Gmail error is reported as ok:false without the secret', () => {
  const relay = load({ sendError: 'Service invoked too many times' });
  const result = relay.post(valid());
  assert.deepEqual(result, { ok: false, error: 'send failed: Service invoked too many times' });
  assert.ok(!JSON.stringify(result).includes(SECRET));
});

test('setup() creates a secret once, and rotateSecret() replaces it', () => {
  const relay = load({ secret: null });
  relay.context.setup();
  const first = relay.props.get('RELAY_SECRET');
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.ok(relay.logs.some(line => line.includes(first)));

  relay.context.setup();
  assert.equal(relay.props.get('RELAY_SECRET'), first, 'running setup() again keeps the same secret');
  assert.equal(relay.post(valid({ secret: first })).ok, true);

  relay.context.rotateSecret();
  const second = relay.props.get('RELAY_SECRET');
  assert.notEqual(second, first);
  assert.equal(relay.post(valid({ secret: first })).error, 'unauthorized');
  assert.equal(relay.post(valid({ secret: second })).ok, true);
});

test('a browser visit (GET) shows that the relay is running and sends nothing', () => {
  const relay = load();
  const output = JSON.parse(relay.context.doGet().text);
  assert.equal(output.ok, false);
  assert.match(output.error, /relay is running/);
  assert.equal(relay.sent.length, 0);
});
