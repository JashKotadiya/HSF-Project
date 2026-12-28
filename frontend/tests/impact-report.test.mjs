import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount, json } from './helpers/components.mjs';

const auth = { user: { id: 'staff-1' }, role: 'nonprofit', loading: false };
const counts = (completed_projects, responses_received, useful_outcomes) => json({ completed_projects, responses_received, useful_outcomes });

async function open(t, respond) {
  const ui = mount(t, 'app/impact/page.tsx', {
    auth,
    fetch: request => {
      if (request.url.pathname.endsWith('/rpc/get_project_outcome_metrics')) return respond();
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    },
  });
  await ui.settle();
  return ui;
}
const figures = ui => ui.all(node => node.type === 'dd').map(node => ui.text(node).trim());

test('the default Impact report needs only the project metrics and hides consultation entry', async t => {
  const ui = await open(t, () => counts(1, 1, 1));
  assert.deepEqual(ui.requests.map(request => request.url.pathname), ['/rest/v1/rpc/get_project_outcome_metrics']);
  assert.doesNotMatch(ui.text(), /consultation/i);
  assert.equal(ui.find(node => node.type === 'form'), undefined);
});

test('staff record a consultation separately and a failed correction does not report success', async t => {
  const ui = mount(t, 'app/impact/page.tsx', {
    auth,
    env: { NEXT_PUBLIC_CONSULTATION_REPORTING_ENABLED: 'true' },
    fetch: ({ url, body }) => {
      if (url.pathname.endsWith('/get_project_outcome_metrics')) return counts(1, 1, 1);
      if (url.pathname.endsWith('/get_completed_consultations')) return json(0);
      if (url.pathname.endsWith('/save_consultation') && body.p_reference === 'HSF-42' && body.p_completed) return json(1);
      return json({ code: '42501' }, 403);
    },
  });
  await ui.settle();
  const record = async status => {
    ui.find(n => n.type === 'input').props.onChange({ target: { value: 'hsf-42' } });
    ui.find(n => n.type === 'select').props.onChange({ target: { value: status } });
    ui.render();
    await ui.find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    await ui.settle();
  };
  assert.match(ui.text(), /Completed consultations\s+0/);
  await record('completed');
  assert.match(ui.text(), /Completed consultations\s+1/);
  assert.match(ui.text(), /Saved HSF-42 as completed/);
  await record('incomplete');
  assert.match(ui.text(), /Could not confirm/);
  assert.doesNotMatch(ui.text(), /Saved HSF-42/);
  assert.deepEqual(figures(ui), ['1', '1 of 1', '0']);
});

// Worked examples from docs/value-received-metric.md.
for (const [name, data, expected] of [
  ['some responses', [10, 6, 5], ['5', '6 of 10', '4']],
  ['no responses yet is not shown as zero', [3, 0, 0], ['No responses yet', '0 of 3', '3']],
  ['every response was No is shown as zero', [2, 2, 0], ['0', '2 of 2', '0']],
  ['no completed projects', [0, 0, 0], ['No responses yet', '0 of 0', '0']],
]) {
  test(`value received report: ${name}`, async t => {
    const ui = await open(t, () => counts(...data));
    assert.deepEqual(figures(ui), expected);
    assert.match(ui.text(), /self-report/);
    assert.equal(/no completed projects to report yet/.test(ui.text()), data[0] === 0);
  });
}

test('value received report: a failed or impossible result shows no figures and can be retried', async t => {
  const responses = [() => json({ message: 'Unavailable' }, 500), () => counts(2, 1, 2), () => counts(2, 1, 1)];
  const ui = await open(t, () => responses.shift()());
  assert.deepEqual(figures(ui), []);
  assert.match(ui.text(), /Couldn't load project outcomes/);
  ui.click('Retry'); await ui.settle();
  assert.deepEqual(figures(ui), []);
  ui.click('Retry'); await ui.settle();
  assert.deepEqual(figures(ui), ['1', '1 of 2', '1']);
});
