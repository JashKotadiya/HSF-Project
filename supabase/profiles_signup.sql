-- Run in Supabase → SQL Editor (adjust table/column names if yours differ).
-- Fixes: "new row violates row-level security policy for table profiles"

-- 1) Let authenticated users manage their own row (typical app pattern)
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 2) Optional: create profile when Auth user is created (works even when email
--    confirmation means the browser has no session yet). Uses SECURITY DEFINER
--    so it bypasses RLS. Map metadata role → profiles.role (nonprofit | volunteer).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  r text;
begin
  -- Google and Microsoft supply identity, while HSF assigns the account type.
  if new.raw_app_meta_data->>'provider' in ('google', 'azure') then
    return new;
  end if;

  r := lower(coalesce(new.raw_user_meta_data->>'role', 'volunteer'));
  if r in ('nonprofit', 'organization', 'org') then
    r := 'nonprofit';
  else
    r := 'volunteer';
  end if;

  insert into public.profiles (id, role)
  select new.id, r::text
  where not exists (select 1 from public.profiles p where p.id = new.id);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Complete a provider signup once. Read Auth's provider metadata on the server
-- and preserve a role already recorded by another session or account path.
create or replace function public.hsf_complete_provider_signup(account_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  saved_role text;
begin
  if account_id is null or account_role is null or account_role not in ('volunteer', 'nonprofit') then
    raise exception 'Choose a volunteer or organization account.' using errcode = '22023';
  end if;

  select p.role into saved_role from public.profiles p where p.id = account_id;
  if found then
    return saved_role;
  end if;

  if not exists (
    select 1 from auth.users u
    where u.id = account_id and u.raw_app_meta_data->>'provider' in ('google', 'azure')
  ) then
    raise exception 'This account cannot use provider signup.' using errcode = '42501';
  end if;

  insert into public.profiles (id, role) values (account_id, account_role)
    on conflict (id) do nothing;
  select p.role into saved_role from public.profiles p where p.id = account_id;
  return saved_role;
end;
$$;

revoke execute on function public.hsf_complete_provider_signup(text) from public, anon;
grant execute on function public.hsf_complete_provider_signup(text) to authenticated;
