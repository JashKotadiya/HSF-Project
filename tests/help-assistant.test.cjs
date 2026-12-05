const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const setupSql = fs.readFileSync(path.join(__dirname, '../supabase/help_assistant.sql'), 'utf8');

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  `);
  await db.exec(setupSql);
  return db;
}

const take = async (db, scope, limit) =>
  (await db.query('select public.help_assistant_take($1, $2) as allowed', [scope, limit])).rows[0].allowed;
const count = async (db, scope) =>
  (await db.query('select count from public.help_assistant_usage where scope = $1', [scope])).rows[0]?.count;

test('the script is safe to run twice and keeps existing counts', async t => {
  const db = await fixture(t);
  assert.equal(await take(db, 'user:a:2026-11-20', 5), true);
  await db.exec(setupSql);
  assert.equal(await count(db, 'user:a:2026-11-20'), 1);
});

test('uses are allowed up to the limit and refused after it', async t => {
  const db = await fixture(t);
  const results = [];
  for (let i = 0; i < 5; i++) results.push(await take(db, 'user:a:2026-11-20', 3));
  assert.deepEqual(results, [true, true, true, false, false]);
  assert.equal(await count(db, 'user:a:2026-11-20'), 3, 'refused attempts are not counted');
});

test('each scope has its own count, so people and days do not affect each other', async t => {
  const db = await fixture(t);
  assert.equal(await take(db, 'user:a:2026-11-20', 1), true);
  assert.equal(await take(db, 'user:a:2026-11-20', 1), false);
  assert.equal(await take(db, 'user:b:2026-11-20', 1), true);
  assert.equal(await take(db, 'user:a:2026-11-21', 1), true);
  assert.equal(await take(db, 'global:2026-11-20', 1), true);
});

test('a limit of zero, a negative limit, or no limit refuses everything and records nothing', async t => {
  const db = await fixture(t);
  for (const limit of [0, -5, null]) assert.equal(await take(db, 'user:a:2026-11-20', limit), false);
  assert.equal(await count(db, 'user:a:2026-11-20'), undefined);
});

test('simultaneous uses cannot go past the limit', async t => {
  const db = await fixture(t);
  const results = await Promise.all(Array.from({ length: 12 }, () => take(db, 'global:2026-11-20', 4)));
  assert.equal(results.filter(Boolean).length, 4);
  assert.equal(await count(db, 'global:2026-11-20'), 4);
});

test('only counters are stored: no question, answer, or user details', async t => {
  const db = await fixture(t);
  const columns = (await db.query(`select column_name from information_schema.columns where table_name = 'help_assistant_usage' order by column_name`)).rows.map(row => row.column_name);
  assert.deepEqual(columns, ['count', 'created_at', 'scope']);
});

test('visitors and signed-in users cannot read, change, or use the counter; only the service role can', async t => {
  const db = await fixture(t);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    try {
      await assert.rejects(db.query('select * from public.help_assistant_usage'), role);
      await assert.rejects(db.query(`insert into public.help_assistant_usage (scope, count) values ('x', 0)`), role);
      await assert.rejects(db.query(`update public.help_assistant_usage set count = 0`), role);
      await assert.rejects(db.query(`select public.help_assistant_take('user:x:2026-11-20', 100)`), role);
    } finally {
      await db.exec('RESET ROLE');
    }
  }
  await db.exec('SET ROLE service_role');
  try {
    assert.equal((await db.query(`select public.help_assistant_take('user:x:2026-11-20', 100) as allowed`)).rows[0].allowed, true);
  } finally {
    await db.exec('RESET ROLE');
  }
});

// ---- Paired limit (issue #131) ----------------------------------------------------------------

const pair = async (db, userScope, userLimit, globalScope, globalLimit) =>
  (await db.query('select public.help_assistant_take_pair($1, $2, $3, $4) as result',
    [userScope, userLimit, globalScope, globalLimit])).rows[0].result;

test('the handler calls a pair function that the setup installs, with the same argument names and results', async t => {
  const db = await fixture(t);
  const handler = fs.readFileSync(path.join(__dirname, '../supabase/functions/help-assistant/index.ts'), 'utf8');
  const call = handler.match(/rpc\("help_assistant_take_pair",\s*\{([^}]*)\}/);
  assert.ok(call, 'the handler calls help_assistant_take_pair');
  const sent = [...call[1].matchAll(/(p_\w+)\s*:/g)].map(match => match[1]);
  const installed = (await db.query(
    `select proargnames, prorettype::regtype::text as returns from pg_proc
     where proname = 'help_assistant_take_pair' and pronamespace = 'public'::regnamespace`)).rows;
  assert.equal(installed.length, 1);
  assert.deepEqual([...installed[0].proargnames].sort(), [...sent].sort());
  assert.equal(installed[0].returns, 'text');
  for (const result of ['ok', 'user_limit', 'global_limit']) assert.ok(handler.includes(`"${result}"`), result);
});

test('a paired use counts once against the person and once against the whole site', async t => {
  const db = await fixture(t);
  assert.equal(await pair(db, 'user:a:2026-11-20', 3, 'global:2026-11-20', 10), 'ok');
  assert.equal(await pair(db, 'user:b:2026-11-20', 3, 'global:2026-11-20', 10), 'ok');
  assert.equal(await count(db, 'user:a:2026-11-20'), 1);
  assert.equal(await count(db, 'user:b:2026-11-20'), 1);
  assert.equal(await count(db, 'global:2026-11-20'), 2);
});

test('the person\'s limit refuses with user_limit and does not use up the site-wide count', async t => {
  const db = await fixture(t);
  assert.equal(await pair(db, 'user:a:2026-11-20', 2, 'global:2026-11-20', 10), 'ok');
  assert.equal(await pair(db, 'user:a:2026-11-20', 2, 'global:2026-11-20', 10), 'ok');
  assert.equal(await pair(db, 'user:a:2026-11-20', 2, 'global:2026-11-20', 10), 'user_limit');
  assert.equal(await count(db, 'user:a:2026-11-20'), 2);
  assert.equal(await count(db, 'global:2026-11-20'), 2);
});

test('the site-wide limit refuses with global_limit and does not use up the person\'s count', async t => {
  const db = await fixture(t);
  assert.equal(await pair(db, 'user:a:2026-11-20', 5, 'global:2026-11-20', 1), 'ok');
  assert.equal(await pair(db, 'user:b:2026-11-20', 5, 'global:2026-11-20', 1), 'global_limit');
  assert.equal(await count(db, 'user:b:2026-11-20') ?? 0, 0);
  assert.equal(await count(db, 'global:2026-11-20'), 1);
});

test('when both limits are reached the person\'s limit is reported', async t => {
  const db = await fixture(t);
  assert.equal(await pair(db, 'user:a:2026-11-20', 1, 'global:2026-11-20', 1), 'ok');
  assert.equal(await pair(db, 'user:a:2026-11-20', 1, 'global:2026-11-20', 1), 'user_limit');
});

test('a missing, zero or negative limit refuses everything and records nothing', async t => {
  const db = await fixture(t);
  for (const limit of [0, -5, null]) {
    assert.equal(await pair(db, 'user:a:2026-11-20', limit, 'global:2026-11-20', 10), 'user_limit');
    assert.equal(await pair(db, 'user:a:2026-11-20', 10, 'global:2026-11-20', limit), 'global_limit');
  }
  assert.equal(await count(db, 'user:a:2026-11-20'), undefined);
  assert.equal(await count(db, 'global:2026-11-20'), undefined);
});

test('missing or identical scopes are rejected', async t => {
  const db = await fixture(t);
  await assert.rejects(pair(db, null, 5, 'global:2026-11-20', 5), { code: '22023' });
  await assert.rejects(pair(db, 'user:a:2026-11-20', 5, null, 5), { code: '22023' });
  await assert.rejects(pair(db, 'same', 5, 'same', 5), { code: '22023' });
});

test('simultaneous paired uses cannot go past either limit', async t => {
  const db = await fixture(t);
  const results = await Promise.all(Array.from({ length: 12 }, () => pair(db, 'user:a:2026-11-20', 4, 'global:2026-11-20', 100)));
  assert.equal(results.filter(result => result === 'ok').length, 4);
  assert.equal(results.filter(result => result === 'user_limit').length, 8);
  assert.equal(await count(db, 'user:a:2026-11-20'), 4);
  assert.equal(await count(db, 'global:2026-11-20'), 4);

  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => pair(db, `user:${i}:2026-11-21`, 5, 'global:2026-11-21', 3)));
  assert.equal(many.filter(result => result === 'ok').length, 3);
  assert.equal(await count(db, 'global:2026-11-21'), 3);
});

test('running the setup again keeps paired and single counts', async t => {
  const db = await fixture(t);
  assert.equal(await pair(db, 'user:a:2026-11-20', 5, 'global:2026-11-20', 5), 'ok');
  assert.equal(await take(db, 'user:b:2026-11-20', 5), true);
  await db.exec(setupSql);
  assert.equal(await count(db, 'user:a:2026-11-20'), 1);
  assert.equal(await count(db, 'user:b:2026-11-20'), 1);
  assert.equal(await count(db, 'global:2026-11-20'), 1);
  assert.equal(await pair(db, 'user:a:2026-11-20', 5, 'global:2026-11-20', 5), 'ok');
  assert.equal(await count(db, 'global:2026-11-20'), 2);
});

test('visitors and signed-in users cannot use the pair function; only the service role can', async t => {
  const db = await fixture(t);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    try {
      await assert.rejects(pair(db, 'user:x:2026-11-20', 5, 'global:2026-11-20', 5), role);
    } finally {
      await db.exec('RESET ROLE');
    }
  }
  await db.exec('SET ROLE service_role');
  try {
    assert.equal(await pair(db, 'user:x:2026-11-20', 5, 'global:2026-11-20', 5), 'ok');
  } finally {
    await db.exec('RESET ROLE');
  }
});
