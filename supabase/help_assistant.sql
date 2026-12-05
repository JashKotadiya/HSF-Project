-- Run in Supabase → SQL Editor. Safe to re-run.
-- Daily usage limits for the AI help assistant prototype (issue #106).
--
-- The help-assistant Edge Function counts every question here before calling the AI
-- provider, per signed-in user and across the whole site, so the free quota (and cost)
-- cannot be exhausted by one person or by a script. Only the Edge Function (service role)
-- touches this table. It stores counters only: never questions, answers, or user details
-- beyond the account id that the limit applies to.

create table if not exists public.help_assistant_usage (
  scope text primary key,           -- e.g. 'user:<id>:2026-11-20' or 'global:2026-11-20'
  count integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.help_assistant_usage enable row level security;
revoke all on table public.help_assistant_usage from anon, authenticated;

-- Takes one use from a counter. Returns true if it was allowed, false once p_limit is
-- reached. One statement, so simultaneous requests cannot go past the limit.
create or replace function public.help_assistant_take(p_scope text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  used integer;
begin
  if p_limit is null or p_limit < 1 then
    return false;
  end if;
  insert into public.help_assistant_usage as u (scope, count)
  values (p_scope, 1)
  on conflict (scope) do update set count = u.count + 1
    where u.count < p_limit
  returning u.count into used;
  return used is not null;
end;
$$;

revoke all on function public.help_assistant_take(text, integer) from public, anon, authenticated;
grant execute on function public.help_assistant_take(text, integer) to service_role;

-- Takes one use from the person's counter and one from the site-wide counter together, which
-- is what the help-assistant Edge Function calls before contacting the AI provider (issue #131).
-- Either both counters go up or neither does, so a question refused by one limit never uses
-- up the other. Returns 'ok', 'user_limit' or 'global_limit' (the person's limit is checked
-- first). A limit that is missing or below 1 refuses everything. Both counters are locked in
-- the same order on every call (site-wide first), so simultaneous questions can neither go
-- past a limit nor deadlock. A refused question may leave a counter row at zero.
create or replace function public.help_assistant_take_pair(
  p_user_scope text,
  p_user_limit integer,
  p_global_scope text,
  p_global_limit integer
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  user_used integer;
  global_used integer;
begin
  if p_user_scope is null or p_global_scope is null or p_user_scope = p_global_scope then
    raise exception 'Invalid usage scopes' using errcode = '22023';
  end if;
  if p_user_limit is null or p_user_limit < 1 then
    return 'user_limit';
  end if;
  if p_global_limit is null or p_global_limit < 1 then
    return 'global_limit';
  end if;

  insert into public.help_assistant_usage (scope, count)
  values (p_global_scope, 0), (p_user_scope, 0)
  on conflict (scope) do nothing;

  select u.count into global_used from public.help_assistant_usage u where u.scope = p_global_scope for update;
  select u.count into user_used from public.help_assistant_usage u where u.scope = p_user_scope for update;

  if user_used >= p_user_limit then
    return 'user_limit';
  end if;
  if global_used >= p_global_limit then
    return 'global_limit';
  end if;

  update public.help_assistant_usage u set count = u.count + 1
  where u.scope in (p_user_scope, p_global_scope);
  return 'ok';
end;
$$;

revoke all on function public.help_assistant_take_pair(text, integer, text, integer) from public, anon, authenticated;
grant execute on function public.help_assistant_take_pair(text, integer, text, integer) to service_role;
