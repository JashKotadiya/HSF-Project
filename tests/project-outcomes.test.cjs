const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const sql = fs.readFileSync(path.join(__dirname, '../supabase/project_outcomes.sql'), 'utf8');
const organization = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const staff = '00000000-0000-4000-8000-000000000003';
const forbidden = { code: '42501' };
const consultations = fs.readFileSync(path.join(__dirname, '../supabase/consultations.sql'), 'utf8');

async function fixture(t, projectIdType = 'bigint') {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table auth.users (id uuid primary key, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
    create table public.posts (id ${projectIdType} primary key, user_id uuid, status text);
    insert into auth.users values
      ('${organization}', '{}', '{}'),
      ('${other}', '{}', '{"hsf_impact_admin":true}'),
      ('${staff}', '{"hsf_impact_admin":true}', '{}');
  `);
  await db.exec(sql);
  return db;
}

async function asUser(db, id, operation) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id ?? '']);
  await db.exec(id ? 'set role authenticated' : 'set role anon');
  try {
    return await operation();
  } finally {
    await db.exec('reset role');
  }
}

const save = (db, user, project, useful) => asUser(db, user, async () => {
  const { rows } = await db.query('select public.save_my_completed_project_outcome($1, $2) as answer', [project, useful]);
  return rows[0].answer;
});
const read = (db, user, project) => asUser(db, user, async () => {
  const { rows } = await db.query('select public.get_my_completed_project_outcome($1) as answer', [project]);
  return rows[0].answer;
});
const report = (db, user) => asUser(db, user, async () => {
  const { rows } = await db.query('select * from public.get_project_outcome_metrics()');
  return Object.values(rows[0]).map(Number);
});

test('consultations count once per completed session, separately from completed projects', async t => {
  const db = await fixture(t);
  await db.exec(consultations);
  const total = user => asUser(db, user, async () => Number((await db.query(
    'select public.get_completed_consultations() as n')).rows[0].n));
  const record = (user, ref, done) => asUser(db, user, async () => Number((await db.query(
    'select public.save_consultation($1, $2) as n', [ref, done])).rows[0].n));

  assert.equal(await total(staff), 0);
  for (const user of [null, organization, other]) {
    await assert.rejects(total(user), forbidden);
    await assert.rejects(record(user, 'HSF-1', true), forbidden);
  }
  await assert.rejects(asUser(db, staff, () => db.query('select * from public.hsf_consultations')), forbidden);
  for (const ref of [null, '', 'name@example.test', 'HSF-01']) {
    await assert.rejects(record(staff, ref, true), { code: '22023' });
  }
  assert.equal(await record(staff, 'HSF-1', false), 0);
  assert.equal(await record(staff, 'HSF-1', true), 1);
  assert.equal(await record(staff, ' hsf-1 ', true), 1);
  assert.equal(await record(staff, 'HSF-2', true), 2);
  assert.equal(await record(staff, 'HSF-2', false), 1);
  await db.query("insert into public.posts values (1, $1, 'Closed')", [organization]);
  await db.exec(consultations);
  assert.equal(await total(staff), 1);
  assert.deepEqual(await report(db, staff), [1, 0, 0]);
  await db.query("update auth.users set raw_app_meta_data = '{}' where id = $1", [staff]);
  await assert.rejects(record(staff, 'HSF-1', false), forbidden);
  await assert.rejects(total(staff), forbidden);
});

test('reports distinguish no data, unanswered projects, yes, and no', async t => {
  const db = await fixture(t);
  assert.deepEqual(await report(db, staff), [0, 0, 0]);

  await db.query(`
    insert into public.posts values
      (1, $1, 'Closed'), (2, $1, 'Closed'), (3, $1, 'Closed'), (4, $1, 'Active'), (5, $1, 'Draft')
  `, [organization]);
  assert.deepEqual(await report(db, staff), [3, 0, 0]);
  assert.equal(await read(db, organization, '3'), null);

  assert.equal(await save(db, organization, '1', true), true);
  assert.equal(await save(db, organization, '2', false), false);
  assert.equal(await read(db, organization, '2'), false);
  assert.deepEqual(await report(db, staff), [3, 2, 1]);

  assert.equal(await save(db, organization, '1', false), false);
  assert.deepEqual(await report(db, staff), [3, 2, 0]);
  await db.exec(sql);
  assert.deepEqual(await report(db, staff), [3, 2, 0]);
});

test('the documented example gives 5 useful outcomes and 6 of 10 responses', async t => {
  const db = await fixture(t);
  await db.query("insert into public.posts select n, $1, 'Closed' from generate_series(1, 10) n", [organization]);
  for (const project of ['1', '2', '3', '4', '5']) await save(db, organization, project, true);
  await save(db, organization, '6', false);
  assert.deepEqual(await report(db, staff), [10, 6, 5]);
});

test('the current owner can answer for completed projects and staff permissions are enforced in the database', async t => {
  const db = await fixture(t, 'uuid');
  const closed = '10000000-0000-4000-8000-000000000001';
  const active = '10000000-0000-4000-8000-000000000002';
  await db.query("insert into public.posts values ($1, $3, 'Closed'), ($2, $3, 'Active')", [closed, active, organization]);
  await assert.rejects(save(db, organization, active, true), forbidden);
  await assert.rejects(save(db, organization, closed, null), { code: '22023' });
  await assert.rejects(save(db, other, closed, true), forbidden);
  await assert.rejects(read(db, other, closed), forbidden);
  await assert.rejects(report(db, other), forbidden);
  await assert.rejects(report(db, null), forbidden);
  await assert.rejects(asUser(db, organization, () => db.query('select * from public.project_outcomes')), forbidden);

  await save(db, organization, closed, true);
  await db.query("update public.posts set status = 'Active' where id = $1", [closed]);
  assert.deepEqual(await report(db, staff), [0, 0, 0]);
  await db.query("update public.posts set status = 'Closed', user_id = $2 where id = $1", [closed, other]);
  assert.deepEqual(await report(db, staff), [1, 0, 0]);
  assert.equal(await read(db, other, closed), null);
  await save(db, other, closed, false);
  assert.deepEqual(await report(db, staff), [1, 1, 0]);

  await db.query('delete from public.posts where id = $1', [closed]);
  assert.equal((await db.query('select * from public.project_outcomes')).rows.length, 0);
  await db.query("update auth.users set raw_app_meta_data = '{}' where id = $1", [staff]);
  await assert.rejects(report(db, staff), forbidden);
});
