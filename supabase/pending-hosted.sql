-- TerraSpec Web: changes to apply to the EXISTING hosted Supabase database.
--
-- Run this file ONCE in the Supabase SQL Editor (Dashboard > SQL Editor > New query > paste > Run).
-- A fresh database does not need it: supabase/schema.sql already contains all of it.
-- It is idempotent, so running it a second time does no harm.
--
-- 1. Profiles: planners no longer read other users' profiles (which exposed every account's
--    email). Admins still read all profiles (Admin > Users). The report archive gets the names
--    of who generated each report from public.profile_names(), names only, staff only.
-- 2. Dashboard: public.active_report_count(), the number of reports that are not archived, for
--    the public dashboard (reports themselves stay staff-only).

-- 1. Profiles -----------------------------------------------------------------
drop policy if exists "Read own profile or admin reads all" on public.profiles;
drop policy if exists "Read own profile or reviewers read all" on public.profiles;
create policy "Read own profile or admin reads all" on public.profiles for select to authenticated
  using (id = auth.uid() or public.current_user_role() = 'admin');

create or replace function public.profile_names(ids uuid[])
returns table (id uuid, full_name text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.id, p.full_name
  from public.profiles p
  where p.id = any (ids)
    and public.current_user_role() in ('admin', 'planner');
$$;

revoke all on function public.profile_names(uuid[]) from public, anon;
grant execute on function public.profile_names(uuid[]) to authenticated;

-- 2. Dashboard ----------------------------------------------------------------
create or replace function public.active_report_count()
returns bigint
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*) from public.reports where status not in ('Archived');
$$;

grant execute on function public.active_report_count() to anon, authenticated;
