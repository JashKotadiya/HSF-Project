-- Proposed staff log for #45. Apply alongside project_outcomes.sql.
begin;

create table if not exists public.hsf_consultations (
  reference text primary key check (reference ~ '^HSF-[1-9][0-9]{0,11}$'),
  completed boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid not null
);
alter table public.hsf_consultations enable row level security;
revoke all on public.hsf_consultations from public, anon, authenticated;

create or replace function public.get_completed_consultations()
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from auth.users u
    where u.id = auth.uid() and u.raw_app_meta_data->'hsf_impact_admin' = 'true'::jsonb
  ) then
    raise insufficient_privilege;
  end if;
  return (select count(*) from public.hsf_consultations where completed);
end;
$$;

create or replace function public.save_consultation(p_reference text, p_completed boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  ref text := upper(btrim(p_reference));
begin
  if not exists (
    select 1 from auth.users u
    where u.id = auth.uid() and u.raw_app_meta_data->'hsf_impact_admin' = 'true'::jsonb
  ) then
    raise insufficient_privilege;
  end if;
  if ref is null or ref !~ '^HSF-[1-9][0-9]{0,11}$' or p_completed is null then
    raise invalid_parameter_value;
  end if;

  insert into public.hsf_consultations (reference, completed, updated_by)
    values (ref, p_completed, auth.uid())
    on conflict (reference) do update set
      completed = excluded.completed, updated_at = now(), updated_by = excluded.updated_by
    where hsf_consultations.completed is distinct from excluded.completed;
  return public.get_completed_consultations();
end;
$$;

revoke all on function public.get_completed_consultations() from public, anon, authenticated;
revoke all on function public.save_consultation(text, boolean) from public, anon, authenticated;
grant execute on function public.get_completed_consultations() to authenticated;
grant execute on function public.save_consultation(text, boolean) to authenticated;
commit;
