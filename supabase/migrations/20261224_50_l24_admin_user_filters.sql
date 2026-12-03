-- =============================================================================
-- Migration: 20261224_50_l24_admin_user_filters.sql   (verify id: l24_admin)
-- =============================================================================
-- PURPOSE (owner replies of 1–2 Dec 2026, file 01 item ١٤ §1; batch l24 «admin»)
--
--   The admin users list (/dashboard/admin/users, GET /api/v1/admin/users)
--   had «الخطة» and «الحالة» filters that narrowed NOTHING on the server: the
--   route applied them to the EMBEDDED `subscriptions!left(...)` rows, so every
--   profile still came back (the route's own «NOT LOAD-BEARING» note), and the
--   page could only filter the rows it had already loaded.
--
--   This file adds two PostgREST computed fields on public.profiles, so the
--   route filters the PROFILES (and the exact count) with a plain
--   `admin_user_plan_key=eq.pro` / `admin_user_status_key=eq.pending`:
--
--     admin_user_plan_key(profiles)   → the tier of the account's current
--       subscription, or 'none' when it has no subscriptions row at all.
--     admin_user_status_key(profiles) → 'suspended' (auth.users.banned_until
--       in the future — the same test as admin_suspended_user_ids,
--       20261124_60), else 'trial' (current subscription trialing), else
--       'pending' (profiles.verified_at empty), else 'active'.
--
--   «Current subscription» = an active row first, then a trialing one, then
--   the newest by created_at, ties by id. The page's badge uses the same
--   order (src/lib/admin/userListFilters.ts, pickCurrentSubscription), and
--   supabase/tests/rls/admin_user_filters_l24.test.sql runs the same cases as
--   userListFilters.test.ts — a filter chip and a row badge cannot disagree.
--
-- SECURITY
--   SECURITY DEFINER (it reads auth.users), search_path = '', every name
--   qualified. Service role only: anon / authenticated cannot call it, so a
--   signed-in user cannot select `admin_user_status_key` on a profile they can
--   see and learn whether that account is banned.
--
-- RUN: BEFORE the l24 deploy. Until it runs, the list still works; only the
--   plan / status filters answer an Arabic «needs a database update» (503).
-- Idempotent (create or replace). No data changes.
-- Docker: supabase/tests/rls/admin_user_filters_l24.test.sql
-- =============================================================================

begin;
set local lock_timeout = '5s';

create or replace function public.admin_user_plan_key(p public.profiles)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.tier
       from public.subscriptions s
      where s.user_id = p.id
      order by (s.status = 'active') desc, (s.status = 'trialing') desc, s.created_at desc, s.id desc
      limit 1),
    'none')
$$;

comment on function public.admin_user_plan_key(public.profiles) is
  'l24 (20261224_50): the admin users list''s plan key — the tier of the current subscription (active, else trialing, else newest), ''none'' without one. A PostgREST computed field; service role only.';

create or replace function public.admin_user_status_key(p public.profiles)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from auth.users u
                  where u.id = p.id and u.banned_until is not null and u.banned_until > pg_catalog.now())
      then 'suspended'
    when (select s.status
            from public.subscriptions s
           where s.user_id = p.id
           order by (s.status = 'active') desc, (s.status = 'trialing') desc, s.created_at desc, s.id desc
           limit 1) = 'trialing'
      then 'trial'
    when p.verified_at is null
      then 'pending'
    else 'active'
  end
$$;

comment on function public.admin_user_status_key(public.profiles) is
  'l24 (20261224_50): the admin users list''s status key — suspended (banned_until in the future) > trial (current subscription trialing) > pending (verified_at empty) > active. A PostgREST computed field; service role only.';

do $priv$
declare
  f text;
begin
  foreach f in array array['public.admin_user_plan_key(public.profiles)', 'public.admin_user_status_key(public.profiles)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end
$priv$;

-- Prod trap (l21, 2026-12-01): supabase_admin's search_path includes auth, so
-- any text the check reads must be read under an empty path.
set local search_path = '';

do $verify$
declare
  missing text := '';
  f text;
  src text;
  pick constant text := 'order by (s.status = ''active'') desc, (s.status = ''trialing'') desc, s.created_at desc, s.id desc';
begin
  foreach f in array array['public.admin_user_plan_key(public.profiles)', 'public.admin_user_status_key(public.profiles)'] loop
    if pg_catalog.to_regprocedure(f) is null then
      missing := missing || pg_catalog.format(' %s is missing;', f);
      continue;
    end if;
    if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] and p.provolatile = 's'
                       from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure(f)), false) then
      missing := missing || pg_catalog.format(' %s is not a STABLE SECURITY DEFINER with search_path = '''';', f);
    end if;
    if pg_catalog.has_function_privilege('public', f, 'EXECUTE')
       or (exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') and pg_catalog.has_function_privilege('anon', f, 'EXECUTE'))
       or (exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') and pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE')) then
      missing := missing || pg_catalog.format(' %s is callable by public / anon / authenticated;', f);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role')
       and not pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') then
      missing := missing || pg_catalog.format(' service_role cannot call %s;', f);
    end if;
    src := coalesce((select p.prosrc from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure(f)), '');
    if pg_catalog.strpos(src, pick) = 0 then
      missing := missing || pg_catalog.format(' %s does not pick the current subscription in the page''s order;', f);
    end if;
  end loop;
  src := coalesce((select p.prosrc from pg_catalog.pg_proc p
                    where p.oid = pg_catalog.to_regprocedure('public.admin_user_status_key(public.profiles)')), '');
  if pg_catalog.strpos(src, 'u.banned_until > pg_catalog.now()') = 0 or pg_catalog.strpos(src, 'p.verified_at is null') = 0 then
    missing := missing || ' admin_user_status_key lost the ban test or the verified_at test;';
  end if;
  src := coalesce((select p.prosrc from pg_catalog.pg_proc p
                    where p.oid = pg_catalog.to_regprocedure('public.admin_user_plan_key(public.profiles)')), '');
  if pg_catalog.strpos(src, '''none''') = 0 then
    missing := missing || ' admin_user_plan_key does not answer ''none'' without a subscription;';
  end if;

  if missing <> '' then
    raise exception 'l24_admin verify:%', missing;
  end if;
  raise notice 'l24_admin verify: OK — admin_user_plan_key / admin_user_status_key on profiles (computed fields for the admin users list), STABLE SECURITY DEFINER, search_path empty, service role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261224_50 admin users list: plan / status filters narrow on the server (owner item ١٤)' as migration,
       pg_catalog.to_regprocedure('public.admin_user_plan_key(public.profiles)') is not null
       and pg_catalog.to_regprocedure('public.admin_user_status_key(public.profiles)') is not null
       and not pg_catalog.has_function_privilege('authenticated', 'public.admin_user_status_key(public.profiles)', 'EXECUTE')
       and not pg_catalog.has_function_privilege('anon', 'public.admin_user_status_key(public.profiles)', 'EXECUTE') as ok;
