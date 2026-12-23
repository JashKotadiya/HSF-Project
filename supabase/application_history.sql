-- Issue #96. Run in Supabase -> SQL Editor after applications.sql. Safe to re-run.
--
-- Records the history of every application: when it was submitted, when the organization first
-- viewed it, and every saved decision, including reversals. The pending/approved/rejected
-- statuses in public.applications are unchanged, so current clients keep working.
--
-- How it stays trustworthy:
--   * Events are written only by triggers on public.applications, in the same transaction as
--     the saved change. A failed or rolled-back write leaves no event.
--   * Event times are the database's clock, never a value a client supplied.
--   * Nobody can read or write the events table directly. People read history through the
--     functions below, which only answer the applicant and the owner of the project.
--   * Existing applications are backfilled only from fields that exist. A decision made before
--     this setup has no recorded time, so it gets a null time rather than an invented one.
--
-- The read contract is documented in docs/application-history.md.
begin;

-- Inherit the installed type of applications.id so the foreign key matches the schema.
do $$
begin
  if to_regclass('public.application_events') is null then
    create table public.application_events as
      select id as application_id from public.applications with no data;
    alter table public.application_events
      alter column application_id set not null,
      add column seq bigint generated always as identity primary key,
      add column id uuid not null default gen_random_uuid() unique,
      add column kind text not null check (kind in ('submitted', 'viewed', 'decision')),
      add column status text not null check (status in ('pending', 'approved', 'rejected')),
      -- Null only for a backfilled decision whose time was never recorded.
      add column occurred_at timestamptz,
      add column source text not null default 'recorded' check (source in ('recorded', 'backfilled')),
      -- The transaction that wrote the event. Lets the status feed tell which events are final.
      add column txid bigint not null default (pg_current_xact_id()::text::bigint),
      add foreign key (application_id) references public.applications (id) on delete cascade;
  end if;
end;
$$;

-- One submission and one first view per application. Decisions can repeat.
create unique index if not exists application_events_one_submitted
  on public.application_events (application_id) where kind = 'submitted';
create unique index if not exists application_events_one_viewed
  on public.application_events (application_id) where kind = 'viewed';
create index if not exists application_events_by_application
  on public.application_events (application_id, seq);
create index if not exists application_events_by_transaction
  on public.application_events (txid, seq);

alter table public.application_events enable row level security;
revoke all on table public.application_events from public, anon, authenticated;

-- ---- Recording --------------------------------------------------------------------------------

create or replace function public.record_application_submitted()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.application_events (application_id, kind, status, occurred_at)
  values (new.id, 'submitted', coalesce(new.status, 'pending'), now())
  on conflict do nothing;
  -- A row created already viewed (by a trusted caller) still gets its first-view event.
  if new.viewed_at is not null then
    insert into public.application_events (application_id, kind, status, occurred_at)
    values (new.id, 'viewed', coalesce(new.status, 'pending'), now())
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.record_application_changes()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- The first view is recorded once, however many times viewed_at is written later.
  -- It carries the status the application had when it was viewed, even if a decision is saved
  -- in the same update.
  if old.viewed_at is null and new.viewed_at is not null then
    insert into public.application_events (application_id, kind, status, occurred_at)
    values (new.id, 'viewed', coalesce(old.status, 'pending'), now())
    on conflict do nothing;
  end if;
  -- Every saved change of decision, including a move back to pending. Saving the same
  -- status again records nothing.
  if new.status is distinct from old.status then
    insert into public.application_events (application_id, kind, status, occurred_at)
    values (new.id, 'decision', new.status, now());
  end if;
  return new;
end;
$$;

revoke all on function public.record_application_submitted() from public, anon, authenticated;
revoke all on function public.record_application_changes() from public, anon, authenticated;

drop trigger if exists applications_record_submitted on public.applications;
create trigger applications_record_submitted
  after insert on public.applications
  for each row execute function public.record_application_submitted();

drop trigger if exists applications_record_changes on public.applications;
create trigger applications_record_changes
  after update of status, viewed_at on public.applications
  for each row execute function public.record_application_changes();

-- ---- Backfill (only what existing fields support) ---------------------------------------------
-- Inserted in this order, so each application's events are numbered submitted, viewed, decision.
-- A decision made before this setup has no recorded time: its time stays null.

insert into public.application_events (application_id, kind, status, occurred_at, source)
select a.id, 'submitted', 'pending', a.created_at, 'backfilled'
from public.applications a
where not exists (
  select 1 from public.application_events e where e.application_id = a.id and e.kind = 'submitted'
)
order by a.created_at nulls last, a.id::text;

insert into public.application_events (application_id, kind, status, occurred_at, source)
select a.id, 'viewed', 'pending', a.viewed_at, 'backfilled'
from public.applications a
where a.viewed_at is not null
  and not exists (
    select 1 from public.application_events e where e.application_id = a.id and e.kind = 'viewed'
  )
order by a.viewed_at, a.id::text;

insert into public.application_events (application_id, kind, status, occurred_at, source)
select a.id, 'decision', a.status, null, 'backfilled'
from public.applications a
where a.status in ('approved', 'rejected')
  and not exists (
    select 1 from public.application_events e where e.application_id = a.id and e.kind = 'decision'
  )
order by a.created_at nulls last, a.id::text;

-- ---- Reading ----------------------------------------------------------------------------------

-- Every milestone of the signed-in volunteer's applications: by application, then in the
-- order the milestones happened.
create or replace function public.list_my_application_milestones()
returns table (event_id text, application_id text, kind text, status text, occurred_at timestamptz, source text)
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  return query
    select e.id::text, e.application_id::text, e.kind, e.status, e.occurred_at, e.source
    from public.application_events e
    join public.applications a on a.id = e.application_id
    where a.volunteer_id::text = caller::text
    order by e.application_id::text, e.seq;
end;
$$;

-- One application's milestones, in the order they happened. Only the applicant and the owner
-- of the related project can read them; anyone else gets the same error as for a missing id.
create or replace function public.list_application_milestones(p_application_id text)
returns table (event_id text, application_id text, kind text, status text, occurred_at timestamptz, source text)
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  target_id public.applications.id%type := p_application_id;
begin
  if caller is null or not exists (
    select 1
    from public.applications a
    left join public.posts p on p.id::text = a.project_id::text
    where a.id = target_id
      and (
        a.volunteer_id::text = caller::text
        or (p.user_id::text = caller::text and public.organization_can_manage())
      )
  ) then
    raise exception 'Application history unavailable' using errcode = '42501';
  end if;
  return query
    select e.id::text, e.application_id::text, e.kind, e.status, e.occurred_at, e.source
    from public.application_events e
    where e.application_id = target_id
    order by e.seq;
end;
$$;

-- New first views and decisions on the signed-in volunteer's applications, for status banners.
--
-- p_cursor null: returns the current position and no events, so a first visit shows no history.
-- Otherwise: up to 25 events after the cursor, oldest first, with a cursor through the last one.
-- With nothing new the same cursor comes back. Events from before this setup are never offered.
--
-- Only events from finished transactions are returned (txid below the oldest running
-- transaction). That is what stops a slow transaction that commits late from being skipped:
-- anything still running sorts after everything already returned.
create or replace function public.list_my_application_status_updates(p_cursor text)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  horizon bigint := pg_snapshot_xmin(pg_current_snapshot())::text::bigint;
  after_txid bigint;
  after_seq bigint;
  page_size constant integer := 25;
  events jsonb;
  last_txid bigint;
  last_seq bigint;
begin
  if caller is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;

  if p_cursor is null then
    return jsonb_build_object(
      'next_cursor', format('v1.%s.%s', horizon - 1, 999999999999999999),
      'events', '[]'::jsonb
    );
  end if;
  if p_cursor !~ '^v1\.[0-9]{1,18}\.[0-9]{1,18}$' then
    raise exception 'Invalid cursor' using errcode = '22023';
  end if;
  after_txid := split_part(p_cursor, '.', 2)::bigint;
  after_seq := split_part(p_cursor, '.', 3)::bigint;

  with page as (
    select e.id, e.application_id, e.kind, e.status, e.txid, e.seq, p.title as project_title
    from public.application_events e
    join public.applications a on a.id = e.application_id
    left join public.posts p on p.id::text = a.project_id::text
    where a.volunteer_id::text = caller::text
      and e.kind in ('viewed', 'decision')
      and e.source = 'recorded'
      and e.txid < horizon
      and (e.txid, e.seq) > (after_txid, after_seq)
    order by e.txid, e.seq
    limit page_size
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'event_id', page.id::text,
      'application_id', page.application_id::text,
      'project_title', page.project_title,
      'kind', page.kind,
      'status', page.status
    ) order by page.txid, page.seq), '[]'::jsonb),
    max(page.txid),
    (array_agg(page.seq order by page.txid desc, page.seq desc))[1]
  into events, last_txid, last_seq
  from page;

  return jsonb_build_object(
    'next_cursor', case when last_txid is null then p_cursor else format('v1.%s.%s', last_txid, last_seq) end,
    'events', events
  );
end;
$$;

revoke all on function public.list_my_application_milestones() from public, anon, authenticated;
revoke all on function public.list_application_milestones(text) from public, anon, authenticated;
revoke all on function public.list_my_application_status_updates(text) from public, anon, authenticated;
grant execute on function public.list_my_application_milestones() to authenticated;
grant execute on function public.list_application_milestones(text) to authenticated;
grant execute on function public.list_my_application_status_updates(text) to authenticated;

commit;
