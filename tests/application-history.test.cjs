const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

// Issue #96: application milestones and decision history. Runs the real setup SQL in an
// in-memory PostgreSQL instance; no Supabase credentials are needed.
const applicationsSql = fs.readFileSync(path.join(__dirname, '../supabase/applications.sql'), 'utf8');
const historySql = fs.readFileSync(path.join(__dirname, '../supabase/application_history.sql'), 'utf8');

const volunteer = '00000000-0000-0000-0000-000000000001';
const otherVolunteer = '00000000-0000-0000-0000-000000000002';
const thirdVolunteer = '00000000-0000-0000-0000-000000000005';
const newcomer = '00000000-0000-0000-0000-000000000006';
const owner = '00000000-0000-0000-0000-000000000003';
const otherOwner = '00000000-0000-0000-0000-000000000004';
const project = '10000000-0000-0000-0000-000000000001';
const otherProject = '10000000-0000-0000-0000-000000000002';

// Existing applications (for the backfill tests), created before the history setup is run.
const existing = {
  pendingUnviewed: '20000000-0000-0000-0000-000000000001',
  pendingViewed: '20000000-0000-0000-0000-000000000002',
  approvedViewed: '20000000-0000-0000-0000-000000000003',
  approvedUnviewed: '20000000-0000-0000-0000-000000000004',
  rejectedViewed: '20000000-0000-0000-0000-000000000005',
};
const fresh = '30000000-0000-0000-0000-000000000001';
const fresh2 = '30000000-0000-0000-0000-000000000002';

async function fixture(t, { seed = false, install = true } = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.role', true), '')
    $$;
    CREATE FUNCTION public.organization_can_manage() RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT auth.uid() IS NOT NULL
    $$;
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
      SELECT string_to_array(name, '/')
    $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
    CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE TABLE public.posts (id uuid PRIMARY KEY, user_id uuid, status text, title text);
    CREATE TABLE public.applications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid, volunteer_id uuid,
      status text DEFAULT 'pending', resume_path text, created_at timestamptz DEFAULT now()
    );
    -- Supabase gives new tables to the app roles by default; the setup must take that away.
    GRANT USAGE ON SCHEMA public, auth, storage TO authenticated, anon;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    GRANT ALL ON ALL TABLES IN SCHEMA public, storage TO authenticated;
    INSERT INTO public.posts VALUES
      ('${project}', '${owner}', 'Active', 'Community tutoring website'),
      ('${otherProject}', '${otherOwner}', 'Active', 'Food bank scheduler');
  `);
  await db.exec(applicationsSql);
  if (seed) {
    await db.exec(`
      INSERT INTO public.applications (id, project_id, volunteer_id, status, created_at, viewed_at) VALUES
        ('${existing.pendingUnviewed}', '${project}', '${volunteer}', 'pending', '2026-01-01T09:00:00Z', NULL),
        ('${existing.pendingViewed}', '${project}', '${otherVolunteer}', 'pending', '2026-01-02T09:00:00Z', '2026-01-03T10:00:00Z'),
        ('${existing.approvedViewed}', '${otherProject}', '${volunteer}', 'approved', '2026-01-04T09:00:00Z', '2026-01-05T10:00:00Z'),
        ('${existing.approvedUnviewed}', '${otherProject}', '${otherVolunteer}', 'approved', '2026-01-06T09:00:00Z', NULL),
        ('${existing.rejectedViewed}', '${project}', '${thirdVolunteer}', 'rejected', '2026-01-07T09:00:00Z', '2026-01-08T10:00:00Z');
    `);
  }
  if (install) await db.exec(historySql);
  return db;
}

async function as(db, id, run, role = 'authenticated') {
  await db.exec(`SET ROLE ${role}`);
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)", [id ?? '', role]);
  try { return await run(); } finally {
    await db.exec('RESET ROLE');
    await db.exec("SELECT set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false)");
  }
}
const asAnon = (db, run) => as(db, null, run, 'anon');

const apply = (db, user, id, projectId = project) => as(db, user, () =>
  db.query("INSERT INTO public.applications (id, project_id, volunteer_id) VALUES ($1, $2, $3)", [id, projectId, user]));
const decide = (db, user, id, status) => as(db, user, async () => {
  const result = await db.query('UPDATE public.applications SET status = $2 WHERE id = $1', [id, status]);
  return result.affectedRows;
});
const markViewed = (db, user, id, value = new Date().toISOString()) => as(db, user, () =>
  db.query('UPDATE public.applications SET viewed_at = $2 WHERE id = $1', [id, value]));

// What the database holds, read as the table owner.
const stored = async (db, id) => (await db.query(
  'SELECT kind, status, occurred_at, source FROM public.application_events WHERE application_id = $1 ORDER BY seq', [id])).rows;
const trail = async (db, id) => (await stored(db, id)).map(row => `${row.kind}:${row.status}`);
const count = async db => Number((await db.query('SELECT count(*) AS n FROM public.application_events')).rows[0].n);

const history = (db, user, id) => as(db, user, async () =>
  (await db.query('SELECT * FROM public.list_application_milestones($1)', [id])).rows);
const mine = (db, user) => as(db, user, async () =>
  (await db.query('SELECT * FROM public.list_my_application_milestones()')).rows);
const feed = (db, user, cursor = null) => as(db, user, async () =>
  (await db.query('SELECT public.list_my_application_status_updates($1) AS answer', [cursor])).rows[0].answer);

const denied = { code: '42501' };

// ---- Recording ------------------------------------------------------------------------------

test('a new application records its submission with the database clock, as pending', async t => {
  const db = await fixture(t);
  const before = Date.now() - 5000;
  await apply(db, volunteer, fresh);
  const rows = await stored(db, fresh);
  assert.deepEqual(rows.map(row => [row.kind, row.status, row.source]), [['submitted', 'pending', 'recorded']]);
  assert.ok(rows[0].occurred_at.getTime() >= before && rows[0].occurred_at.getTime() <= Date.now() + 5000);
});

test('the first view is recorded once; repeated, later and cleared view writes add nothing', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await markViewed(db, owner, fresh);
  assert.deepEqual(await trail(db, fresh), ['submitted:pending', 'viewed:pending']);

  await markViewed(db, owner, fresh);                       // the same write again
  await markViewed(db, owner, fresh, '2031-05-05T00:00:00Z'); // a later time
  await markViewed(db, owner, fresh, null);                 // cleared...
  await markViewed(db, owner, fresh);                       // ...and set again
  assert.deepEqual(await trail(db, fresh), ['submitted:pending', 'viewed:pending']);
});

test('event times come from the database, not from a time a client supplied', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await markViewed(db, owner, fresh, '2001-01-01T00:00:00Z');
  await decide(db, owner, fresh, 'approved');
  for (const row of await stored(db, fresh)) {
    assert.ok(row.occurred_at.getUTCFullYear() >= 2026, `${row.kind} was dated ${row.occurred_at.toISOString()}`);
  }
});

test('decisions, repeated decisions and reversals are recorded in order', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await markViewed(db, owner, fresh);
  assert.equal(await decide(db, owner, fresh, 'approved'), 1);
  assert.equal(await decide(db, owner, fresh, 'approved'), 1); // saving the same decision again
  assert.equal(await decide(db, owner, fresh, 'pending'), 1);  // moved back to review
  assert.equal(await decide(db, owner, fresh, 'rejected'), 1);
  assert.equal(await decide(db, owner, fresh, 'approved'), 1);
  assert.deepEqual(await trail(db, fresh), [
    'submitted:pending', 'viewed:pending',
    'decision:approved', 'decision:pending', 'decision:rejected', 'decision:approved',
  ]);
  const times = (await stored(db, fresh)).map(row => row.occurred_at.getTime());
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'recorded times never go backwards');
});

test('a view and a decision saved together are recorded as a view, then a decision', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await as(db, owner, () => db.query("UPDATE public.applications SET viewed_at = now(), status = 'rejected' WHERE id = $1", [fresh]));
  assert.deepEqual(await trail(db, fresh), ['submitted:pending', 'viewed:pending', 'decision:rejected']);
});

test('two decisions saved together in one transaction are both recorded, in order, or neither is', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await db.exec(`
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true), set_config('request.jwt.claim.role', 'authenticated', true);
    UPDATE public.applications SET status = 'approved' WHERE id = '${fresh}';
    UPDATE public.applications SET status = 'rejected' WHERE id = '${fresh}';
    COMMIT;
  `);
  assert.deepEqual(await trail(db, fresh), ['submitted:pending', 'decision:approved', 'decision:rejected']);

  await db.exec(`
    BEGIN;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true), set_config('request.jwt.claim.role', 'authenticated', true);
    UPDATE public.applications SET status = 'pending', viewed_at = now() WHERE id = '${fresh}';
    ROLLBACK;
  `);
  assert.deepEqual(await trail(db, fresh), ['submitted:pending', 'decision:approved', 'decision:rejected'], 'a rolled-back change leaves no event');
  assert.equal((await db.query('SELECT status FROM public.applications WHERE id = $1', [fresh])).rows[0].status, 'rejected');
});

test('failed writes create no milestones', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await apply(db, otherVolunteer, fresh2);
  const before = await count(db);

  // An invalid status is refused by the table.
  await assert.rejects(decide(db, owner, fresh, 'maybe'), { code: '23514' });
  // Changing something owners may not change is refused by the existing protection trigger.
  await assert.rejects(as(db, owner, () => db.query("UPDATE public.applications SET status = 'approved', applicant_name = 'x' WHERE id = $1", [fresh])), denied);
  // A volunteer cannot decide their own application; the row is simply not theirs to update.
  assert.equal(await decide(db, volunteer, fresh, 'approved'), 0);
  // Another project's owner cannot either.
  assert.equal(await decide(db, otherOwner, fresh, 'approved'), 0);
  // A statement that fails after the first row changed rolls the whole statement back.
  await assert.rejects(as(db, owner, () => db.query("UPDATE public.applications SET status = CASE WHEN id = $1 THEN 'approved' ELSE 'bogus' END", [fresh])), { code: '23514' });

  assert.equal(await count(db), before);
  assert.deepEqual(await trail(db, fresh), ['submitted:pending']);
});

// ---- Reading and who may read -----------------------------------------------------------------

test('the applicant and the project owner can read an application\'s history, in order, with stable ids', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await markViewed(db, owner, fresh);
  await decide(db, owner, fresh, 'approved');

  const forApplicant = await history(db, volunteer, fresh);
  const forOwner = await history(db, owner, fresh);
  assert.deepEqual(forApplicant.map(row => `${row.kind}:${row.status}`), ['submitted:pending', 'viewed:pending', 'decision:approved']);
  assert.deepEqual(forOwner, forApplicant);
  assert.deepEqual(await history(db, volunteer, fresh), forApplicant, 'ids and order are the same on every call');
  for (const row of forApplicant) {
    assert.match(row.event_id, /^[0-9a-f-]{36}$/);
    assert.equal(row.application_id, fresh);
    assert.equal(row.source, 'recorded');
    assert.ok(row.occurred_at instanceof Date);
  }
  assert.equal(new Set(forApplicant.map(row => row.event_id)).size, 3);
});

test('nobody else can read a history, and a missing application looks the same', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await assert.rejects(history(db, otherVolunteer, fresh), denied);
  await assert.rejects(history(db, otherOwner, fresh), denied);
  await assert.rejects(history(db, volunteer, '30000000-0000-0000-0000-0000000000ff'), denied);
  await assert.rejects(asAnon(db, () => db.query('SELECT * FROM public.list_application_milestones($1)', [fresh])), denied);
  await assert.rejects(as(db, null, () => db.query('SELECT * FROM public.list_application_milestones($1)', [fresh])), denied);
});

test('a volunteer lists only their own applications\' milestones, grouped by application in order', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await apply(db, volunteer, fresh2, otherProject);
  await apply(db, otherVolunteer, '30000000-0000-0000-0000-000000000003');
  await decide(db, owner, fresh, 'approved');
  await decide(db, otherOwner, fresh2, 'rejected');
  await markViewed(db, owner, fresh);

  const rows = await mine(db, volunteer);
  assert.deepEqual([...new Set(rows.map(row => row.application_id))].sort(), [fresh, fresh2].sort());
  const sequence = rows.map(row => row.application_id);
  assert.deepEqual(sequence, [...sequence].sort(), 'grouped by application');
  assert.deepEqual(rows.filter(row => row.application_id === fresh).map(row => `${row.kind}:${row.status}`), ['submitted:pending', 'decision:approved', 'viewed:approved']);
  assert.deepEqual(rows.filter(row => row.application_id === fresh2).map(row => `${row.kind}:${row.status}`), ['submitted:pending', 'decision:rejected']);
  assert.deepEqual(await mine(db, otherVolunteer).then(list => list.length), 1);
  assert.deepEqual(await mine(db, owner), [], 'an organization has no applications of its own');
  await assert.rejects(as(db, null, () => db.query('SELECT * FROM public.list_my_application_milestones()')), denied);
  await assert.rejects(asAnon(db, () => db.query('SELECT * FROM public.list_my_application_milestones()')), denied);
});

test('clients cannot read, forge, change or delete events directly', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  for (const user of [volunteer, owner]) {
    for (const sql of [
      'SELECT * FROM public.application_events',
      `INSERT INTO public.application_events (application_id, kind, status) VALUES ('${fresh}', 'decision', 'approved')`,
      "UPDATE public.application_events SET status = 'approved'",
      'DELETE FROM public.application_events',
    ]) {
      await assert.rejects(as(db, user, () => db.query(sql)), denied, `${sql} as ${user}`);
    }
  }
  await assert.rejects(asAnon(db, () => db.query('SELECT * FROM public.application_events')), denied);
  for (const fn of ['record_application_submitted()', 'record_application_changes()']) {
    await assert.rejects(as(db, owner, () => db.query(`SELECT public.${fn}`)), denied);
  }
  assert.deepEqual(await trail(db, fresh), ['submitted:pending']);
});

test('status stays pending, approved or rejected, and the existing application columns are unchanged', async t => {
  const db = await fixture(t);
  const columns = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'applications' ORDER BY ordinal_position")).rows.map(row => row.column_name);
  assert.ok(['id', 'project_id', 'volunteer_id', 'status', 'created_at', 'viewed_at'].every(name => columns.includes(name)));
  await apply(db, volunteer, fresh);
  await assert.rejects(decide(db, owner, fresh, 'accepted'), { code: '23514' });
  await decide(db, owner, fresh, 'approved');
  assert.equal((await db.query('SELECT status FROM public.applications WHERE id = $1', [fresh])).rows[0].status, 'approved');
});

// ---- Existing records -----------------------------------------------------------------------

test('existing applications are backfilled only from fields that exist, and decision times are left unknown', async t => {
  const db = await fixture(t, { seed: true });
  const byKind = async id => Object.fromEntries((await stored(db, id)).map(row => [row.kind, row]));
  const iso = value => value?.toISOString() ?? null;

  assert.deepEqual(await trail(db, existing.pendingUnviewed), ['submitted:pending']);
  assert.deepEqual(await trail(db, existing.pendingViewed), ['submitted:pending', 'viewed:pending']);
  assert.deepEqual(await trail(db, existing.approvedViewed), ['submitted:pending', 'viewed:pending', 'decision:approved']);
  assert.deepEqual(await trail(db, existing.approvedUnviewed), ['submitted:pending', 'decision:approved']);
  assert.deepEqual(await trail(db, existing.rejectedViewed), ['submitted:pending', 'viewed:pending', 'decision:rejected']);

  const approved = await byKind(existing.approvedViewed);
  assert.equal(iso(approved.submitted.occurred_at), '2026-01-04T09:00:00.000Z');
  assert.equal(iso(approved.viewed.occurred_at), '2026-01-05T10:00:00.000Z');
  assert.equal(approved.decision.occurred_at, null, 'no approval time is invented');
  assert.notEqual(iso(approved.decision.occurred_at), iso(approved.submitted.occurred_at), 'and it is not the submission time');
  for (const id of Object.values(existing)) {
    for (const row of await stored(db, id)) assert.equal(row.source, 'backfilled');
  }
  assert.equal((await byKind(existing.approvedUnviewed)).viewed, undefined, 'no first view is invented');
});

test('existing history continues correctly: new decisions are recorded after the backfilled ones', async t => {
  const db = await fixture(t, { seed: true });
  await decide(db, owner, existing.pendingUnviewed, 'approved');
  await decide(db, otherOwner, existing.approvedViewed, 'pending'); // a reversal of an old approval
  assert.deepEqual(await trail(db, existing.pendingUnviewed), ['submitted:pending', 'decision:approved']);
  assert.deepEqual(await trail(db, existing.approvedViewed), ['submitted:pending', 'viewed:pending', 'decision:approved', 'decision:pending']);

  const rows = await history(db, volunteer, existing.approvedViewed);
  assert.deepEqual(rows.map(row => [row.kind, row.status, row.source, row.occurred_at === null]), [
    ['submitted', 'pending', 'backfilled', false],
    ['viewed', 'pending', 'backfilled', false],
    ['decision', 'approved', 'backfilled', true],
    ['decision', 'pending', 'recorded', false],
  ]);
});

test('running the setup again changes nothing and leaves one of each trigger', async t => {
  const db = await fixture(t, { seed: true });
  await apply(db, newcomer, fresh);
  await markViewed(db, owner, fresh);
  await decide(db, owner, fresh, 'approved');
  const snapshot = (await db.query('SELECT id, application_id, kind, status, occurred_at, source, txid FROM public.application_events ORDER BY seq')).rows;

  await db.exec(historySql);
  await db.exec(historySql);
  assert.deepEqual((await db.query('SELECT id, application_id, kind, status, occurred_at, source, txid FROM public.application_events ORDER BY seq')).rows, snapshot);
  const triggers = (await db.query("SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.applications'::regclass AND NOT tgisinternal ORDER BY tgname")).rows.map(row => row.tgname);
  assert.deepEqual(triggers, ['applications_protect_review_columns', 'applications_record_changes', 'applications_record_submitted']);

  await decide(db, owner, fresh, 'rejected');
  assert.deepEqual(await trail(db, fresh), ['submitted:pending', 'viewed:pending', 'decision:approved', 'decision:rejected']);
});

test('a decision made while the setup was missing is picked up by re-running it, without a made-up time', async t => {
  const db = await fixture(t, { install: false });
  await db.exec(`INSERT INTO public.applications (id, project_id, volunteer_id, status, created_at) VALUES ('${fresh}', '${project}', '${volunteer}', 'approved', '2026-02-02T00:00:00Z')`);
  await db.exec(historySql);
  const rows = await stored(db, fresh);
  assert.deepEqual(rows.map(row => `${row.kind}:${row.status}`), ['submitted:pending', 'decision:approved']);
  assert.equal(rows[1].occurred_at, null);
});

// ---- The status feed (banners) ----------------------------------------------------------------

test('a first visit gets a position and no events; later events arrive once, in order, with the project title', async t => {
  const db = await fixture(t, { seed: true });
  const first = await feed(db, volunteer);
  assert.deepEqual(first.events, []);
  assert.match(first.next_cursor, /^v1\.\d+\.\d+$/);

  assert.deepEqual(await feed(db, volunteer, first.next_cursor), { next_cursor: first.next_cursor, events: [] }, 'nothing new: the same cursor');

  await markViewed(db, owner, existing.pendingUnviewed);
  await decide(db, owner, existing.pendingUnviewed, 'approved');
  const page = await feed(db, volunteer, first.next_cursor);
  assert.deepEqual(page.events.map(event => [event.kind, event.status, event.application_id, event.project_title]), [
    ['viewed', 'pending', existing.pendingUnviewed, 'Community tutoring website'],
    ['decision', 'approved', existing.pendingUnviewed, 'Community tutoring website'],
  ]);
  for (const event of page.events) assert.match(event.event_id, /^[0-9a-f-]{36}$/);
  assert.notEqual(page.next_cursor, first.next_cursor);

  const after = await feed(db, volunteer, page.next_cursor);
  assert.deepEqual(after, { next_cursor: page.next_cursor, events: [] }, 'each event is delivered once');
  await decide(db, owner, existing.pendingUnviewed, 'pending'); // a reversal is an event too
  const reversal = await feed(db, volunteer, page.next_cursor);
  assert.deepEqual(reversal.events.map(event => [event.kind, event.status]), [['decision', 'pending']]);
});

test('the feed never offers history from before the setup, submissions, or anyone else\'s events', async t => {
  const db = await fixture(t, { seed: true });
  await apply(db, newcomer, fresh);
  await apply(db, thirdVolunteer, fresh2, otherProject);
  const baseline = await feed(db, newcomer);
  await decide(db, otherOwner, fresh2, 'approved');      // someone else's application
  await decide(db, owner, fresh, 'rejected');            // the caller's
  const page = await feed(db, newcomer, baseline.next_cursor);
  assert.deepEqual(page.events.map(event => [event.application_id, event.kind, event.status]), [[fresh, 'decision', 'rejected']]);

  const fromStart = await feed(db, newcomer, 'v1.0.0');
  assert.deepEqual(fromStart.events.map(event => event.kind), ['decision'], 'no submission events');
  // The seeded volunteer has backfilled approvals and views, but none of them are new updates.
  assert.deepEqual((await feed(db, volunteer, 'v1.0.0')).events, []);
});

test('a cursor only says where to start: it never lets someone read another account\'s events', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  await decide(db, owner, fresh, 'approved');
  assert.deepEqual((await feed(db, otherVolunteer, 'v1.0.0')).events, []);
  assert.deepEqual((await feed(db, owner, 'v1.0.0')).events, []);
  assert.equal((await feed(db, volunteer, 'v1.0.0')).events.length, 1);
  await assert.rejects(as(db, null, () => db.query("SELECT public.list_my_application_status_updates(NULL)")), denied);
  await assert.rejects(asAnon(db, () => db.query("SELECT public.list_my_application_status_updates(NULL)")), denied);
});

test('malformed cursors are rejected so the client can retry without moving', async t => {
  const db = await fixture(t);
  for (const bad of ['', 'abc', 'v2.1.1', 'v1.1', 'v1.-1.0', "v1.1.1; select 1", 'v1.99999999999999999999.1']) {
    await assert.rejects(feed(db, volunteer, bad), { code: '22023' }, bad);
  }
});

test('the feed returns at most 25 events per page, oldest first, with no gaps or repeats', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  const baseline = await feed(db, volunteer);
  for (let i = 0; i < 29; i += 1) await decide(db, owner, fresh, i % 2 === 0 ? 'approved' : 'pending');

  const seen = [];
  let cursor = baseline.next_cursor;
  const sizes = [];
  for (let guard = 0; guard < 6; guard += 1) {
    const page = await feed(db, volunteer, cursor);
    if (page.events.length === 0) { assert.equal(page.next_cursor, cursor); break; }
    sizes.push(page.events.length);
    seen.push(...page.events);
    cursor = page.next_cursor;
  }
  assert.deepEqual(sizes, [25, 4]);
  assert.equal(new Set(seen.map(event => event.event_id)).size, 29);
  assert.deepEqual(seen.map(event => event.status), Array.from({ length: 29 }, (_, i) => (i % 2 === 0 ? 'approved' : 'pending')));
});

test('events from a transaction that has not finished are held back, and nothing that finishes late is skipped', async t => {
  const db = await fixture(t);
  await apply(db, volunteer, fresh);
  const baseline = await feed(db, volunteer);
  await decide(db, owner, fresh, 'approved');
  const first = await feed(db, volunteer, baseline.next_cursor);
  assert.equal(first.events.length, 1);
  const firstTxid = Number((await db.query("SELECT txid FROM public.application_events WHERE kind = 'decision'")).rows[0].txid);

  // An event whose transaction is still running: its txid is not below the oldest running one.
  const horizon = Number((await db.query('SELECT pg_snapshot_xmin(pg_current_snapshot())::text::bigint AS h')).rows[0].h);
  await db.query(`INSERT INTO public.application_events (application_id, kind, status, occurred_at, txid)
                  VALUES ($1, 'decision', 'rejected', now(), $2)`, [fresh, horizon + 1000]);
  assert.deepEqual(await feed(db, volunteer, first.next_cursor), { next_cursor: first.next_cursor, events: [] }, 'held back, and the cursor does not move past it');

  // Once its transaction has finished it sorts after everything already delivered.
  await db.query("UPDATE public.application_events SET txid = $1 WHERE status = 'rejected'", [firstTxid + 1]);
  await decide(db, owner, fresh, 'pending'); // more activity moves the horizon on
  const later = await feed(db, volunteer, first.next_cursor);
  assert.deepEqual(later.events.map(event => event.status), ['rejected', 'pending']);
});
