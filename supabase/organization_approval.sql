-- Run after profiles_signup.sql, nonprofit_settings.sql and applications.sql.
-- Install the updated conversation and application RPCs before activating review.
begin;

create table if not exists public.organization_review_rollout (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz not null default now(),
  preserve_existing boolean not null
);

create table if not exists public.organization_legacy_access (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table if not exists public.organization_review_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_admin boolean not null default false
);

create table if not exists public.organization_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  organization_name text not null,
  public_reference text not null,
  description text not null,
  organizer_name text not null,
  work_email text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  needs_review boolean not null default true,
  revision integer not null default 1,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  decision_message text
);

create table if not exists public.organization_review_decisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.organization_requests(user_id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  decided_at timestamptz not null default now(),
  status text not null check (status in ('approved', 'declined')),
  decision_message text,
  internal_notes text
);

alter table public.organization_review_rollout enable row level security;
alter table public.organization_legacy_access enable row level security;
alter table public.organization_review_staff enable row level security;
alter table public.organization_requests enable row level security;
alter table public.organization_review_decisions enable row level security;
revoke all on public.organization_review_rollout, public.organization_legacy_access,
  public.organization_review_staff, public.organization_requests, public.organization_review_decisions
  from public, anon, authenticated;

create or replace function public.activate_organization_approval(p_preserve_existing boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize the snapshot with profile creation. A repeated deployment keeps the first choice.
  lock table public.profiles in share mode;
  insert into public.organization_review_rollout (preserve_existing)
  values (p_preserve_existing) on conflict do nothing;
  if not found then
    if not exists (
      select 1 from public.organization_review_rollout where preserve_existing = p_preserve_existing
    ) then
      raise exception 'Organization approval is already active with a different rollout choice';
    end if;
    return;
  end if;

  if p_preserve_existing then
    insert into public.organization_legacy_access (user_id)
    select u.id from auth.users u join public.profiles p on p.id = u.id
    where lower(p.role::text) in ('nonprofit', 'organization', 'org');
  end if;
end;
$$;

create or replace function public.organization_account_can_manage(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    not exists (select 1 from public.organization_review_rollout)
    or (
      exists (
        select 1 from public.profiles p
        where p.id = p_user and lower(p.role::text) in ('nonprofit', 'organization', 'org')
      )
      and (
        exists (select 1 from public.organization_legacy_access where user_id = p_user)
        or exists (select 1 from public.organization_requests where user_id = p_user and status = 'approved')
      )
    )
  );
$$;

create or replace function public.organization_can_manage()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.organization_account_can_manage(auth.uid());
$$;

create or replace function public.my_organization_registration()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'enabled', exists (select 1 from public.organization_review_rollout),
    'can_manage', public.organization_account_can_manage(auth.uid()),
    'request', (
      select to_jsonb(r) - 'decided_by' - 'user_id'
      from public.organization_requests r where r.user_id = auth.uid()
    )
  );
$$;

create or replace function public.submit_organization_registration(
  p_organization_name text, p_public_reference text, p_description text, p_organizer_name text,
  p_work_email text, p_revision integer default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  verified_email text;
  existing public.organization_requests;
begin
  if not exists (select 1 from public.organization_review_rollout)
    or exists (select 1 from public.organization_legacy_access where user_id = caller)
    or not exists (
      select 1 from public.profiles p where p.id = caller
      and lower(p.role::text) in ('nonprofit', 'organization', 'org')
    )
  then
    raise exception 'Organization registration is unavailable' using errcode = '42501';
  end if;

  select u.email into verified_email from auth.users u
  where u.id = caller and u.email_confirmed_at is not null;
  if verified_email is null or lower(btrim(p_work_email)) is distinct from lower(verified_email) then
    raise exception 'Verify your work email and sign in before submitting' using errcode = '22023';
  end if;

  p_organization_name := btrim(p_organization_name);
  p_public_reference := btrim(p_public_reference);
  p_description := btrim(p_description);
  p_organizer_name := btrim(p_organizer_name);
  if coalesce(length(p_organization_name), 0) not between 1 and 150
    or coalesce(length(p_public_reference), 0) not between 1 and 500
    or coalesce(length(p_description), 0) not between 1 and 1500
    or coalesce(length(p_organizer_name), 0) not between 1 and 150
  then
    raise exception 'Complete the organization details within the field limits' using errcode = '22023';
  end if;

  if p_revision is null then
    insert into public.organization_requests (
      user_id, organization_name, public_reference, description, organizer_name, work_email
    ) values (caller, p_organization_name, p_public_reference, p_description, p_organizer_name, verified_email)
    on conflict (user_id) do nothing;
    if not found and not exists (
      select 1 from public.organization_requests where user_id = caller
        and organization_name = p_organization_name and public_reference = p_public_reference
        and description = p_description and organizer_name = p_organizer_name and work_email = verified_email
    ) then
      raise exception 'A registration already exists. Reload it before editing' using errcode = '55000';
    end if;
    return;
  end if;

  select * into existing from public.organization_requests where user_id = caller for update;
  if not found or existing.status = 'approved' then
    raise exception 'This request can no longer be edited' using errcode = '55000';
  end if;
  if existing.revision <> p_revision then
    raise exception 'The request changed. Reload it before saving' using errcode = '55000';
  end if;
  update public.organization_requests
  set organization_name = p_organization_name, public_reference = p_public_reference,
      description = p_description, organizer_name = p_organizer_name, work_email = verified_email,
      needs_review = true, revision = revision + 1, updated_at = now()
  where user_id = caller;
end;
$$;

create or replace function public.my_organization_review_permissions()
returns jsonb language sql stable security definer set search_path = '' as $$
  -- Use the current server-managed staff grant, never signup metadata or a cached JWT.
  with staff as (
    select exists (select 1 from auth.users where id = auth.uid() and raw_app_meta_data->'hsf_impact_admin' = 'true'::jsonb) as impact
  )
  select jsonb_build_object(
    'impact', staff.impact,
    'reviewer', staff.impact or exists (select 1 from public.organization_review_staff where user_id = auth.uid()),
    'admin', exists (select 1 from public.organization_review_staff where user_id = auth.uid() and is_admin),
    'registration', exists (select 1 from public.organization_review_rollout)
      and not exists (select 1 from public.organization_legacy_access where user_id = auth.uid())
  ) from staff;
$$;

create or replace function public.list_organization_requests(p_filter text, p_offset integer default 0)
returns table(user_id uuid, organization_name text, status text, needs_review boolean,
  submitted_at timestamptz, reviewer_email text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (public.my_organization_review_permissions()->'reviewer') is distinct from 'true'::jsonb then
    raise exception 'Organization reviewer access is required' using errcode = '42501';
  end if;
  if p_filter is null or p_filter not in ('pending', 'approved', 'declined') then
    raise exception 'Invalid request filter' using errcode = '22023';
  end if;
  return query
    select r.user_id, r.organization_name, r.status, r.needs_review, r.submitted_at, u.email::text
    from public.organization_requests r
    left join auth.users u on u.id = r.decided_by
    where case when p_filter = 'pending' then r.needs_review else r.status = p_filter end
    order by r.submitted_at desc, r.user_id
    offset greatest(p_offset, 0) limit 51;
end;
$$;

create or replace function public.get_organization_request(p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (public.my_organization_review_permissions()->'reviewer') is distinct from 'true'::jsonb then
    raise exception 'Organization reviewer access is required' using errcode = '42501';
  end if;
  return (
    select to_jsonb(r) || jsonb_build_object('decisions', (
      select coalesce(jsonb_agg(to_jsonb(d) || jsonb_build_object('reviewer_email', u.email)
        order by d.decided_at desc, d.id), '[]'::jsonb)
      from public.organization_review_decisions d
      left join auth.users u on u.id = d.reviewer_id
      where d.user_id = r.user_id
    ))
    from public.organization_requests r where r.user_id = p_user
  );
end;
$$;

create or replace function public.decide_organization_request(
  p_user uuid, p_revision integer, p_status text, p_message text, p_notes text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  reviewer uuid := auth.uid();
  decision_time timestamptz := now();
begin
  perform 1 from public.organization_review_staff where user_id = reviewer for share;
  if not found then
    perform 1 from auth.users where id = reviewer and raw_app_meta_data->'hsf_impact_admin' = 'true'::jsonb for share;
  end if;
  if not found or reviewer = p_user then
    raise exception 'A separate authorized reviewer must decide this request' using errcode = '42501';
  end if;
  p_message := nullif(btrim(p_message), '');
  p_notes := nullif(btrim(p_notes), '');
  if p_status is null or p_status not in ('approved', 'declined')
    or (p_status = 'declined' and p_message is null)
    or length(p_message) > 1500 or length(p_notes) > 3000
  then
    raise exception 'Provide a valid decision and a reason for declining' using errcode = '22023';
  end if;

  update public.organization_requests
  set status = p_status, needs_review = false, revision = revision + 1, updated_at = decision_time,
      decided_at = decision_time, decided_by = reviewer, decision_message = p_message
  where user_id = p_user and needs_review and revision = p_revision;
  if not found then
    raise exception 'The request changed or was already reviewed. Reload it before deciding' using errcode = '55000';
  end if;
  insert into public.organization_review_decisions (user_id, reviewer_id, decided_at, status, decision_message, internal_notes)
  values (p_user, reviewer, decision_time, p_status, p_message, p_notes);
end;
$$;

create or replace function public.set_organization_reviewer(p_user uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.organization_review_staff where user_id = auth.uid() and is_admin
  ) then
    raise exception 'Organization review administrator access is required' using errcode = '42501';
  end if;
  if p_enabled then
    insert into public.organization_review_staff (user_id) values (p_user) on conflict do nothing;
  else
    if exists (select 1 from public.organization_review_staff where user_id = p_user and is_admin) then
      raise exception 'Administrator access must be changed by the database owner' using errcode = '42501';
    end if;
    delete from public.organization_review_staff where user_id = p_user and not is_admin;
  end if;
end;
$$;

revoke all on function public.activate_organization_approval(boolean),
  public.organization_account_can_manage(uuid), public.organization_can_manage(),
  public.my_organization_registration(), public.submit_organization_registration(text, text, text, text, text, integer),
  public.my_organization_review_permissions(), public.list_organization_requests(text, integer),
  public.get_organization_request(uuid), public.decide_organization_request(uuid, integer, text, text, text),
  public.set_organization_reviewer(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.organization_account_can_manage(uuid) to service_role;
grant execute on function public.organization_can_manage(),
  public.my_organization_registration(), public.submit_organization_registration(text, text, text, text, text, integer),
  public.my_organization_review_permissions(), public.list_organization_requests(text, integer),
  public.get_organization_request(uuid), public.decide_organization_request(uuid, integer, text, text, text),
  public.set_organization_reviewer(uuid, boolean) to authenticated;

-- Restrictive policies intersect with the existing ownership policies and leave public listings readable.
alter table public.posts enable row level security;
drop policy if exists organization_posts_insert on public.posts;
create policy organization_posts_insert on public.posts as restrictive for insert to authenticated
  with check ((select public.organization_can_manage()));
drop policy if exists organization_posts_update on public.posts;
create policy organization_posts_update on public.posts as restrictive for update to authenticated
  using ((select public.organization_can_manage())) with check ((select public.organization_can_manage()));
drop policy if exists organization_posts_delete on public.posts;
create policy organization_posts_delete on public.posts as restrictive for delete to authenticated
  using ((select public.organization_can_manage()));

drop policy if exists organization_applications_read on public.applications;
create policy organization_applications_read on public.applications as restrictive for select to authenticated
  using (volunteer_id::text = (select auth.uid())::text or (select public.organization_can_manage()));
drop policy if exists organization_applications_update on public.applications;
create policy organization_applications_update on public.applications as restrictive for update to authenticated
  using ((select public.organization_can_manage())) with check ((select public.organization_can_manage()));
drop policy if exists organization_applications_delete on public.applications;
create policy organization_applications_delete on public.applications as restrictive for delete to authenticated
  using ((select public.organization_can_manage()));

drop policy if exists organization_resumes_read on storage.objects;
create policy organization_resumes_read on storage.objects as restrictive for select to authenticated
  using (
    bucket_id <> 'resumes' or (storage.foldername(name))[1] = (select auth.uid())::text
    or (select public.organization_can_manage())
  );

commit;
