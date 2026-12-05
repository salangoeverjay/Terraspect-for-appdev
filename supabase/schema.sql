-- TerraSpec Web — database schema, roles and Row Level Security.
-- Run this first in the Supabase SQL Editor, then run seed.sql.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- One profile per Supabase Auth user. Role decides what the user may do.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  role text not null default 'viewer' check (role in ('admin', 'planner', 'viewer')),
  created_at timestamptz not null default now()
);

-- The 40 barangays of Panabo City (CLUP 2020 data, from TerraSpec).
create table if not exists public.barangays (
  id integer primary key,
  name text not null unique,
  map_name text not null,
  psgc bigint not null unique,
  unit_type text not null check (unit_type in ('Urban', 'Rural')),
  area_ha numeric(10, 2) not null,
  population_2020 integer not null,
  density_per_km2 numeric(10, 2) not null,
  settlement_tier text
);

-- The seven suitability criteria.
create table if not exists public.criteria (
  id integer primary key,
  name text not null unique,
  key text not null unique,
  description text not null default ''
);

-- AHP weight of each criterion for each land use. Admins can change these.
create table if not exists public.criterion_weights (
  criterion_id integer not null references public.criteria (id) on delete cascade,
  land_use text not null check (land_use in ('commercial', 'residential', 'industrial', 'agricultural', 'reforestation')),
  weight numeric(5, 4) not null check (weight >= 0 and weight <= 1),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  primary key (criterion_id, land_use)
);

-- Constraint sieve result per barangay and land use (usable land after removing
-- excluded zoning classes and very-high flood / high landslide land).
create table if not exists public.land_assessments (
  barangay_id integer not null references public.barangays (id) on delete cascade,
  land_use text not null check (land_use in ('commercial', 'residential', 'industrial', 'agricultural', 'reforestation')),
  excluded boolean not null default false,
  usable_share numeric(6, 4) not null,
  usable_area_ha numeric(10, 2) not null,
  primary key (barangay_id, land_use)
);

-- Normalised 0–1 score of each criterion per barangay and land use.
create table if not exists public.criterion_scores (
  barangay_id integer not null,
  land_use text not null,
  criterion_id integer not null references public.criteria (id) on delete cascade,
  score numeric(6, 4) not null check (score >= 0 and score <= 1),
  primary key (barangay_id, land_use, criterion_id),
  foreign key (barangay_id, land_use) references public.land_assessments (barangay_id, land_use) on delete cascade
);

-- Site proposals filed by signed-in users and reviewed by planners/admins.
create table if not exists public.site_proposals (
  id bigint generated always as identity primary key,
  barangay_id integer not null references public.barangays (id) on delete restrict,
  land_use text not null check (land_use in ('commercial', 'residential', 'industrial', 'agricultural', 'reforestation')),
  title text not null check (char_length(title) between 3 and 120),
  area_ha numeric(10, 2) not null check (area_ha > 0),
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text not null default '',
  created_by uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  reviewed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists site_proposals_created_by_idx on public.site_proposals (created_by);
create index if not exists site_proposals_barangay_idx on public.site_proposals (barangay_id);

-- ---------------------------------------------------------------------------
-- Helpers and triggers
-- ---------------------------------------------------------------------------

-- Role of the signed-in user (security definer so policies can read profiles without recursion).
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Every new Auth user gets a viewer profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), coalesce(new.email, ''));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only admins may change a role (users may still edit their own name).
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() is null in the SQL Editor, where the project owner sets the first admin.
  if new.role is distinct from old.role and auth.uid() is not null
     and coalesce(public.current_user_role(), '') <> 'admin' then
    raise exception 'Only an admin can change roles';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_profile_role on public.profiles;
create trigger guard_profile_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

-- Owners may edit only the proposal itself while it is pending; only reviewers set the status.
create or replace function public.guard_proposal_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  reviewer boolean := coalesce(public.current_user_role(), '') in ('admin', 'planner');
begin
  if not reviewer then
    if old.status <> 'pending' then
      raise exception 'A reviewed proposal can no longer be edited';
    end if;
    if new.status is distinct from old.status or new.review_note is distinct from old.review_note then
      raise exception 'Only planners and admins can review proposals';
    end if;
  end if;
  if new.status is distinct from old.status then
    new.reviewed_by := auth.uid();
  end if;
  new.created_by := old.created_by;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_proposal_update on public.site_proposals;
create trigger guard_proposal_update
  before update on public.site_proposals
  for each row execute function public.guard_proposal_update();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.barangays enable row level security;
alter table public.criteria enable row level security;
alter table public.criterion_weights enable row level security;
alter table public.land_assessments enable row level security;
alter table public.criterion_scores enable row level security;
alter table public.site_proposals enable row level security;

-- Reference data: anyone (even signed out) can read the map and the scores.
drop policy if exists "Anyone can read barangays" on public.barangays;
create policy "Anyone can read barangays" on public.barangays for select using (true);
drop policy if exists "Anyone can read criteria" on public.criteria;
create policy "Anyone can read criteria" on public.criteria for select using (true);
drop policy if exists "Anyone can read land assessments" on public.land_assessments;
create policy "Anyone can read land assessments" on public.land_assessments for select using (true);
drop policy if exists "Anyone can read criterion scores" on public.criterion_scores;
create policy "Anyone can read criterion scores" on public.criterion_scores for select using (true);
drop policy if exists "Anyone can read weights" on public.criterion_weights;
create policy "Anyone can read weights" on public.criterion_weights for select using (true);

-- Weights: only admins change them.
drop policy if exists "Admins update weights" on public.criterion_weights;
create policy "Admins update weights" on public.criterion_weights for update to authenticated
  using (public.current_user_role() = 'admin')
  with check (public.current_user_role() = 'admin');

-- Profiles: you see your own; planners see names (to review proposals); admins see and update everyone.
drop policy if exists "Read own profile or admin reads all" on public.profiles;
drop policy if exists "Read own profile or reviewers read all" on public.profiles;
create policy "Read own profile or reviewers read all" on public.profiles for select to authenticated
  using (id = auth.uid() or public.current_user_role() in ('admin', 'planner'));
drop policy if exists "Update own profile or admin updates all" on public.profiles;
create policy "Update own profile or admin updates all" on public.profiles for update to authenticated
  using (id = auth.uid() or public.current_user_role() = 'admin')
  with check (id = auth.uid() or public.current_user_role() = 'admin');

-- Proposals: owners manage their own; planners/admins see and review all; admins delete any.
drop policy if exists "Read own proposals or reviewers read all" on public.site_proposals;
create policy "Read own proposals or reviewers read all" on public.site_proposals for select to authenticated
  using (created_by = auth.uid() or public.current_user_role() in ('admin', 'planner'));
drop policy if exists "Signed-in users create their own proposals" on public.site_proposals;
create policy "Signed-in users create their own proposals" on public.site_proposals for insert to authenticated
  with check (created_by = auth.uid() and status = 'pending');
drop policy if exists "Owners or reviewers update proposals" on public.site_proposals;
create policy "Owners or reviewers update proposals" on public.site_proposals for update to authenticated
  using (created_by = auth.uid() or public.current_user_role() in ('admin', 'planner'))
  with check (true);
drop policy if exists "Owners delete pending proposals, admins delete any" on public.site_proposals;
create policy "Owners delete pending proposals, admins delete any" on public.site_proposals for delete to authenticated
  using ((created_by = auth.uid() and status = 'pending') or public.current_user_role() = 'admin');

-- ---------------------------------------------------------------------------
-- Make yourself admin after signing up (run once, with your own email):
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'you@example.com');
-- ---------------------------------------------------------------------------
