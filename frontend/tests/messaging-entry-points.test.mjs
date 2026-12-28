import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount, json } from './helpers/components.mjs';

for (const role of ['volunteer', 'nonprofit', null]) {
  test(`message notification controls are scoped to the signed-in account (${role ?? 'guest'})`, async t => {
    const ui = mount(t, 'components/messaging/MessagingInbox.tsx', {
      auth: { user: role ? { id: role + '-account' } : null, role, loading: false },
      stubs: {
        '@/components/messaging/useConversations': { useConversations: () => ({ conversations: [] }) },
        '@/components/messaging/MessagingWorkspace': { __esModule: true, default: 'MessagingWorkspace' },
        '@/components/notifications/PushNotificationSettings': { __esModule: true, default: 'PushNotificationSettings' },
      },
    });
    await ui.settle();
    const toggles = ui.all(node => node.type === 'summary' && ui.text(node) === 'Message notifications');
    const settings = ui.all(node => node.type === 'PushNotificationSettings');
    assert.equal(toggles.length, role ? 1 : 0);
    assert.deepEqual(settings.map(node => node.props.userId), role ? [role + '-account'] : []);
  });
}

test('volunteer cards no longer duplicate the shared messaging control', async t => {
  const ui = mount(t, 'app/volunteer/projects/page.tsx', {
    auth: { user: { id: 'volunteer' }, role: 'volunteer', loading: false },
    fetch: request => json(request.url.pathname.endsWith('/applications') ? [{ id: 'application-1', project_id: 'project-1', status: 'pending', created_at: '2026-11-05' }] : [{ id: 'project-1', title: 'Community website', status: 'Active' }]),
  });
  await ui.settle();
  assert.equal(ui.all(node => node.type === 'Link' && node.props.href?.startsWith('/messages')).length, 0);
  assert.ok(ui.text().includes('Community website'));
});

test('organization actions retain decisions without a scattered messaging link', async t => {
  const ui = mount(t, 'app/nonprofit/dashboard/applicants/page.tsx', {
    auth: { user: { id: 'owner' }, role: 'nonprofit', loading: false },
    fetch: request => json(request.url.pathname.endsWith('/posts') ? [{ id: 'project-1', title: 'Community website' }] : request.method === 'GET' ? [{ id: 'application-1', project_id: 'project-1', applicant_name: 'Volunteer', status: 'pending', created_at: '2026-11-05' }] : null),
  });
  await ui.settle(); ui.find(node => node.type === 'button' && ui.text(node).includes('Volunteer')).props.onClick(); await ui.settle();
  assert.equal(ui.all(node => node.type === 'Link' && node.props.href?.startsWith('/messages')).length, 0);
  assert.ok(ui.button('Approve'));
});

test('text-only launcher opens Messages first and switches to AI Assistant', async t => {
  const document = { activeElement: null };
  const ui = mount(t, 'components/messaging/MessagingDock.tsx', {
    auth: { user: { id: 'volunteer' }, role: 'volunteer', loading: false },
    document,
    stubs: {
      '@/components/messaging/useConversations': { useConversations: () => ({ conversations: [], error: null }) },
      '@/components/messaging/MessagingWorkspace': { __esModule: true, default: 'MessagingWorkspace' },
      '@/components/help/HelpAssistant': { __esModule: true, default: 'HelpAssistant' },
    },
  });
  await ui.settle();
  const launcher = ui.button('Messages & AI');
  assert.ok(launcher);
  assert.equal(ui.button('Messages'), undefined);
  assert.equal(ui.button('AI Assistant'), undefined);
  assert.equal(launcher.props['aria-controls'], 'communication-panel');
  assert.equal(launcher.props['aria-expanded'], false);
  assert.equal(ui.all(node => node.type === 'svg', launcher).length, 0);
  ui.click('Messages & AI'); await ui.settle();
  const panel = ui.find(node => node.type === 'dialog' && node.props.id === 'communication-panel');
  assert.ok(panel);
  assert.equal(ui.button('Messages').props['aria-pressed'], true);
  assert.equal(ui.button('AI Assistant').props['aria-pressed'], false);
  assert.ok(ui.all(node => node.type === 'MessagingWorkspace', panel).length);
  assert.ok(ui.all(node => node.type === 'Link' && node.props.href === '/messages', panel).length);
  ui.click('AI Assistant'); await ui.settle();
  assert.equal(ui.button('Messages').props['aria-pressed'], false);
  assert.equal(ui.button('AI Assistant').props['aria-pressed'], true);
  const assistantPanel = ui.find(node => node.type === 'dialog' && node.props.id === 'communication-panel');
  assert.equal(ui.all(node => node.type === 'MessagingWorkspace', assistantPanel).length, 0);
  assert.ok(ui.all(node => node.type === 'Link' && node.props.href === '/help', assistantPanel).length);
  assert.equal(ui.find(node => node.type === 'HelpAssistant', assistantPanel).props.compact, true);
  ui.click('Messages'); await ui.settle();
  assert.equal(ui.button('Messages').props['aria-pressed'], true);
  ui.click('AI Assistant'); await ui.settle();
  assert.equal(ui.button('AI Assistant').props['aria-pressed'], true);
  assert.equal(ui.button('Messages & AI'), undefined);
  const close = ui.find(node => node.type === 'button' && node.props['aria-label'] === 'Close Messages and AI Assistant');
  close.props.onClick(); await ui.settle();
  assert.equal(ui.find(node => node.type === 'dialog'), undefined);
  assert.ok(ui.button('Messages & AI'));
  assert.equal(ui.button('AI Assistant'), undefined);
  assert.equal(document.activeElement, launcher.props.ref.current);
});

test('shared launcher opens the Messages panel directly and keeps unread count', async t => {
  const ui = mount(t, 'components/messaging/MessagingDock.tsx', {
    auth: { user: { id: 'volunteer' }, role: 'volunteer', loading: false },
    stubs: {
      '@/components/messaging/useConversations': { useConversations: () => ({ conversations: [{ unread_count: 2 }], error: null }) },
      '@/components/messaging/MessagingWorkspace': { __esModule: true, default: 'MessagingWorkspace' },
      '@/components/help/HelpAssistant': { __esModule: true, default: 'HelpAssistant' },
    },
  });
  await ui.settle();
  assert.match(ui.button('Messages & AI 2').props['aria-label'], /2 unread messages/);
  ui.click('Messages & AI 2'); await ui.settle();
  assert.ok(ui.find(node => node.type === 'dialog' && node.props.id === 'communication-panel'));
  assert.equal(ui.button('Messages').props['aria-pressed'], true);
  assert.equal(ui.button('Messages & AI 2'), undefined);
});

test('AI Assistant stays available on Messages, but not while signed out or loading', async t => {
  const stubs = {
    '@/components/messaging/useConversations': { useConversations: () => ({ conversations: [], error: null }) },
    '@/components/messaging/MessagingWorkspace': { __esModule: true, default: 'MessagingWorkspace' },
    '@/components/help/HelpAssistant': { __esModule: true, default: 'HelpAssistant' },
  };
  const signedIn = mount(t, 'components/messaging/MessagingDock.tsx', {
    auth: { user: { id: 'volunteer' }, role: 'volunteer', loading: false }, pathname: () => '/messages', stubs,
  });
  await signedIn.settle();
  assert.ok(signedIn.button('AI'));
  assert.equal(signedIn.button('Messages'), undefined);
  signedIn.click('AI'); await signedIn.settle();
  const panel = signedIn.find(node => node.type === 'dialog');
  let prevented = false;
  panel.props.onKeyDown({ key: 'Escape', preventDefault() { prevented = true; } });
  await signedIn.settle();
  assert.equal(prevented, true);
  assert.equal(signedIn.find(node => node.type === 'dialog'), undefined);

  for (const auth of [
    { user: null, role: null, loading: false },
    { user: null, role: null, loading: true },
  ]) {
    const ui = mount(t, 'components/messaging/MessagingDock.tsx', { auth, pathname: () => '/messages', stubs });
    await ui.settle();
    assert.equal(ui.button('AI'), undefined);
  }
});

test('Help keeps the full assistant and hides its floating launcher', async t => {
  const stubs = {
    '@/components/messaging/useConversations': { useConversations: () => ({ conversations: [], error: null }) },
    '@/components/messaging/MessagingWorkspace': { __esModule: true, default: 'MessagingWorkspace' },
    '@/components/help/HelpAssistant': { __esModule: true, default: 'HelpAssistant' },
  };
  for (const pathname of ['/help', '/help/tutorial']) {
    const ui = mount(t, 'components/messaging/MessagingDock.tsx', {
      auth: { user: { id: 'volunteer' }, role: 'volunteer', loading: false },
      pathname: () => pathname, stubs,
    });
    await ui.settle();
    assert.equal(ui.button('AI'), undefined);
    assert.ok(ui.button('Messages'));
  }
  const page = mount(t, 'app/help/page.tsx', {
    auth: { user: { id: 'volunteer' }, role: 'volunteer', loading: false },
    stubs: { '@/components/help/HelpAssistant': { __esModule: true, default: 'HelpAssistant' } },
  });
  await page.settle();
  assert.equal(page.find(node => node.type === 'HelpAssistant').props.compact, undefined);
});
