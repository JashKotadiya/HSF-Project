import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, deferred } from './helpers/auth.mjs';

test('passwordless sign-in requests a magic link for existing accounts', async t => {
  const env = setup(t);
  await env.ui.settle();
  env.ui.click('Sign in without a password (magic link)');
  assert.match(env.ui.text(), /Passwordless sign-in.*Send magic link/);
  env.ui.fillEmail();
  assert.equal(env.ui.find(node => node.type === 'input' && node.props.type === 'password'), undefined);
  await env.ui.submit();
  await env.ui.settle();
  const request = env.requests.find(item => item.path === '/auth/v1/otp');
  assert.equal(request.body.email, env.user.email);
  assert.equal(request.body.create_user, false);
  assert.equal(request.search.get('redirect_to'), 'http://localhost:3000/');
  assert.match(env.ui.text(), /If an account uses that email/);
  assert.deepEqual(env.redirects, []);
});

test('an unknown email receives the same sign-in guidance', async t => {
  const env = setup(t, { unknownEmail: true });
  await env.ui.settle();
  env.ui.click('Sign in without a password (magic link)');
  env.ui.fillEmail();
  await env.ui.submit();
  await env.ui.settle();
  assert.match(env.ui.text(), /If an account uses that email/);
  assert.doesNotMatch(env.ui.text(), /Signups not allowed/);
});

test('Supabase controls availability and local flags can only disable providers', async t => {
  const env = setup(t, { googleEnabled: true, googleFlag: 'false' });
  await env.ui.settle();
  const requests = env.requests.filter(item => item.path === '/auth/v1/settings');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers.get('apikey'), 'test-anon-key');
  assert.equal(requests[0].headers.has('authorization'), false);
  const button = env.ui.find(node => node.type === 'button' && env.ui.text(node).trim() === 'Sign in with Google');
  assert.equal(button.props.disabled, true);
  assert.doesNotMatch(env.ui.text(), /Microsoft/);
});

test('a settings outage keeps password sign-in working and offers a retry', async t => {
  const env = setup(t, { settingsError: true });
  await env.ui.settle();
  assert.match(env.ui.text(), /Refresh the page or use email/);
  assert.doesNotMatch(env.ui.text(), /Microsoft/);
  env.ui.fill();
  await env.ui.submit();
  await env.ui.settle();
  assert.ok(env.redirects.includes('/projects'));
});

test('Google stays disabled until configured and Microsoft is hidden even if enabled', async t => {
  const env = setup(t, { googleFlag: 'true', microsoftEnabled: true });
  await env.ui.settle();
  const google = env.ui.find(node => node.type === 'button' && env.ui.text(node).trim() === 'Sign in with Google');
  assert.equal(google.props.disabled, true);
  assert.match(env.ui.text(), /Google sign-in will be available after setup/);
  await google.props.onClick();
  assert.deepEqual(env.providerRedirects, []);
  assert.doesNotMatch(env.ui.text(), /Microsoft/);
});

test('Google works without Microsoft settings and uses the local callback', async t => {
  const env = setup(t, { googleEnabled: true });
  await env.ui.settle();
  const google = env.ui.find(node => node.type === 'button' && env.ui.text(node).trim() === 'Sign in with Google');
  assert.equal(google.props.disabled, false);
  await google.props.onClick();
  assert.equal(env.providerRedirects.length, 1);
  const redirect = new URL(env.providerRedirects[0]);
  assert.equal(redirect.searchParams.get('provider'), 'google');
  assert.equal(redirect.searchParams.get('redirect_to'), 'http://localhost:3000/auth/provider');
  assert.ok(redirect.searchParams.get('code_challenge'));
});

test('Google, magic link and reset are grouped below password sign-in', async t => {
  const env = setup(t, { googleEnabled: true, microsoftEnabled: true });
  await env.ui.settle();
  const options = env.ui.find(node => node.props['aria-labelledby'] === 'other-sign-in-options');
  assert.ok(options);
  assert.match(env.ui.text(options), /magic link.*Sign in with Google.*Forgot password\?/);
  assert.doesNotMatch(env.ui.text(), /Microsoft/);
});

test('organization signup offers only Google and carries the selected role through OAuth', async t => {
  const env = setup(t, { googleEnabled: true, microsoftEnabled: true, provider: 'google', missingProfile: true });
  await env.ui.settle();
  env.ui.click('I am an Organization');
  env.ui.click('Sign up');
  const google = env.ui.find(node => node.type === 'button' && env.ui.text(node).trim() === 'Sign up with Google');
  assert.doesNotMatch(env.ui.text(), /Microsoft/);
  assert.ok(google);
  await google.props.onClick();
  assert.equal(new URL(env.providerRedirects[0]).searchParams.get('provider'), 'google');
  await env.providerSignIn.finishProviderSignIn('provider-code', env.sessionStorage);
  const request = env.requests.find(item => item.path === '/rest/v1/rpc/hsf_complete_provider_signup');
  assert.equal(request.body.account_role, 'nonprofit');
  assert.equal(request.headers.get('Authorization'), `Bearer ${env.accessToken}`);
  assert.equal(env.sessionStorage.getItem('hsf-provider-signup-role'), null);
});

test('signup with an already registered email explains how to use the existing role', async t => {
  const env = setup(t, { existingEmail: true });
  await env.ui.settle();
  env.ui.click('I am an Organization');
  env.ui.click('Sign up');
  env.ui.fill();
  await env.ui.submit();
  await env.ui.settle();
  assert.match(env.ui.text(), /Each email has one account type.*sign in with the account type you originally chose/);
  assert.doesNotMatch(env.ui.text(), /User already registered/);
  assert.deepEqual(env.redirects, []);
});

test('forgot password requests an email to the dedicated reset page', async t => {
  const env = setup(t);
  await env.ui.settle();
  env.ui.click('Forgot password?');
  env.ui.fillEmail();
  await env.ui.submit();
  await env.ui.settle();
  const request = env.requests.find(item => item.path === '/auth/v1/recover');
  assert.equal(request.body.email, env.user.email);
  assert.equal(request.search.get('redirect_to'), 'http://localhost:3000/reset-password');
  assert.match(env.ui.text(), /you’ll receive a password reset link/);
  assert.deepEqual(env.redirects, []);
});

for (const [role, selected] of [
  ['nonprofit', 'I am a Volunteer'],
  ['volunteer', 'I am an Organization'],
]) {
  test(`${selected} rejects a ${role} account without redirecting`, async t => {
    const env = setup(t, { role });
    await env.ui.settle();
    env.ui.click(selected);
    env.ui.fill();
    await env.ui.submit();
    await env.ui.settle();
    assert.ok(env.ui.text().includes('Invalid login credentials'));
    assert.ok(!env.ui.text().includes('This is a volunteer account'));
    assert.ok(!env.ui.text().includes('This is an organization account'));
    assert.deepEqual(env.redirects, []);
    assert.equal((await env.supabase.auth.getSession()).data.session, null);
    assert.equal(env.ui.find(node => node.type === 'button' && node.props.type === 'submit').props.disabled, false);
  });
}

test('switching to the correct tab after a mismatch allows normal sign-in', async t => {
  const env = setup(t, { role: 'nonprofit' });
  await env.ui.settle(); env.ui.fill();
  await env.ui.submit(); await env.ui.settle();
  assert.deepEqual(env.redirects, []);
  env.ui.click('I am an Organization');
  await env.ui.submit(); await env.ui.settle();
  assert.deepEqual(env.redirects, ['/nonprofit/dashboard']);
});

test('wrong passwords and both role mismatches render the same generic error', async t => {
  const errors = [];
  for (const [settings, tab] of [
    [{ badPassword: true }, 'I am a Volunteer'],
    [{ badPassword: true }, 'I am an Organization'],
    [{ role: 'nonprofit' }, 'I am a Volunteer'],
    [{ role: 'volunteer' }, 'I am an Organization'],
  ]) {
    const env = setup(t, settings);
    await env.ui.settle(); env.ui.click(tab); env.ui.fill();
    await env.ui.submit(); await env.ui.settle();
    const error = env.ui.find(node => node.type === 'div' && node.props.className?.includes('border-red-200'));
    errors.push(env.ui.text(error).trim());
    assert.deepEqual(env.redirects, []);
    assert.equal((await env.supabase.auth.getSession()).data.session, null);
  }
  assert.deepEqual(errors, Array(4).fill('Invalid login credentials'));
});

test('matching volunteer login still opens the volunteer project board', async t => {
  const env = setup(t, { role: 'volunteer' });
  await env.ui.settle(); env.ui.fill();
  await env.ui.submit(); await env.ui.settle();
  assert.deepEqual(env.redirects, ['/projects']);
});

test('role tabs and account mode cannot change while login validation is pending', async t => {
  const started = deferred(), release = deferred();
  const env = setup(t, { role: 'nonprofit', beforeProfile: async () => { started.resolve(); await release.promise; } });
  await env.ui.settle(); env.ui.fill();
  const pending = env.ui.submit();
  await started.promise;
  await env.ui.settle();
  for (const label of ['I am a Volunteer', 'I am an Organization', 'Sign up']) {
    assert.equal(env.ui.find(node => node.type === 'button' && env.ui.text(node).trim() === label).props.disabled, true);
  }
  assert.deepEqual(env.redirects, []);
  release.resolve(); await pending; await env.ui.settle();
  assert.ok(env.ui.text().includes('Invalid login credentials'));
});

for (const [tab, role] of [['I am a Volunteer', 'volunteer'], ['I am an Organization', 'nonprofit']]) {
  test(`${tab} signup still sends the selected role and displays confirmation guidance`, async t => {
    const env = setup(t);
    await env.ui.settle(); env.ui.click(tab); env.ui.click('Sign up'); env.ui.fill();
    await env.ui.submit(); await env.ui.settle();
    const signup = env.requests.find(request => request.path === '/auth/v1/signup');
    assert.equal(signup.body.data.role, role);
    assert.match(env.ui.text(), /Check your email/);
    assert.deepEqual(env.redirects, []);
  });
}
