-- =============================================================================
-- Migration: 20261215_71_live29_admin_account_facts.sql   (batch l20, live29)
-- =============================================================================
-- LIVE-29-01 part 2 + LIVE-29-02 (owner live test of 29 Nov 2026): the admin
-- screens /dashboard/admin/entitlements and /dashboard/admin/users show, for
-- every account, whether its mobile is confirmed, when it was created and last
-- signed in, its current library subscription, a warning when its mobile is
-- held by other accounts, and ONE balance formula — the wallet points, the
-- library-question credits (× 5) and the total the library gate counts.
--
-- WHAT IT ADDS: one read-only function, service role only.
--   public.admin_account_facts(p_users uuid[]) → one row per id:
--     user_id, created_at, last_sign_in_at        (auth.users)
--     phone_verified_at                           (profiles, the WhatsApp code)
--     phone_shared_with, phone_shared_confirmed   other accounts holding the
--                       same number, folded exactly as 20261208_51 folds it
--                       («+9665…», «9665…», «05…» are one number); 0 with no number
--     library_plan_ref, library_active, library_ends_at
--                       the grant running now (starts_at <= now < ends_at, not
--                       revoked) — else the next one waiting — and the latest
--                       end of the chain (renewals stack after it)
--     wallet_points     sum of points_left over the lots not yet expired
--                       (admin_points_balances / points_balance)
--     library_credits   founder library-question credits left, not ended
--                       (membership_credits kind 'library_question'); the
--                       library gate counts each as 5 points
--     library_min_points  library_min_points_to_browse as the gate reads it
--                       ({"points": n}, 0..100000, anything else → 50; 0 = off)
--   Writes nothing. An id with no account comes back with nulls / zeros.
--
-- SECURITY: SECURITY DEFINER with an empty search_path, every name qualified;
-- EXECUTE for service_role only (the admin route calls it with the service
-- client after requireStaff). anon / authenticated get nothing.
--
-- ORDER: before or after the deploy. Before it runs the screens show «—» for
-- these fields (the route reads PGRST202 / 42883 as "not installed").
--
-- RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261215_71_live29_admin_account_facts.sql
--   Expect: NOTICE  live29_account_facts verify: OK …   and a final row with `t`.
--   Idempotent: safe to run twice.
--
-- ROLLBACK: drop function if exists public.admin_account_facts(uuid[]);
--
-- PREREQUISITES (the file raises without them): profiles.phone_verified_at
-- (20261205_10), library_access_grants (+ revoked_at, 20261030_65),
-- points_lots (20261022_20), platform_settings. membership_credits is optional
-- (read through to_regclass: a database without it counts 0 credits).
-- =============================================================================

set lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.profiles') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'profiles' and column_name = 'phone_verified_at') then
    raise exception '20261215_71: profiles.phone_verified_at is missing — run 20261205_10 first';
  end if;
  if to_regclass('public.library_access_grants') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'library_access_grants' and column_name = 'revoked_at') then
    raise exception '20261215_71: library_access_grants.revoked_at is missing — run 20261030_65 first';
  end if;
  if to_regclass('public.points_lots') is null then
    raise exception '20261215_71: points_lots is missing — run 20261022_20 first';
  end if;
  if to_regclass('public.platform_settings') is null then
    raise exception '20261215_71: platform_settings is missing';
  end if;
end
$pre$;

-- The founder's library-question credits, read only where the table exists
-- (dynamic SQL, so the function above compiles on a database without it).
create or replace function public.admin_account_library_credits(p_user uuid)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v int := 0;
begin
  if to_regclass('public.membership_credits') is null then
    return 0;
  end if;
  execute 'select coalesce(sum(mc.remaining), 0)::int from public.membership_credits mc
            where mc.user_id = $1 and mc.kind = ''library_question'' and mc.remaining > 0 and mc.ends_at > now()'
    into v using p_user;
  return coalesce(v, 0);
end;
$$;

create or replace function public.admin_account_facts(p_users uuid[])
returns table (
  user_id                uuid,
  created_at             timestamptz,
  last_sign_in_at        timestamptz,
  phone_verified_at      timestamptz,
  phone_shared_with      int,
  phone_shared_confirmed int,
  library_plan_ref       text,
  library_active         boolean,
  library_ends_at        timestamptz,
  wallet_points          int,
  library_credits        int,
  library_min_points     int
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_set     jsonb;
  v_raw     numeric;
  v_min     int := 50;
  v_credits boolean := to_regclass('public.membership_credits') is not null;
begin
  -- the gate's minimum, parsed as 20261209_50 / pointsGate.ts parse it
  select ps.value into v_set from public.platform_settings ps where ps.key = 'library_min_points_to_browse';
  if v_set is not null and pg_catalog.jsonb_typeof(v_set) = 'object' and pg_catalog.jsonb_typeof(v_set -> 'points') = 'number' then
    v_raw := (v_set ->> 'points')::numeric;
    if v_raw = pg_catalog.trunc(v_raw) and v_raw between 0 and 100000 then
      v_min := v_raw::int;
    end if;
  end if;

  return query
  with ids as (
    select distinct x.id from pg_catalog.unnest(coalesce(p_users, '{}'::uuid[])) as x(id) where x.id is not null
  ),
  folded as (
    -- 20261208_51's fold, verbatim
    select p.id,
           p.phone_verified_at,
           case
             when pg_catalog.btrim(p.phone) ~ '^\+9665[0-9]{8}$' then pg_catalog.btrim(p.phone)
             when pg_catalog.btrim(p.phone) ~ '^9665[0-9]{8}$'   then '+' || pg_catalog.btrim(p.phone)
             when pg_catalog.btrim(p.phone) ~ '^05[0-9]{8}$'     then '+966' || pg_catalog.substr(pg_catalog.btrim(p.phone), 2)
             else pg_catalog.btrim(p.phone)
           end as number
      from public.profiles p
     where coalesce(pg_catalog.btrim(p.phone), '') <> ''
  ),
  shared as (
    select i.id,
           pg_catalog.count(o.id)::int                                            as n_all,
           pg_catalog.count(o.id) filter (where o.phone_verified_at is not null)::int as n_confirmed
      from ids i
      join folded f on f.id = i.id
      join folded o on o.number = f.number and o.id <> f.id
     group by i.id
  ),
  lib as (
    select distinct on (g.user_id)
           g.user_id, g.plan_ref,
           (g.starts_at <= pg_catalog.now()) as active
      from public.library_access_grants g
      join ids i on i.id = g.user_id
     where g.revoked_at is null and g.ends_at > pg_catalog.now()
     order by g.user_id, (g.starts_at <= pg_catalog.now()) desc, g.starts_at, g.id
  ),
  lib_end as (
    select g.user_id, pg_catalog.max(g.ends_at) as ends_at
      from public.library_access_grants g
      join ids i on i.id = g.user_id
     where g.revoked_at is null and g.ends_at > pg_catalog.now()
     group by g.user_id
  ),
  wallet as (
    select l.user_id, coalesce(pg_catalog.sum(l.points_left), 0)::int as points
      from public.points_lots l
      join ids i on i.id = l.user_id
     where l.expires_at > pg_catalog.now()
     group by l.user_id
  )
  select i.id,
         u.created_at,
         u.last_sign_in_at,
         pr.phone_verified_at,
         coalesce(s.n_all, 0),
         coalesce(s.n_confirmed, 0),
         lb.plan_ref,
         coalesce(lb.active, false),
         le.ends_at,
         coalesce(w.points, 0),
         case when v_credits then public.admin_account_library_credits(i.id) else 0 end,
         v_min
    from ids i
    left join auth.users u       on u.id = i.id
    left join public.profiles pr on pr.id = i.id
    left join shared s           on s.id = i.id
    left join lib lb             on lb.user_id = i.id
    left join lib_end le         on le.user_id = i.id
    left join wallet w           on w.user_id = i.id;
end;
$$;

comment on function public.admin_account_facts(uuid[]) is
  'LIVE-29-01/02 (20261215_71, batch l20): per account — created / last sign-in, mobile confirmed, other accounts on the same folded number (20261208_51''s fold), the current library grant and its stacked end, wallet points, library-question credits (the gate counts × 5) and library_min_points_to_browse. Read only. Service role only.';
comment on function public.admin_account_library_credits(uuid) is
  'Helper of admin_account_facts (20261215_71): founder library-question credits left, not ended; 0 without membership_credits. Service role only.';

revoke all on function public.admin_account_facts(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_account_library_credits(uuid) from public, anon, authenticated;
grant execute on function public.admin_account_facts(uuid[]) to service_role;
grant execute on function public.admin_account_library_credits(uuid) to service_role;

notify pgrst, 'reload schema';

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  fn text;
begin
  foreach fn in array array['public.admin_account_facts(uuid[])', 'public.admin_account_library_credits(uuid)'] loop
    if to_regprocedure(fn) is null then
      missing := missing || format(' %s is missing;', fn);
      continue;
    end if;
    if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure(fn)), false) then
      missing := missing || format(' %s is not SECURITY DEFINER with an empty search_path;', fn);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon')
       and has_function_privilege('anon', to_regprocedure(fn), 'EXECUTE') then
      missing := missing || format(' anon may execute %s;', fn);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
       and has_function_privilege('authenticated', to_regprocedure(fn), 'EXECUTE') then
      missing := missing || format(' authenticated may execute %s;', fn);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role')
       and not has_function_privilege('service_role', to_regprocedure(fn), 'EXECUTE') then
      missing := missing || format(' service_role may not execute %s;', fn);
    end if;
  end loop;
  if missing <> '' then
    raise exception 'live29_account_facts verify: FAILED —%', missing;
  end if;
  raise notice 'live29_account_facts verify: OK — admin_account_facts(uuid[]) + its credits helper, SECURITY DEFINER, empty search_path, service role only';
end
$verify$;

select 'live29 admin account facts (20261215_71)' as migration, true;
