const { test } = require('node:test');
const assert = require('node:assert/strict');
const mount = require('./helpers/application-form.cjs');

const closedMessage = 'This project is no longer accepting applications.';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const permissionError = { code: '42501', message: 'new row violates row-level security policy for table "applications"' };

async function submit(t, mode) {
  const calls = [];
  const storedFiles = new Set();
  let application = null;
  let projectReads = 0, applicationReads = 0;
  const ui = mount(async (input, init = {}) => {
    const url = new URL(input);
    const method = init.method || 'GET';
    calls.push({ path: url.pathname, method, body: init.body, headers: new Headers(init.headers) });
    if (url.pathname === '/rest/v1/applications' && method === 'GET') {
      applicationReads++;
      if (mode === 'lost-response-unverified' && applicationReads > 1) return json({ message: 'Unavailable' }, 503);
      if (application) return json(application);
      return json(mode === 'duplicate' && applicationReads > 1 ? { status: 'pending' } : []);
    }
    if (url.pathname === '/rest/v1/posts') {
      projectReads++;
      if (mode === 'project-read-denied' || (mode === 'recheck-failed' && projectReads > 1)) {
        return json({ code: '42501', message: 'permission denied for table posts' }, 403);
      }
      const isClosed = mode === 'closed' || (mode === 'closed-during-upload' && projectReads > 1);
      return json(isClosed ? [] : { id: 'project-1' });
    }
    if (url.pathname.startsWith('/storage/v1/object/') && method === 'POST') {
      if (mode === 'storage-denied') return json({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }, 403);
      if (mode === 'transient-upload' && calls.filter(call => call.path.startsWith('/storage/') && call.method === 'POST').length === 1) {
        throw new TypeError('Load failed');
      }
      storedFiles.add(decodeURIComponent(url.pathname.slice('/storage/v1/object/resumes/'.length)));
      return json({ Key: 'resumes/test.pdf' });
    }
    if (url.pathname === '/rest/v1/applications' && method === 'POST') {
      if (mode === 'duplicate') return json({ code: '23505', message: 'duplicate key value violates unique constraint' }, 409);
      if (['closed-during-upload', 'insert-denied', 'recheck-failed'].includes(mode)) return json(permissionError, 403);
      if (mode === 'lost-response-saved' || mode === 'lost-response-unverified') {
        application = JSON.parse(init.body);
        return json({ message: 'Gateway timeout' }, 504);
      }
      return new Response(null, { status: 201 });
    }
    if (url.pathname.startsWith('/storage/v1/object/') && method === 'DELETE') {
      for (const key of JSON.parse(init.body).prefixes) storedFiles.delete(key);
      return json([]);
    }
    throw new Error(`Unexpected ${method} ${url.pathname}`);
  });
  t.after(() => ui.dispose());
  await ui.settle();
  ui.fill(mode === 'docx' ? { name: 'resume.DOCX', type: 'application/octet-stream' } : undefined);
  const formText = ui.text();
  if (mode === 'overlapping-submit') await Promise.all([ui.submit(), ui.submit()]);
  else await ui.submit();
  await ui.settle();
  const count = (prefix, method) => calls.filter(call => call.path.startsWith(prefix) && call.method === method).length;
  const insert = calls.find(call => call.path === '/rest/v1/applications' && call.method === 'POST');
  return {
    ui,
    projectReads,
    uploads: count('/storage/', 'POST'),
    uploadRequests: calls.filter(call => call.path.startsWith('/storage/') && call.method === 'POST'),
    inserts: count('/rest/v1/applications', 'POST'),
    removals: count('/storage/', 'DELETE'),
    storedFiles,
    formText,
    saved: insert ? JSON.parse(insert.body) : null,
  };
}

test('an Active project accepts a normal submission', async t => {
  const result = await submit(t, 'success');
  assert.match(result.ui.text(), /Application submitted!/);
  assert.equal(result.uploads, 1);
  assert.equal(result.inserts, 1);
  assert.equal(result.removals, 0);
});

test('overlapping submissions upload and save the application only once', async t => {
  const result = await submit(t, 'overlapping-submit');
  assert.match(result.ui.text(), /Application submitted!/);
  assert.equal(result.uploads, 1);
  assert.equal(result.inserts, 1);
});

test('a DOCX with a generic browser MIME type uploads with the document MIME type', async t => {
  const result = await submit(t, 'docx');
  assert.equal(result.uploadRequests[0].headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.ok(result.storedFiles.has(result.saved.resume_path));
});

test('a transient Load failed error retries the upload before saving the application', async t => {
  const result = await submit(t, 'transient-upload');
  assert.equal(result.uploads, 2);
  assert.notEqual(result.uploadRequests[0].path, result.uploadRequests[1].path);
  assert.equal(result.inserts, 1);
  assert.ok(result.storedFiles.has(result.saved.resume_path));
});

test('the application never stores the applicant\'s login email, and says it stays private', async t => {
  const result = await submit(t, 'success');
  assert.ok(result.saved, 'the application was saved');
  assert.ok(!('applicant_email' in result.saved));
  assert.ok(!JSON.stringify(result.saved).includes('volunteer@example.test'));
  assert.match(result.formText, /Account email/);
  assert.match(result.formText, /not shown to the organization/);
});

test('an already closed project is rejected before uploading a resume', async t => {
  const result = await submit(t, 'closed');
  assert.ok(result.ui.text().includes(closedMessage));
  assert.equal(result.uploads, 0);
  assert.equal(result.inserts, 0);
});

test('closure during upload is confirmed and the unused resume is removed', async t => {
  const result = await submit(t, 'closed-during-upload');
  assert.ok(result.ui.text().includes(closedMessage));
  assert.equal(result.projectReads, 2);
  assert.equal(result.uploads, 1);
  assert.equal(result.removals, 1);
});

test('storage RLS errors remain upload errors even when the project is Active', async t => {
  const result = await submit(t, 'storage-denied');
  assert.match(result.ui.text(), /row-level security policy/);
  assert.ok(!result.ui.text().includes(closedMessage));
  assert.equal(result.projectReads, 1);
  assert.equal(result.inserts, 0);
});

test('application permission denial on an Active project is not labeled as closure', async t => {
  const result = await submit(t, 'insert-denied');
  assert.ok(!result.ui.text().includes(closedMessage));
  assert.ok(result.ui.text().includes(permissionError.message));
  assert.equal(result.projectReads, 2);
  assert.equal(result.removals, 1);
});

test('an unsuccessful status recheck does not claim the project is closed', async t => {
  const result = await submit(t, 'recheck-failed');
  assert.ok(!result.ui.text().includes(closedMessage));
  assert.ok(result.ui.text().includes(permissionError.message));
  assert.equal(result.removals, 1);
  assert.equal(result.ui.find(n => n.type === 'button' && n.props.type === 'submit').props.disabled, false);
});

test('initial project permission errors do not claim closure or upload a file', async t => {
  const result = await submit(t, 'project-read-denied');
  assert.match(result.ui.text(), /permission denied for table posts/);
  assert.ok(!result.ui.text().includes(closedMessage));
  assert.equal(result.uploads, 0);
});

test('duplicate submission recovery still displays the existing application', async t => {
  const result = await submit(t, 'duplicate');
  assert.match(result.ui.text(), /already applied/);
  assert.ok(!result.ui.text().includes(closedMessage));
  assert.equal(result.removals, 1);
  assert.equal(result.projectReads, 1);
});

test('when an insert saves before the response is lost, the field and uploaded resume remain linked', async t => {
  const result = await submit(t, 'lost-response-saved');
  assert.equal(result.removals, 0);
  assert.ok(result.storedFiles.has(result.saved.resume_path));
  assert.match(result.ui.text(), /Application submitted!/);
});

test('an unverifiable insert never removes its upload and explains how to check the outcome', async t => {
  const result = await submit(t, 'lost-response-unverified');
  assert.equal(result.removals, 0);
  assert.ok(result.storedFiles.has(result.saved.resume_path));
  assert.match(result.ui.text(), /Couldn't confirm your submission/);
  assert.equal(result.ui.find(n => n.type === 'textarea').props.value, 'Test answer 0');
});
