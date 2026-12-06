import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mount, json } from './helpers/components.mjs';
import { loadModule } from './helpers/ts-module.mjs';

const { stepsForRole } = loadModule('lib/tutorial/steps.ts');
const { progressKey } = loadModule('lib/tutorial/progress.ts');

const volunteer = { user: { id: 'volunteer-1' }, role: 'volunteer', loading: false };
const organization = { user: { id: 'org-1' }, role: 'nonprofit', loading: false };
const signedOut = { user: null, role: null, loading: false };
const WAIT = 2600; // longer than the time a step waits for its control
// Values made inside a module's own sandbox compare by content, not identity.
const plain = value => JSON.parse(JSON.stringify(value));

// ---- A fake page, clock, router and storage --------------------------------------------------

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: key => (values.has(key) ? values.get(key) : null),
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => { values.delete(key); },
  };
}

function createClock() {
  let now = 0, nextId = 1;
  const timers = new Map();
  return {
    setInterval(fn, every) { const id = nextId++; timers.set(id, { fn, every, next: now + every }); return id; },
    clearInterval(id) { timers.delete(id); },
    tick(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.values()].filter(timer => timer.next <= end).sort((a, b) => a.next - b.next)[0];
        if (!due) break;
        now = due.next;
        due.next += due.every;
        due.fn();
      }
      now = end;
    },
  };
}

// The page the tour points at: controls that exist by selector, and what was done to them.
function createPage() {
  const elements = new Map();
  const throwing = new Set();
  const document = {
    activeElement: null,
    querySelector(selector) {
      if (throwing.has(selector)) throw new SyntaxError(`bad selector: ${selector}`);
      return elements.get(selector) ?? null;
    },
    contains: element => !element.removedFromPage,
  };
  const add = (selector, rect = { top: 100, left: 100, width: 120, height: 40 }) => {
    const element = {
      selector, rect, clicks: 0, scrolled: [], hidden: false,
      getClientRects() { return this.hidden ? [] : [{}]; },
      getBoundingClientRect() { return this.rect; },
      scrollIntoView(scrollOptions) { this.scrolled.push(scrollOptions); },
      click() { this.clicks += 1; },
      focus() { document.activeElement = this; },
    };
    elements.set(selector, element);
    return element;
  };
  return { document, elements, throwing, add, remove: selector => elements.delete(selector) };
}

// Every control a role's tour points at, so a full walk-through has nothing missing.
function addAllTargets(page, role) {
  for (const step of stepsForRole(role)) if (step.target) page.add(step.target);
}

function setup(t, { auth = volunteer, storage = memoryStorage(), page = createPage(), path = '/projects', width = 1200, reducedMotion = false, allTargets = true } = {}) {
  const clock = createClock();
  const pushed = [];
  let currentPath = path;
  const router = { push(to) { pushed.push(to); currentPath = to; }, replace() {} };
  if (allTargets && auth.role) addAllTargets(page, auth.role);
  const ui = mount(t, 'components/tutorial/TutorialHost.tsx', {
    auth, router, document: page.document,
    pathname: () => currentPath,
    fetch: () => json({}),
    windowExtras: {
      innerWidth: width, innerHeight: 800,
      matchMedia: () => ({ matches: reducedMotion }),
      localStorage: storage,
      setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    },
  });
  return { ui, page, storage, clock, pushed, setPath: next => { currentPath = next; } };
}

async function ready(t, options) {
  const env = setup(t, options);
  await env.ui.settle();
  return env;
}

const launcher = ui => ui.find(node => node.props?.['data-tour-launcher'] !== undefined);
const cardNode = ui => ui.find(node => node.props?.['data-tour-card'] !== undefined);
const offerNode = ui => ui.find(node => node.type === 'section' && node.props['aria-label'] === 'Guided tour offer');
const highlightNode = ui => ui.find(node => node.props?.['data-tour-highlight'] !== undefined);
const menuNode = ui => ui.find(node => node.props?.id === 'tour-help-menu');
const links = ui => ui.all(node => node.type === 'Link').map(node => node.props.href);
const title = ui => ui.text(ui.find(node => node.props?.id === 'tour-title')).trim();
const click = async (ui, label) => { await ui.click(label); await ui.settle(); };
const savedKey = auth => progressKey(auth.user.id);

async function startFromOffer(env) {
  await click(env.ui, 'Start tour');
}

// Goes through the whole tour with the Next button, returning the titles it showed.
async function walk(env) {
  const titles = [title(env.ui)];
  while (env.ui.button('Next')) {
    await click(env.ui, 'Next');
    if (cardNode(env.ui)) titles.push(title(env.ui));
  }
  return titles;
}

// ---- When the tour is offered ------------------------------------------------------------------------------

test('nothing is shown while the account is loading or when nobody is signed in', async t => {
  for (const auth of [{ user: null, role: null, loading: true }, signedOut]) {
    const { ui } = await ready(t, { auth });
    assert.equal(ui.text().trim(), '');
    assert.equal(launcher(ui), undefined);
    assert.equal(offerNode(ui), undefined);
  }
});

test('a first-time volunteer or organization is offered the tour, with Start and Skip, and a Help button', async t => {
  for (const auth of [volunteer, organization]) {
    const { ui } = await ready(t, { auth });
    assert.ok(offerNode(ui), 'the offer is shown');
    assert.ok(ui.button('Start tour'));
    assert.ok(ui.button('Skip'));
    assert.ok(links(ui).includes('/help/tutorial'), 'with a text version for those who prefer it');
    assert.ok(launcher(ui), 'and Help is always on screen');
    assert.equal(cardNode(ui), undefined, 'the tour itself has not started');
  }
});

test('the offer does not appear again once the tour was finished or skipped', async t => {
  for (const saved of ['completed', 'dismissed']) {
    const { ui } = await ready(t, { storage: memoryStorage({ [savedKey(volunteer)]: saved }) });
    assert.equal(offerNode(ui), undefined, saved);
    assert.ok(launcher(ui), 'Help stays available');
  }
});

test('progress belongs to one account and one tour version', async t => {
  const otherAccount = await ready(t, { storage: memoryStorage({ [progressKey('someone-else')]: 'completed' }) });
  assert.ok(offerNode(otherAccount.ui), 'another account finishing does not count');

  const oldVersion = await ready(t, { storage: memoryStorage({ [progressKey('volunteer-1', 0)]: 'completed' }) });
  assert.ok(offerNode(oldVersion.ui), 'an older tour version does not count');
});

test('skipping the offer remembers it for this account, so a refresh does not offer it again', async t => {
  const first = await ready(t);
  await click(first.ui, 'Skip');
  assert.equal(first.storage.values.get(savedKey(volunteer)), 'dismissed');
  assert.equal(offerNode(first.ui), undefined);

  const afterRefresh = await ready(t, { storage: first.storage });
  assert.equal(offerNode(afterRefresh.ui), undefined);
});

// ---- Running the tour ---------------------------------------------------------------------------------------------

test('starting shows the first step with Back, Next and Skip, and moves focus to the card', async t => {
  const env = await ready(t);
  await startFromOffer(env);

  const card = cardNode(env.ui);
  assert.ok(card);
  assert.equal(card.props.role, 'dialog');
  assert.equal(card.props['aria-modal'], 'false', 'the page stays usable');
  assert.ok(card.props['aria-labelledby'] && card.props['aria-describedby']);
  assert.equal(card.props['data-layout'], 'center', 'the welcome points at nothing');
  assert.equal(title(env.ui), 'Welcome to Human Service Forum');
  assert.match(env.ui.text(card), /Step\s+1\s+of\s+8/);
  assert.equal(env.ui.button('Back').props.disabled, true);
  assert.ok(env.ui.button('Next') && env.ui.button('Skip tour'));
  assert.equal(offerNode(env.ui), undefined, 'the offer is replaced by the tour');
  assert.equal(env.page.document.activeElement?.props?.['data-tour-card'] !== undefined, true, 'focus is on the card');
});

test('Next and Back move between steps, going to the right page and pointing at the real control', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');

  assert.equal(title(env.ui), 'Build your profile');
  assert.deepEqual(env.pushed, ['/volunteer/profile'], 'the tour goes to the page the step belongs to');
  assert.ok(highlightNode(env.ui), 'and highlights the control');
  assert.equal(cardNode(env.ui).props['data-layout'], 'anchored');
  assert.equal(env.ui.button('Back').props.disabled, false);

  await click(env.ui, 'Back');
  assert.equal(title(env.ui), 'Welcome to Human Service Forum');
  assert.equal(highlightNode(env.ui), undefined, 'nothing is highlighted on the welcome');
});

test('a step does not navigate when the person is already on its page', async t => {
  const env = await ready(t, { path: '/volunteer/profile' });
  await startFromOffer(env);
  await click(env.ui, 'Next');
  assert.equal(title(env.ui), 'Build your profile');
  assert.deepEqual(env.pushed, []);
});

test('moving to a page happens once per step, however often the page re-renders', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');
  await env.ui.settle();
  await env.ui.settle();
  assert.deepEqual(env.pushed, ['/volunteer/profile']);
});

for (const [label, auth, role] of [['volunteer', volunteer, 'volunteer'], ['organization', organization, 'nonprofit']]) {
  test(`the ${label} can go through the whole tour, ending with Finish, and it is remembered`, async t => {
    const env = await ready(t, { auth });
    await startFromOffer(env);
    const titles = await walk(env);

    assert.deepEqual(plain(titles), plain(stepsForRole(role).map(step => step.title)), 'every step, in order');
    assert.ok(env.ui.button('Finish'), 'the last step offers Finish');
    assert.equal(env.ui.button('Next'), undefined);

    await click(env.ui, 'Finish');
    assert.equal(cardNode(env.ui), undefined, 'the tour closes');
    assert.equal(env.storage.values.get(savedKey(auth)), 'completed');
    assert.ok(launcher(env.ui), 'Help is still there');

    const afterRefresh = await ready(t, { auth, storage: env.storage });
    assert.equal(offerNode(afterRefresh.ui), undefined, 'a refresh does not offer it again');
  });
}

test('the tour only points: it never clicks a control, never uses the network, and only visits step pages', async t => {
  for (const [auth, role] of [[volunteer, 'volunteer'], [organization, 'nonprofit']]) {
    const env = await ready(t, { auth });
    await startFromOffer(env);
    await walk(env);
    await click(env.ui, 'Finish');

    for (const element of env.page.elements.values()) assert.equal(element.clicks, 0, `${element.selector} was clicked`);
    assert.equal(env.ui.requests.length, 0, 'nothing is sent anywhere');
    const stepPaths = new Set(stepsForRole(role).map(step => step.path).filter(Boolean));
    for (const visited of env.pushed) assert.ok(stepPaths.has(visited), `${visited} is not a step page`);
  }
});

test('Skip tour at any step ends it and remembers that it was skipped', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');
  await click(env.ui, 'Skip tour');
  assert.equal(cardNode(env.ui), undefined);
  assert.equal(env.storage.values.get(savedKey(volunteer)), 'dismissed');
});

test('Escape skips the tour', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  env.ui.fire('keydown', { key: 'Enter' });
  await env.ui.settle();
  assert.ok(cardNode(env.ui), 'other keys do nothing');
  env.ui.fire('keydown', { key: 'Escape' });
  await env.ui.settle();
  assert.equal(cardNode(env.ui), undefined);
  assert.equal(env.storage.values.get(savedKey(volunteer)), 'dismissed');
});

test('the always-visible button says "Tour & help", so it is not mistaken for the Help link in the top bar', async t => {
  const env = await ready(t);
  assert.match(env.ui.text(), /Tour & help/);
  assert.doesNotMatch(env.ui.text().replace(/Tour & help/g, ''), /\bHelp\b/);
});

// ---- The Help button: replay and text version ---------------------------------------------------------------------------

test('Help opens a menu to replay the tour or read it as text, and can replay a finished tour', async t => {
  const env = await ready(t, { storage: memoryStorage({ [savedKey(volunteer)]: 'completed' }) });
  assert.equal(launcher(env.ui).props['aria-expanded'], false);
  assert.equal(menuNode(env.ui), undefined);

  await launcher(env.ui).props.onClick();
  await env.ui.settle();
  assert.equal(launcher(env.ui).props['aria-expanded'], true);
  assert.ok(menuNode(env.ui));
  assert.ok(links(env.ui).includes('/help/tutorial'));

  await click(env.ui, 'Take the guided tour');
  assert.equal(menuNode(env.ui), undefined, 'the menu closes');
  assert.equal(title(env.ui), 'Welcome to Human Service Forum', 'the tour restarts from the beginning');
  await walk(env);
  await click(env.ui, 'Finish');
  assert.equal(env.storage.values.get(savedKey(volunteer)), 'completed');
});

test('replaying a tour that was just finished starts again from the first step', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await walk(env);
  await click(env.ui, 'Finish');

  await launcher(env.ui).props.onClick();
  await env.ui.settle();
  await click(env.ui, 'Take the guided tour');
  assert.equal(title(env.ui), 'Welcome to Human Service Forum');
  assert.match(env.ui.text(cardNode(env.ui)), /Step\s+1\s+of\s+8/);
  assert.equal(env.ui.button('Back').props.disabled, true);
});

test('Escape closes the Help menu and returns focus to the Help button', async t => {
  const env = await ready(t, { storage: memoryStorage({ [savedKey(volunteer)]: 'dismissed' }) });
  assert.equal(env.ui.listenerCount('keydown'), 0, 'nothing listens for keys while nothing is open');
  await launcher(env.ui).props.onClick();
  await env.ui.settle();
  env.ui.fire('keydown', { key: 'Escape' });
  await env.ui.settle();
  assert.equal(menuNode(env.ui), undefined);
  assert.equal(env.page.document.activeElement?.props?.['data-tour-launcher'] !== undefined, true);
  assert.equal(env.ui.listenerCount('keydown'), 0);
});

// ---- Steps whose control is missing --------------------------------------------------------------------------------------------

test('a step whose control is missing is skipped after a short wait, and the tour carries on', async t => {
  const env = await ready(t, { allTargets: false });
  for (const step of stepsForRole('volunteer')) if (step.id !== 'volunteer-contact') env.page.add(step.target ?? '#unused');
  await startFromOffer(env);
  await click(env.ui, 'Next');
  assert.equal(title(env.ui), 'Build your profile');

  await click(env.ui, 'Next');
  assert.equal(cardNode(env.ui), undefined, 'nothing is shown while the control may still be loading');
  env.clock.tick(WAIT);
  await env.ui.settle();
  assert.equal(title(env.ui), 'Find a project', 'the missing step was skipped');
});

test('a control that appears late is still used', async t => {
  const env = await ready(t, { allTargets: false });
  await startFromOffer(env);
  env.page.add('[data-tour-launcher]');
  await click(env.ui, 'Next');
  assert.equal(cardNode(env.ui), undefined, 'waiting for #skills');
  env.clock.tick(800);
  env.page.add('#skills');
  env.clock.tick(300);
  await env.ui.settle();
  assert.equal(title(env.ui), 'Build your profile');
  assert.ok(highlightNode(env.ui));
});

test('going Back also skips a missing step', async t => {
  const env = await ready(t, { allTargets: false });
  for (const step of stepsForRole('volunteer')) if (step.id !== 'volunteer-contact') env.page.add(step.target ?? '#unused');
  await startFromOffer(env);
  await click(env.ui, 'Next');
  await click(env.ui, 'Next');
  env.clock.tick(WAIT);
  await env.ui.settle();
  assert.equal(title(env.ui), 'Find a project');

  await click(env.ui, 'Back');
  env.clock.tick(WAIT);
  await env.ui.settle();
  assert.equal(title(env.ui), 'Build your profile', 'went back past the missing step');
});

test('a hidden control counts as missing', async t => {
  const env = await ready(t, { allTargets: false });
  env.page.add('#skills').hidden = true;
  await startFromOffer(env);
  await click(env.ui, 'Next');
  assert.equal(cardNode(env.ui), undefined);
});

test('when every control is missing, the tour still reaches the Help step', async t => {
  const env = await ready(t, { allTargets: false });
  env.page.add('[data-tour-launcher]');
  await startFromOffer(env);
  await click(env.ui, 'Next');
  for (let i = 0; i < 12 && !(cardNode(env.ui) && title(env.ui) === 'Tour and help, any time'); i++) {
    env.clock.tick(WAIT);
    await env.ui.settle();
  }
  assert.equal(title(env.ui), 'Tour and help, any time');
  assert.ok(env.ui.button('Finish'));
});

test('if the last step cannot be shown the tour finishes instead of getting stuck', async t => {
  const env = await ready(t, { allTargets: false });
  for (const step of stepsForRole('volunteer')) if (step.id !== 'help' && step.target) env.page.add(step.target);
  await startFromOffer(env);
  await walk(env);
  env.clock.tick(WAIT);
  await env.ui.settle();
  assert.equal(cardNode(env.ui), undefined, 'the unreachable Help step was skipped');
  assert.equal(env.storage.values.get(savedKey(volunteer)), 'completed');
});

test('a selector the page rejects is treated as a missing control and never breaks the tour', async t => {
  const env = await ready(t);
  env.page.throwing.add('#skills');
  await startFromOffer(env);
  await click(env.ui, 'Next');
  env.clock.tick(WAIT);
  await env.ui.settle();
  assert.equal(title(env.ui), 'Contact sharing is optional', 'moved on to the next step that can be shown');
});

// ---- Focus, motion, screen size ------------------------------------------------------------------------------------------------------------

test('when the tour ends, focus goes back to where it was', async t => {
  const env = await ready(t, { storage: memoryStorage({ [savedKey(volunteer)]: 'completed' }) });
  const opener = env.page.add('#opener');
  opener.focus();
  await launcher(env.ui).props.onClick();
  await env.ui.settle();
  env.page.document.activeElement = opener;
  await click(env.ui, 'Take the guided tour');
  await click(env.ui, 'Skip tour');
  assert.equal(env.page.document.activeElement, opener);
});

test('if the control that had focus is gone, focus goes to the Help button', async t => {
  const env = await ready(t);
  const opener = env.page.add('#opener');
  env.page.document.activeElement = opener;
  await startFromOffer(env);
  opener.removedFromPage = true;
  await click(env.ui, 'Skip tour');
  assert.equal(env.page.document.activeElement?.props?.['data-tour-launcher'] !== undefined, true);
});

test('scrolling to a control is smooth, and instant when the person asks for reduced motion', async t => {
  for (const [reducedMotion, behavior] of [[false, 'smooth'], [true, 'auto']]) {
    const env = await ready(t, { reducedMotion });
    await startFromOffer(env);
    await click(env.ui, 'Next');
    const scrolls = env.page.elements.get('#skills').scrolled;
    assert.ok(scrolls.length >= 1, 'the control was scrolled into view');
    for (const entry of scrolls) assert.deepEqual(plain(entry), { block: 'center', behavior });
  }
});

test('the highlight never blocks clicks and does not animate for reduced motion', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');
  const className = highlightNode(env.ui).props.className;
  assert.match(className, /pointer-events-none/);
  assert.match(className, /motion-reduce:transition-none/);
  assert.equal(highlightNode(env.ui).props['aria-hidden'], 'true');
});

test('on a small screen the card is docked at the bottom, on a large one it sits by its control', async t => {
  const small = await ready(t, { width: 400 });
  await startFromOffer(small);
  assert.equal(cardNode(small.ui).props['data-layout'], 'docked');
  await click(small.ui, 'Next');
  assert.equal(cardNode(small.ui).props['data-layout'], 'docked');

  const large = await ready(t, { width: 1200 });
  await startFromOffer(large);
  await click(large.ui, 'Next');
  assert.equal(cardNode(large.ui).props['data-layout'], 'anchored');
});

test('on a small screen the card moves to the top for a control at the bottom, such as the Help button', async t => {
  const env = await ready(t, { width: 400 });
  // The Help button sits at the bottom left of the screen.
  env.page.elements.get('[data-tour-launcher]').rect = { top: 740, left: 24, width: 93, height: 44 };
  await startFromOffer(env);
  await click(env.ui, 'Next');
  assert.equal(cardNode(env.ui).props['data-edge'], 'bottom', 'a control near the top keeps the card at the bottom');
  while (env.ui.button('Next')) await click(env.ui, 'Next');
  assert.equal(title(env.ui), 'Tour and help, any time');
  assert.equal(cardNode(env.ui).props['data-layout'], 'docked');
  assert.equal(cardNode(env.ui).props['data-edge'], 'top', 'so the card does not cover the Help button');
  assert.match(cardNode(env.ui).props.className, /\btop-\[max/);
});

test('the highlight follows the control when the page scrolls, and listeners are removed afterwards', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');
  assert.equal(highlightNode(env.ui).props.style.top, 96);

  env.page.elements.get('#skills').rect = { top: 300, left: 100, width: 120, height: 40 };
  env.ui.fire('scroll', {});
  await env.ui.settle();
  assert.equal(highlightNode(env.ui).props.style.top, 296);

  await click(env.ui, 'Skip tour');
  assert.equal(env.ui.listenerCount('scroll'), 0);
  assert.equal(env.ui.listenerCount('keydown'), 0);
});

test('the highlight catches up when late-loading content pushes the control sideways, with no scroll', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');
  assert.equal(highlightNode(env.ui).props.style.top, 96);

  // Something loads above the control (like an "Applicants (1 new)" badge) and moves it.
  env.page.elements.get('#skills').rect = { top: 96, left: 260, width: 120, height: 40 };
  env.clock.tick(300);
  await env.ui.settle();
  assert.equal(highlightNode(env.ui).props.style.left, 256);

  // Re-checking stops with the tour.
  await click(env.ui, 'Skip tour');
  env.page.elements.get('#skills').rect = { top: 500, left: 10, width: 120, height: 40 };
  env.clock.tick(1000);
  await env.ui.settle();
  assert.equal(highlightNode(env.ui), undefined);
});

// ---- Accounts, sign-out and unavailable storage --------------------------------------------------------------------------------------------------

test('signing out removes the tour and the Help button', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  env.ui.setAuth(signedOut);
  await env.ui.settle();
  assert.equal(env.ui.text().trim(), '');
  assert.equal(launcher(env.ui), undefined);
});

test('each account gets its own tour state: the host restarts for a different person', () => {
  const source = fs.readFileSync(new URL('../src/components/tutorial/TutorialHost.tsx', import.meta.url), 'utf8');
  assert.match(source, /<Tour key=\{user\.id\}/, 'keyed by account, so a new sign-in remounts with that account\'s own progress');
});

test('blocked or missing browser storage never breaks the tour: it works for this visit only', async t => {
  const failing = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
    removeItem() { throw new Error('SecurityError'); },
  };
  for (const storage of [undefined, failing]) {
    const env = await ready(t, { storage });
    assert.ok(offerNode(env.ui), 'offered, since nothing can be remembered');

    await startFromOffer(env);
    assert.equal(title(env.ui), 'Welcome to Human Service Forum');
    await click(env.ui, 'Skip tour');
    assert.equal(cardNode(env.ui), undefined, 'ending the tour works');
    assert.equal(offerNode(env.ui), undefined, 'and it is not offered again during this visit');

    await launcher(env.ui).props.onClick();
    await env.ui.settle();
    await click(env.ui, 'Take the guided tour');
    await walk(env);
    await click(env.ui, 'Finish');
    assert.equal(cardNode(env.ui), undefined, 'replaying and finishing work too');
  }
});

test('ordinary navigation is not blocked: the tour adds nothing that covers the page', async t => {
  const env = await ready(t);
  await startFromOffer(env);
  await click(env.ui, 'Next');
  // Everything the tour draws is the card, the highlight and the Help button area.
  const drawn = env.ui.all(node => typeof node.props?.className === 'string' && /\bfixed\b/.test(node.props.className));
  for (const node of drawn) {
    const isCard = node.props['data-tour-card'] !== undefined;
    const isHighlight = node.props['data-tour-highlight'] !== undefined;
    const isHelpArea = /bottom-\[max\(1rem/.test(node.props.className);
    assert.ok(isCard || isHighlight || isHelpArea, `unexpected fixed element: ${node.props.className}`);
    if (!isCard && !isHelpArea) assert.match(node.props.className, /pointer-events-none/);
  }
});

// ---- The text version of the guide --------------------------------------------------------------------------------------------------------------------

async function guidePage(t, auth) {
  const ui = mount(t, 'app/help/tutorial/page.tsx', { auth, fetch: () => json({}) });
  await ui.settle();
  return ui;
}
const guideSections = ui => ui.all(node => node.type === 'section');

test('the text guide shows both roles, with the signed-in person\'s own guide first', async t => {
  const forOrganization = await guidePage(t, organization);
  assert.deepEqual(guideSections(forOrganization).map(node => node.props['aria-labelledby']), ['guide-nonprofit', 'guide-volunteer']);
  const forVolunteer = await guidePage(t, volunteer);
  assert.deepEqual(guideSections(forVolunteer).map(node => node.props['aria-labelledby']), ['guide-volunteer', 'guide-nonprofit']);
  const forVisitor = await guidePage(t, signedOut);
  assert.deepEqual(guideSections(forVisitor).map(node => node.props['aria-labelledby']), ['guide-volunteer', 'guide-nonprofit']);
});

test('the text guide has every step that points at a page, as readable text with a link to that page', async t => {
  const ui = await guidePage(t, volunteer);
  const text = ui.text();
  for (const role of ['volunteer', 'nonprofit']) {
    for (const step of stepsForRole(role).filter(entry => entry.where)) {
      assert.ok(text.includes(step.title), `${step.title} is in the guide`);
      assert.ok(text.includes(step.body), `${step.body} is in the guide`);
    }
  }
  const lists = ui.all(node => node.type === 'ol');
  assert.equal(lists.length, 2, 'one numbered list per role');
  for (const href of links(ui)) assert.match(href, /^\/[a-z/-]*$/, 'only links inside the app');
  assert.ok(links(ui).includes('/volunteer/profile') && links(ui).includes('/nonprofit/settings'));
});

test('the text guide needs no overlay, no buttons and no network, and says how to start the tour', async t => {
  const ui = await guidePage(t, signedOut);
  assert.equal(ui.all(node => node.type === 'button').length, 0);
  assert.equal(ui.requests.length, 0);
  assert.match(ui.text(), /Tour & help button at the bottom left/);
  assert.equal(ui.find(node => node.type === 'PageHeader').props.title, 'Help guide');
});
