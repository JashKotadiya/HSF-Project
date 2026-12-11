import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount, json } from './helpers/components.mjs';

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

test('signed-in users can open and close AI Assistant beside Messages', async t => {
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
  const launcher = ui.button('AI');
  assert.ok(launcher);
  assert.ok(ui.button('Messages'));
  assert.equal(launcher.props['aria-controls'], 'assistant-panel');
  assert.equal(launcher.props['aria-label'], 'Open AI Assistant');
  assert.match(launcher.props.className, /h-12 w-12/);
  ui.click('AI'); await ui.settle();
  const panel = ui.find(node => node.type === 'dialog' && node.props.id === 'assistant-panel');
  assert.ok(panel);
  assert.equal(panel.props['aria-labelledby'], 'assistant-panel-title');
  assert.ok(ui.all(node => node.type === 'Link' && node.props.href === '/help', panel).length);
  assert.equal(ui.find(node => node.type === 'HelpAssistant', panel).props.compact, true);
  assert.equal(ui.button('Messages'), undefined);
  const close = ui.find(node => node.type === 'button' && node.props['aria-label'] === 'Close AI Assistant');
  close.props.onClick(); await ui.settle();
  assert.equal(ui.find(node => node.type === 'dialog'), undefined);
  assert.ok(ui.button('AI'));
  assert.ok(ui.button('Messages'));
  assert.equal(document.activeElement, launcher.props.ref.current);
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
