-- Install after conversations.sql and organization_approval.sql.
begin;

create table if not exists public.notification_email_jobs (
  id uuid primary key default gen_random_uuid(),
  message_id uuid unique references public.messages(id) on delete cascade,
  decision_id uuid unique references public.organization_review_decisions(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'sent', 'failed', 'uncertain', 'skipped')),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  lease uuid,
  dispatch_started_at timestamptz,
  sent_at timestamptz,
  check (num_nonnulls(message_id, decision_id) = 1)
);

create index if not exists notification_email_ready
  on public.notification_email_jobs (available_at, id)
  where state = 'pending' and dispatch_started_at is null;
alter table public.notification_email_jobs enable row level security;
revoke all on public.notification_email_jobs from public, anon, authenticated;

create or replace function public.enqueue_message_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notification_email_jobs (message_id, recipient_id)
  select new.id, recipient.id
  from public.conversations c
  join public.applications a on a.id = c.application_id
  join public.posts p on p.id::text = a.project_id::text
  join auth.users recipient on recipient.id::text = case
    when new.sender_id::text = a.volunteer_id::text then p.user_id::text
    when new.sender_id::text = p.user_id::text then a.volunteer_id::text
  end
  where c.id = new.conversation_id and recipient.id <> new.sender_id
  on conflict (message_id) do nothing;
  return new;
exception when others then
  raise warning 'Could not enqueue message email (SQLSTATE %)', sqlstate;
  return new;
end;
$$;

create or replace function public.enqueue_organization_decision_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notification_email_jobs (decision_id, recipient_id)
  values (new.id, new.user_id) on conflict (decision_id) do nothing;
  return new;
exception when others then
  raise warning 'Could not enqueue organization decision email (SQLSTATE %)', sqlstate;
  return new;
end;
$$;

drop trigger if exists enqueue_message_email on public.messages;
create trigger enqueue_message_email after insert on public.messages
  for each row execute function public.enqueue_message_email();
drop trigger if exists enqueue_organization_decision_email on public.organization_review_decisions;
create trigger enqueue_organization_decision_email after insert on public.organization_review_decisions
  for each row execute function public.enqueue_organization_decision_email();

create or replace view public.notification_email_candidates as
  select j.id, j.recipient_id, a.id as application_id, p.title::text as project_title,
    d.status as decision_status
  from public.notification_email_jobs j
  left join public.messages m on m.id = j.message_id
  left join public.conversations c on c.id = m.conversation_id
  left join public.applications a on a.id = c.application_id
  left join public.posts p on p.id::text = a.project_id::text
  left join public.organization_review_decisions d on d.id = j.decision_id
  left join public.organization_requests r on r.user_id = d.user_id
  where j.created_at > now() - interval '48 hours' and (
    (
      m.sender_id <> j.recipient_id and (
        (m.sender_id::text = a.volunteer_id::text and j.recipient_id::text = p.user_id::text
          and public.organization_account_can_manage(j.recipient_id))
        or (m.sender_id::text = p.user_id::text and j.recipient_id::text = a.volunteer_id::text)
      )
    )
    or (d.user_id = j.recipient_id and d.decided_at = r.decided_at and d.status = r.status)
  );
revoke all on public.notification_email_candidates from public, anon, authenticated;

create or replace function public.claim_notification_email_jobs()
returns table (
  id uuid, lease uuid, recipient_id uuid, application_id uuid, project_title text, decision_status text
)
language sql security definer set search_path = '' as $$
  with ready as (
    select candidate.*
    from public.notification_email_jobs j
    join public.notification_email_candidates candidate on candidate.id = j.id
    where j.state = 'pending' and j.dispatch_started_at is null and j.available_at <= now() and j.attempts < 6
    order by j.available_at, j.id
    limit 8 for update of j skip locked
  )
  update public.notification_email_jobs j
  set attempts = j.attempts + 1, available_at = now() + interval '5 minutes', lease = gen_random_uuid()
  from ready where j.id = ready.id
  returning j.id, j.lease, ready.recipient_id, ready.application_id, ready.project_title, ready.decision_status;
$$;

create or replace function public.start_notification_email(p_id uuid, p_lease uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.notification_email_jobs
  set dispatch_started_at = now()
  where id = p_id and lease = p_lease and state = 'pending'
    and dispatch_started_at is null and available_at > now()
    and exists (select 1 from public.notification_email_candidates candidate where candidate.id = p_id);
  return found;
end;
$$;

create or replace function public.finish_notification_email(p_id uuid, p_lease uuid, p_outcome text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'uncertain', 'skipped') then
    raise exception 'Unknown notification email outcome' using errcode = '22023';
  end if;
  update public.notification_email_jobs
  set state = case
      when p_outcome = 'retry' and attempts < 6 then 'pending'
      when p_outcome = 'retry' then 'failed'
      else p_outcome
    end,
    available_at = now() + make_interval(mins => 5 * attempts),
    dispatch_started_at = case when p_outcome = 'retry' then null else dispatch_started_at end,
    sent_at = case when p_outcome = 'sent' then now() else null end,
    lease = null
  where id = p_id and lease = p_lease and state = 'pending'
    and (p_outcome not in ('sent', 'uncertain') or dispatch_started_at is not null);
end;
$$;

revoke all on function public.enqueue_message_email(), public.enqueue_organization_decision_email(),
  public.claim_notification_email_jobs(), public.start_notification_email(uuid, uuid),
  public.finish_notification_email(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_notification_email_jobs(), public.start_notification_email(uuid, uuid),
  public.finish_notification_email(uuid, uuid, text) to service_role;

commit;
