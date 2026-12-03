import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const exports = {};
const source = new URL('../../supabase/functions/send-message-push/worker.ts', import.meta.url);
runInNewContext(ts.transpileModule(readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports, Request, Response, URL, console });

const request = secret => new Request('https://edge.example.test', {
  method: 'POST',
  headers: { 'x-push-worker-secret': secret },
  body: JSON.stringify({ recipient: 'ignored-recipient', endpoint: 'https://ignored.example.test' }),
});

test('push worker verifies its scheduler before it claims or sends anything', async () => {
  const unsolicited = () => assert.fail('Rejected requests must not touch the queue');
  const handler = exports.messagePushWorker({
    authenticate: async secret => secret === 'fixture-secret',
    claim: unsolicited, send: unsolicited, finish: unsolicited,
  });
  assert.equal((await handler(request('wrong'))).status, 401);
  assert.equal((await handler(new Request('https://edge.example.test'))).status, 405);
});

test('push worker sends generic payloads and settles each device independently', async () => {
  const applicationId = 'application-1';
  const messageId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const states = ['ok', 'removed', 'throttled', 'offline', 'unsupported', 'malformed'];
  const jobs = states.map((id, i) => ({
    message_id: messageId, subscription_id: id, lease: `lease-${i}`, attempts: 2,
    application_id: applicationId, p256dh: 'key', auth_secret: 'secret',
    endpoint: i < 4 ? `https://fcm.googleapis.com/fcm/send/${id}` :
      i === 4 ? 'https://fcm.googleapis.com.example.test/send' : 'invalid',
  }));
  const sent = [], finished = new Map();
  const handler = exports.messagePushWorker({
    authenticate: async () => true, claim: async () => jobs,
    send: async ({ endpoint }, payload, topic) => {
      const id = new URL(endpoint).pathname.split('/').at(-1);
      sent.push(id);
      assert.deepEqual(JSON.parse(payload), {
        title: 'New message', body: 'Open HSF to read your message.',
        url: '/messages?application=application-1', tag: 'aaaaaaaabbbbccccddddeeeeeeeeeeee',
      });
      assert.equal(topic.length, 32);
      if (id === 'offline') throw new Error('fixture network failure');
      return { status: { ok: 201, removed: 410, throttled: 429 }[id], retryAfter: '240' };
    },
    finish: async (job, outcome, delay) => finished.set(job.subscription_id, [outcome, delay]),
  });
  assert.equal((await handler(request('fixture'))).status, 200);
  assert.deepEqual(sent, states.slice(0, 4));
  assert.deepEqual([...finished.values()], [
    ['failed', 0], ['failed', 0], ['sent', 0], ['expired', 0], ['retry', 240], ['retry', 120],
  ]);
});
