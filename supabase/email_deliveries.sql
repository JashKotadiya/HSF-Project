-- Run in Supabase → SQL Editor. Safe to re-run.
-- Delivery tracking for notification emails (issue #72).
--
-- Each notification email (from send-match-emails and send-status-email) is tracked on
-- its own, per application:
--   * a row is created when the function claims the email, so two requests cannot both send it;
--   * dispatch_started_at is recorded before contacting the provider;
--   * sent_at is filled in after the provider accepts the email;
--   * expired claims can be taken over only before dispatch starts. A confirmed
--     provider rejection releases the claim for retry. Uncertain sends need review.

begin;

create table if not exists public.email_deliveries (
  application_id uuid not null references public.applications (id) on delete cascade,
  kind text not null,
  claimed_at timestamptz not null default now(),
  dispatch_started_at timestamptz,
  sent_at timestamptz,
  primary key (application_id, kind),
  constraint email_deliveries_kind_check check (
    kind in (
      'new_application_organization', 'new_application_volunteer', 'match_volunteer', 'match_organization',
      'status_received', 'status_viewed', 'status_rejected'
    )
  )
);

-- An unfinished legacy row may already have reached the provider. Backfill it
-- only on upgrade, so future runs preserve legitimately retryable claims.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'email_deliveries'
      and column_name = 'dispatch_started_at'
  ) then
    alter table public.email_deliveries add column dispatch_started_at timestamptz;
    update public.email_deliveries set dispatch_started_at = claimed_at where sent_at is null;
  end if;
end;
$$;

-- Databases set up before the status emails were tracked still have the shorter list.
alter table public.email_deliveries drop constraint if exists email_deliveries_kind_check;
alter table public.email_deliveries add constraint email_deliveries_kind_check check (
  kind in (
    'new_application_organization', 'new_application_volunteer', 'match_volunteer', 'match_organization',
    'status_received', 'status_viewed', 'status_rejected'
  )
);

-- Only the Edge Functions (service role) use this table. There are deliberately no
-- policies, and no access for signed-in users or visitors.
alter table public.email_deliveries enable row level security;
revoke all on table public.email_deliveries from anon, authenticated;

-- Carry over what the older single-flag tracking recorded, so nothing that was already
-- sent is sent again. (The old columns stay in place and are no longer used.)
insert into public.email_deliveries (application_id, kind, claimed_at, sent_at)
select id, 'match_volunteer', match_emailed_at, match_emailed_at
from public.applications
where match_emailed_at is not null
on conflict (application_id, kind) do nothing;

insert into public.email_deliveries (application_id, kind, claimed_at, sent_at)
select id, 'match_organization', match_emailed_at, match_emailed_at
from public.applications
where match_emailed_at is not null
on conflict (application_id, kind) do nothing;

insert into public.email_deliveries (application_id, kind, claimed_at, sent_at)
select id, 'new_application_organization', poster_notified_at, poster_notified_at
from public.applications
where poster_notified_at is not null
on conflict (application_id, kind) do nothing;

commit;
