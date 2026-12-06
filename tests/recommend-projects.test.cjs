const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const sql = (name) => fs.readFileSync(path.join(__dirname, '../supabase', name), 'utf8');
const volunteer = '00000000-0000-0000-0000-000000000001';
const peerA = '00000000-0000-0000-0000-000000000002';
const peerB = '00000000-0000-0000-0000-000000000003';
const peerC = '00000000-0000-0000-0000-000000000004';
const owner = '00000000-0000-0000-0000-000000000005';
const outsider = '00000000-0000-0000-0000-000000000006';

async function fixture(t, { restrictPosts = false } = {}) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create table auth.users (id uuid primary key, raw_user_meta_data jsonb);
    create table public.profiles (
      id uuid primary key,
      role text,
      full_name text,
      technical_skills jsonb default '[]'::jsonb
    );
    create table public.posts (
      id text primary key,
      user_id uuid,
      title text,
      content text,
      status text,
      cause text,
      skills_needed jsonb,
      created_at timestamptz,
      organization_name text,
      location text
    );
    create table public.applications (
      id uuid primary key default gen_random_uuid(),
      project_id text,
      volunteer_id uuid,
      status text default 'pending',
      created_at timestamptz default now()
    );
    grant usage on schema public, auth to anon, authenticated;
    grant select, insert, update, delete on all tables in schema public to authenticated;
    grant select on public.posts to anon;

    insert into public.profiles values
      ('${volunteer}', 'volunteer', 'Ada', '["React", "TypeScript"]'),
      ('${peerA}', 'volunteer', 'Peer A', '["React"]'),
      ('${peerB}', 'volunteer', 'Peer B', '["React", "Python"]'),
      ('${peerC}', 'volunteer', 'Peer C', '["React"]'),
      ('${owner}', 'nonprofit', 'Org', '[]'),
      ('${outsider}', 'volunteer', 'Other skills', '["Go"]');

    insert into public.posts values
      ('edu-react', '${owner}', 'Education site', 'Build a site', 'Active', 'Education', '["React", "CSS"]', '2026-02-01', 'Org', 'Amherst'),
      ('env-python', '${owner}', 'Climate tools', 'Data work', 'Active', 'Environment', '["Python"]', '2026-02-02', 'Org', 'Amherst'),
      ('health-none', '${owner}', 'Clinic intake', 'Forms', 'Active', 'Health', '["Excel"]', '2026-02-03', 'Org', 'Amherst'),
      ('edu-closed', '${owner}', 'Closed edu', 'Done', 'Closed', 'Education', '["React"]', '2026-02-04', 'Org', 'Amherst'),
      ('edu-draft', '${owner}', 'Draft edu', 'Soon', 'Draft', 'Education', '["React"]', '2026-02-05', 'Org', 'Amherst'),
      ('edu-applied', '${owner}', 'Already applied', 'Skip', 'Active', 'Education', '["React"]', '2026-02-06', 'Org', 'Amherst'),
      ('edu-peer', '${owner}', 'Peer joined', 'Popular', 'Active', 'Education', '["React"]', '2026-01-15', 'Org', 'Amherst'),
      ('restricted-active', '${owner}', 'Hidden Active', 'Secret', 'Active', 'Education', '["React"]', '2026-02-07', 'Org', 'Amherst');
  `);

  if (restrictPosts) {
    // Mimic hosted discovery policies: Active alone is not enough when a row is
    // hidden from the caller. Table owners bypass RLS, so tests exercise the
    // authenticated role the same way recommend_projects (security invoker) does.
    await db.exec(`
      alter table public.posts enable row level security;
      create policy posts_select_visible on public.posts
        for select to authenticated, anon
        using (id <> 'restricted-active');
    `);
  }

  await db.exec(sql('interests.sql'));
  await db.exec(sql('recommend_projects.sql'));
  return db;
}

async function asUser(db, id, run) {
  await db.exec(id ? 'set role authenticated' : 'set role anon');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  try {
    return await run();
  } finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)", []);
  }
}

test('recommendations rank by cause and skills and exclude applied or unavailable listings', async (t) => {
  const db = await fixture(t);
  await asUser(db, volunteer, async () => {
    await db.query(`select * from public.save_my_interests(array['Education'])`);
    await db.query(
      `insert into public.applications (project_id, volunteer_id, status) values ('edu-applied', $1, 'pending')`,
      [volunteer],
    );

    const rows = (
      await db.query(
        `select id, score, cause_score, skill_score, peer_score, ranking_mode, reasons
         from public.recommend_projects(20, 0)`,
      )
    ).rows;

    // Same cause+React score ties break by created_at DESC, so restricted-active
    // (newer) ranks above edu-peer; edu-react scores lower (React+CSS vs React).
    assert.deepEqual(
      rows.map((row) => row.id),
      ['restricted-active', 'edu-peer', 'edu-react', 'health-none', 'env-python'],
    );
    assert.equal(rows[0].ranking_mode, 'personalized');
    assert.ok(Number(rows[0].cause_score) === 50);
    const eduPeer = rows.find((row) => row.id === 'edu-peer');
    const eduReact = rows.find((row) => row.id === 'edu-react');
    assert.ok(eduPeer && eduReact);
    assert.ok(Number(eduPeer.skill_score) > Number(eduReact.skill_score));
    assert.ok(rows[0].reasons.some((reason) => /interest in Education/i.test(reason)));
    assert.ok(rows[0].reasons.some((reason) => /skills/i.test(reason)));
    assert.ok(!rows.some((row) => ['edu-applied', 'edu-closed', 'edu-draft'].includes(row.id)));
  });
});

test('peer participation boosts only with a private cohort of similar approved volunteers', async (t) => {
  const db = await fixture(t);
  await asUser(db, volunteer, async () => {
    await db.query(`select * from public.save_my_interests(array['Education'])`);
  });
  for (const peer of [peerA, peerB, peerC]) {
    await asUser(db, peer, async () => {
      await db.query(`select * from public.save_my_interests(array['Education'])`);
      await db.query(
        `insert into public.applications (project_id, volunteer_id, status) values ('edu-peer', $1, 'approved')`,
        [peer],
      );
    });
  }

  await asUser(db, volunteer, async () => {
    const rows = (
      await db.query(
        `select id, peer_score, reasons from public.recommend_projects(20, 0)`,
      )
    ).rows;
    const peerProject = rows.find((row) => row.id === 'edu-peer');
    assert.ok(peerProject);
    assert.equal(Number(peerProject.peer_score), 10);
    assert.ok(peerProject.reasons.some((reason) => /similar profiles/i.test(reason)));
    assert.ok(!JSON.stringify(rows).includes(peerA));
  });
});

test('the peer helper exposes only thresholded project ids, never raw counts (#126)', async (t) => {
  const db = await fixture(t);
  await asUser(db, volunteer, async () => {
    await db.query(`select * from public.save_my_interests(array['Education'])`);
  });
  // One similar approved volunteer is below the private cohort minimum of three.
  await asUser(db, peerA, async () => {
    await db.query(`select * from public.save_my_interests(array['Education'])`);
    await db.query(
      `insert into public.applications (project_id, volunteer_id, status) values ('edu-peer', $1, 'approved')`,
      [peerA],
    );
  });

  await asUser(db, volunteer, async () => {
    const resultColumns = (
      await db.query(
        `select pg_catalog.pg_get_function_result(p.oid) as result
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'recommendation_peer_boosts'`,
      )
    ).rows[0];
    assert.match(resultColumns.result, /project_id/);
    assert.doesNotMatch(resultColumns.result, /similar_approved_count|count/i);

    const belowThreshold = (
      await db.query(`select project_id from public.recommendation_peer_boosts()`)
    ).rows;
    assert.equal(belowThreshold.length, 0);

    const ranked = (
      await db.query(`select id, peer_score from public.recommend_projects(20, 0)`)
    ).rows;
    assert.equal(Number(ranked.find((row) => row.id === 'edu-peer')?.peer_score ?? 0), 0);
  });

  for (const peer of [peerB, peerC]) {
    await asUser(db, peer, async () => {
      await db.query(`select * from public.save_my_interests(array['Education'])`);
      await db.query(
        `insert into public.applications (project_id, volunteer_id, status) values ('edu-peer', $1, 'approved')`,
        [peer],
      );
    });
  }

  await asUser(db, volunteer, async () => {
    const boosted = (
      await db.query(`select project_id from public.recommendation_peer_boosts()`)
    ).rows.map((row) => row.project_id);
    assert.deepEqual(boosted, ['edu-peer']);
    assert.ok(!JSON.stringify(boosted).includes(peerA));
  });
});

test('cold-start callers get honest general guidance and stable pagination', async (t) => {
  const db = await fixture(t);
  await asUser(db, outsider, async () => {
    const signals = (await db.query(`select * from public.get_my_recommendation_signals()`)).rows[0];
    assert.equal(signals.cold_start, false);
    assert.equal(signals.has_interests, false);
    assert.equal(signals.has_skills, true);

    await db.query(`update public.profiles set technical_skills = '[]'::jsonb where id = $1`, [outsider]);
    const cold = (await db.query(`select * from public.get_my_recommendation_signals()`)).rows[0];
    assert.equal(cold.cold_start, true);

    const page1 = (
      await db.query(`select id, ranking_mode, reasons from public.recommend_projects(2, 0)`)
    ).rows;
    const page2 = (
      await db.query(`select id, ranking_mode, reasons from public.recommend_projects(2, 2)`)
    ).rows;
    assert.equal(page1.length, 2);
    assert.equal(page2.length, 2);
    assert.equal(new Set([...page1, ...page2].map((row) => row.id)).size, 4);
    assert.ok(page1.every((row) => row.ranking_mode === 'cold_start'));
    assert.ok(page1[0].reasons[0].includes('add skills and interests'));
  });
});

test('anonymous callers are rejected and the script is safe to re-run', async (t) => {
  const db = await fixture(t);
  await db.exec(sql('recommend_projects.sql'));
  await asUser(db, null, async () => {
    await assert.rejects(
      db.query(`select * from public.recommend_projects()`),
      (error) => error.code === '42501',
    );
    await assert.rejects(
      db.query(`select * from public.get_my_recommendation_signals()`),
      (error) => error.code === '42501',
    );
  });
});

test('legacy comma-separated profile skills score the same as JSON arrays (#114)', async (t) => {
  const db = await fixture(t);
  await asUser(db, outsider, async () => {
    await db.query(
      `update public.profiles
       set technical_skills = '"React, TypeScript"'::jsonb
       where id = $1`,
      [outsider],
    );

    const signals = (await db.query(`select * from public.get_my_recommendation_signals()`)).rows[0];
    assert.equal(signals.has_skills, true);
    assert.equal(signals.cold_start, false);
    assert.deepEqual(signals.skills, ['react', 'typescript']);

    await db.query(
      `update public.posts
       set skills_needed = '"React, TypeScript"'::jsonb
       where id = 'edu-react'`,
    );

    const stringRows = (
      await db.query(
        `select id, skill_score, ranking_mode, reasons
         from public.recommend_projects(20, 0)`,
      )
    ).rows;
    const stringMatch = stringRows.find((row) => row.id === 'edu-react');
    assert.ok(stringMatch);
    assert.equal(Number(stringMatch.skill_score), 40);
    assert.equal(stringMatch.ranking_mode, 'personalized');
    assert.ok(stringMatch.reasons.some((reason) => /skills/i.test(reason)));

    await db.query(
      `update public.profiles
       set technical_skills = '["React", "TypeScript"]'::jsonb
       where id = $1`,
      [outsider],
    );
    await db.query(
      `update public.posts
       set skills_needed = '["React", "TypeScript"]'::jsonb
       where id = 'edu-react'`,
    );

    const arrayRows = (
      await db.query(
        `select id, skill_score, ranking_mode
         from public.recommend_projects(20, 0)`,
      )
    ).rows;
    const arrayMatch = arrayRows.find((row) => row.id === 'edu-react');
    assert.ok(arrayMatch);
    assert.equal(Number(arrayMatch.skill_score), Number(stringMatch.skill_score));
    assert.equal(arrayMatch.ranking_mode, stringMatch.ranking_mode);
  });
});

test('recommendations and peer boosts omit Active projects the caller cannot read (#113, #126)', async (t) => {
  const db = await fixture(t, { restrictPosts: true });
  await db.exec(`
    alter table public.applications enable row level security;
    create policy own_applications on public.applications for select to authenticated
      using (volunteer_id = (select auth.uid()));
  `);
  for (const peer of [peerA, peerB, peerC]) {
    await db.query(`
      insert into public.applications (project_id, volunteer_id, status) values
        ('restricted-active', $1, 'approved'), ('edu-peer', $1, 'approved')
    `, [peer]);
  }
  await asUser(db, volunteer, async () => {
    await db.query(`select * from public.save_my_interests(array['Education'])`);

    const visible = (
      await db.query(`select id from public.posts where id = 'restricted-active'`)
    ).rows;
    assert.equal(visible.length, 0);

    const open = (
      await db.query(`select id from public.posts where id = 'edu-react'`)
    ).rows;
    assert.equal(open.length, 1);

    const rows = (
      await db.query(`select id from public.recommend_projects(50, 0)`)
    ).rows;
    assert.ok(rows.some((row) => row.id === 'edu-react'));
    assert.ok(!rows.some((row) => row.id === 'restricted-active'));

    const boosts = (await db.query('select project_id from public.recommendation_peer_boosts()')).rows;
    assert.deepEqual(boosts, [{ project_id: 'edu-peer' }]);
    const permissions = (await db.query(`select
      has_schema_privilege(current_user, 'hsf_recommendations', 'usage') as internal_schema,
      pg_has_role(current_user, 'hsf_recommendation_reader', 'member') as reader_role`
    )).rows[0];
    assert.deepEqual(permissions, { internal_schema: false, reader_role: false });
  });
});
