import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const ORIGIN = 'https://hsf.example.test';

function loadReturnPath() {
  const exports = {};
  const source = readFileSync(new URL('../src/lib/returnPath.ts', import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, URL, encodeURIComponent });
  return exports;
}

function loadPushClient({ configure = true, existing = false, blocked = false, getKey = async () => '' } = {}) {
  const state = { blocked, permissionRequests: 0, subscription: null, beforeRegister: () => {} };
  const calls = [];
  const storage = new Map();
  const subscription = {
    endpoint: 'https://push.example.test/subscription',
    toJSON: () => ({ keys: { p256dh: 'key', auth: 'secret' } }),
    async unsubscribe() { state.subscription = null; return true; },
  };
  if (existing) state.subscription = subscription;
  const registration = { pushManager: {
    getSubscription: async () => state.subscription,
    subscribe: async () => (state.subscription = subscription),
  } };
  const Notification = {
    permission: 'granted',
    requestPermission: async () => { state.permissionRequests++; return 'granted'; },
  };
  const checkStorage = () => { if (state.blocked) throw new Error('Site storage blocked'); };
  const exports = {};
  const source = readFileSync(new URL('../src/lib/pushNotifications.ts', import.meta.url), 'utf8');
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, {
    exports, atob, setTimeout, clearTimeout, Notification,
    process: { env: { NEXT_PUBLIC_MESSAGE_PUSH_VAPID_PUBLIC_KEY: configure ? 'AA' : '' } },
    window: { isSecureContext: true, PushManager: {}, Notification },
    navigator: { serviceWorker: { getRegistration: async () => registration, register: async () => registration, ready: Promise.resolve(registration) } },
    localStorage: {
      getItem: key => { checkStorage(); return storage.get(key) ?? null; },
      setItem: (key, value) => { checkStorage(); storage.set(key, value); },
      removeItem: key => { checkStorage(); storage.delete(key); },
    },
    require: () => ({ getMessagePushPublicKey: getKey, rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'register_message_push_subscription') await state.beforeRegister();
      return { data: 'subscription-id', error: null };
    } }),
  });
  return { state, calls, ...exports };
}

test('public key discovery retries after downtime without prompting or creating a subscription', async () => {
  let requests = 0;
  const client = loadPushClient({ configure: false, getKey: async () => {
    if (++requests === 1) throw new Error('offline');
    return 'AA';
  } });
  assert.equal(await client.readPushState(), 'unconfigured');
  assert.deepEqual(await Promise.all([client.readPushState(), client.readPushState()]), ['off', 'off']);
  assert.equal(requests, 2);
  assert.equal(client.state.permissionRequests, 0);
  assert.equal(client.state.subscription, null);
  assert.equal(await client.enablePush('account'), 'on');
  assert.equal(client.state.permissionRequests, 1);
  assert.equal(await client.readPushState(), 'on');
  assert.equal(requests, 2);
});

test('a device registered with a different public key needs a fresh opt-in', async () => {
  const client = loadPushClient({ existing: true });
  client.state.subscription.options = { applicationServerKey: Uint8Array.of(1).buffer };
  assert.equal(await client.readPushState(), 'expired');
  assert.equal(client.state.permissionRequests, 0);
  assert.deepEqual(client.calls, []);
});

test('blocked site storage prevents enabling notifications before the permission prompt', async () => {
  const client = loadPushClient({ blocked: true });
  await assert.rejects(client.enablePush('user-1'), /Allow site storage/);
  assert.equal(client.state.permissionRequests, 0);
  assert.equal(client.state.subscription, null);
  assert.deepEqual(client.calls, []);
});

test('sign-out revokes an existing subscription without an owner marker or VAPID configuration', async () => {
  const client = loadPushClient({ blocked: true, existing: true, configure: false });
  await client.releasePushBeforeSignOut();
  assert.equal(client.state.subscription, null);
  assert.deepEqual(client.calls.map(([name]) => name), [
    'get_my_message_push_subscription', 'revoke_message_push_subscription',
  ]);
  assert.equal(client.calls[1][1].p_subscription_id, 'subscription-id');
});

test('an account change removes a browser subscription without a known owner', async () => {
  const client = loadPushClient({ existing: true });
  await client.syncPushOwner('user-2');
  assert.equal(client.state.subscription, null);
});

test('a successful registration is rolled back if saving the owner fails', async () => {
  const client = loadPushClient();
  client.state.beforeRegister = () => { client.state.blocked = true; };
  await assert.rejects(client.enablePush('user-1'), /Allow site storage/);
  assert.equal(client.state.subscription, null);
  assert.deepEqual(client.calls.map(([name]) => name), [
    'register_message_push_subscription', 'revoke_message_push_subscription',
  ]);
});

test('sign-out cancels an enable request that is already registering', async () => {
  const client = loadPushClient();
  client.state.beforeRegister = client.releasePushBeforeSignOut;
  assert.equal(await client.enablePush('user-1'), 'off');
  assert.equal(client.state.subscription, null);
  assert.equal(client.calls.at(-1)[0], 'revoke_message_push_subscription');
});

// Runs public/message-push-sw.js against a fake service worker global.
function loadWorker(windows = []) {
  const listeners = {}, shown = [], opened = [];
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => {},
    registration: { showNotification: async (title, options) => shown.push({ title, options }) },
    clients: {
      claim: async () => {},
      matchAll: async () => windows,
      openWindow: async url => { opened.push(url); return { url }; },
    },
  };
  runInNewContext(readFileSync(new URL('../public/message-push-sw.js', import.meta.url), 'utf8'), { self, URL });
  async function fire(type, event) {
    let pending;
    listeners[type]({ ...event, waitUntil: promise => { pending = promise; } });
    await pending;
  }
  return { fire, shown, opened };
}

const pushEvent = data => ({ data: { json: () => data } });
const clickEvent = url => ({ notification: { data: { url }, close() { this.closed = true; } } });
const windowClient = (url, { navigable = true } = {}) => {
  const client = { url, focused: 0, navigatedTo: null };
  client.focus = async () => { client.focused++; return client; };
  client.navigate = async target => {
    if (!navigable) throw new TypeError('not controlled');
    client.navigatedTo = target; return client;
  };
  return client;
};

test('return path only allows pages on this site', () => {
  const { safeReturnPath, loginPathFor } = loadReturnPath();
  assert.equal(safeReturnPath('/messages?application=abc'), '/messages?application=abc');
  for (const bad of [null, '', 'https://evil.test/messages', '//evil.test', '/\\evil.test', '/\t/evil.test', 'javascript:alert(1)', '/']) {
    assert.equal(safeReturnPath(bad), null, String(bad));
  }
  assert.equal(loginPathFor('/messages?application=abc'), '/?next=%2Fmessages%3Fapplication%3Dabc');
  assert.equal(loginPathFor('https://evil.test'), '/');
});

test('push shows the generic notification and keeps the tag for de-duplication', async () => {
  const worker = loadWorker();
  await worker.fire('push', pushEvent({ title: 'New message', body: 'Open HSF to read your message.', url: '/messages?application=app-1', tag: 'abc123' }));
  assert.deepEqual(JSON.parse(JSON.stringify(worker.shown)), [{ title: 'New message', options: {
    body: 'Open HSF to read your message.', tag: 'abc123', data: { url: '/messages?application=app-1' },
  } }]);
});

test('push falls back safely on unreadable or hostile payloads', async () => {
  const worker = loadWorker();
  await worker.fire('push', { data: { json: () => { throw new SyntaxError('bad'); } } });
  await worker.fire('push', pushEvent({ url: 'https://evil.test/messages' }));
  await worker.fire('push', pushEvent({ url: '/nonprofit/settings' }));
  assert.equal(worker.shown.length, 3);
  for (const { title, options } of worker.shown) {
    assert.equal(title, 'New message');
    assert.equal(options.data.url, '/messages');
  }
});

test('click focuses a tab that already shows the conversation', async () => {
  const exact = windowClient(`${ORIGIN}/messages?application=app-1`);
  const other = windowClient(`${ORIGIN}/projects`);
  const worker = loadWorker([other, exact]);
  const event = clickEvent('/messages?application=app-1');
  await worker.fire('notificationclick', event);
  assert.ok(event.notification.closed);
  assert.equal(exact.focused, 1);
  assert.equal(other.navigatedTo, null);
  assert.deepEqual(worker.opened, []);
});

test('click moves an existing HSF tab to the conversation', async () => {
  const foreign = windowClient('https://elsewhere.test/');
  const stale = windowClient(`${ORIGIN}/projects`, { navigable: false });
  const usable = windowClient(`${ORIGIN}/volunteer/projects`);
  const worker = loadWorker([foreign, stale, usable]);
  await worker.fire('notificationclick', clickEvent('/messages?application=app-1'));
  assert.equal(foreign.focused, 0);
  assert.equal(usable.navigatedTo, `${ORIGIN}/messages?application=app-1`);
  assert.deepEqual(worker.opened, []);
});

test('click opens a new window when no tab is open, never leaving the site', async () => {
  const worker = loadWorker([]);
  await worker.fire('notificationclick', clickEvent('/messages?application=app-1'));
  await worker.fire('notificationclick', clickEvent('https://evil.test/messages'));
  assert.deepEqual(worker.opened, [`${ORIGIN}/messages?application=app-1`, `${ORIGIN}/messages`]);
});
