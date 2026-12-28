-- Apply after organization_approval.sql and conversations.sql. Browser subscriptions and delivery jobs are private.
begin;

create table if not exists public.message_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth_secret text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists message_push_subscriptions_user_idx
  on public.message_push_subscriptions(user_id);

create table if not exists public.message_push_deliveries (
  message_id uuid not null references public.messages(id) on delete cascade,
  subscription_id uuid not null references public.message_push_subscriptions(id) on delete cascade,
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease uuid,
  state text not null default 'pending' check (state in ('pending', 'sent', 'failed')),
  primary key (message_id, subscription_id)
);

create index if not exists message_push_pending_idx
  on public.message_push_deliveries(available_at, message_id) where state = 'pending';
create index if not exists message_push_deliveries_subscription_idx
  on public.message_push_deliveries(subscription_id);

alter table public.message_push_subscriptions enable row level security;
alter table public.message_push_deliveries enable row level security;
revoke all on public.message_push_subscriptions, public.message_push_deliveries
  from public, anon, authenticated;

create or replace function public.register_message_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  subscription_id uuid;
begin
  if caller is null then raise exception 'Sign in required' using errcode = '42501'; end if;

  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint !~
    '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/[^[:space:]#]+$'
    or p_p256dh is null or p_p256dh !~ '^B[A-Za-z0-9_-]{86}$'
    or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'Invalid browser push subscription' using errcode = '22023';
  end if;

  -- Serialize registrations for one account so the device limit holds under concurrent requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(caller::text, 101));
  if not exists (select 1 from public.message_push_subscriptions where user_id = caller and endpoint = p_endpoint)
    and (select count(*) from public.message_push_subscriptions where user_id = caller) >= 10 then
    raise exception 'Remove an existing device before adding another' using errcode = '22023';
  end if;

  insert into public.message_push_subscriptions as s(user_id, endpoint, p256dh, auth_secret)
  values (caller, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set
    p256dh = excluded.p256dh, auth_secret = excluded.auth_secret, updated_at = now()
  where s.user_id = caller
  returning id into subscription_id;

  if subscription_id is null then
    raise exception 'Create a fresh browser subscription before registering this device' using errcode = '42501';
  end if;
  return subscription_id;
end;
$$;

create or replace function public.get_my_message_push_subscription(p_endpoint text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.message_push_subscriptions where user_id = auth.uid() and endpoint = p_endpoint;
$$;

create or replace function public.revoke_message_push_subscription(p_subscription_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.message_push_subscriptions where user_id = auth.uid() and id = p_subscription_id;
  return found;
end;
$$;

revoke all on function public.register_message_push_subscription(text, text, text),
  public.get_my_message_push_subscription(text), public.revoke_message_push_subscription(uuid)
  from public, anon, authenticated;
grant execute on function public.register_message_push_subscription(text, text, text),
  public.get_my_message_push_subscription(text), public.revoke_message_push_subscription(uuid) to authenticated;

create or replace function public.enqueue_message_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.message_push_deliveries(message_id, subscription_id)
  select new.id, s.id
  from public.conversations c
  join public.applications a on a.id = c.application_id
  join public.posts p on p.id::text = a.project_id::text
  join public.message_push_subscriptions s on s.user_id = case
    when new.sender_id = a.volunteer_id then p.user_id
    when new.sender_id = p.user_id then a.volunteer_id
  end
  where c.id = new.conversation_id and s.user_id <> new.sender_id
  on conflict do nothing;
  return new;
exception when others then
  -- A failure in this optional notification path must never discard the message.
  raise warning 'Could not enqueue a message push notification (SQLSTATE %)', sqlstate;
  return new;
end;
$$;

revoke all on function public.enqueue_message_push() from public, anon, authenticated;
drop trigger if exists enqueue_message_push on public.messages;
create trigger enqueue_message_push after insert on public.messages
  for each row execute function public.enqueue_message_push();

create or replace function public.claim_message_push_deliveries()
returns table(message_id uuid, subscription_id uuid, lease uuid, attempts integer,
  application_id uuid, endpoint text, p256dh text, auth_secret text)
language sql security definer set search_path = '' as $$
  with ready as (
    select d.message_id, d.subscription_id, a.id as application_id, s.endpoint, s.p256dh, s.auth_secret
    from public.message_push_deliveries d
    join public.messages m on m.id = d.message_id
    join public.conversations c on c.id = m.conversation_id
    join public.applications a on a.id = c.application_id
    join public.posts p on p.id::text = a.project_id::text
    join public.message_push_subscriptions s on s.id = d.subscription_id
    where d.state = 'pending' and d.available_at <= now() and d.attempts < 6
      and m.created_at > now() - interval '24 hours'
      and s.user_id <> m.sender_id
      and ((m.sender_id = p.user_id and s.user_id = a.volunteer_id)
        or (m.sender_id = a.volunteer_id and s.user_id = p.user_id
          and public.organization_account_can_manage(s.user_id)))
    order by d.available_at, d.message_id, d.subscription_id
    limit 12 for update of d skip locked
  )
  update public.message_push_deliveries d
  set attempts = d.attempts + 1, available_at = now() + interval '5 minutes', lease = gen_random_uuid()
  from ready r where d.message_id = r.message_id and d.subscription_id = r.subscription_id
  returning d.message_id, d.subscription_id, d.lease, d.attempts,
    r.application_id, r.endpoint, r.p256dh, r.auth_secret;
$$;

create or replace function public.finish_message_push_delivery(
  p_message_id uuid, p_subscription_id uuid, p_lease uuid, p_outcome text, p_delay_seconds integer default 0
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_outcome = 'expired' then
    -- A refreshed registration may have replaced the keys during an earlier attempt.
    delete from public.message_push_subscriptions s using public.message_push_deliveries d
    where s.id = p_subscription_id and d.subscription_id = s.id and d.message_id = p_message_id
      and d.lease = p_lease and s.updated_at <= d.available_at - interval '5 minutes';
  end if;

  update public.message_push_deliveries
  set state = case
      when p_outcome = 'sent' then 'sent'
      when p_outcome = 'retry' and attempts < 6 then 'pending'
      else 'failed'
    end,
    available_at = now() + make_interval(secs => greatest(0, least(p_delay_seconds, 86400))),
    lease = null
  where message_id = p_message_id and subscription_id = p_subscription_id and lease = p_lease;
end;
$$;

revoke all on function public.claim_message_push_deliveries(),
  public.finish_message_push_delivery(uuid, uuid, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.claim_message_push_deliveries(),
  public.finish_message_push_delivery(uuid, uuid, uuid, text, integer) to service_role;

commit;
