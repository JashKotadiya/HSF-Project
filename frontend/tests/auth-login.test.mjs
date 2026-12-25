import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, deferred } from './helpers/auth.mjs';

test('Google sign-in completes with the browser verifier and preserves a local return path', async t => {
  const env = setup(t, { role: 'nonprofit' });
  const address = await env.providerSignIn.startProviderSignIn('google', 'http://localhost:3000', env.sessionStorage, '/messages?application=test');
  const redirect = new URL(address);
  assert.equal(redirect.searchParams.get('provider'), 'google');
  assert.ok(redirect.searchParams.get('code_challenge'));
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  assert.equal(await env.providerSignIn.finishProviderSignIn('provider-code', env.sessionStorage), '/?next=%2Fmessages%3Fapplication%3Dtest');

  const exchange = env.requests.find(request => request.search.get('grant_type') === 'pkce');
  assert.equal(exchange.body.auth_code, 'provider-code');
  assert.ok(exchange.body.code_verifier);
  assert.equal(env.sessionStorage.getItem('hsf-provider-auth-code-verifier'), null);
  assert.equal(env.sessionStorage.getItem('hsf-provider-auth'), null);
  assert.equal((await env.supabase.auth.getSession()).data.session.user.id, env.user.id);
});

test('cancelling Google clears the proof, signup role and return path before retry', async t => {
  const env = setup(t);
  await env.providerSignIn.startProviderSignIn('google', 'http://localhost:3000', env.sessionStorage, '/projects', 'nonprofit');
  assert.ok(env.sessionStorage.getItem('hsf-provider-auth-code-verifier'));
  await assert.rejects(env.providerSignIn.finishProviderSignIn(null, env.sessionStorage), /Missing provider/);
  for (const key of ['hsf-provider-auth-code-verifier', 'hsf-provider-signup-role', 'hsf-provider-return-path']) {
    assert.equal(env.sessionStorage.getItem(key), null);
  }
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
});

test('a rejected provider callback leaves the existing login untouched', async t => {
  const env = setup(t, { badProviderCode: true });
  await env.signInWithRole(env.user.email, 'test-password', 'volunteer');
  await env.providerSignIn.startProviderSignIn('google', 'http://localhost:3000', env.sessionStorage, null);
  await assert.rejects(env.providerSignIn.finishProviderSignIn('expired-code', env.sessionStorage), /verify provider sign-in/);
  assert.equal((await env.supabase.auth.getSession()).data.session.user.id, env.user.id);
  assert.equal(env.events.filter(event => event === 'SIGNED_IN').length, 1);
});

test('a new provider session waits for its profile before it becomes the active account', async t => {
  const started = deferred(), release = deferred();
  const env = setup(t, { provider: 'google', missingProfile: true, beforeProviderCompletion: async () => {
    started.resolve();
    await release.promise;
  } });
  await env.providerSignIn.startProviderSignIn('google', 'http://localhost:3000', env.sessionStorage, null, 'nonprofit');
  const pending = env.providerSignIn.finishProviderSignIn('new-account-code', env.sessionStorage);
  await started.promise;
  try {
    assert.equal((await env.supabase.auth.getSession()).data.session, null);
    assert.ok(!env.events.includes('SIGNED_IN'));
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal((await env.supabase.auth.getSession()).data.session.user.id, env.user.id);
});

test('a recovery link updates its own session without publishing a sign-in', async t => {
  const env = setup(t);
  const hash = `#type=recovery&access_token=${env.accessToken}&refresh_token=test-refresh-token`;
  const client = await env.emailAuth.openRecoverySession(hash);
  assert.ok(client);
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  await env.emailAuth.saveRecoveredPassword(client, 'a-new-test-password');
  const update = env.requests.find(item => item.path === '/auth/v1/user' && item.method === 'PUT');
  assert.equal(update.body.password, 'a-new-test-password');
  assert.equal(update.headers.get('Authorization'), `Bearer ${env.accessToken}`);
  assert.equal(env.requests.find(item => item.path === '/auth/v1/logout').search.get('scope'), 'local');
  assert.ok(!env.events.includes('SIGNED_IN'));
});

test('a regular sign-in link or a missing token cannot open the reset form', async t => {
  const env = setup(t);
  assert.equal(await env.emailAuth.openRecoverySession(`#type=magiclink&access_token=${env.accessToken}&refresh_token=test`), null);
  assert.equal(await env.emailAuth.openRecoverySession(`#type=recovery&access_token=${env.accessToken}`), null);
  assert.equal(env.requests.length, 0);
});

for (const [role, selected] of [
  ['nonprofit', 'volunteer'],
  ['volunteer', 'nonprofit'],
]) {
  test(`${role} credentials cannot activate a ${selected} login`, async t => {
    const env = setup(t, { role });
    await assert.rejects(env.signInWithRole('account@example.test', 'password', selected), error => error.message === 'Invalid login credentials');
    assert.equal((await env.supabase.auth.getSession()).data.session, null);
    assert.ok(!env.events.includes('SIGNED_IN'));
    const logout = env.requests.find(request => request.path === '/auth/v1/logout');
    assert.equal(logout.search.get('scope'), 'local');
    assert.equal(env.requests.filter(request => request.path === '/auth/v1/user').length, 0);
  });
}

for (const role of ['volunteer', 'nonprofit']) {
  test(`matching ${role} credentials activate the browser session`, async t => {
    const env = setup(t, { role });
    await env.signInWithRole('account@example.test', 'password', role);
    assert.equal((await env.supabase.auth.getSession()).data.session.user.id, env.user.id);
    assert.equal(env.events.filter(event => event === 'SIGNED_IN').length, 1);
    assert.ok(!env.requests.some(request => request.path === '/auth/v1/logout'));
    const profile = env.requests.find(request => request.path === '/rest/v1/profiles');
    assert.equal(profile.search.get('id'), `eq.${env.user.id}`);
    assert.equal(profile.headers.get('Authorization'), `Bearer ${env.accessToken}`);
  });
}

test('no shared session is published while role verification is pending', async t => {
  const started = deferred(), release = deferred();
  const env = setup(t, { role: 'nonprofit', beforeProfile: async () => { started.resolve(); await release.promise; } });
  const pending = env.signInWithRole('account@example.test', 'password', 'nonprofit');
  await started.promise;
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  assert.ok(!env.events.includes('SIGNED_IN'));
  release.resolve();
  await pending;
  assert.ok(env.events.includes('SIGNED_IN'));
});

test('the stored profile role takes precedence over conflicting signup metadata', async t => {
  const env = setup(t, { role: 'volunteer', metadataRole: 'nonprofit' });
  await assert.rejects(env.signInWithRole('account@example.test', 'password', 'nonprofit'), error => error.message === 'Invalid login credentials');
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
});

for (const role of ['organization', 'org']) {
  test(`legacy ${role} accounts match the organization selection`, async t => {
    const env = setup(t, { role });
    await env.signInWithRole('account@example.test', 'password', 'nonprofit');
    assert.ok((await env.supabase.auth.getSession()).data.session);
  });
}

test('a missing profile can use signup metadata without rewriting the role', async t => {
  const env = setup(t, { missingProfile: true, metadataRole: 'organization' });
  await env.signInWithRole('account@example.test', 'password', 'nonprofit');
  assert.ok((await env.supabase.auth.getSession()).data.session);
  assert.ok(env.requests.filter(request => request.path === '/rest/v1/profiles').every(request => request.method === 'GET'));
});

test('role lookup failures do not fall back to metadata or activate a session', async t => {
  const env = setup(t, { role: 'nonprofit', profileError: true });
  await assert.rejects(env.signInWithRole('account@example.test', 'password', 'nonprofit'), /Couldn't sign in\. Please try again\./);
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  assert.ok(!env.events.includes('SIGNED_IN'));
  assert.equal(env.requests.find(request => request.path === '/auth/v1/logout').search.get('scope'), 'local');
});

test('wrong passwords keep the normal credential error and never query the role', async t => {
  const env = setup(t, { badPassword: true });
  await assert.rejects(env.signInWithRole('account@example.test', 'wrong', 'volunteer'), /Invalid login credentials/);
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  assert.ok(!env.requests.some(request => request.path === '/rest/v1/profiles'));
});

test('a failed session activation cleans up only the temporary sign-in', async t => {
  const env = setup(t, { activationError: true });
  await assert.rejects(env.signInWithRole('account@example.test', 'password', 'volunteer'), /Session activation failed/);
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  assert.equal(env.requests.find(request => request.path === '/auth/v1/logout').search.get('scope'), 'local');
});

test('a logout failure still leaves a mismatched login unpublished', async t => {
  const env = setup(t, { role: 'nonprofit', logoutError: true });
  await assert.rejects(env.signInWithRole('account@example.test', 'password', 'volunteer'), error => error.message === 'Invalid login credentials');
  assert.equal((await env.supabase.auth.getSession()).data.session, null);
  assert.ok(!env.events.includes('SIGNED_IN'));
});

test('temporary login clients cannot persist sessions or consume URL callbacks', async t => {
  const env = setup(t, { role: 'nonprofit' });
  await assert.rejects(env.signInWithRole('account@example.test', 'password', 'volunteer'));
  await assert.rejects(env.signInWithRole('account@example.test', 'password', 'volunteer'));
  const temporary = env.clientOptions.slice(1);
  assert.equal(temporary.length, 2);
  for (const options of temporary) {
    assert.equal(options.auth.persistSession, false);
    assert.equal(options.auth.autoRefreshToken, false);
    assert.equal(options.auth.detectSessionInUrl, false);
    assert.match(options.auth.storageKey, /^hsf-login-check-/);
  }
  assert.notEqual(temporary[0].auth.storageKey, temporary[1].auth.storageKey);
});
