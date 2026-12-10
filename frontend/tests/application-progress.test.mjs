import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount, json, deferred } from './helpers/components.mjs';

const auth = { user: { id: 'volunteer-1' }, role: 'volunteer', loading: false };
const projects = [
  { id: 'project-1', title: 'Community website', organization_name: 'Food Bank', location: 'Boston', status: 'Active' },
  { id: 'project-2', title: 'Donor database', organization_name: 'Shelter', location: 'Remote', status: 'Closed' },
];
const app = (overrides = {}) => ({ id: 'app-1', project_id: 'project-1', status: 'pending', created_at: '2026-11-01T10:00:00Z', viewed_at: null, ...overrides });
const missingRpc = () => json({ code: 'PGRST202', message: 'Could not find the function' }, 404);

function setup(t, options = {}) {
  const state = { applications: options.applications ?? [app()], milestones: options.milestones, conversations: options.conversations ?? [] };
  const ui = mount(t, 'app/volunteer/projects/page.tsx', {
    auth,
    fetch: request => {
      const path = request.url.pathname;
      if (path.endsWith('/applications')) return options.applicationsResponse?.(request) ?? json(state.applications);
      if (path.endsWith('/posts')) return options.projectsResponse?.() ?? json(projects);
      if (path.endsWith('/rpc/get_application_contact_email')) return json(options.contactEmail ? [{ contact_email: options.contactEmail }] : []);
      if (path.endsWith('/rpc/list_my_application_milestones')) return options.milestonesResponse?.(request) ?? (state.milestones ? json(state.milestones) : missingRpc());
      if (path.endsWith('/rpc/list_conversations')) return json(state.conversations);
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    },
    ...options.mount,
  });
  return Object.assign(ui, { state });
}

const card = (ui, id = 'app-1') => ui.find(node => node.props?.id === `application-${id}`);
const cardText = (ui, id) => ui.text(card(ui, id)).replace(/\s+/g, ' ');
const toggle = (ui, id = 'app-1') => ui.all(node => node.type === 'button' && node.props['aria-controls'] === `application-timeline-${id}`)[0];
async function expand(ui, id = 'app-1') { toggle(ui, id).props.onClick(); await ui.settle(); }
const timeline = (ui, id = 'app-1') => ui.find(node => node.type === 'section' && node.props.id === `application-timeline-${id}`);
const timelineSteps = (ui, id = 'app-1') => ui.all(node => node.type === 'li', timeline(ui, id)).map(node => ui.text(node).replace(/\s+/g, ' ').trim());
const links = (ui, node) => ui.all(n => n.type === 'Link', node).map(n => n.props.href);

test('a pending application that has not been viewed is never labeled as viewed', async t => {
  const ui = setup(t); await ui.settle();
  const text = cardText(ui);
  assert.match(text, /Waiting for the organization to review/);
  await expand(ui);
  const steps = timelineSteps(ui);
  assert.equal(steps.length, 3);
  assert.ok(steps[0].startsWith('Application submitted'));
  assert.ok(steps[1].startsWith('Next: Waiting for the organization to review'));
  assert.ok(steps[2].startsWith('Next: Decision not made yet'));
  assert.ok(!cardText(ui).includes('viewed your application'));
  assert.equal(ui.all(node => node.type === 'time', timeline(ui))[0].props.dateTime, '2026-11-01T10:00:00Z');
});

test('a recorded first view shows the application under review with its timestamp', async t => {
  const ui = setup(t, { applications: [app({ viewed_at: '2026-11-03T14:30:00Z' })] }); await ui.settle();
  assert.match(cardText(ui), /The organization is reviewing your application/);
  await expand(ui);
  const steps = timelineSteps(ui);
  assert.ok(steps[1].startsWith('Organization viewed your application'));
  assert.ok(steps[2].startsWith('Next: Decision not made yet'));
  assert.deepEqual(ui.all(node => node.type === 'time', timeline(ui)).map(node => node.props.dateTime), ['2026-11-01T10:00:00Z', '2026-11-03T14:30:00Z']);
});

test('old approved records explain missing review and decision dates instead of inventing them', async t => {
  const ui = setup(t, { applications: [app({ status: 'approved' })] }); await ui.settle();
  assert.match(cardText(ui), /Accepted/);
  await expand(ui);
  const steps = timelineSteps(ui);
  assert.equal(steps.length, 3);
  assert.ok(steps[1].startsWith('Reviewed by the organization') && steps[1].includes("first viewed it wasn't recorded"));
  assert.ok(steps[2].startsWith('Approved') && steps[2].includes("decision date isn't available"));
  assert.equal(ui.all(node => node.type === 'time', timeline(ui)).length, 1, 'only the submission has a real date');
});

test('rejected applications are shown as a final outcome, not as progress toward approval', async t => {
  const ui = setup(t, { applications: [app({ status: 'rejected', viewed_at: '2026-11-02T09:00:00Z' })] }); await ui.settle();
  assert.match(cardText(ui), /Not selected/);
  await expand(ui);
  const text = cardText(ui);
  assert.ok(!text.includes('Approved') && !text.includes('Decision pending') && !text.includes('Next:'));
  assert.ok(timelineSteps(ui).at(-1).startsWith('Not selected'));
});

test('saved milestones show reversed decisions in order with their timestamps', async t => {
  const milestones = [
    { event_id: 'e1', application_id: 'app-1', kind: 'submitted', status: 'pending', occurred_at: '2026-11-01T10:00:00Z' },
    { event_id: 'e2', application_id: 'app-1', kind: 'viewed', status: 'pending', occurred_at: '2026-11-02T10:00:00Z' },
    { event_id: 'e2b', application_id: 'app-1', kind: 'viewed', status: 'pending', occurred_at: '2026-11-02T11:00:00Z' },
    { event_id: 'e3', application_id: 'app-1', kind: 'decision', status: 'approved', occurred_at: '2026-11-03T10:00:00Z' },
    { event_id: 'e4', application_id: 'app-1', kind: 'decision', status: 'pending', occurred_at: '2026-11-04T10:00:00Z' },
    { event_id: 'e5', application_id: 'app-1', kind: 'decision', status: 'rejected', occurred_at: '2026-11-05T10:00:00Z' },
  ];
  const ui = setup(t, { applications: [app({ status: 'rejected', viewed_at: '2026-11-02T10:00:00Z' })], milestones }); await ui.settle();
  await expand(ui);
  const steps = timelineSteps(ui);
  assert.deepEqual(steps.map(item => item.split(' ').slice(0, 2).join(' ')), ['Application submitted', 'Organization viewed', 'Approved The', 'Moved back', 'Not selected']);
  assert.equal(ui.all(node => node.type === 'time', timeline(ui)).length, 5, 'repeated views are not separate milestones');
  assert.match(cardText(ui), /Not selected/);
});

test('an approval that was reversed is not presented as approved', async t => {
  const milestones = [
    { event_id: 'e3', application_id: 'app-1', kind: 'decision', status: 'approved', occurred_at: '2026-11-03T10:00:00Z' },
    { event_id: 'e4', application_id: 'app-1', kind: 'decision', status: 'pending', occurred_at: '2026-11-04T10:00:00Z' },
  ];
  const ui = setup(t, { applications: [app({ viewed_at: '2026-11-02T10:00:00Z' })], milestones }); await ui.settle();
  assert.match(cardText(ui), /Waiting for a new decision/);
  await expand(ui);
  assert.ok(timelineSteps(ui).at(-1).startsWith('Next: Decision not made yet'));
});

test('separate reads that disagree do not show an approval or invent a reversal', async t => {
  const milestones = [{ event_id: 'e3', application_id: 'app-1', kind: 'decision', status: 'approved', occurred_at: '2026-11-03T10:00:00Z' }];
  const ui = setup(t, { milestones }); await ui.settle();
  await expand(ui);
  assert.doesNotMatch(cardText(ui), /Accepted|Approved|Moved back to review|Waiting for a new decision/);
  assert.ok(timelineSteps(ui).at(-1).startsWith('Next: Decision not made yet'));
  ui.state.applications = [app({ status: 'approved' })];
  ui.focus(); await ui.settle();
  assert.match(cardText(ui), /Accepted/);
  assert.ok(timelineSteps(ui).at(-1).startsWith('Approved'));
});

test('a failed project lookup leaves progress visible, is not shown as removed, and can be retried', async t => {
  let fail = true;
  const ui = setup(t, {
    applications: [app({ status: 'approved' })],
    projectsResponse: () => fail ? json({ message: 'Unavailable' }, 500) : undefined,
  });
  await ui.settle();
  await expand(ui);
  const alert = ui.find(node => node.props?.role === 'alert');
  assert.match(ui.text(alert), /Couldn't load project details/);
  assert.match(cardText(ui), /Project details couldn't load/);
  assert.match(ui.text(timeline(ui)), /Couldn't load project details\. Try again to see the project link\./);
  assert.doesNotMatch(cardText(ui), /removed|no longer available/i);
  assert.match(cardText(ui), /Accepted/);
  fail = false;
  ui.click('Reload project details'); await ui.settle();
  assert.match(cardText(ui), /Community website/);
  assert.ok(links(ui, card(ui)).includes('/projects/project-1'));
  assert.ok(!ui.find(node => node.props?.role === 'alert'));
  assert.ok(!ui.text().includes('Reload project details'));
  assert.deepEqual(links(ui, card(ui)), ['/projects/project-1']);
});

test('a project that is genuinely no longer returned is shown as unavailable, not as a load failure', async t => {
  const ui = setup(t, {
    applications: [app({ project_id: 'project-gone' })],
  });
  await ui.settle();
  await expand(ui);
  assert.match(cardText(ui), /Project no longer available/);
  assert.match(ui.text(timeline(ui)), /This project is no longer available\./);
  assert.ok(!ui.find(node => node.props?.role === 'alert'));
  assert.ok(!ui.text().includes("Couldn't load project details"));
  assert.ok(!ui.text().includes('Reload project details'));
});

test('a failed project refresh keeps the last loaded project details and recovers on retry', async t => {
  let fail = false;
  const current = projects.map(project => ({ ...project }));
  const ui = setup(t, {
    projectsResponse: () => fail ? json({ message: 'Unavailable' }, 500) : json(current),
  });
  await ui.settle();
  await expand(ui);
  assert.match(cardText(ui), /Community website/);
  fail = true;
  current[0].title = 'Community website v2';
  ui.focus(); await ui.settle();
  assert.match(cardText(ui), /Community website/);
  assert.doesNotMatch(cardText(ui), /couldn't load|no longer available/i);
  assert.deepEqual(links(ui, card(ui)), ['/projects/project-1']);
  const alert = ui.find(node => node.props?.role === 'alert');
  assert.match(ui.text(alert), /Couldn't refresh project details/);
  fail = false;
  ui.click('Try again'); await ui.settle();
  assert.match(cardText(ui), /Community website v2/);
  assert.ok(!ui.find(node => node.props?.role === 'alert'));
});

test('returning to the page refreshes saved progress, and a failed refresh keeps the last saved state', async t => {
  let fail = false;
  const ui = setup(t, { applicationsResponse: () => fail ? json({ message: 'Unavailable', code: '42501' }, 403) : undefined }); await ui.settle();
  ui.state.applications = [app({ status: 'approved', viewed_at: '2026-11-02T10:00:00Z' })];
  ui.focus(); await ui.settle();
  assert.match(cardText(ui), /Accepted/);
  ui.state.applications = [app({ status: 'rejected' })];
  fail = true;
  ui.focus(); await ui.settle();
  assert.match(cardText(ui), /Accepted/);
  assert.ok(ui.text().includes("Couldn't refresh your applications"));
  fail = false;
  ui.click('Try again'); await ui.settle();
  assert.match(cardText(ui), /Not selected/);
  assert.ok(!ui.text().includes("Couldn't refresh your applications"));
});

test('timelines link to the correct project and only to an existing conversation', async t => {
  const ui = setup(t, {
    applications: [app(), app({ id: 'app-2', project_id: 'project-2', status: 'approved' })],
    conversations: [{ conversation_id: 'conv-2', application_id: 'app-2', application_status: 'approved', project_id: 'project-2', project_title: 'Donor database', unread_count: 0 }],
  }); await ui.settle();
  assert.equal(ui.all(node => node.type === 'Link' && node.props.href?.startsWith('/messages')).length, 0, 'collapsed cards keep no messaging links');
  await expand(ui, 'app-1'); await expand(ui, 'app-2');
  assert.deepEqual(links(ui, card(ui, 'app-1')), ['/projects/project-1']);
  assert.ok(ui.text(timeline(ui, 'app-1')).includes('No conversation yet.'));
  assert.deepEqual(links(ui, timeline(ui, 'app-2')), ['/messages?application=app-2']);
  assert.ok(ui.text(timeline(ui, 'app-2')).includes('The project is closed'));
  assert.equal(toggle(ui, 'app-1').props['aria-expanded'], true);
});

test('loading, failure with retry, and empty states', async t => {
  const wait = deferred();
  let attempt = 0;
  const ui = setup(t, {
    applications: [],
    applicationsResponse: () => { attempt += 1; return attempt === 1 ? wait.promise : undefined; },
  });
  await ui.settle();
  assert.ok(ui.find(node => node.props?.role === 'status' && node.props['aria-label'] === 'Loading your applications'));
  wait.resolve(json({ message: 'permission denied', code: '42501' }, 403)); await ui.settle();
  assert.ok(ui.text().includes("Couldn't load your applications"));
  ui.click('Try again'); await ui.settle();
  assert.ok(ui.text().includes("You haven't applied to any projects yet"));
  assert.equal(ui.requests.filter(request => request.url.pathname.endsWith('/rpc/list_my_application_milestones')).length, 0);
});

test('a broken history service shows a retry notice and falls back to saved progress', async t => {
  const ui = setup(t, { applications: [app({ status: 'approved' })], milestonesResponse: () => json({ message: 'boom', code: '42501' }, 403) }); await ui.settle();
  assert.ok(ui.text().includes("Couldn't load your full application history"));
  assert.match(cardText(ui), /Accepted/);
});

test('a failed history refresh keeps last loaded milestones for the same account', async t => {
  let fail = false;
  const milestones = [
    { event_id: 'e1', application_id: 'app-1', kind: 'submitted', status: 'pending', occurred_at: '2026-11-01T10:00:00Z' },
    { event_id: 'e2', application_id: 'app-1', kind: 'decision', status: 'approved', occurred_at: '2026-11-03T10:00:00Z' },
    { event_id: 'e3', application_id: 'app-1', kind: 'decision', status: 'rejected', occurred_at: '2026-11-04T10:00:00Z' },
  ];
  const ui = setup(t, {
    applications: [app({ status: 'rejected' })], milestones,
    milestonesResponse: () => fail ? json({ message: 'boom', code: '42501' }, 403) : undefined,
  });
  await ui.settle(); await expand(ui);
  const before = timelineSteps(ui);
  fail = true;
  ui.focus(); await ui.settle();
  assert.deepEqual(timelineSteps(ui), before);
  assert.match(cardText(ui), /Not selected/);
  assert.match(ui.text(ui.find(node => node.props?.role === 'alert')), /Couldn't refresh your application history/);
  ui.state.applications = [app({ status: 'pending' })];
  ui.focus(); await ui.settle();
  assert.match(cardText(ui), /Waiting for the organization to review/);
  assert.doesNotMatch(cardText(ui), /Not selected/);
  fail = false;
  ui.state.applications = [app({ status: 'rejected' })];
  ui.click('Try again'); await ui.settle();
  assert.deepEqual(timelineSteps(ui), before);
  assert.ok(!ui.find(node => node.props?.role === 'alert'));
});

test('history from one account is not reused after switching accounts', async t => {
  let fail = false;
  const ui = setup(t, {
    applications: [app({ status: 'approved' })],
    milestones: [{ event_id: 'e1', application_id: 'app-1', kind: 'decision', status: 'approved', occurred_at: '2026-11-03T10:00:00Z' }],
    milestonesResponse: () => fail ? json({ message: 'boom', code: '42501' }, 403) : undefined,
  });
  await ui.settle(); await expand(ui);
  assert.ok(ui.all(node => node.type === 'time', timeline(ui)).some(node => node.props.dateTime === '2026-11-03T10:00:00Z'));
  fail = true;
  ui.setAuth({ ...auth, user: { id: 'volunteer-2' } }); await ui.settle();
  await expand(ui);
  assert.ok(!ui.all(node => node.type === 'time', timeline(ui)).some(node => node.props.dateTime === '2026-11-03T10:00:00Z'));
  assert.ok(ui.text().includes("Couldn't load your full application history"));
});

test('a decided application is never described as still under review', async t => {
  for (const status of ['approved', 'rejected']) {
    const ui = setup(t, { applications: [app({ status, viewed_at: '2026-11-02T10:00:00Z' })] });
    await ui.settle(); await expand(ui);
    assert.match(ui.text(timeline(ui)), /Organization viewed your application/);
    assert.doesNotMatch(ui.text(timeline(ui)), /under review/i);
  }
});

test('switching accounts never shows the previous volunteer\'s applications', async t => {
  const wait = deferred();
  const ui = setup(t, { applicationsResponse: request => request.url.searchParams.get('volunteer_id') === 'eq.volunteer-2' ? wait.promise : undefined }); await ui.settle();
  assert.ok(card(ui));
  ui.setAuth({ ...auth, user: { id: 'volunteer-2' } }); await ui.settle();
  assert.equal(card(ui), undefined);
  wait.resolve(json([])); await ui.settle();
  assert.ok(ui.text().includes("You haven't applied to any projects yet"));
});

test('cards show a short status and hide history and contact details until requested', async t => {
  const ui = setup(t, {
    applications: [app({ viewed_at: '2026-11-03T14:30:00Z' })],
    contactEmail: 'food-bank@example.test',
  });
  await ui.settle();
  assert.match(cardText(ui), /Community website.*The organization is reviewing your application.*Application details/);
  assert.equal(toggle(ui).props['aria-expanded'], false);
  assert.equal(ui.text(toggle(ui)).replace(/\s+/g, ' ').trim(), 'Application details : Community website');
  assert.equal(timeline(ui).props.hidden, true);
  assert.equal(ui.all(node => node.type === 'time', card(ui)).length, 0);
  assert.equal(ui.find(node => node.props?.href === 'mailto:food-bank@example.test'), undefined);

  await expand(ui);
  assert.equal(timeline(ui).props['aria-label'], 'Application history');
  assert.equal(timeline(ui).props.hidden, false);
  assert.ok(timelineSteps(ui)[1].startsWith('Organization viewed your application'));
  assert.equal(ui.text(ui.find(node => node.props?.href === 'mailto:food-bank@example.test')), 'Email the organization');
});
