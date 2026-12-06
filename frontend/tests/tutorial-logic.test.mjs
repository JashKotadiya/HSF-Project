import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadModule } from './helpers/ts-module.mjs';

const { TOUR_VERSION, stepsForRole, ROLE_LABELS } = loadModule('lib/tutorial/steps.ts');
const progress = loadModule('lib/tutorial/progress.ts');
const tour = loadModule('lib/tutorial/tour.ts');

const volunteerSteps = stepsForRole('volunteer');
const organizationSteps = stepsForRole('nonprofit');
const ALLOWED_FIELDS = ['id', 'title', 'body', 'path', 'target', 'where'];
// Values made inside the module's own sandbox compare by content, not identity.
const plain = value => JSON.parse(JSON.stringify(value));

// ---- The tour content ---------------------------------------------------------------------

test('each role gets its own tour, starting with a welcome and ending with where to find Help', () => {
  for (const steps of [volunteerSteps, organizationSteps]) {
    assert.ok(steps.length >= 5);
    assert.match(steps[0].id, /welcome$/);
    assert.equal(steps.at(-1).id, 'help');
    assert.equal(steps[0].target, undefined, 'the welcome points at nothing');
  }
  assert.notDeepEqual(volunteerSteps.map(step => step.id), organizationSteps.map(step => step.id));
  assert.deepEqual(plain(ROLE_LABELS), { volunteer: 'For volunteers', nonprofit: 'For organizations' });
});

test('every step has a unique id, a short title, and short plain text', () => {
  const ids = [...volunteerSteps, ...organizationSteps].map(step => step.id);
  // The shared Help step appears in both tours, so it is the only repeated id.
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), ['help']);
  assert.equal(new Set(volunteerSteps.map(step => step.id)).size, volunteerSteps.length);
  assert.equal(new Set(organizationSteps.map(step => step.id)).size, organizationSteps.length);
  for (const step of [...volunteerSteps, ...organizationSteps]) {
    assert.ok(step.title.trim() && step.title.length <= 60, `${step.id} title`);
    assert.ok(step.body.trim() && step.body.length <= 320, `${step.id} body is short`);
  }
});

test('the text uses no em dashes and no emojis', () => {
  for (const step of [...volunteerSteps, ...organizationSteps]) {
    const text = `${step.title} ${step.body}`;
    assert.ok(!/[—–]/.test(text), `${step.id} has a dash`);
    assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${step.id} has an emoji`);
  }
});

test('steps can only point at things and go to pages: they carry no actions', () => {
  for (const step of [...volunteerSteps, ...organizationSteps]) {
    for (const field of Object.keys(step)) assert.ok(ALLOWED_FIELDS.includes(field), `${step.id} has unexpected field ${field}`);
    if (step.path) assert.match(step.path, /^\/[a-z/-]*$/);
    if (step.where) assert.match(step.where.href, /^\/[a-z/-]*$/);
    if (step.target) assert.equal(typeof step.target, 'string');
  }
});

test('each tour only visits pages that role can use', () => {
  for (const step of volunteerSteps) assert.ok(!(step.path ?? '').startsWith('/nonprofit'), step.id);
  for (const step of organizationSteps) assert.ok(!(step.path ?? '').startsWith('/volunteer') && step.path !== '/projects', step.id);
});

test('the tour explains contact sharing as optional and says login email stays private, for both roles', () => {
  for (const steps of [volunteerSteps, organizationSteps]) {
    const contact = steps.find(step => step.id.endsWith('contact'));
    assert.ok(contact, 'there is a contact sharing step');
    assert.match(contact.title, /optional/i);
    assert.match(contact.body, /off by default/i);
    assert.match(contact.body, /login email stays private/i);
  }
});

test('the tour states that it never applies, messages, approves or submits for anyone', () => {
  assert.match(volunteerSteps[0].body, /never applies, messages or changes anything/);
  assert.match(volunteerSteps.find(step => step.id === 'volunteer-apply').body, /Nothing is sent until you submit the form yourself/);
  assert.match(organizationSteps.find(step => step.id === 'organization-decision').body, /never makes a decision for you/);
});

test('the approve or reject step points at the applicant list, which exists before anyone is selected', () => {
  const step = organizationSteps.find(step => step.id === 'organization-decision');
  assert.equal(step.target, 'main aside ul li button');
  assert.match(step.body, /Select an applicant/);
  assert.match(step.body, /before an approval is saved/);
});

test('the tour version is a positive whole number', () => {
  assert.ok(Number.isInteger(TOUR_VERSION) && TOUR_VERSION >= 1);
});

// ---- Remembering what someone did with the tour --------------------------------------------

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => { values.delete(key); },
  };
}

test('progress is saved per account and per tour version', () => {
  assert.equal(progress.progressKey('user-1'), `hsf-tour:v${TOUR_VERSION}:user-1`);
  assert.notEqual(progress.progressKey('user-1'), progress.progressKey('user-2'));
  assert.notEqual(progress.progressKey('user-1', 1), progress.progressKey('user-1', 2));
});

test('a saved status is read back for that account only', () => {
  const storage = memoryStorage();
  assert.equal(progress.readStatus(storage, 'user-1'), null);
  assert.equal(progress.writeStatus(storage, 'user-1', 'completed'), true);
  assert.equal(progress.readStatus(storage, 'user-1'), 'completed');
  assert.equal(progress.readStatus(storage, 'user-2'), null, 'another account has not seen it');
  progress.writeStatus(storage, 'user-2', 'dismissed');
  assert.equal(progress.readStatus(storage, 'user-2'), 'dismissed');
  assert.equal(progress.readStatus(storage, 'user-1'), 'completed', 'and does not affect the first');
});

test('a new tour version is offered again even if an older one was finished or skipped', () => {
  const storage = memoryStorage();
  progress.writeStatus(storage, 'user-1', 'completed', 1);
  assert.equal(progress.readStatus(storage, 'user-1', 1), 'completed');
  assert.equal(progress.readStatus(storage, 'user-1', 2), null);
});

test('anything saved that is not a known status counts as not seen', () => {
  for (const junk of ['', 'true', 'COMPLETED', '1', '{"status":"completed"}', 'null', 'undefined']) {
    const storage = memoryStorage({ [progress.progressKey('user-1')]: junk });
    assert.equal(progress.readStatus(storage, 'user-1'), null, JSON.stringify(junk));
  }
});

test('storage that is missing or blocked never throws and simply remembers nothing', () => {
  assert.equal(progress.readStatus(null, 'user-1'), null);
  assert.equal(progress.writeStatus(null, 'user-1', 'completed'), false);

  const blocked = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); },
  };
  assert.equal(progress.readStatus(blocked, 'user-1'), null);
  assert.equal(progress.writeStatus(blocked, 'user-1', 'dismissed'), false);
});

test('the browser storage lookup returns null when there is no browser or access is blocked', () => {
  assert.equal(loadModule('lib/tutorial/progress.ts').browserStorage(), null, 'no window at all');

  const present = memoryStorage();
  assert.equal(loadModule('lib/tutorial/progress.ts', { window: { localStorage: present } }).browserStorage(), present);

  const throwing = { get localStorage() { throw new Error('blocked by the browser'); } };
  assert.equal(loadModule('lib/tutorial/progress.ts', { window: throwing }).browserStorage(), null);
  assert.equal(loadModule('lib/tutorial/progress.ts', { window: {} }).browserStorage(), null, 'storage property missing');
});

// ---- Moving between steps and finding controls -------------------------------------------------

test('neighborIndex moves one step and stops at both ends', () => {
  assert.equal(tour.neighborIndex(5, 0, 1), 1);
  assert.equal(tour.neighborIndex(5, 3, -1), 2);
  assert.equal(tour.neighborIndex(5, 4, 1), null, 'nothing after the last step');
  assert.equal(tour.neighborIndex(5, 0, -1), null, 'nothing before the first step');
  assert.equal(tour.neighborIndex(0, 0, 1), null);
});

const visible = { getClientRects: () => [{}] };
const hidden = { getClientRects: () => [] };

test('findTarget returns the first visible match, and null for anything missing or hidden', () => {
  const root = { querySelector: selector => ({ '#here': visible, '#gone': hidden })[selector] ?? null };
  assert.equal(tour.findTarget(root, '#here'), visible);
  assert.equal(tour.findTarget(root, '#missing'), null);
  assert.equal(tour.findTarget(root, '#gone'), null, 'a control that is not shown is not a target');
  assert.equal(tour.findTarget(root, undefined), null);
  assert.equal(tour.findTarget(root, ''), null);
});

test('findTarget treats a selector the page rejects as not found', () => {
  const root = { querySelector() { throw new SyntaxError('not a valid selector'); } };
  assert.equal(tour.findTarget(root, '<<<'), null);
});

test('findTarget accepts elements that cannot report their size', () => {
  const plain = {};
  assert.equal(tour.findTarget({ querySelector: () => plain }, '#x'), plain);
});

// ---- Where the step card goes ---------------------------------------------------------------------

const BIG = { width: 1200, height: 800 };
const CARD = { width: 360, height: 240 };
const inside = (position, viewport = BIG) => {
  assert.ok(position.top >= 0 && position.left >= 0, 'not off the top or left');
  assert.ok(position.left + CARD.width <= viewport.width, 'not off the right');
  assert.ok(position.top + CARD.height <= viewport.height, 'not off the bottom');
};

test('on a small screen the card is docked at the bottom, whatever the target', () => {
  assert.deepEqual(plain(tour.placeCard({ top: 100, left: 100, width: 50, height: 20 }, { width: 400, height: 800 })), { mode: 'docked', edge: 'bottom' });
  assert.deepEqual(plain(tour.placeCard(null, { width: tour.SMALL_SCREEN_WIDTH - 1, height: 800 })), { mode: 'docked', edge: 'bottom' });
  assert.notEqual(tour.placeCard(null, { width: tour.SMALL_SCREEN_WIDTH, height: 800 }).mode, 'docked');
});

test('on a small screen the card moves to the top when the control it points at is at the bottom', () => {
  const phone = { width: 400, height: 800 };
  const helpButton = { top: 740, left: 24, width: 93, height: 44 };
  assert.deepEqual(plain(tour.placeCard(helpButton, phone)), { mode: 'docked', edge: 'top' });
  assert.equal(tour.placeCard({ top: 300, left: 20, width: 100, height: 40 }, phone).edge, 'bottom', 'a control in the middle stays visible above the bottom card');
  assert.equal(tour.placeCard({ top: 20, left: 20, width: 100, height: 40 }, phone).edge, 'bottom', 'a control at the top stays visible above the bottom card');
  // On a very short screen both ends would cover it: keep the usual bottom dock.
  assert.equal(tour.placeCard({ top: 150, left: 20, width: 100, height: 40 }, { width: 400, height: 400 }).edge, 'bottom');
});

test('a step with no target is centered', () => {
  assert.deepEqual(plain(tour.placeCard(null, BIG)), { mode: 'center' });
});

test('the card goes below the target when there is room', () => {
  const position = tour.placeCard({ top: 100, left: 200, width: 120, height: 40 }, BIG, CARD);
  assert.equal(position.mode, 'anchored');
  assert.equal(position.placement, 'below');
  assert.equal(position.top, 152);
  assert.equal(position.left, 200);
});

test('the card goes above the target when there is no room below', () => {
  const position = tour.placeCard({ top: 700, left: 200, width: 120, height: 40 }, BIG, CARD);
  assert.equal(position.placement, 'above');
  assert.equal(position.top, 700 - 12 - 240);
  inside(position);
});

test('the card stays inside the window at every edge', () => {
  for (const target of [
    { top: 0, left: 0, width: 10, height: 10 },
    { top: 0, left: 1190, width: 10, height: 10 },
    { top: 790, left: 0, width: 10, height: 10 },
    { top: 790, left: 1190, width: 10, height: 10 },
    { top: 400, left: 1150, width: 50, height: 50 },
  ]) {
    inside(tour.placeCard(target, BIG, CARD));
  }
});

test('on a window shorter than the card it never goes off the top', () => {
  const position = tour.placeCard({ top: 50, left: 50, width: 40, height: 20 }, { width: 1000, height: 200 }, CARD);
  assert.ok(position.top >= 0);
});
