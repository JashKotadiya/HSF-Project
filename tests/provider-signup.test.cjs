const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const sql = fs.readFileSync(path.join(__dirname, '../supabase/profiles_signup.sql'), 'utf8');
const googleId = '00000000-0000-4000-8000-000000000001';
const microsoftId = '00000000-0000-4000-8000-000000000002';
const emailId = '00000000-0000-4000-8000-000000000003';

test('provider signup saves the choice once and email signup still sets its role at creation', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table auth.users (id uuid primary key, raw_app_meta_data jsonb, raw_user_meta_data jsonb);
    create table public.profiles (id uuid primary key references auth.users(id), role text not null);
  `);
  await db.exec(sql);
  await db.exec(sql);
  await db.exec(`
    insert into auth.users values
      ('${googleId}', '{"provider":"google"}', '{}'),
      ('${microsoftId}', '{"provider":"azure"}', '{}'),
      ('${emailId}', '{"provider":"email"}', '{"role":"organization"}');
  `);
  assert.deepEqual((await db.query('select * from public.profiles')).rows, [{ id: emailId, role: 'nonprofit' }]);

  await db.exec('set role anon');
  await assert.rejects(db.query("select public.hsf_complete_provider_signup('volunteer')"), { code: '42501' });
  await db.exec('reset role');

  async function finish(id, role) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    await db.exec('set role authenticated');
    try {
      const { rows } = await db.query('select public.hsf_complete_provider_signup($1) as role', [role]);
      return rows[0].role;
    } finally {
      await db.exec('reset role');
    }
  }

  await assert.rejects(finish(googleId, 'admin'), { code: '22023' });
  assert.equal(await finish(googleId, 'volunteer'), 'volunteer');
  assert.equal(await finish(googleId, 'nonprofit'), 'volunteer');
  assert.equal(await finish(microsoftId, 'nonprofit'), 'nonprofit');
  assert.equal(await finish(emailId, 'volunteer'), 'nonprofit');
});
