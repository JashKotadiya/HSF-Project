#!/usr/bin/env node
// Checks a deployed Gmail relay and sends one test email through it, without touching
// Supabase. Needs Node 18 or newer.
//
//   node supabase/gmail-relay/send-test-email.mjs you@example.com
//
// The relay URL and secret are read from GMAIL_RELAY_URL and GMAIL_RELAY_SECRET, or
// asked for if those are not set (so the secret does not end up in shell history).
import readline from 'node:readline/promises';
import { stdin, stdout, argv, env, exit } from 'node:process';

const to = argv[2];
if (!to || !to.includes('@')) {
  console.error('Usage: node supabase/gmail-relay/send-test-email.mjs <recipient email>');
  exit(1);
}

async function ask(question) {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

const url = env.GMAIL_RELAY_URL || (await ask('Relay URL (ends in /exec): '));
const secret = env.GMAIL_RELAY_SECRET || (await ask('Relay secret: '));
if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(url)) {
  console.error('That does not look like a web app URL. It should look like https://script.google.com/macros/s/<id>/exec');
  exit(1);
}

async function call(method, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { notJson: true, status: res.status, text: text.slice(0, 200) };
  }
}

function step(ok, message) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${message}`);
  if (!ok) exit(1);
}

// 1. Reachable without signing in (access must be "Anyone").
const visit = await call('GET');
step(
  !visit.notJson && /relay is running/.test(visit.error ?? ''),
  visit.notJson
    ? `the relay is not reachable without a Google sign-in (HTTP ${visit.status}). Redeploy with "Who has access: Anyone".`
    : 'the relay is reachable',
);

// 2. A wrong secret is refused, so nobody else can send through it.
const forged = await call('POST', { secret: 'definitely-not-the-secret', to, subject: 'Should not send', html: '<p>Should not send</p>' });
step(forged.ok === false && forged.error === 'unauthorized', 'a wrong secret is refused');

// 3. The real secret sends.
const sent = await call('POST', {
  secret,
  to,
  subject: 'HSF email relay test',
  html: `<p>This is a test email from the HSF email relay, sent ${new Date().toISOString()}.</p>
         <p>If you can read this, the relay works.</p>`,
  name: 'HSF',
});
const hint = sent.error === 'unauthorized'
  ? ' (the secret does not match; run setup() in the Apps Script editor to see the current one)'
  : '';
step(sent.ok === true, sent.ok ? `test email sent to ${to}` : `the relay refused to send: ${sent.error ?? JSON.stringify(sent)}${hint}`);
console.log(`      This account can send ${sent.remaining} more emails today.`);
console.log('      Check the inbox (and the spam folder) of the recipient.');
