import assert from 'node:assert/strict';
import test from 'node:test';
import { json, mount } from './helpers/components.mjs';

const auth = { loading: false, user: { id: 'organizer' }, role: 'nonprofit' };
const env = { NEXT_PUBLIC_ORGANIZATION_APPROVAL_ENABLED: 'true' };
const props = { children: 'Dashboard' };
const stubs = { 'next/image': { __esModule: true, default: 'Image' } };

test('default dashboard and navigation work without installing the approval functions', async t => {
  const dashboard = mount(t, 'app/nonprofit/layout.tsx', { auth, props });
  const nav = mount(t, 'components/layout/Navbar.tsx', { auth, stubs });
  await dashboard.settle();
  await nav.settle();
  assert.match(dashboard.text(), /Dashboard/);
  assert.match(nav.text(), /Applicants/);
  assert.doesNotMatch(nav.text(), /Registration|Organization Review/);
  assert.equal(dashboard.requests.length + nav.requests.length, 0);
});

for (const path of ['nonprofit/registration', 'staff/organization-review']) {
  test(path + ' requires the approval frontend to be enabled', t => {
    const options = { props, stubs: { 'next/navigation': { notFound() { throw new Error('404'); } } } };
    const file = 'app/' + path + '/layout.tsx';
    assert.throws(mount(t, file, options).render, /404/);
    const enabled = mount(t, file, { ...options, env });
    enabled.render();
    assert.equal(enabled.text(), 'Dashboard');
  });
}

test('enabled approval redirects unapproved organizers and shows reviewer navigation to staff', async t => {
  const redirects = [];
  const dashboard = mount(t, 'app/nonprofit/layout.tsx', {
    auth, env, props, router: { replace: path => redirects.push(path) },
    fetch: () => json({ can_manage: false }),
  });
  const nav = mount(t, 'components/layout/Navbar.tsx', {
    auth, env, stubs, fetch: () => json({ reviewer: true }),
  });
  await dashboard.settle();
  await nav.settle();
  assert.doesNotMatch(dashboard.text(), /Dashboard/);
  assert.deepEqual(redirects, ['/nonprofit/registration']);
  assert.match(nav.text(), /Registration/);
  assert.match(nav.text(), /Organization Review/);
});
