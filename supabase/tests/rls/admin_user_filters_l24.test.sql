-- admin_user_filters_l24.test.sql — proves 20261224_50 (batch l24, owner item
-- ١٤ §1): the admin users list's plan / status keys, computed on the server
-- with the same «current subscription» order as the page's badge
-- (src/lib/admin/userListFilters.ts). The cases are the ones of
-- src/lib/admin/userListFilters.test.ts («the shared case table»).
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). The
-- migration runs TWICE (idempotent). From the repo root:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_prod_search_path.sql \
--     $T/prelude_l24_admin_user_filters.sql \
--     $M/20261224_50_l24_admin_user_filters.sql \
--     $M/20261224_50_l24_admin_user_filters.sql \
--     $T/admin_user_filters_l24.test.sql
\set ON_ERROR_STOP on

-- id → (expected plan key, expected status key)
create temp table expected (id uuid primary key, label text, plan text, status text);

insert into auth.users (id, banned_until) values
  ('00000000-0000-0000-0000-0000000000a1', null),
  ('00000000-0000-0000-0000-0000000000a2', null),
  ('00000000-0000-0000-0000-0000000000a3', null),
  ('00000000-0000-0000-0000-0000000000a4', null),
  ('00000000-0000-0000-0000-0000000000a5', null),
  ('00000000-0000-0000-0000-0000000000a6', null),
  ('00000000-0000-0000-0000-0000000000a7', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000000a8', now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a9', null),
  ('00000000-0000-0000-0000-0000000000aa', null);

insert into public.profiles (id, user_type, verified_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'individual', now()),
  ('00000000-0000-0000-0000-0000000000a2', 'lawyer', null),
  ('00000000-0000-0000-0000-0000000000a3', 'lawyer', now()),
  ('00000000-0000-0000-0000-0000000000a4', 'lawyer', now()),
  ('00000000-0000-0000-0000-0000000000a5', 'firm', now()),
  ('00000000-0000-0000-0000-0000000000a6', 'lawyer', null),
  ('00000000-0000-0000-0000-0000000000a7', 'lawyer', now()),
  ('00000000-0000-0000-0000-0000000000a8', 'individual', now()),
  ('00000000-0000-0000-0000-0000000000a9', 'corporate', now()),
  ('00000000-0000-0000-0000-0000000000aa', 'lawyer', now());

insert into public.subscriptions (id, user_id, tier, status, created_at) values
  -- a3: an active pro beats a NEWER expired max
  ('10000000-0000-0000-0000-000000000031', '00000000-0000-0000-0000-0000000000a3', 'pro', 'active',  '2026-11-01T10:00:00+00'),
  ('10000000-0000-0000-0000-000000000032', '00000000-0000-0000-0000-0000000000a3', 'max', 'expired', '2026-11-20T10:00:00+00'),
  -- a4: only a trialing ai
  ('10000000-0000-0000-0000-000000000041', '00000000-0000-0000-0000-0000000000a4', 'ai',  'trialing', '2026-11-05T10:00:00+00'),
  -- a5: an active free beats a NEWER trialing pro
  ('10000000-0000-0000-0000-000000000051', '00000000-0000-0000-0000-0000000000a5', 'free', 'active',  '2026-10-01T10:00:00+00'),
  ('10000000-0000-0000-0000-000000000052', '00000000-0000-0000-0000-0000000000a5', 'pro',  'trialing', '2026-11-25T10:00:00+00'),
  -- a6: two expired rows → the newer one (corp)
  ('10000000-0000-0000-0000-000000000061', '00000000-0000-0000-0000-0000000000a6', 'max',  'expired', '2026-09-01T10:00:00+00'),
  ('10000000-0000-0000-0000-000000000062', '00000000-0000-0000-0000-0000000000a6', 'corp', 'cancelled', '2026-10-01T10:00:00+00'),
  -- a7: banned now, with an active pro
  ('10000000-0000-0000-0000-000000000071', '00000000-0000-0000-0000-0000000000a7', 'pro', 'active', '2026-11-01T10:00:00+00'),
  -- a9: two past_due rows with the SAME created_at → the larger id (ai)
  ('10000000-0000-0000-0000-000000000091', '00000000-0000-0000-0000-0000000000a9', 'max', 'past_due', '2026-11-01T10:00:00+00'),
  ('10000000-0000-0000-0000-000000000092', '00000000-0000-0000-0000-0000000000a9', 'ai',  'past_due', '2026-11-01T10:00:00+00'),
  -- aa: a trialing corp beats a NEWER expired max
  ('10000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000aa', 'corp', 'trialing', '2026-11-01T10:00:00+00'),
  ('10000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000aa', 'max',  'expired',  '2026-11-30T10:00:00+00');

insert into expected values
  ('00000000-0000-0000-0000-0000000000a1', 'no subscription, verified',              'none', 'active'),
  ('00000000-0000-0000-0000-0000000000a2', 'no subscription, unverified',            'none', 'pending'),
  ('00000000-0000-0000-0000-0000000000a3', 'active beats a newer expired',           'pro',  'active'),
  ('00000000-0000-0000-0000-0000000000a4', 'trialing only',                          'ai',   'trial'),
  ('00000000-0000-0000-0000-0000000000a5', 'active beats a newer trialing',          'free', 'active'),
  ('00000000-0000-0000-0000-0000000000a6', 'no active/trialing: the newest, unverified', 'corp', 'pending'),
  ('00000000-0000-0000-0000-0000000000a7', 'banned now wins over everything',        'pro',  'suspended'),
  ('00000000-0000-0000-0000-0000000000a8', 'an expired ban is no ban',               'none', 'active'),
  ('00000000-0000-0000-0000-0000000000a9', 'same created_at: the larger id',         'ai',   'active'),
  ('00000000-0000-0000-0000-0000000000aa', 'trialing beats a newer expired',         'corp', 'trial');

-- 1. Every case: plan key and status key as the page computes them.
do $$
declare
  r record;
  got_plan text;
  got_status text;
  bad text := '';
begin
  for r in select * from expected order by id loop
    select public.admin_user_plan_key(p), public.admin_user_status_key(p)
      into got_plan, got_status
      from public.profiles p where p.id = r.id;
    if got_plan is distinct from r.plan or got_status is distinct from r.status then
      bad := bad || format(' [%s: plan %s/%s, status %s/%s]', r.label, got_plan, r.plan, got_status, r.status);
    end if;
  end loop;
  if bad <> '' then
    raise exception 'FAIL 1: keys differ from the page''s case table:%', bad;
  end if;
  raise notice 'PASS 1: 10 cases — plan and status keys match the page''s order';
end $$;

-- 2. As a filter they NARROW the profiles (the bug was a filter that narrowed nothing).
do $$
declare
  n_all int;
  n_pro int;
  n_none int;
  n_pending int;
  n_trial int;
begin
  select count(*) into n_all from public.profiles;
  select count(*) into n_pro from public.profiles p where public.admin_user_plan_key(p) = 'pro';
  select count(*) into n_none from public.profiles p where public.admin_user_plan_key(p) = 'none';
  select count(*) into n_pending from public.profiles p where public.admin_user_status_key(p) = 'pending';
  select count(*) into n_trial from public.profiles p where public.admin_user_status_key(p) = 'trial';
  if n_all <> 10 or n_pro <> 2 or n_none <> 3 or n_pending <> 2 or n_trial <> 2 then
    raise exception 'FAIL 2: all % pro % none % pending % trial % (expected 10 / 2 / 3 / 2 / 2)', n_all, n_pro, n_none, n_pending, n_trial;
  end if;
  raise notice 'PASS 2: plan / status keys narrow the profiles (pro 2, none 3, pending 2, trial 2 of 10)';
end $$;

-- 3. A user role cannot call either function (a banned flag must not leak); the service role can.
do $$
begin
  if has_function_privilege('authenticated', 'public.admin_user_status_key(public.profiles)', 'EXECUTE')
     or has_function_privilege('anon', 'public.admin_user_status_key(public.profiles)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.admin_user_plan_key(public.profiles)', 'EXECUTE')
     or has_function_privilege('anon', 'public.admin_user_plan_key(public.profiles)', 'EXECUTE')
     or has_function_privilege('app_user', 'public.admin_user_status_key(public.profiles)', 'EXECUTE') then
    raise exception 'FAIL 3: a user role can call an admin key function';
  end if;
  if not has_function_privilege('service_role', 'public.admin_user_status_key(public.profiles)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.admin_user_plan_key(public.profiles)', 'EXECUTE') then
    raise exception 'FAIL 3: the service role cannot call the key functions';
  end if;
  raise notice 'PASS 3: service role only';
end $$;

set role app_user;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a7', false);
do $$
begin
  begin
    perform public.admin_user_status_key(p) from public.profiles p where p.id = '00000000-0000-0000-0000-0000000000a7';
    raise exception 'FAIL 4: a signed-in user read their own status key';
  exception when insufficient_privilege then
    raise notice 'PASS 4: a signed-in user is refused (42501)';
  end;
end $$;
reset role;

select 'admin_user_filters_l24: all checks passed' as result;
