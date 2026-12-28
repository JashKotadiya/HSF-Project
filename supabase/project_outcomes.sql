-- Issue #46. Apply after the existing posts schema. Safe to rerun.
begin;

-- Inherit the installed type of posts.id so the foreign key matches the project schema.
do $$
begin
  if to_regclass('public.project_outcomes') is null then
    create table public.project_outcomes as
      select id as project_id from public.posts with no data;
    alter table public.project_outcomes
      add primary key (project_id),
      add foreign key (project_id) references public.posts(id) on delete cascade,
      add column project_owner_id uuid not null,
      add column useful boolean not null,
      add column responded_at timestamptz not null default now();
  end if;
end;
$$;

alter table public.project_outcomes enable row level security;
revoke all on public.project_outcomes from public, anon, authenticated;

create or replace function public.get_my_completed_project_outcome(p_project_id text)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  target_id public.posts.id%type := p_project_id;
  answer boolean;
begin
  if not public.organization_can_manage() or not exists (
    select 1 from public.posts p
    where p.id = target_id and p.user_id::text = caller::text and lower(p.status::text) = 'closed'
  ) then
    raise exception 'Completed project unavailable' using errcode = '42501';
  end if;

  select o.useful into answer from public.project_outcomes o
  where o.project_id = target_id and o.project_owner_id = caller;
  return answer;
end;
$$;

create or replace function public.save_my_completed_project_outcome(p_project_id text, p_useful boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  target_id public.posts.id%type := p_project_id;
  answer boolean;
begin
  if not public.organization_can_manage() then
    raise exception 'Organization approval is required' using errcode = '42501';
  end if;
  if p_useful is null then
    raise exception 'A response is required' using errcode = '22023';
  end if;

  -- Keep completion and ownership stable through the write, even if the
  -- project is reopened, deleted or transferred from another session.
  perform 1 from public.posts p
  where p.id = target_id and p.user_id::text = caller::text and lower(p.status::text) = 'closed'
  for share;
  if not found then
    raise exception 'Completed project unavailable' using errcode = '42501';
  end if;

  insert into public.project_outcomes as o (project_id, project_owner_id, useful)
  values (target_id, caller, p_useful)
  on conflict (project_id) do update
  set project_owner_id = excluded.project_owner_id, useful = excluded.useful, responded_at = now()
  returning o.useful into answer;
  return answer;
end;
$$;

create or replace function public.get_project_outcome_metrics()
returns table (completed_projects bigint, responses_received bigint, useful_outcomes bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  -- Read staff access from current, server-managed metadata, independently of
  -- any stale JWT claims, profile role or user-editable signup metadata.
  if not exists (
    select 1 from auth.users u
    where u.id = auth.uid() and u.raw_app_meta_data->'hsf_impact_admin' = 'true'::jsonb
  ) then
    raise exception 'HSF reporting access required' using errcode = '42501';
  end if;

  return query
  select count(*), count(o.useful), count(*) filter (where o.useful is true)
  from public.posts p
  left join public.project_outcomes o on o.project_id = p.id and o.project_owner_id::text = p.user_id::text
  where lower(p.status::text) = 'closed';
end;
$$;

revoke all on function public.get_my_completed_project_outcome(text),
  public.save_my_completed_project_outcome(text, boolean),
  public.get_project_outcome_metrics() from public, anon, authenticated;
grant execute on function public.get_my_completed_project_outcome(text),
  public.save_my_completed_project_outcome(text, boolean),
  public.get_project_outcome_metrics() to authenticated;

commit;
