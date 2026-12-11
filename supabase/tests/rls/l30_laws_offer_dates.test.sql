-- l30_laws_offer_dates.test.sql — proves 20270107_30 (owner package v3 of
-- 11 Dec 2026, file 08 item 5: LAWYER30 free until 31 Dec 2026, the 150
-- stage from 1 Jan 2027, no automatic 300 until an admin sets its date),
-- run AFTER the l28 admin switch exactly as production stands today
-- (l28_laws_offer_switch.fixture.sql: stage-1 key 2026-12-09T21:00:00.000000Z,
-- the LAWYER30 row [2026-12-01 00:00+03, 2026-12-20 00:00+03)):
--   T0  objects and privileges: laws_offer_stage_between (pure), the two key
--       readers and the new setter (SECURITY DEFINER, empty search_path,
--       service role only); laws_offer_stage keeps its signature and
--       privileges; laws_offer_stage_at (the l28 durations) still there;
--   T1  the owner's dates written: laws_offer_stage2_starts_at =
--       "2026-12-31T21:00:00.000000Z", laws_offer_stage3_starts_at = JSON
--       null; the LAWYER30 row ends 2027-01-01 00:00+03 — its start,
--       is_active, plan, code and days untouched; the stage-1 key untouched;
--   T2  the stage at the brief's instants: 2026-12-25 free, 2027-01-05
--       paid150, 2027-06-01 paid150 (paid300 null), and at the edges;
--   T3  the admin sets paid300 to 2027-02-01 00:00+03 (rolled back): the key,
--       the row unchanged, 2027-02-02 paid300, 2027-01-31 23:59:59.999
--       paid150; the l30 _verify query reads t in that state; a second
--       identical call changes nothing; back to null → paid150 on 2027-02-02;
--   T4  the refusals of laws_offer_set_stage_dates (22023): no stage-1 start,
--       a null paid150 start, paid150 not after the stage-1 start, paid300
--       not after paid150, out of 2026–2029, a NEW paid150 / paid300 start
--       in the past without p_force; with p_force it goes through (rolled
--       back) and moves the row's end with it;
--   T5  the stage-1 setter, re-called as documented (the repair call), keeps
--       the free end at the stored paid150 start (never start + 10 days) and
--       changes nothing; a start at / after the paid150 start is refused;
--   T6  the redeem / paid functions were not re-created and still ask
--       laws_offer_stage; a lawyer redeeming LAWYER30 in a free stage writes
--       a 'free' claim (stage dates moved around now(), rolled back).
-- Every assertion RAISES. Runs on any day (the calls whose dates may be past
-- by then pass p_force => true; the "past" cases use now()-relative dates).
--
-- CHAIN (run.sh, PG_IMAGE=postgres:15-alpine; stubs.sql loads first by
-- itself). From the worktree root, in Git Bash — the full script is
-- C:\Users\LOQ\AppData\Local\Temp\claude\s\775003918096\scratchpad\l30-docker.sh:
--   PROD = the l28 chain (D:\nzwt\reports\l28-offer-docker.sh: L20, the memo
--          pair, 20261220_11, 20261224_10, prelude_l28_redeemed_before.sql);
--   then 20261229_10 20261229_10 l28_laws_offer_switch.fixture.sql
--        20270107_30 20270107_30
--        <the l21_lawyer30_open + l24_offer + l28_laws_offer + l30_laws_offer_dates blocks of _verify.sql>
--        l30_laws_offer_dates.test.sql                              (×2 runs)
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270107_30
-- runs → «T0 FAIL: the l30 functions do not exist».

\set ON_ERROR_STOP on

-- ── T0 ──────────────────────────────────────────────────────────────────────
do $$
declare
  f text;
begin
  if to_regprocedure('public.laws_offer_stage_between(timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone)') is null
     or to_regprocedure('public.laws_offer_stage2_start()') is null
     or to_regprocedure('public.laws_offer_stage3_start()') is null
     or to_regprocedure('public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)') is null then
    raise exception 'T0 FAIL: the l30 functions do not exist';
  end if;
  if to_regprocedure('public.laws_offer_stage_at(timestamp with time zone, timestamp with time zone)') is null then
    raise exception 'T0 FAIL: laws_offer_stage_at (l28) is gone';
  end if;
  if (select p.provolatile from pg_catalog.pg_proc p
       where p.oid = 'public.laws_offer_stage_between(timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone)'::regprocedure) <> 'i' then
    raise exception 'T0 FAIL: laws_offer_stage_between is not immutable';
  end if;
  foreach f in array array[
    'public.laws_offer_stage2_start()',
    'public.laws_offer_stage3_start()',
    'public.laws_offer_stage(timestamp with time zone)',
    'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)',
    'public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)'] loop
    if not exists (select 1 from pg_catalog.pg_proc p
                    where p.oid = f::regprocedure and p.prosecdef and p.proconfig @> array['search_path=""']) then
      raise exception 'T0 FAIL: % is not SECURITY DEFINER with an empty search_path', f;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception 'T0 FAIL: % is not service role only', f;
    end if;
  end loop;
  if (select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('laws_offer_stage', 'laws_offer_set_stage1_start', 'laws_offer_set_stage_dates')) <> 3 then
    raise exception 'T0 FAIL: a second overload of laws_offer_stage / the setters exists';
  end if;
  raise notice 'T0 PASS: the pure twin, the two key readers and the new setter exist (definer, empty search_path, service role only); laws_offer_stage and the stage-1 setter keep one signature each; laws_offer_stage_at still there';
end $$;

-- ── T1 ──────────────────────────────────────────────────────────────────────
do $$
declare
  c record;
begin
  if (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at') is distinct from '"2026-12-31T21:00:00.000000Z"'::jsonb then
    raise exception 'T1 FAIL: laws_offer_stage2_starts_at = %', (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at');
  end if;
  if (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at') is distinct from 'null'::jsonb then
    raise exception 'T1 FAIL: laws_offer_stage3_starts_at = %', (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at');
  end if;
  if (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage1_starts_at') is distinct from '"2026-12-09T21:00:00.000000Z"'::jsonb then
    raise exception 'T1 FAIL: the stage-1 key changed: %', (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage1_starts_at');
  end if;
  if public.laws_offer_stage2_start() is distinct from '2027-01-01 00:00:00+03'::timestamptz or public.laws_offer_stage3_start() is not null then
    raise exception 'T1 FAIL: the readers answer % / %', public.laws_offer_stage2_start(), public.laws_offer_stage3_start();
  end if;
  select * into c from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3';
  if c.ends_at is distinct from '2027-01-01 00:00:00+03'::timestamptz
     or c.starts_at is distinct from '2026-12-01 00:00:00+03'::timestamptz
     or c.is_active is not true or c.plan_ref is distinct from 'lib-m1' or c.coupon_code is distinct from 'LAWYER30' or c.trial_days is distinct from 30 then
    raise exception 'T1 FAIL: the LAWYER30 row is % → % active=% % % %', c.starts_at, c.ends_at, c.is_active, c.plan_ref, c.coupon_code, c.trial_days;
  end if;
  if (select count(*) from public.verified_library_trial_campaign) <> 1 then
    raise exception 'T1 FAIL: % campaign rows', (select count(*) from public.verified_library_trial_campaign);
  end if;
  raise notice 'T1 PASS: stage2 key "2026-12-31T21:00:00.000000Z", stage3 key null, stage-1 key untouched; LAWYER30 row [2026-12-01 00:00+03, 2027-01-01 00:00+03), active, lib-m1, 30 days';
end $$;

-- ── T2 ──────────────────────────────────────────────────────────────────────
do $$
declare
  t record;
begin
  for t in select * from (values
      ('2026-12-10 00:00:00+03'::timestamptz, 'free'),
      ('2026-12-20 00:00:00+03', 'free'),          -- the l28 free end: still free
      ('2026-12-25 00:00:00+03', 'free'),          -- brief
      ('2026-12-31 23:59:59.999+03', 'free'),
      ('2027-01-01 00:00:00+03', 'paid150'),
      ('2027-01-05 00:00:00+03', 'paid150'),       -- brief
      ('2027-01-19 00:00:00+03', 'paid150'),       -- the l28 paid300 start: no automatic 300
      ('2027-06-01 00:00:00+03', 'paid150'),       -- brief
      ('2031-01-01 00:00:00+03', 'paid150')) v(at, want) loop
    if public.laws_offer_stage(t.at) is distinct from t.want then
      raise exception 'T2 FAIL: laws_offer_stage(%) = %, want %', t.at, public.laws_offer_stage(t.at), t.want;
    end if;
  end loop;
  raise notice 'T2 PASS: 2026-12-25 free, 2027-01-05 paid150, 2027-06-01 paid150 (paid300 not set); free until 2027-01-01 00:00+03 exactly; no 300 on 2027-01-19 or ever';
end $$;

-- ── T3 (rolled back) ────────────────────────────────────────────────────────
begin;
do $$
declare
  r jsonb;
  ok boolean;
begin
  r := public.laws_offer_set_stage_dates('2027-01-01 00:00:00+03', '2027-02-01 00:00:00+03', p_force => true);
  if (r ->> 'ok')::boolean is not true or (r ->> 'keys_changed')::int <> 1 or (r ->> 'campaign_rows_changed')::int <> 0 then
    raise exception 'T3 FAIL: setting paid300 answered %', r;
  end if;
  if (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at') is distinct from '"2027-01-31T21:00:00.000000Z"'::jsonb
     or (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at') is distinct from '"2026-12-31T21:00:00.000000Z"'::jsonb then
    raise exception 'T3 FAIL: the keys are % / %',
      (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at'),
      (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at');
  end if;
  if public.laws_offer_stage('2027-02-02 00:00:00+03') <> 'paid300'
     or public.laws_offer_stage('2027-02-01 00:00:00+03') <> 'paid300'
     or public.laws_offer_stage('2027-01-31 23:59:59.999+03') <> 'paid150'
     or public.laws_offer_stage('2027-01-05 00:00:00+03') <> 'paid150'
     or public.laws_offer_stage('2026-12-25 00:00:00+03') <> 'free' then
    raise exception 'T3 FAIL: with paid300 set: 2026-12-25 %, 2027-01-05 %, 2027-01-31 23:59 %, 2027-02-02 %',
      public.laws_offer_stage('2026-12-25 00:00:00+03'), public.laws_offer_stage('2027-01-05 00:00:00+03'),
      public.laws_offer_stage('2027-01-31 23:59:59.999+03'), public.laws_offer_stage('2027-02-02 00:00:00+03');
  end if;
  if (select vc.ends_at from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3') <> '2027-01-01 00:00:00+03'::timestamptz then
    raise exception 'T3 FAIL: the LAWYER30 row moved';
  end if;
  -- the same call again changes nothing
  r := public.laws_offer_set_stage_dates('2027-01-01 00:00:00+03', '2027-02-01 00:00:00+03', p_force => true);
  if (r ->> 'keys_changed')::int <> 0 or (r ->> 'campaign_rows_changed')::int <> 0 then
    raise exception 'T3 FAIL: the second identical call changed something: %', r;
  end if;
  -- the l30 _verify condition holds in this state (paid300 set, after paid150)
  select exists (select 1 from public.platform_settings p3
                   join public.platform_settings p2 on p2.key = 'laws_offer_stage2_starts_at'
                  where p3.key = 'laws_offer_stage3_starts_at' and pg_catalog.jsonb_typeof(p3.value) = 'string'
                    and p3.value #>> '{}' > p2.value #>> '{}') into ok;
  if not ok then
    raise exception 'T3 FAIL: the stored paid300 start does not compare after the paid150 start as text';
  end if;
  -- back to "not decided"
  r := public.laws_offer_set_stage_dates('2027-01-01 00:00:00+03', null, p_force => true);
  if (select ps.value from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at') is distinct from 'null'::jsonb
     or public.laws_offer_stage('2027-02-02 00:00:00+03') <> 'paid150' then
    raise exception 'T3 FAIL: paid300 back to null answered %, stage on 2027-02-02 %', r, public.laws_offer_stage('2027-02-02 00:00:00+03');
  end if;
  raise notice 'T3 PASS: paid300 set to 2027-02-01 00:00+03 → key "2027-01-31T21:00:00.000000Z", 2027-02-02 paid300, 2027-01-31 23:59 paid150, row unchanged; identical call changes nothing; back to null → paid150 again';
end $$;
rollback;

-- ── T4 (rolled back) ────────────────────────────────────────────────────────
begin;
do $$
declare
  t record;
  r jsonb;
  msg text;
begin
  for t in select * from (values
      ('null paid150',         null::timestamptz,                     null::timestamptz,                   'is required'),
      ('paid150 = stage-1',    '2026-12-10 00:00:00+03'::timestamptz, null::timestamptz,                   'is not after the stage-1 start'),
      ('paid150 < stage-1',    '2026-12-05 00:00:00+03',              null,                                'is not after the stage-1 start'),
      ('paid300 = paid150',    '2027-01-01 00:00:00+03',              '2027-01-01 00:00:00+03',            'must be after the paid150 start'),
      ('paid300 < paid150',    '2027-01-01 00:00:00+03',              '2026-12-25 00:00:00+03',            'must be after the paid150 start'),
      ('paid150 out of range', '2030-06-01 00:00:00+03',              null,                                'outside 2026–2029'),
      ('paid300 out of range', '2027-01-01 00:00:00+03',              '2031-01-01 00:00:00+03',            'outside 2026–2029'),
      ('new paid150 in past',  now() - interval '1 hour',             null,                                'is not in the future')) v(what, s2, s3, want) loop
    msg := null;
    begin
      r := public.laws_offer_set_stage_dates(t.s2, t.s3);
    exception when sqlstate '22023' then
      msg := sqlerrm;
    end;
    if msg is null or pg_catalog.strpos(msg, t.want) = 0 then
      raise exception 'T4 FAIL: % — answered % / %', t.what, r, msg;
    end if;
  end loop;
  -- a NEW paid300 start in the past: put the paid150 start in the past first (forced), then re-assert it
  r := public.laws_offer_set_stage_dates(now() - interval '2 hours', null, p_force => true);
  if (select vc.ends_at from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3')
       is distinct from public.laws_offer_stage2_start()
     or public.laws_offer_stage(now()) <> 'paid150' then
    raise exception 'T4 FAIL: the forced past paid150 start did not move the row / the stage: %', r;
  end if;
  msg := null;
  begin
    r := public.laws_offer_set_stage_dates(public.laws_offer_stage2_start(), now() - interval '1 hour');
  exception when sqlstate '22023' then
    msg := sqlerrm;
  end;
  if msg is null or pg_catalog.strpos(msg, 'it would start the 300 stage now') = 0 then
    raise exception 'T4 FAIL: a new past paid300 start was not refused: % / %', r, msg;
  end if;
  -- re-asserting the stored (past) paid150 start needs no force
  r := public.laws_offer_set_stage_dates(public.laws_offer_stage2_start(), null);
  if (r ->> 'keys_changed')::int <> 0 then
    raise exception 'T4 FAIL: re-asserting the stored paid150 start answered %', r;
  end if;
  raise notice 'T4 PASS: refused (22023) — null paid150, paid150 not after the stage-1 start, paid300 not after paid150, out of 2026–2029, a new past paid150 / paid300 without p_force; forced: the row''s end follows the paid150 start; re-asserting the stored value needs no force';
end $$;
rollback;

begin;
do $$
declare
  msg text;
begin
  delete from public.platform_settings where key = 'laws_offer_stage1_starts_at';
  begin
    perform public.laws_offer_set_stage_dates('2027-01-01 00:00:00+03', null, p_force => true);
  exception when sqlstate '22023' then
    msg := sqlerrm;
  end;
  if msg is null or pg_catalog.strpos(msg, 'the stage-1 start is not set') = 0 then
    raise exception 'T4 FAIL: no stage-1 start was not refused: %', msg;
  end if;
  if public.laws_offer_stage('2026-12-25 00:00:00+03') <> 'legacy' then
    raise exception 'T4 FAIL: no stage-1 start is not legacy';
  end if;
  raise notice 'T4 PASS: no stage-1 start → refused, and the stage is legacy';
end $$;
rollback;

-- ── T5 (rolled back) ────────────────────────────────────────────────────────
begin;
do $$
declare
  r jsonb;
  msg text;
begin
  -- the documented repair call, unforced (re-asserting the stored start never needs force)
  r := public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03');
  if (r ->> 'key_changed')::boolean or (r ->> 'campaign_rows_changed')::int <> 0
     or (r ->> 'free_ends_at')::timestamptz is distinct from '2027-01-01 00:00:00+03'::timestamptz
     or r -> 'paid150_ends_at' is distinct from 'null'::jsonb then
    raise exception 'T5 FAIL: the repair call answered %', r;
  end if;
  if (select vc.ends_at from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3') <> '2027-01-01 00:00:00+03'::timestamptz then
    raise exception 'T5 FAIL: the repair call cut the free stage back';
  end if;
  begin
    perform public.laws_offer_set_stage1_start('2027-01-01 00:00:00+03', p_force => true);
  exception when sqlstate '22023' then
    msg := sqlerrm;
  end;
  if msg is null or pg_catalog.strpos(msg, 'is not before the paid150 start') = 0 then
    raise exception 'T5 FAIL: a stage-1 start at the paid150 start was not refused: %', msg;
  end if;
  -- an earlier start (forced) keeps the free end at the stored paid150 start
  r := public.laws_offer_set_stage1_start('2026-12-05 00:00:00+03', p_force => true);
  if (select vc.ends_at from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3') <> '2027-01-01 00:00:00+03'::timestamptz
     or public.laws_offer_stage('2026-12-25 00:00:00+03') <> 'free' then
    raise exception 'T5 FAIL: a new stage-1 start moved the free end: %', r;
  end if;
  raise notice 'T5 PASS: the repair call changes nothing and keeps the free end at 2027-01-01 00:00+03; a start at the paid150 start is refused; a new start keeps the stored free end';
end $$;
rollback;

-- ── T6 (rolled back) ────────────────────────────────────────────────────────
begin;
do $$
declare
  u uuid := '00000000-0000-0000-0000-000000300001';
  r jsonb;
  f text;
begin
  foreach f in array array['redeem_verified_lawyer_trial_coupon', 'laws_offer_paid_check', 'laws_offer_paid_grant'] loop
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef((select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                                                         where n.nspname = 'public' and p.proname = f)), 'laws_offer_stage(') = 0 then
      raise exception 'T6 FAIL: % no longer asks laws_offer_stage', f;
    end if;
  end loop;
  -- a free stage around now(): stage-1 start yesterday-ish is fixed; move the paid150 start to tomorrow
  perform public.laws_offer_set_stage_dates(greatest(now() + interval '1 day', '2026-12-10 00:00:01+03'::timestamptz), null, p_force => true);
  update public.verified_library_trial_campaign set starts_at = least(starts_at, now() - interval '1 hour') where slug = 'library_30d_launch_v3';
  if public.laws_offer_stage(now()) <> 'free' then
    raise exception 'T6 FAIL: the stage around now() is %', public.laws_offer_stage(now());
  end if;
  insert into auth.users (id) values (u);
  insert into public.profiles (id, user_type, display_name) values (u, 'lawyer', 'L30');
  insert into public.lawyer_profiles (user_id, verification_status, practice_kind) values (u, 'verified', 'advocate');
  r := public.redeem_verified_lawyer_trial_coupon(u, 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then
    raise exception 'T6 FAIL: a LAWYER30 redemption in the free stage answered %', r;
  end if;
  if (select c.stage from public.laws_offer_claims c where c.user_id = u) is distinct from 'free' then
    raise exception 'T6 FAIL: the claim is %', (select c.stage from public.laws_offer_claims c where c.user_id = u);
  end if;
  raise notice 'T6 PASS: the redeem / paid functions still ask laws_offer_stage; a LAWYER30 redemption in the free stage works and writes a free claim';
end $$;
rollback;

do $$ begin raise notice 'l30_laws_offer_dates: ALL PASS'; end $$;
