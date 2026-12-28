const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase', name), 'utf8');
const id = (suffix) => `00000000-0000-0000-0000-${String(suffix).padStart(12, '0')}`;
const legacy = id(1), organizer = id(2), reviewer = id(3), volunteer = id(4), impact = id(5), admin = id(6), unverified = id(7);
const project = id(100), application = id(101), clientMessage = id(102);
const forbidden = (error) => error.code === '42501';
const stale = (error) => error.code === '55000';
const invalid = (error) => error.code === '22023';

async function fixture(t, preserveExisting = true) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
      SELECT current_setting('request.jwt.claim.role', true)
    $$;
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
      SELECT string_to_array(name, '/')
    $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb, raw_app_meta_data jsonb);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, role text, contact_email text, share_contact_email boolean);
    CREATE TABLE public.posts (id uuid PRIMARY KEY, user_id uuid, status text, title text, organization_name text);
    CREATE TABLE public.applications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid, volunteer_id uuid, status text,
      resume_path text, created_at timestamptz DEFAULT now()
    );
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
    CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
    CREATE POLICY posts_read ON public.posts FOR SELECT TO authenticated, anon
      USING (status = 'Active' OR user_id = auth.uid());
    CREATE POLICY posts_write ON public.posts FOR ALL TO authenticated
      USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
    GRANT USAGE ON SCHEMA public, auth, storage TO authenticated, anon, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, anon;
    GRANT ALL ON ALL TABLES IN SCHEMA public, storage TO authenticated;
    GRANT SELECT ON public.posts TO anon;
  `);
  for (const script of ['profiles_signup.sql', 'nonprofit_settings.sql', 'applications.sql', 'organization_approval.sql',
    'conversations.sql', 'application_history.sql', 'contact_email_preferences.sql', 'project_outcomes.sql',
    'notification_email_jobs.sql']) {
    await db.exec(sql(script));
  }
  await db.exec(sql('organization_approval.sql'));
  await db.exec(sql('notification_email_jobs.sql'));

  async function addAccount(account, email, role, verified = true) {
    await db.query('INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data) VALUES ($1,$2,$3,$4)', [
      account, email, verified ? new Date().toISOString() : null, JSON.stringify({ role }),
    ]);
  }
  await addAccount(legacy, 'legacy@example.test', 'nonprofit');
  await addAccount(volunteer, 'volunteer@example.test', 'volunteer');
  await addAccount(reviewer, 'reviewer@example.test', 'volunteer');
  await addAccount(impact, 'impact@example.test', 'volunteer');
  await addAccount(admin, 'admin@example.test', 'volunteer');
  await db.query('INSERT INTO public.organization_review_staff VALUES ($1, true)', [admin]);
  if (preserveExisting) await db.exec(sql('activate_organization_approval.sql'));
  else await db.query('SELECT public.activate_organization_approval(false)');
  await addAccount(organizer, 'organizer@example.test', 'nonprofit');
  await addAccount(unverified, 'unverified@example.test', 'nonprofit', false);
  return db;
}

async function asRole(db, role, account, run) {
  await db.exec(`SET ROLE ${role}`);
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)", [account, role]);
  try {
    return await run();
  } finally {
    await db.exec("RESET ROLE; RESET request.jwt.claim.sub; RESET request.jwt.claim.role;");
  }
}
const as = (db, account, run) => asRole(db, 'authenticated', account, run);
const status = async (db) => (await db.query('SELECT public.my_organization_registration() AS value')).rows[0].value;
const register = (db, email = 'organizer@example.test', revision = null, name = 'Community Center') => db.query(
  'SELECT public.submit_organization_registration($1,$2,$3,$4,$5,$6)',
  [name, 'https://community.example.test', 'Helps local families', 'Organizer Name', email, revision],
);
const decision = (db, revision, value, message = '') => db.query(
  'SELECT public.decide_organization_request($1,$2,$3,$4,$5)',
  [organizer, revision, value, message, 'Private reviewer notes'],
);
const manageReviewer = (db, enabled) => db.query('SELECT public.set_organization_reviewer($1,$2)', [reviewer, enabled]);
const seedProject = (db, owner) => db.query('INSERT INTO public.posts VALUES ($1,$2,$3,$4,$5)',
  [project, owner, 'Active', 'Local tutoring', 'Community Center']);

test('the same saved message reaches only the other participant by email and push, subject to current access', async t => {
  const db = await fixture(t);
  await db.exec(sql('message_push.sql'));
  await seedProject(db, legacy);
  await db.query("INSERT INTO public.applications (id, project_id, volunteer_id, status) VALUES ($1,$2,$3,'pending')",
    [application, project, volunteer]);
  const devices = new Map();
  for (const account of [legacy, volunteer, reviewer]) {
    const { rows } = await as(db, account, () => db.query(
      'SELECT public.register_message_push_subscription($1,$2,$3) AS id',
      ['https://fcm.googleapis.com/fcm/send/' + account, 'B' + 'a'.repeat(86), 'b'.repeat(22)]));
    devices.set(account, rows[0].id);
  }
  const send = (account, token) => as(db, account, () => db.query(
    'SELECT * FROM public.send_application_message($1,$2,$3)', [application, 'Private message', token]));
  const claim = () => asRole(db, 'service_role', '', async () => ({
    email: (await db.query('SELECT * FROM public.claim_notification_email_jobs()')).rows,
    push: (await db.query('SELECT * FROM public.claim_message_push_deliveries()')).rows,
  }));
  await send(volunteer, clientMessage);
  await send(volunteer, clientMessage);
  await db.query('DELETE FROM public.organization_legacy_access WHERE user_id=$1', [legacy]);
  assert.deepEqual(await claim(), { email: [], push: [] });
  await db.query('INSERT INTO public.organization_legacy_access (user_id) VALUES ($1)', [legacy]);
  const first = await claim();
  assert.deepEqual(first.email.map(j => j.recipient_id), [legacy]);
  assert.deepEqual(first.push.map(j => j.subscription_id), [devices.get(legacy)]);
  assert.equal(first.push[0].application_id, application);
  assert.equal(first.email[0].application_id, application);
  await db.query('DELETE FROM public.organization_legacy_access WHERE user_id=$1', [legacy]);
  const [job] = first.email;
  assert.equal((await db.query('SELECT public.start_notification_email($1,$2) AS ok', [job.id, job.lease])).rows[0].ok, false);
  await db.query('INSERT INTO public.organization_legacy_access (user_id) VALUES ($1)', [legacy]);
  await send(legacy, id(103));
  const second = await claim();
  assert.deepEqual(second.email.map(j => j.recipient_id), [volunteer]);
  assert.deepEqual(second.push.map(j => j.subscription_id), [devices.get(volunteer)]);
  assert.deepEqual(await claim(), { email: [], push: [] });
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.messages')).rows[0].n, 2);
});

test('registration, reviewer permissions, decisions and corrections use separate accounts', async (t) => {
  const db = await fixture(t);
  await as(db, legacy, async () => assert.equal((await status(db)).can_manage, true));
  await as(db, unverified, async () => assert.rejects(register(db, 'unverified@example.test'), invalid));
  await as(db, organizer, async () => {
    assert.equal((await status(db)).can_manage, false);
    await assert.rejects(register(db, 'different@example.test'), invalid);
    await register(db);
    await register(db);
    await assert.rejects(register(db, 'organizer@example.test', null, 'Different'), stale);
    assert.equal((await status(db)).request.revision, 1);
    await assert.rejects(db.query('SELECT * FROM public.organization_requests'), forbidden);
  });
  for (const account of [volunteer, organizer, impact]) {
    await as(db, account, async () => {
      await assert.rejects(db.query("SELECT * FROM public.list_organization_requests('pending')"), forbidden);
      await assert.rejects(db.query('SELECT public.get_organization_request($1)', [organizer]), forbidden);
      await assert.rejects(manageReviewer(db, true), forbidden);
    });
  }
  await as(db, admin, () => manageReviewer(db, true));
  await as(db, reviewer, async () => {
    const queue = await db.query("SELECT * FROM public.list_organization_requests('pending')");
    assert.equal(queue.rows[0].organization_name, 'Community Center');
    assert.equal('work_email' in queue.rows[0], false);
    await assert.rejects(decision(db, 1, 'declined'), invalid);
    await decision(db, 1, 'declined', 'Please update the public reference.');
    await assert.rejects(decision(db, 1, 'approved'), stale);
  });
  await as(db, organizer, async () => {
    const { request } = await status(db);
    assert.equal(request.status, 'declined');
    assert.equal(request.decision_message, 'Please update the public reference.');
    assert.equal('internal_notes' in request || 'decided_by' in request, false);
    await register(db, 'organizer@example.test', request.revision, 'Community Learning Center');
    const corrected = (await status(db)).request;
    assert.equal(corrected.status, 'declined');
    assert.equal(corrected.needs_review, true);
  });
  await as(db, reviewer, async () => {
    const detail = (await db.query('SELECT public.get_organization_request($1) AS value', [organizer])).rows[0].value;
    assert.equal(detail.decisions[0].reviewer_email, 'reviewer@example.test');
    assert.equal(detail.decisions[0].internal_notes, 'Private reviewer notes');
    await decision(db, detail.revision, 'approved');
  });
  await as(db, organizer, async () => assert.equal((await status(db)).can_manage, true));
  await as(db, admin, () => manageReviewer(db, false));
  await as(db, reviewer, async () => assert.rejects(db.query('SELECT public.get_organization_request($1)', [organizer]), forbidden));
  const jobs = await asRole(db, 'service_role', '', () => db.query('SELECT * FROM public.claim_notification_email_jobs()'));
  assert.deepEqual(jobs.rows.map(({ recipient_id, decision_status }) => [recipient_id, decision_status]), [[organizer, 'approved']]);
});

test('the rollout exempts only existing organizations and current HSF staff can approve others', async t => {
  const db = await fixture(t);
  await db.exec(sql('activate_organization_approval.sql'));
  const permissions = async () => (await db.query('SELECT public.my_organization_review_permissions() AS value')).rows[0].value;
  await as(db, legacy, async () => {
    assert.equal((await status(db)).can_manage, true);
    assert.equal((await permissions()).registration, false);
    await assert.rejects(register(db, 'legacy@example.test'), forbidden);
  });
  await db.query(`UPDATE auth.users SET raw_user_meta_data = raw_user_meta_data || '{"hsf_impact_admin":true}'::jsonb WHERE id=$1`, [organizer]);
  await as(db, organizer, async () => {
    assert.equal((await status(db)).can_manage, false);
    assert.equal((await permissions()).registration, true);
    assert.equal((await permissions()).reviewer, false);
    assert.equal((await permissions()).impact, false);
    await assert.rejects(seedProject(db, organizer), forbidden);
    await register(db);
  });
  await db.query(`UPDATE auth.users SET raw_app_meta_data='{"hsf_impact_admin":true}' WHERE id IN ($1,$2)`, [impact, organizer]);
  await as(db, organizer, () => assert.rejects(decision(db, 1, 'approved'), forbidden));
  await as(db, impact, async () => {
    assert.equal((await permissions()).reviewer, true);
    assert.equal((await permissions()).impact, true);
    assert.equal((await permissions()).admin, false);
    await assert.rejects(manageReviewer(db, true), forbidden);
    assert.equal((await db.query("SELECT * FROM public.list_organization_requests('pending')")).rows.length, 1);
    const detail = (await db.query('SELECT public.get_organization_request($1) AS value', [organizer])).rows[0].value;
    await decision(db, detail.revision, 'approved');
  });
  await as(db, organizer, () => seedProject(db, organizer));
  await db.query("UPDATE auth.users SET raw_app_meta_data='{}' WHERE id=$1", [impact]);
  await as(db, impact, async () => {
    assert.equal((await permissions()).reviewer, false);
    await assert.rejects(db.query('SELECT public.get_organization_request($1)', [organizer]), forbidden);
    await assert.rejects(decision(db, 1, 'approved'), forbidden);
  });
});

test('the rollout preserves listings and restricts organization actions until approved', async (t) => {
  const db = await fixture(t, false);
  await as(db, legacy, async () => assert.equal((await status(db)).can_manage, false));
  await assert.rejects(db.query('SELECT public.activate_organization_approval(true)'), /different rollout choice/);
  await as(db, organizer, async () => assert.rejects(seedProject(db, organizer), forbidden));
  await seedProject(db, organizer);
  await db.query("INSERT INTO public.applications (id, project_id, volunteer_id, status, resume_path) VALUES ($1,$2,$3,'pending',$4)",
    [application, project, volunteer, `${volunteer}/resume.pdf`]);
  await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('resumes',$1)", [`${volunteer}/resume.pdf`]);
  const messages = () => db.query('SELECT * FROM public.send_application_message($1,$2,$3)', [application, 'Hello', clientMessage]);
  await asRole(db, 'anon', '', async () => assert.equal((await db.query('SELECT * FROM public.posts')).rows.length, 1));
  await as(db, organizer, async () => {
    await register(db);
    assert.equal((await db.query("UPDATE public.posts SET status = 'Draft' RETURNING id")).rows.length, 0);
    const reviewed = await db.query("UPDATE public.applications SET status = 'approved' RETURNING id");
    assert.equal(reviewed.rows.length, 0);
    assert.equal((await db.query('SELECT id FROM public.applications')).rows.length, 0);
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 0);
    await assert.rejects(messages(), forbidden);
    await assert.rejects(db.query('SELECT * FROM public.list_application_milestones($1)', [application]), forbidden);
    await assert.rejects(db.query('SELECT public.save_my_completed_project_outcome($1,true)', [project]), forbidden);
  });
  await as(db, volunteer, async () => {
    assert.equal((await db.query('SELECT id FROM public.applications')).rows.length, 1);
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 1);
    assert.equal((await db.query('SELECT * FROM public.list_application_milestones($1)', [application])).rows.length, 1);
  });
  await as(db, admin, () => decision(db, 1, 'approved'));
  await as(db, organizer, async () => {
    assert.equal((await db.query('SELECT id FROM public.applications')).rows.length, 1);
    assert.equal((await db.query('SELECT * FROM storage.objects')).rows.length, 1);
    assert.equal((await db.query("UPDATE public.posts SET status = 'Closed' RETURNING id")).rows.length, 1);
    assert.equal((await db.query('SELECT public.save_my_completed_project_outcome($1,true) AS answer', [project])).rows[0].answer, true);
    assert.equal((await db.query("UPDATE public.applications SET status = 'approved' RETURNING id")).rows.length, 1);
    await messages();
    await messages();
    await assert.rejects(db.query('SELECT * FROM public.claim_notification_email_jobs()'), forbidden);
  });
  await asRole(db, 'service_role', '', async () => {
    const jobs = await db.query('SELECT * FROM public.claim_notification_email_jobs()');
    const messages = jobs.rows.filter((job) => job.application_id);
    assert.deepEqual(messages.map((job) => [job.application_id, job.recipient_id, job.project_title]), [[application, volunteer, 'Local tutoring']]);
    const job = messages[0];
    assert.equal((await db.query('SELECT public.start_notification_email($1,$2) AS started', [job.id, job.lease])).rows[0].started, true);
    assert.equal((await db.query('SELECT public.start_notification_email($1,$2) AS started', [job.id, job.lease])).rows[0].started, false);
    await db.query("SELECT public.finish_notification_email($1,$2,'retry')", [job.id, job.lease]);
    assert.deepEqual((await db.query('SELECT * FROM public.claim_notification_email_jobs()')).rows, []);
  });
  await db.query("UPDATE public.notification_email_jobs SET available_at = now() - interval '1 minute' WHERE message_id IS NOT NULL");
  await asRole(db, 'service_role', '', async () => {
    const [{ id: jobId, lease }] = (await db.query('SELECT * FROM public.claim_notification_email_jobs()')).rows;
    await db.query('SELECT public.start_notification_email($1,$2)', [jobId, lease]);
    await db.query("SELECT public.finish_notification_email($1,$2,'uncertain')", [jobId, lease]);
    assert.deepEqual((await db.query('SELECT * FROM public.claim_notification_email_jobs()')).rows, []);
  });
  assert.equal((await db.query('SELECT count(*)::int AS count FROM public.messages')).rows[0].count, 1);
});
