import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mount, json, deferred } from './helpers/components.mjs';

const FUNCTION_PATH = '/functions/v1/help-assistant';
const isHelpRequest = request => request.url.pathname === FUNCTION_PATH;
const helpRequests = ui => ui.requests.filter(isHelpRequest);

const volunteer = { user: { id: 'volunteer-1' }, role: 'volunteer', loading: false };
const nonprofit = { user: { id: 'org-1' }, role: 'nonprofit', loading: false };
const signedOut = { user: null, role: null, loading: false };

async function setup(t, { auth = volunteer, respond = () => json({ ok: true, supported: true, answer: 'Open Browse Projects.', links: [] }) } = {}) {
  const ui = mount(t, 'components/help/HelpAssistant.tsx', { auth, fetch: request => respond(request) });
  await ui.settle();
  return ui;
}

const questionField = ui => ui.find(node => node.type === 'textarea');
const links = ui => ui.all(node => node.type === 'Link').map(node => ({ href: node.props.href, label: ui.text(node).trim() }));
async function type(ui, value) {
  questionField(ui).props.onChange({ target: { value } });
  await ui.settle();
}
async function ask(ui, value) {
  await type(ui, value);
  await ui.click('Ask');
  await ui.settle();
}
const answer = (text, extra = {}) => json({ ok: true, supported: true, answer: text, links: [], ...extra });

// ---- What people see before asking ---------------------------------------------------------

test('the assistant is clearly labeled as an AI prototype and says what it cannot do', async t => {
  const ui = await setup(t);
  const text = ui.text();
  assert.ok(text.includes('AI help'));
  assert.ok(text.includes('Prototype'));
  assert.ok(text.includes('written by an AI'));
  assert.ok(text.includes('can be wrong'));
  assert.ok(text.includes('Gemini'), 'says where the question is sent');
  assert.ok(text.includes('Common questions are answered straight from our help guide'));
  assert.ok(text.includes('Other questions are sent to'), 'says which questions leave the site');
  assert.ok(text.includes('personal information'));
  assert.ok(text.includes("can't send messages, apply to projects, approve applicants or change your account"));
});

test('compact assistant keeps its question controls and uses a distinct field label', async t => {
  const ui = mount(t, 'components/help/HelpAssistant.tsx', {
    auth: volunteer,
    props: { compact: true, questionId: 'dock-help-question' },
    fetch: () => answer('Use Browse Projects.'),
  });
  await ui.settle();
  assert.equal(questionField(ui).props.id, 'dock-help-question');
  assert.ok(ui.find(node => node.type === 'label' && node.props.htmlFor === 'dock-help-question'));
  assert.ok(ui.button('Ask'));
  assert.ok(ui.text().includes('Gemini'));
  assert.ok(!ui.text().includes('Need to reach a person?'));
  await ask(ui, 'How do I apply with a friend?');
  assert.ok(ui.text().includes('Use Browse Projects.'));
});

test('direct messaging stays separate and reachable, for each kind of account', async t => {
  const forVolunteer = await setup(t);
  assert.ok(forVolunteer.text().includes('Need to reach a person?'));
  assert.ok(forVolunteer.text().includes('separate from your conversations'));
  assert.ok(forVolunteer.text().includes('open Messages and choose New message'));
  assert.ok(links(forVolunteer).some(link => link.href === '/messages'));

  const forOrganization = await setup(t, { auth: nonprofit });
  assert.ok(forOrganization.text().includes('Need to reach a person?'));
  assert.ok(forOrganization.text().includes('open Messages and choose New message'));
  assert.ok(links(forOrganization).some(link => link.href === '/messages'));

  // The old advice pointed at pages that no longer have message links.
  for (const ui of [forVolunteer, forOrganization]) {
    assert.ok(!/open the Applicants page|open My Projects/.test(ui.text()));
  }
});

test('signed-out visitors are asked to sign in and cannot ask anything', async t => {
  const ui = await setup(t, { auth: signedOut });
  assert.equal(questionField(ui), undefined);
  assert.ok(ui.text().includes('Sign in'));
  assert.deepEqual(links(ui).map(link => link.href), ['/']);
  assert.equal(helpRequests(ui).length, 0);
});

test('nothing is shown to ask with while the sign-in is still being checked', async t => {
  const ui = await setup(t, { auth: { user: null, role: null, loading: true } });
  assert.equal(questionField(ui), undefined);
  assert.equal(helpRequests(ui).length, 0);
});

test('the question box is limited to 500 characters', async t => {
  const ui = await setup(t);
  assert.equal(questionField(ui).props.maxLength, 500);
});

test('Ask stays disabled until there is a question, and nothing is sent without one', async t => {
  const ui = await setup(t);
  assert.equal(ui.button('Ask').props.disabled, true);
  await type(ui, '    ');
  assert.equal(ui.button('Ask').props.disabled, true);
  await type(ui, 'How do I apply with a friend?');
  assert.equal(ui.button('Ask').props.disabled, false);
  assert.equal(helpRequests(ui).length, 0);
});

// ---- Asking ----------------------------------------------------------------------------------------

test('asking sends only the trimmed question and shows the answer with its related pages', async t => {
  const ui = await setup(t, {
    respond: () => answer('Open a project and choose Apply.', { links: [{ label: 'Apply to a project', path: '/projects' }] }),
  });
  await ask(ui, '  How do I apply with a friend?  ');

  assert.equal(helpRequests(ui).length, 1);
  assert.deepEqual(helpRequests(ui)[0].body, { question: 'How do I apply with a friend?' });
  assert.equal(ui.requests.length, 1, 'no other request is made');
  assert.ok(ui.text().includes('Open a project and choose Apply.'));
  assert.ok(ui.text().includes('Related pages'));
  assert.ok(links(ui).some(link => link.href === '/projects' && link.label === 'Apply to a project'));
});

// ---- Simple questions are answered from the guide, without the AI ----------------------------------

for (const auth of [volunteer, nonprofit]) {
  test(`every visible FAQ for ${auth.role} has an answer without an API request`, async t => {
    const faq = mount(t, 'components/help/HelpFaq.tsx', { auth });
    await faq.settle();
    const ui = await setup(t, { auth });
    const audience = auth.role === 'volunteer' ? 'For volunteers' : 'For organizations';
    const checked = new Set();
    let group;
    for (const node of faq.all(n => n.type === 'h3' || n.type === 'summary')) {
      if (node.type === 'h3') {
        group = faq.text(node);
      } else if (group === audience || group === 'For everyone') {
        await ask(ui, faq.text(node));
        assert.equal(ui.requests.length, 0, faq.text(node));
        assert.ok(ui.button('Ask the AI instead'));
        checked.add(group);
      }
    }
    assert.deepEqual(checked, new Set([audience, 'For everyone']));
  });
}

test('password recovery explains how to reach sign-in without sending the user back to Help', async t => {
  const ui = await setup(t);
  await ask(ui, 'How do I reset my password?');
  assert.match(ui.text(), /Sign Out.*Forgot password.*Send reset link/);
  assert.doesNotMatch(ui.text(), /Related pages|Where to go next/);
  assert.ok(ui.button('Ask the AI instead'));
  assert.equal(ui.requests.length, 0);
});

test('a simple question is answered at once from the guide, without sending anything', async t => {
  const ui = await setup(t);
  await ask(ui, 'where is the project page');
  assert.equal(ui.requests.length, 0, 'no request at all: not the function, not the AI');
  assert.ok(ui.text().includes('Open Browse Projects in the top bar'));
  assert.ok(ui.text().includes('Answered from the help guide, without AI'));
  assert.deepEqual(links(ui).map(link => link.href).slice(0, 2), ['/projects', '/volunteer/projects']);
  assert.equal(ui.button('Ask').props.disabled, false);
});

test('a simple question is answered for the kind of account asking', async t => {
  const ui = await setup(t, { auth: nonprofit });
  await ask(ui, 'where is the project page');
  assert.equal(ui.requests.length, 0);
  assert.ok(ui.text().includes("your organization's projects"));
  assert.ok(links(ui).some(link => link.href === '/nonprofit/dashboard'));
  assert.ok(!links(ui).some(link => link.href === '/projects'));
});

test('simple questions still work while the AI is unavailable', async t => {
  const ui = await setup(t, { respond: () => json({ error: 'Not available.', code: 'unavailable' }, 503) });
  await ask(ui, 'How do I apply with a friend?');
  assert.ok(ui.text().includes('Not available.'));
  await ask(ui, 'What is HSF?');
  assert.ok(ui.text().includes('website where volunteers find and apply to projects'));
  assert.ok(!ui.text().includes('Not available.'));
  assert.equal(helpRequests(ui).length, 1);
});

test('a quick answer that missed the point can be sent to the AI, using the question it answered', async t => {
  const ui = await setup(t, { respond: () => answer('A fuller answer.') });
  await ask(ui, 'What is HSF?');
  await type(ui, 'Something else typed since');
  await ui.click('Ask the AI instead');
  await ui.settle();
  assert.deepEqual(helpRequests(ui).map(request => request.body), [{ question: 'What is HSF?' }]);
  assert.ok(ui.text().includes('A fuller answer.'));
  assert.ok(!ui.text().includes('without AI'));
  assert.equal(ui.button('Ask the AI instead'), undefined);
});

test('an answer from the AI is not labeled as a quick answer', async t => {
  const ui = await setup(t);
  await ask(ui, 'How do I apply with a friend?');
  assert.equal(helpRequests(ui).length, 1);
  assert.ok(!ui.text().includes('without AI'));
  assert.equal(ui.button('Ask the AI instead'), undefined);
});

test('a quick answer is cleared for a different account', async t => {
  const ui = await setup(t);
  await ask(ui, 'What is HSF?');
  ui.setAuth({ user: { id: 'volunteer-2' }, role: 'volunteer', loading: false });
  await ui.settle();
  assert.ok(!ui.text().includes('website where volunteers'));
  assert.equal(questionField(ui).props.value, '');
});

test('while a question is being answered the button shows progress and a second press is ignored', async t => {
  const pending = deferred();
  const ui = await setup(t, { respond: () => pending.promise });
  await type(ui, 'How do I apply with a friend?');
  const firstPress = ui.button('Ask').props.onClick;
  const sending = firstPress();
  firstPress(); // pressed again before the page has updated
  await ui.settle();

  assert.ok(ui.button('Thinking…'));
  assert.equal(ui.button('Thinking…').props.disabled, true);
  assert.equal(helpRequests(ui).length, 1);

  pending.resolve(answer('Open Browse Projects.'));
  await sending;
  await ui.settle();
  assert.ok(ui.text().includes('Open Browse Projects.'));
  assert.ok(ui.button('Ask'));
});

test('a new question replaces the previous answer', async t => {
  let count = 0;
  const ui = await setup(t, { respond: () => answer(count++ === 0 ? 'First answer.' : 'Second answer.') });
  await ask(ui, 'First question?');
  assert.ok(ui.text().includes('First answer.'));
  await ask(ui, 'Second question?');
  assert.ok(ui.text().includes('Second answer.'));
  assert.ok(!ui.text().includes('First answer.'));
});

// ---- The question and answer belong to the signed-in account (issue #115) --------------------

const otherVolunteer = { user: { id: 'volunteer-2' }, role: 'volunteer', loading: false };
const answerText = ui => ui.text();

test('a different account does not see the previous account\'s question or answer', async t => {
  const ui = await setup(t, { respond: () => answer('Private answer for the first account.') });
  await ask(ui, 'My first question?');
  assert.ok(answerText(ui).includes('Private answer for the first account.'));

  ui.setAuth(otherVolunteer);
  await ui.settle();
  assert.ok(!answerText(ui).includes('Private answer for the first account.'));
  assert.equal(questionField(ui).props.value, '', 'the question box is empty');
  assert.equal(ui.button('Ask').props.disabled, true, 'nothing carried over to ask again');
});

test('signing out clears the question and answer, and they do not come back after signing in again', async t => {
  const ui = await setup(t, { respond: () => answer('An answer that must not survive.') });
  await ask(ui, 'A question that must not survive?');

  ui.setAuth(signedOut);
  await ui.settle();
  assert.ok(!answerText(ui).includes('An answer that must not survive.'));
  assert.equal(questionField(ui), undefined);

  ui.setAuth(volunteer);
  await ui.settle();
  assert.equal(questionField(ui).props.value, '');
  assert.ok(!answerText(ui).includes('An answer that must not survive.'));
});

test('the same account keeps its question and answer when its session is only refreshed', async t => {
  const ui = await setup(t, { respond: () => answer('Still here.') });
  await ask(ui, 'Do I stay?');
  ui.setAuth({ user: { id: 'volunteer-1', refreshed: true }, role: 'volunteer', loading: false });
  await ui.settle();
  assert.equal(questionField(ui).props.value, 'Do I stay?');
  assert.ok(answerText(ui).includes('Still here.'));
});

test('a reply that arrives after the account changed is ignored, and the new account can ask at once', async t => {
  const slow = deferred();
  let call = 0;
  const ui = await setup(t, { respond: () => (call++ === 0 ? slow.promise : answer('Answer for the second account.')) });
  await type(ui, 'First account question?');
  const first = ui.button('Ask').props.onClick();
  await ui.settle();
  assert.ok(ui.button('Thinking…'));

  ui.setAuth(otherVolunteer);
  await ui.settle();
  assert.equal(ui.button('Thinking…'), undefined, 'the new account does not inherit the waiting state');
  await ask(ui, 'Second account question?');
  assert.ok(answerText(ui).includes('Answer for the second account.'));

  slow.resolve(answer('LATE answer for the first account.'));
  await first;
  await ui.settle();
  assert.ok(!answerText(ui).includes('LATE answer'), 'the late reply is not shown to the second account');
  assert.ok(answerText(ui).includes('Answer for the second account.'), 'and it does not replace the second account\'s own answer');
  assert.equal(helpRequests(ui).length, 2);
});

test('a reply that arrives after signing out is ignored', async t => {
  const slow = deferred();
  const ui = await setup(t, { respond: () => slow.promise });
  await type(ui, 'Question asked just before signing out?');
  const pending = ui.button('Ask').props.onClick();
  await ui.settle();

  ui.setAuth(signedOut);
  await ui.settle();
  slow.resolve(answer('LATE answer after sign-out.'));
  await pending;
  await ui.settle();
  assert.ok(!answerText(ui).includes('LATE answer'));

  ui.setAuth(volunteer);
  await ui.settle();
  assert.ok(!answerText(ui).includes('LATE answer'), 'not even once the same person signs in again');
  assert.equal(ui.button('Thinking…'), undefined);
  assert.equal(questionField(ui).props.value, '');
});

test('a failed request that finishes after the account changed shows no error to the new account', async t => {
  const slow = deferred();
  const ui = await setup(t, { respond: () => slow.promise });
  await type(ui, 'Will fail?');
  const pending = ui.button('Ask').props.onClick();
  await ui.settle();
  ui.setAuth(otherVolunteer);
  await ui.settle();
  slow.resolve(json({ error: 'The help assistant isn\'t available right now.' }, 503));
  await pending;
  await ui.settle();
  assert.ok(!answerText(ui).includes("isn't available"));
});

test('going back to the first account while its old request is still pending starts clean and allows a new question', async t => {
  const slow = deferred();
  let call = 0;
  const ui = await setup(t, { respond: () => (call++ === 0 ? slow.promise : answer('Fresh answer.')) });
  await type(ui, 'Old question?');
  const old = ui.button('Ask').props.onClick();
  await ui.settle();

  ui.setAuth(otherVolunteer);
  await ui.settle();
  ui.setAuth(volunteer);
  await ui.settle();
  assert.equal(questionField(ui).props.value, '');
  await ask(ui, 'New question?');
  assert.ok(answerText(ui).includes('Fresh answer.'));

  slow.resolve(answer('OLD late answer.'));
  await old;
  await ui.settle();
  assert.ok(!answerText(ui).includes('OLD late answer.'));
  assert.ok(answerText(ui).includes('Fresh answer.'));
});

test('the answer is shown as plain text, never as markup', async t => {
  const ui = await setup(t, { respond: () => answer('Click <b>here</b> <img src=x onerror=alert(1)>') });
  await ask(ui, 'Anything?');
  assert.ok(ui.text().includes('<b>here</b>'));
  assert.equal(ui.find(node => node.type === 'b' || node.type === 'img'), undefined);
});

// ---- Pages offered as links ---------------------------------------------------------------------

test('only pages inside the app are ever shown as links', async t => {
  const ui = await setup(t, {
    respond: () => answer('Here you go.', {
      links: [
        { label: 'Good', path: '/projects' },
        { label: 'Good too', path: '/nonprofit/dashboard/applicants' },
        { label: 'Other site', path: 'https://evil.example/login' },
        { label: 'Same host trick', path: '//evil.example' },
        { label: 'Script', path: 'javascript:alert(1)' },
        { label: 'Odd characters', path: '/projects?next=https://evil.example' },
        { label: 'Not text', path: { href: '/x' } },
        { path: '/missing-label' },
      ],
    }),
  });
  await ask(ui, 'Where?');
  const shown = links(ui).map(link => link.href);
  assert.ok(shown.includes('/projects') && shown.includes('/nonprofit/dashboard/applicants'));
  for (const bad of ['https://evil.example/login', '//evil.example', 'javascript:alert(1)', '/projects?next=https://evil.example', '/missing-label']) {
    assert.ok(!shown.includes(bad), `${bad} must not be a link`);
  }
});

// ---- Questions it cannot answer and when it is unavailable ---------------------------------------------

test('an unsupported question shows the message and sends the volunteer to their own pages', async t => {
  const ui = await setup(t, { respond: () => json({ ok: true, supported: false, answer: "I can only answer questions about using Human Service Forum, and I couldn't find that in the help guide.", links: [] }) });
  await ask(ui, 'Approve my applicant for me');
  assert.ok(ui.text().includes('only answer questions about using Human Service Forum'));
  const shown = links(ui).map(link => link.href);
  for (const page of ['/projects', '/volunteer/projects', '/volunteer/profile']) assert.ok(shown.includes(page));
  assert.ok(!shown.some(href => href.startsWith('/nonprofit')), 'a volunteer is not sent to organization pages');
});

test('an unsupported question sends an organization to its own pages', async t => {
  const ui = await setup(t, { auth: nonprofit, respond: () => json({ ok: true, supported: false, answer: 'I can only answer questions about using Human Service Forum.', links: [] }) });
  await ask(ui, 'Something unrelated');
  const shown = links(ui).map(link => link.href);
  for (const page of ['/nonprofit/dashboard', '/nonprofit/dashboard/applicants', '/nonprofit/settings']) assert.ok(shown.includes(page));
  assert.ok(!shown.includes('/projects'), 'an organization is not sent to volunteer pages');
});

for (const [name, respond, expected] of [
  ['the assistant being unavailable', () => json({ error: "The help assistant isn't available right now. Please try again later.", code: 'unavailable' }, 503), "The help assistant isn't available right now. Please try again later."],
  ['the daily limit', () => json({ error: "You've reached today's limit for the help assistant. Please try again tomorrow.", code: 'limit' }, 429), "You've reached today's limit for the help assistant. Please try again tomorrow."],
  ['a sign-in problem', () => json({ error: 'Please sign in to use the help assistant.' }, 401), 'Please sign in to use the help assistant.'],
  ['an error with no readable message', () => new Response('Bad gateway', { status: 502 }), "The help assistant isn't available right now. Please try again later."],
  ['a reply with no answer', () => json({ ok: true }), "The help assistant isn't available right now. Please try again later."],
  ['a network failure', () => { throw new TypeError('Failed to fetch'); }, "The help assistant isn't available right now. Please try again later."],
]) {
  test(`${name} shows a clear message with pages to use instead, and the question can be asked again`, async t => {
    let failing = true;
    const ui = await setup(t, { respond: () => (failing ? respond() : answer('Open Browse Projects.')) });
    await ask(ui, 'How do I apply with a friend?');

    assert.ok(ui.text().includes(expected));
    assert.ok(ui.text().includes('Where to go next'));
    assert.ok(links(ui).some(link => link.href === '/projects'));
    assert.deepEqual(questionField(ui).props.value, 'How do I apply with a friend?', 'the question is kept');
    assert.equal(ui.button('Ask').props.disabled, false);

    failing = false;
    await ui.click('Ask');
    await ui.settle();
    assert.ok(ui.text().includes('Open Browse Projects.'));
    assert.ok(!ui.text().includes(expected), 'the old error is cleared');
  });
}

test('the page that hosts the assistant renders it', async t => {
  const ui = mount(t, 'app/help/page.tsx', {
    auth: volunteer,
    fetch: () => json({}),
  });
  await ui.settle();
  assert.ok(ui.text().includes('AI help'));
  assert.ok(questionField(ui));
});

test('Help offers common questions for both roles alongside the full assistant', async t => {
  const ui = mount(t, 'app/help/page.tsx', {
    auth: signedOut,
    fetch: () => json({}),
  });
  await ui.settle();
  assert.equal(ui.all(node => node.type === 'details').length, 8);
  assert.ok(ui.text().includes('For volunteers'));
  assert.ok(ui.text().includes('For organizations'));
  assert.ok(ui.text().includes('Can we message before an application is approved?'));
  assert.ok(ui.text().includes('Is my contact email shared automatically?'));
  assert.ok(ui.all(node => node.type === 'summary').every(node => node.props.className.includes('focus-visible')));
  for (const link of ui.all(node => node.type === 'Link' && node.props.href !== '/')) {
    assert.ok(fs.existsSync(new URL(`../src/app${link.props.href}/page.tsx`, import.meta.url)), `${link.props.href} should lead to a page`);
  }
  assert.ok(ui.text().includes('AI help'));
});

// ---- The bundled guide matches the real screens (issue #117) --------------------------------

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
function bundledTopics() {
  const source = read('../../supabase/functions/help-assistant/index.ts');
  const topics = [...source.matchAll(/\{\s*id: "([^"]+)",\s*title: "([^"]+)",\s*path: ("[^"]*"|null),\s*text:\s*"((?:[^"\\]|\\.)*)",?\s*\}/g)]
    .map(match => ({ id: match[1], title: match[2], path: JSON.parse(match[3]), text: match[4] }));
  return Object.fromEntries(topics.map(topic => [topic.id, topic]));
}

test('every page the guide links to exists in the app', () => {
  const topics = Object.values(bundledTopics());
  assert.ok(topics.length >= 12);
  for (const topic of topics.filter(topic => topic.path && topic.path !== '/')) {
    assert.ok(fs.existsSync(new URL(`../src/app${topic.path}/page.tsx`, import.meta.url)), `${topic.id} links to ${topic.path}, which has no page`);
  }
});

test('the guide names the separate Save profile and Save interests controls', () => {
  const { 'volunteer-profile': profile } = bundledTopics();
  assert.match(profile.text, /Save profile/);
  assert.match(profile.text, /Save interests/);
  assert.match(profile.text, /Interests panel/);
  assert.match(read('../src/components/profile/InterestPreferences.tsx'), /Save interests/);
  assert.match(read('../src/app/volunteer/profile/page.tsx'), /Save profile/);
});

test('the guide does not claim applicants can be searched by email', () => {
  const { applicants } = bundledTopics();
  assert.match(applicants.text, /applicant name or project title/);
  assert.match(applicants.text, /does not look up email addresses/);
  assert.ok(!/search[^.]{0,40}by email|search[^.]{0,40}email address(es)? to find/i.test(applicants.text));
  assert.match(read('../src/app/nonprofit/dashboard/applicants/page.tsx'), /Search by name or project/);
});

test('the guide explains Messages and New message for both roles, and points people there', () => {
  const topics = bundledTopics();
  const { messages } = topics;
  assert.equal(messages.path, '/messages');
  for (const phrase of ['New message', 'Inbox', 'volunteers pick the organization', 'organizations pick the applicant', 'read only', 'pending or approved']) {
    assert.ok(messages.text.includes(phrase), `the Messages topic should mention "${phrase}"`);
  }
  const workspace = read('../src/components/messaging/MessagingWorkspace.tsx');
  assert.match(workspace, /New message/);
  assert.match(workspace, /Inbox/);
  assert.match(read('../src/components/messaging/ConversationView.tsx'), /read only/);
  assert.match(read('../src/components/layout/Navbar.tsx'), /"\/messages"/);
  assert.match(messages.text, /Messages & AI/);
  assert.match(topics.applicants.text, /use Messages/);
  // Nothing in the guide sends people looking for message links on pages that no longer have them.
  for (const topic of Object.values(topics)) {
    assert.ok(!/(open|go to) (the )?(Applicants|My Projects)[^.]*\bmessage/i.test(topic.text), `${topic.id} points at the wrong page for messaging`);
  }
});
