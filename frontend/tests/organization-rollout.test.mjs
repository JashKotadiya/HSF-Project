import assert from 'node:assert/strict';
import test from 'node:test';
import { json, mount } from './helpers/components.mjs';

const auth = { loading: false, user: { id: 'organizer' }, role: 'nonprofit' };
const disabled = { NEXT_PUBLIC_ORGANIZATION_APPROVAL_ENABLED: 'false' };
const props = { children: 'Dashboard' };
const stubs = { 'next/image': { __esModule: true, default: 'Image' } };

test('explicitly disabled dashboard and navigation skip approval lookups', async t => {
  const dashboard = mount(t, 'app/nonprofit/layout.tsx', { auth, props, env: disabled });
  const nav = mount(t, 'components/layout/Navbar.tsx', { auth, stubs, env: disabled });
  await dashboard.settle();
  await nav.settle();
  assert.match(dashboard.text(), /Dashboard/);
  assert.match(nav.text(), /Applicants/);
  assert.doesNotMatch(nav.text(), /Registration|Admin site/);
  assert.equal(dashboard.requests.length + nav.requests.length, 0);
});

for (const path of ['nonprofit/registration', 'admin/organizations']) {
  test(path + ' requires the approval frontend to be enabled', t => {
    const options = { props, stubs: { 'next/navigation': { notFound() { throw new Error('404'); } } } };
    const file = 'app/' + path + '/layout.tsx';
    assert.throws(mount(t, file, { ...options, env: disabled }).render, /404/);
    const enabled = mount(t, file, options);
    enabled.render();
    assert.equal(enabled.text(), 'Dashboard');
  });
}

test('enabled approval redirects unapproved organizers and shows reviewer navigation to staff', async t => {
  const redirects = [];
  const dashboard = mount(t, 'app/nonprofit/layout.tsx', {
    auth, props, router: { replace: path => redirects.push(path) },
    fetch: () => json({ can_manage: false }),
  });
  const nav = mount(t, 'components/layout/Navbar.tsx', {
    auth, stubs, fetch: () => json({ reviewer: true, registration: true }),
  });
  await dashboard.settle();
  await nav.settle();
  assert.doesNotMatch(dashboard.text(), /Dashboard/);
  assert.deepEqual(redirects, ['/nonprofit/registration']);
  assert.match(nav.text(), /Registration/);
  assert.match(nav.text(), /Admin site/);
});

test('existing organizations skip registration and failed access checks stay blocked', async t => {
  const nav = mount(t, 'components/layout/Navbar.tsx', {
    auth, stubs, fetch: () => json({ reviewer: false, registration: false }),
  });
  await nav.settle();
  assert.doesNotMatch(nav.text(), /Registration|Admin site/);
  for (const code of ['PGRST202', '42501']) {
    const ui = mount(t, 'app/nonprofit/layout.tsx', { auth, props, fetch: () => json({ code }, 404) });
    await ui.settle();
    assert.equal(ui.text().includes('Dashboard'), code === 'PGRST202');
  }
});

test('staff see the approval criteria in both queue and decision views', async t => {
  for (const file of ['page.tsx', '[userId]/page.tsx']) {
    const ui = mount(t, 'app/admin/organizations/' + file, {
      auth, params: { userId: 'applicant' },
      fetch: ({ url }) => {
        if (url.pathname.endsWith('/my_organization_review_permissions')) return json({ reviewer: true, admin: false });
        if (url.pathname.endsWith('/list_organization_requests')) return json([]);
        return json({ user_id: 'applicant', status: 'pending', needs_review: true, decisions: [] });
      },
    });
    await ui.settle();
    assert.match(ui.text(), /Organization identity.*Organizer authority.*Volunteer work/);
    assert.doesNotMatch(ui.text(), /Reviewer access/);
    if (file.includes('userId')) assert.ok(ui.button('Save decision'));
  }
});

test('an old staff session alone cannot make the admin button appear before the review SQL is installed', async t => {
  for (const granted of [false, true]) {
    const ui = mount(t, 'components/layout/Navbar.tsx', {
      auth: { ...auth, user: { ...auth.user, app_metadata: { hsf_impact_admin: true } } },
      stubs,
      fetch: ({ url }) => {
        if (url.pathname.endsWith('/my_organization_review_permissions')) return json({ code: 'PGRST202' }, 404);
        if (url.pathname.endsWith('/get_project_outcome_metrics')) return granted
          ? json({ completed_projects: 0, responses_received: 0, useful_outcomes: 0 })
          : json({ code: '42501' }, 403);
        throw new Error('Unexpected request');
      },
    });
    await ui.settle();
    assert.equal(ui.text().includes('Admin site'), granted);
    assert.equal(ui.requests.length, 2);
  }
});
