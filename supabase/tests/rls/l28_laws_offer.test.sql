-- l28_laws_offer.test.sql — proves 20261229_10 (batch l28, Track O: /laws-offer
-- in three stages; owner package 6 Dec 2026 section ٥ + his 3-stage HTML spec;
-- coordinator, 7 Dec 2026: stage 1 starts 2026-12-10 00:00 Riyadh):
--   T0  objects and privileges: laws_offer_claims (RLS on, no session write,
--       anon reads nothing), the five functions service role only;
--   T1  the migration's backfill: the lawyer who redeemed before it
--       (prelude_l28_redeemed_before.sql) has his claim (stage legacy: the
--       key was empty), the LAWYER30 row is untouched, the stage is legacy;
--   T2  the SQL twin at the SAME boundaries as lawsOfferStage.test.ts:
--       free until 2026-12-20 00:00+03 (also before the start), paid150 until
--       2027-01-19 00:00+03, then paid300; null start → legacy;
--   T3  a key that is not an ISO instant with a zone → legacy (rolled back);
--   T4  the switch laws_offer_set_stage1_start('2026-12-10 00:00:00+03'):
--       key '2026-12-09T21:00:00.000000Z'; the LAWYER30 row becomes
--       [2026-12-01 00:00+03, 2026-12-20 00:00+03) — today's free claims stay
--       open — is_active and every other column untouched; the earlier
--       lawyer's month / points / memo / redemption unchanged; a redemption
--       without a claim is backfilled; the stage at fixed instants;
--   T5  a second identical call changes nothing (key, row, claims);
--   T6  a PAST start works (rolled back): row [least, start + 10 d), the
--       stage at a fixed instant; refusals: null, out of 2026–2029;
--   T7  laws_offer_paid_check: Article 18, licence, claimed, running library;
--   T8  laws_offer_paid_grant: not found / not this item / not paid → ok
--       false; paid → lib-m1 purchase 30 days on the order, the fallback
--       points rule, the memo credit rule, the claim — atomic; a re-run →
--       'already' (nothing more); a second order or a free claimer →
--       'claimed' (nothing granted); a founder seat → no memo; the stage
--       from the order's metadata, else from its creation;
--   T9  after the switch the free redemption writes a 'free' claim, and a
--       lawyer who paid is refused LAWYER30 (once across all stages);
--   T10 RLS: a session reads only its own claim, never writes one;
--   T11 (fix round 1, review I2a) laws_offer_paid_check refuses
--       'order_pending' (with order_status and the stage) while the lawyer
--       has a laws-offer order that is paid without a claim, or created /
--       initiated and younger than 65 minutes (SUPERSEDE_WINDOW_MS); a
--       refunded / failed / cancelled / voided order, an older open one or
--       another item frees the slot; claimed → order_pending → library_active.
-- Fix round 1 also: T0 the setter is (timestamptz, p_force boolean) only;
-- T5 an identical re-assertion needs no force; T6 (review M1) a NEW start
-- whose free stage is over is refused without p_force, a start more than
-- 60 days ahead always; T9 (review M8) runs on any day (a start relative to
-- now(), rolled back); the owner-date calls pass p_force => true so their
-- exact assertions hold after 20 Dec too. The paid-stage guard of the
-- redeem function (review I3) is l28_laws_offer_stray_rerun.test.sql.
-- Every assertion RAISES.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the
-- worktree root, in Git Bash — the full script is D:\nzwt\reports\l28-offer-docker.sh:
--   L20 = the l24_offer_lawyer30.test.sql chain (both 20261215_10 runs, both
--         20261215_11 runs, prelude_prod_search_path.sql last);
--   then prelude_l21_free_memo.sql 20261220_20 20261220_11 20261224_10
--        prelude_l28_redeemed_before.sql 20261229_10 20261229_10
--        <the l21_lawyer30_open + l24_offer + l28_laws_offer blocks of _verify.sql>
--        l28_laws_offer.test.sql                                       (×2 runs)
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20261229_10
-- runs → «T0 FAIL: laws_offer_claims / the l28 functions do not exist».

\set ON_ERROR_STOP on

do $$
begin
  if to_regclass('public.laws_offer_claims') is null
     or to_regprocedure('public.laws_offer_paid_grant(uuid)') is null
     or to_regprocedure('public.laws_offer_paid_check(uuid)') is null
     or to_regprocedure('public.laws_offer_stage(timestamp with time zone)') is null
     or to_regprocedure('public.laws_offer_stage_at(timestamp with time zone, timestamp with time zone)') is null then
    raise exception 'T0 FAIL: laws_offer_claims / the l28 functions do not exist (20261229_10 not applied)';
  end if;
  -- fix round 1 (review M1): the setter takes p_force, and the one-argument form is gone (no ambiguous overload)
  if to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone, boolean)') is null
     or to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone)') is not null then
    raise exception 'T0 FAIL: the setter is not laws_offer_set_stage1_start(timestamptz, p_force boolean) alone';
  end if;
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.laws_offer_claims'::regclass) then
    raise exception 'T0 FAIL: RLS is off on laws_offer_claims';
  end if;
  if has_table_privilege('authenticated', 'public.laws_offer_claims', 'INSERT')
     or has_table_privilege('authenticated', 'public.laws_offer_claims', 'UPDATE')
     or has_table_privilege('authenticated', 'public.laws_offer_claims', 'DELETE')
     or has_table_privilege('anon', 'public.laws_offer_claims', 'SELECT')
     or not has_table_privilege('authenticated', 'public.laws_offer_claims', 'SELECT') then
    raise exception 'T0 FAIL: laws_offer_claims table privileges';
  end if;
  if has_function_privilege('authenticated', 'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.laws_offer_paid_grant(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.laws_offer_paid_check(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.laws_offer_stage(timestamp with time zone)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.laws_offer_paid_grant(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.laws_offer_paid_check(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.laws_offer_stage(timestamp with time zone)', 'EXECUTE') then
    raise exception 'T0 FAIL: function privileges (service role only)';
  end if;
  raise notice 'T0 PASS: claims table (RLS, no session write, anon nothing) and the functions, service role only';
end $$;

-- T1 the migration's backfill; nothing else moved
do $$
declare c record; cl record; r record;
begin
  select * into r from public.library_trial_coupon_redemptions where user_id = '00000000-0000-0000-0000-000000280001';
  select * into cl from public.laws_offer_claims where user_id = '00000000-0000-0000-0000-000000280001';
  if cl.user_id is null or cl.stage <> 'legacy' or cl.redemption_id is distinct from r.id or cl.order_id is not null
     or cl.created_at <> r.redeemed_at then
    raise exception 'T1 FAIL: the earlier redemption was not backfilled as a legacy claim: %', row_to_json(cl);
  end if;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if not c.is_active or c.starts_at <> '2026-12-01 00:00:00+03'::timestamptz or c.ends_at <> '2027-01-31 23:59:59+03'::timestamptz then
    raise exception 'T1 FAIL: the migration moved the LAWYER30 row: active=% % → %', c.is_active, c.starts_at, c.ends_at;
  end if;
  if exists (select 1 from public.platform_settings where key = 'laws_offer_stage1_starts_at') then
    raise exception 'T1 FAIL: the migration created the key (it must stay empty = legacy)';
  end if;
  if public.laws_offer_stage() <> 'legacy' or public.laws_offer_stage1_start() is not null then
    raise exception 'T1 FAIL: with no key the stage is % (want legacy)', public.laws_offer_stage();
  end if;
  raise notice 'T1 PASS: the earlier LAWYER30 redemption is claimed (legacy), the row and the key untouched, stage legacy';
end $$;

-- T2 the twin's boundaries (the owner's start, and a generic one ±1 µs)
do $$
declare
  s timestamptz := '2026-12-10 00:00:00+03';
  g timestamptz := '2027-03-15 13:45:00+03';
  t record;
begin
  for t in select * from (values
      (null::timestamptz, '2026-12-20 00:00:00+03'::timestamptz, 'legacy'),
      (s, null::timestamptz, 'legacy'),
      (s, '2026-12-07 12:00:00+03', 'free'),
      (s, '2026-12-09 23:59:59.999999+03', 'free'),
      (s, '2026-12-10 00:00:00+03', 'free'),
      (s, '2026-12-19 23:59:59.999999+03', 'free'),
      (s, '2026-12-20 00:00:00+03', 'paid150'),
      (s, '2027-01-18 23:59:59.999999+03', 'paid150'),
      (s, '2027-01-19 00:00:00+03', 'paid300'),
      (s, '2030-01-01 00:00:00+03', 'paid300'),
      (g, g, 'free'),
      (g, g + interval '240 hours' - interval '1 microsecond', 'free'),
      (g, g + interval '240 hours', 'paid150'),
      (g, g + interval '960 hours' - interval '1 microsecond', 'paid150'),
      (g, g + interval '960 hours', 'paid300'),
      (g, g - interval '8760 hours', 'free')) v(st, at, want) loop
    if public.laws_offer_stage_at(t.st, t.at) is distinct from t.want then
      raise exception 'T2 FAIL: laws_offer_stage_at(%, %) = %, want %', t.st, t.at, public.laws_offer_stage_at(t.st, t.at), t.want;
    end if;
  end loop;
  -- the session time zone never moves a boundary (hours, not calendar days)
  perform set_config('timezone', 'America/New_York', true);
  if public.laws_offer_stage_at(s, '2026-12-20 00:00:00+03') <> 'paid150'
     or public.laws_offer_stage_at(s, '2026-12-19 23:59:59.999999+03') <> 'free' then
    raise exception 'T2 FAIL: the boundary moved with the session time zone';
  end if;
  raise notice 'T2 PASS: free until 2026-12-20 00:00+03 (also before the start), paid150 until 2027-01-19 00:00+03, then paid300; null → legacy; time-zone proof';
end $$;

-- T3 an unreadable key is legacy (rolled back)
do $$
declare v jsonb;
begin
  begin
    foreach v in array array['"2026-12-10"', '"2026-12-10 00:00:00+03"', '"2026-12-10T00:00:00"', '123', 'null', '"x"', '{}']::jsonb[] loop
      insert into public.platform_settings (key, value) values ('laws_offer_stage1_starts_at', v)
      on conflict (key) do update set value = excluded.value;
      if public.laws_offer_stage1_start() is not null or public.laws_offer_stage('2026-12-25 00:00:00+03') <> 'legacy' then
        raise exception 'T3 FAIL: the key % read as a start (%)', v, public.laws_offer_stage1_start();
      end if;
    end loop;
    update public.platform_settings set value = '"2026-12-10T00:00:00+03:00"' where key = 'laws_offer_stage1_starts_at';
    if public.laws_offer_stage1_start() <> '2026-12-10 00:00:00+03'::timestamptz then
      raise exception 'T3 FAIL: an ISO instant with an offset was not read';
    end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  if exists (select 1 from public.platform_settings where key = 'laws_offer_stage1_starts_at') then
    raise exception 'T3 FAIL: the rollback did not hold';
  end if;
  raise notice 'T3 PASS: a bare date, a space-separated or zone-less time, a number, null, junk → legacy';
end $$;

-- actors (…280NN): 1 redeemed before the migration (prelude), 2 advocate who
-- pays, 3 founder-seat advocate who pays, 4 consultant, 5 individual,
-- 6 advocate pending verification, 7 advocate with a running library grant,
-- 8 advocate who redeems the free month after the switch, 9 advocate whose
-- redemption row has no claim (backfilled by the switch)
insert into auth.users (id)
  select ('00000000-0000-0000-0000-00000028000' || n)::uuid from generate_series(2, 9) n;
insert into public.profiles (id, user_type, display_name)
  select ('00000000-0000-0000-0000-00000028000' || n)::uuid, case n when 5 then 'individual' else 'lawyer' end, 'E' || n
    from generate_series(2, 9) n;
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
  select ('00000000-0000-0000-0000-00000028000' || n)::uuid,
         case n when 6 then 'pending' else 'verified' end,
         case n when 4 then 'consultant' else 'advocate' end
    from generate_series(2, 9) n where n <> 5;
select public.library_grant_access('00000000-0000-0000-0000-000000280007', 'lib-m1', 'admin', 30, null, null, 'running', null);
insert into public.library_trial_coupon_redemptions (campaign_id, user_id, coupon_code, granted_starts_at, granted_ends_at, redeemed_at)
select c.id, '00000000-0000-0000-0000-000000280009', 'LAWYER30', now(), now() + interval '30 days', now() - interval '1 hour'
  from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3';

-- T4 the admin switch, the owner's date
do $$
declare
  r jsonb;
  c record;
  cl record;
  before_rows jsonb;
  after_rows jsonb;
begin
  -- p_force: after 2026-12-20 this date's free stage is over (M1 refuses it unforced); the default path is T6's
  r := public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03', p_force => true);
  if (r ->> 'ok')::boolean is not true or (r ->> 'key_changed')::boolean is not true
     or (r ->> 'campaign_rows_changed')::int <> 1 or (r ->> 'claims_backfilled')::int <> 1
     or (r ->> 'free_ends_at')::timestamptz <> '2026-12-20 00:00:00+03'::timestamptz
     or (r ->> 'paid150_ends_at')::timestamptz <> '2027-01-19 00:00:00+03'::timestamptz then
    raise exception 'T4 FAIL: the switch answered %', r;
  end if;
  if (select value from public.platform_settings where key = 'laws_offer_stage1_starts_at') <> '"2026-12-09T21:00:00.000000Z"'::jsonb then
    raise exception 'T4 FAIL: the key is %', (select value from public.platform_settings where key = 'laws_offer_stage1_starts_at');
  end if;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if not c.is_active or c.starts_at <> '2026-12-01 00:00:00+03'::timestamptz or c.ends_at <> '2026-12-20 00:00:00+03'::timestamptz then
    raise exception 'T4 FAIL: the LAWYER30 row is active=% % → % (want 2026-12-01 00:00+03 → 2026-12-20 00:00+03)', c.is_active, c.starts_at, c.ends_at;
  end if;
  if c.coupon_code <> 'LAWYER30' or c.plan_ref <> 'lib-m1' or c.trial_days <> 30 or c.fallback_ai_points <> 25 or c.max_redemptions is not null
     or (select count(*) from public.verified_library_trial_campaign) <> 1 then
    raise exception 'T4 FAIL: another column or row changed: %', row_to_json(c);
  end if;
  -- the lawyer who redeemed before: everything he holds is as it was
  select jsonb_agg(b.row order by b.what, b.row ->> 'id') into before_rows from public._l28_before b;
  select jsonb_agg(x.row order by x.what, x.row ->> 'id') into after_rows from (
    select 'grant' as what, row_to_json(g)::jsonb as row from public.library_access_grants g where g.user_id = '00000000-0000-0000-0000-000000280001'
    union all select 'credit', row_to_json(mc)::jsonb from public.membership_credits mc where mc.user_id = '00000000-0000-0000-0000-000000280001'
    union all select 'redemption', row_to_json(rd)::jsonb from public.library_trial_coupon_redemptions rd where rd.user_id = '00000000-0000-0000-0000-000000280001') x;
  if before_rows is null or before_rows <> after_rows then
    raise exception 'T4 FAIL: the earlier lawyer''s grants changed: % → %', before_rows, after_rows;
  end if;
  -- a redemption without a claim is backfilled (in today's stage: free, the key is set and the start is ahead)
  select * into cl from public.laws_offer_claims where user_id = '00000000-0000-0000-0000-000000280009';
  if cl.user_id is null or cl.stage <> public.laws_offer_stage(now() - interval '1 hour') then
    raise exception 'T4 FAIL: the claim-less redemption was not backfilled: %', row_to_json(cl);
  end if;
  -- the stored start drives the stage
  if public.laws_offer_stage('2026-12-07 12:00:00+03') <> 'free' or public.laws_offer_stage('2026-12-19 23:59:59.999999+03') <> 'free'
     or public.laws_offer_stage('2026-12-20 00:00:00+03') <> 'paid150' or public.laws_offer_stage('2027-01-18 23:59:59.999999+03') <> 'paid150'
     or public.laws_offer_stage('2027-01-19 00:00:00+03') <> 'paid300' then
    raise exception 'T4 FAIL: the stored start gives the wrong stages';
  end if;
  raise notice 'T4 PASS: key 2026-12-09T21:00:00.000000Z; LAWYER30 [2026-12-01, 2026-12-20 00:00+03), active and the rest untouched; the earlier lawyer''s month/memo/redemption unchanged; claim-less redemption backfilled; stages from the stored start';
end $$;

-- T5 the same call again is a no-op
do $$
declare r jsonb; c0 jsonb; c1 jsonb; k0 jsonb; k1 jsonb; n0 bigint; n1 bigint;
begin
  select row_to_json(c)::jsonb into c0 from public.verified_library_trial_campaign c where slug = 'library_30d_launch_v3';
  select row_to_json(p)::jsonb into k0 from public.platform_settings p where key = 'laws_offer_stage1_starts_at';
  select count(*) into n0 from public.laws_offer_claims;
  -- unforced: re-asserting the STORED start is never refused (it changes no stage), on any day
  r := public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03');
  select row_to_json(c)::jsonb into c1 from public.verified_library_trial_campaign c where slug = 'library_30d_launch_v3';
  select row_to_json(p)::jsonb into k1 from public.platform_settings p where key = 'laws_offer_stage1_starts_at';
  select count(*) into n1 from public.laws_offer_claims;
  if (r ->> 'key_changed')::boolean or (r ->> 'campaign_rows_changed')::int <> 0 or (r ->> 'claims_backfilled')::int <> 0
     or c0 <> c1 or k0 <> k1 or n0 <> n1 then
    raise exception 'T5 FAIL: a second call changed something: % (row % → %, key % → %, claims % → %)', r, c0, c1, k0, k1, n0, n1;
  end if;
  raise notice 'T5 PASS: a second identical call changes nothing (and needs no p_force)';
end $$;

-- T6 a past start works when forced (rolled back); refusals
do $$
declare r jsonb; c record; t timestamptz; f boolean;
begin
  begin
    r := public.laws_offer_set_stage1_start('2026-11-20 00:00:00+03', p_force => true);
    select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
    if c.starts_at <> '2026-11-20 00:00:00+03'::timestamptz or c.ends_at <> '2026-11-30 00:00:00+03'::timestamptz or not c.is_active then
      raise exception 'T6 FAIL: a past start gave the row % → % (active %)', c.starts_at, c.ends_at, c.is_active;
    end if;
    if public.laws_offer_stage('2026-12-07 12:00:00+03') <> 'paid150' or public.laws_offer_stage('2026-12-30 00:00:00+03') <> 'paid300' then
      raise exception 'T6 FAIL: a past start gave the wrong stages';
    end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if c.starts_at <> '2026-12-01 00:00:00+03'::timestamptz or c.ends_at <> '2026-12-20 00:00:00+03'::timestamptz then
    raise exception 'T6 FAIL: the rollback did not hold';
  end if;
  begin
    perform public.laws_offer_set_stage1_start(null);
    raise exception 'T6 FAIL: a null start was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.laws_offer_set_stage1_start('2031-01-01 00:00:00+03', p_force => true);
    raise exception 'T6 FAIL: a start in 2031 was accepted';
  exception when sqlstate '22023' then null;
  end;
  -- fix round 1 (review M1), relative to now() so it holds on any day:
  -- a NEW start whose free stage is already over (start + 240 h <= now) is refused unless forced
  foreach t in array array[now() - interval '11 days', now() - interval '240 hours']::timestamptz[] loop
    begin
      perform public.laws_offer_set_stage1_start(t);
      raise exception 'T6 FAIL: the start % (its free stage over) was accepted without p_force', t;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  begin
    r := public.laws_offer_set_stage1_start(now() - interval '11 days', p_force => true);
    if (r ->> 'ok')::boolean is not true or public.laws_offer_stage(now()) <> 'paid150' then
      raise exception 'T6 FAIL: a forced past start answered % (stage %)', r, public.laws_offer_stage(now());
    end if;
    -- re-asserting the STORED start needs no p_force even though its free stage is over: the
    -- documented repair after a stray re-run of 20261220_11 / 20261224_10 (now() is fixed in this block)
    r := public.laws_offer_set_stage1_start(now() - interval '11 days');
    if (r ->> 'ok')::boolean is not true or (r ->> 'key_changed')::boolean or (r ->> 'campaign_rows_changed')::int <> 0 then
      raise exception 'T6 FAIL: re-asserting the stored (over) start answered %', r;
    end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  -- a start whose free stage is still on (yesterday, tomorrow, 60 days ahead) needs no force
  foreach t in array array[now() - interval '1 day', now() + interval '1 day', now() + interval '60 days']::timestamptz[] loop
    begin
      r := public.laws_offer_set_stage1_start(t);
      if (r ->> 'ok')::boolean is not true or public.laws_offer_stage(now()) <> 'free' then
        raise exception 'T6 FAIL: the start % answered % (stage %)', t, r, public.laws_offer_stage(now());
      end if;
      raise exception using errcode = 'ZZ999', message = 'rollback';
    exception when sqlstate 'ZZ999' then null;
    end;
  end loop;
  -- more than 60 days ahead: refused, even forced
  foreach f in array array[false, true] loop
    begin
      perform public.laws_offer_set_stage1_start(now() + interval '61 days', p_force => f);
      raise exception 'T6 FAIL: a start 61 days ahead was accepted (p_force %)', f;
    exception when sqlstate '22023' then null;
    end;
  end loop;
  if (select value from public.platform_settings where key = 'laws_offer_stage1_starts_at') <> '"2026-12-09T21:00:00.000000Z"'::jsonb then
    raise exception 'T6 FAIL: a refused or rolled-back call left the key at %', (select value from public.platform_settings where key = 'laws_offer_stage1_starts_at');
  end if;
  raise notice 'T6 PASS: a forced past start sets [least, start + 10 d) and the stages follow; null / out-of-range refused; a NEW start whose free stage is over needs p_force; more than 60 days ahead refused even forced';
end $$;

-- T7 the paid item's gates
do $$
declare r jsonb; t record;
begin
  for t in select * from (values
      ('00000000-0000-0000-0000-000000280004'::uuid, 'not_advocate_lawyer'),
      ('00000000-0000-0000-0000-000000280005'::uuid, 'not_advocate_lawyer'),
      ('00000000-0000-0000-0000-000000280006'::uuid, 'license_verification_required'),
      ('00000000-0000-0000-0000-000000280001'::uuid, 'already_claimed'),
      ('00000000-0000-0000-0000-000000280009'::uuid, 'already_claimed'),
      ('00000000-0000-0000-0000-000000280007'::uuid, 'library_active')) v(u, want) loop
    r := public.laws_offer_paid_check(t.u);
    if (r ->> 'ok')::boolean or r ->> 'error' is distinct from t.want then
      raise exception 'T7 FAIL: % answered % (want %)', t.u, r, t.want;
    end if;
  end loop;
  r := public.laws_offer_paid_check('00000000-0000-0000-0000-000000280002');
  if (r ->> 'ok')::boolean is not true or r ->> 'stage' is distinct from public.laws_offer_stage(now()) then
    raise exception 'T7 FAIL: the clean advocate answered %', r;
  end if;
  raise notice 'T7 PASS: consultant / individual refused (Article 18), pending licence refused, claimed refused, running library refused, clean advocate ok';
end $$;

-- T8 the paid grant
insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata)
values
  ('00000000-0000-0000-0000-0000000e0a01', '00000000-0000-0000-0000-000000280002', 'library', 'laws-offer', 'once', 15000, 2250, 17250, 'exclusive', 'created', '{"laws_offer": {"stage": "paid150"}}'),
  ('00000000-0000-0000-0000-0000000e0a02', '00000000-0000-0000-0000-000000280002', 'library', 'lib-m1', 'monthly', 9900, 1485, 11385, 'exclusive', 'paid', '{}'),
  ('00000000-0000-0000-0000-0000000e0a03', '00000000-0000-0000-0000-000000280002', 'library', 'laws-offer', 'once', 15000, 2250, 17250, 'exclusive', 'paid', '{"laws_offer": {"stage": "paid150"}}'),
  ('00000000-0000-0000-0000-0000000e0a04', '00000000-0000-0000-0000-000000280001', 'library', 'laws-offer', 'once', 15000, 2250, 17250, 'exclusive', 'paid', '{"laws_offer": {"stage": "paid150"}}');
insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata, created_at)
values ('00000000-0000-0000-0000-0000000e0a05', '00000000-0000-0000-0000-000000280003', 'library', 'laws-offer', 'once', 30000, 4500, 34500, 'exclusive', 'paid', '{}', '2027-02-01 10:00:00+03');
insert into public.founder_seats (campaign_id, user_id, status)
values ('founder-2026', '00000000-0000-0000-0000-000000280003', 'pending_verification');

do $$
declare
  r jsonb;
  g record;
  cl record;
  n_g bigint; n_c bigint; n_l bigint; n_cl bigint;
  u2 uuid := '00000000-0000-0000-0000-000000280002';
  u3 uuid := '00000000-0000-0000-0000-000000280003';
begin
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0aff');
  if (r ->> 'ok')::boolean or r ->> 'error' <> 'order_not_found' then raise exception 'T8 FAIL: unknown order answered %', r; end if;
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a02');
  if (r ->> 'ok')::boolean or r ->> 'error' <> 'not_laws_offer' then raise exception 'T8 FAIL: another item answered %', r; end if;
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a01');
  if (r ->> 'ok')::boolean or r ->> 'error' <> 'not_paid' then raise exception 'T8 FAIL: an unpaid order answered %', r; end if;
  if exists (select 1 from public.laws_offer_claims where user_id = u2) or exists (select 1 from public.library_access_grants where user_id = u2) then
    raise exception 'T8 FAIL: a refused order wrote something';
  end if;

  -- paid, fewer than 5 welcome questions left (allowance 0) → the 25 fallback points too
  insert into public.platform_settings (key, value) values ('free_questions_by_account_type', '{"lawyer": 0}')
  on conflict (key) do update set value = excluded.value;
  update public.payment_orders set status = 'paid', paid_at = now() where id = '00000000-0000-0000-0000-0000000e0a01';
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a01');
  if (r ->> 'ok')::boolean is not true or r ->> 'result' <> 'granted' or r ->> 'stage' <> 'paid150'
     or (r ->> 'fallback_points')::int <> 25 or (r ->> 'free_memo')::boolean is not true then
    raise exception 'T8 FAIL: the paid grant answered %', r;
  end if;
  select * into g from public.library_access_grants where user_id = u2;
  if g.plan_ref <> 'lib-m1' or g.source <> 'purchase' or g.order_id <> '00000000-0000-0000-0000-0000000e0a01'
     or abs(extract(epoch from (g.ends_at - g.starts_at)) - 30 * 86400) > 1 or abs(extract(epoch from (g.starts_at - now()))) > 60 then
    raise exception 'T8 FAIL: the library grant is %', row_to_json(g);
  end if;
  if (select count(*) from public.points_lots l where l.user_id = u2 and l.points_total = 25 and l.wallet_scope = 'library_agent' and l.source = 'grant'
        and l.expires_at = g.ends_at) <> 1 then
    raise exception 'T8 FAIL: the fallback points lot is missing or wrong';
  end if;
  if (select count(*) from public.membership_credits mc where mc.user_id = u2 and mc.source = 'lawyer30_offer_v4' and mc.kind = 'drafting_work'
        and mc.total = 1 and mc.remaining = 1 and mc.seat_id is null) <> 1 then
    raise exception 'T8 FAIL: the memo credit is missing or wrong';
  end if;
  select * into cl from public.laws_offer_claims where user_id = u2;
  if cl.stage <> 'paid150' or cl.order_id <> '00000000-0000-0000-0000-0000000e0a01' or cl.redemption_id is not null then
    raise exception 'T8 FAIL: the claim is %', row_to_json(cl);
  end if;

  -- a re-run (webhook + callback + sweep) is a no-op; a second order / a free claimer gets nothing
  select (select count(*) from public.library_access_grants where user_id = u2), (select count(*) from public.membership_credits where user_id = u2),
         (select count(*) from public.points_lots where user_id = u2), (select count(*) from public.laws_offer_claims)
    into n_g, n_c, n_l, n_cl;
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a01');
  if r ->> 'result' <> 'already' then raise exception 'T8 FAIL: a re-run answered %', r; end if;
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a03');
  if r ->> 'result' <> 'claimed' then raise exception 'T8 FAIL: a second paid order answered %', r; end if;
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a04');
  if r ->> 'result' <> 'claimed' then raise exception 'T8 FAIL: a paid order of the free claimer answered %', r; end if;
  if (select count(*) from public.library_access_grants where user_id = u2) <> n_g or (select count(*) from public.membership_credits where user_id = u2) <> n_c
     or (select count(*) from public.points_lots where user_id = u2) <> n_l or (select count(*) from public.laws_offer_claims) <> n_cl
     or exists (select 1 from public.library_access_grants where order_id in ('00000000-0000-0000-0000-0000000e0a03', '00000000-0000-0000-0000-0000000e0a04')) then
    raise exception 'T8 FAIL: a re-run or a refused order granted something';
  end if;

  -- a founder seat: the month, no memo; enough welcome questions → no points; stage from the order's creation (no metadata)
  update public.platform_settings set value = '{"lawyer": 10}' where key = 'free_questions_by_account_type';
  r := public.laws_offer_paid_grant('00000000-0000-0000-0000-0000000e0a05');
  if (r ->> 'ok')::boolean is not true or r ->> 'result' <> 'granted' or r ->> 'stage' <> 'paid300'
     or (r ->> 'fallback_points')::int <> 0 or (r ->> 'free_memo')::boolean or r ->> 'free_memo_reason' <> 'founder' then
    raise exception 'T8 FAIL: the founder''s paid grant answered %', r;
  end if;
  if exists (select 1 from public.membership_credits where user_id = u3) or exists (select 1 from public.points_lots where user_id = u3)
     or not exists (select 1 from public.library_access_grants where user_id = u3 and order_id = '00000000-0000-0000-0000-0000000e0a05') then
    raise exception 'T8 FAIL: the founder got a memo or points, or no month';
  end if;
  raise notice 'T8 PASS: refusals write nothing; paid → lib-m1 purchase 30 d on the order + 25 points (allowance 0) + memo + paid150 claim; re-run already; second order / free claimer claimed; founder → month, no memo, no points, paid300 from creation';
end $$;

-- T9 after a switch: the free redemption claims 'free'; a payer is refused the coupon.
-- Fix round 1 (review M8): on ANY day — inside a rolled-back block the start is
-- re-pointed to tomorrow (relative to now(); «before the start» is free too), so
-- the stage is free and the row open now; the owner's key comes back after.
do $$
declare r jsonb; cl record;
begin
  begin
    r := public.laws_offer_set_stage1_start(now() + interval '1 day');
    if public.laws_offer_stage(now()) <> 'free' then raise exception 'T9 FAIL: the stage is % (want free)', public.laws_offer_stage(now()); end if;
    r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-000000280008', 'LAWYER30');
    if (r ->> 'ok')::boolean is not true then raise exception 'T9 FAIL: the free redemption answered %', r; end if;
    select * into cl from public.laws_offer_claims where user_id = '00000000-0000-0000-0000-000000280008';
    if cl.stage <> 'free' or cl.redemption_id <> (r ->> 'redemption_id')::uuid or cl.order_id is not null then
      raise exception 'T9 FAIL: the free claim is %', row_to_json(cl);
    end if;
    if (public.laws_offer_paid_check('00000000-0000-0000-0000-000000280008') ->> 'error') <> 'already_claimed' then
      raise exception 'T9 FAIL: a free claimer may still buy';
    end if;
    r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-000000280002', 'LAWYER30');
    if r ->> 'error' is distinct from 'already_redeemed' then raise exception 'T9 FAIL: a payer redeemed LAWYER30: %', r; end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  if (select value from public.platform_settings where key = 'laws_offer_stage1_starts_at') <> '"2026-12-09T21:00:00.000000Z"'::jsonb
     or exists (select 1 from public.laws_offer_claims where user_id = '00000000-0000-0000-0000-000000280008') then
    raise exception 'T9 FAIL: the rollback did not hold';
  end if;
  raise notice 'T9 PASS: a free redemption writes a free claim; a payer is refused LAWYER30 (once across stages) — on any day';
end $$;

-- T10 RLS: own claim only, never a write
select set_config('test.uid', '00000000-0000-0000-0000-000000280002', false);
set role authenticated;
do $$
begin
  if (select count(*) from public.laws_offer_claims) <> 1
     or (select user_id from public.laws_offer_claims) <> '00000000-0000-0000-0000-000000280002' then
    raise exception 'T10 FAIL: a session sees % claim(s)', (select count(*) from public.laws_offer_claims);
  end if;
  begin
    insert into public.laws_offer_claims (user_id, stage) values ('00000000-0000-0000-0000-000000280006', 'free');
    raise exception 'T10 FAIL: a session wrote a claim';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.laws_offer_claims where user_id = '00000000-0000-0000-0000-000000280002';
    raise exception 'T10 FAIL: a session deleted its claim';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('test.uid', '00000000-0000-0000-0000-000000280004', false);
do $$
begin
  if (select count(*) from public.laws_offer_claims) <> 0 then
    raise exception 'T10 FAIL: a lawyer without a claim sees another''s';
  end if;
  raise notice 'T10 PASS: a session reads only its own claim and cannot write or delete one';
end $$;
reset role;
select set_config('test.uid', '', false);

-- T11 (fix round 1, review I2a): a pending laws-offer order refuses a second purchase
insert into auth.users (id) values ('00000000-0000-0000-0000-000000280010');
insert into public.profiles (id, user_type, display_name) values ('00000000-0000-0000-0000-000000280010', 'lawyer', 'E10');
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
values ('00000000-0000-0000-0000-000000280010', 'verified', 'advocate');
insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata)
values ('00000000-0000-0000-0000-0000000e0a10', '00000000-0000-0000-0000-000000280010', 'library', 'laws-offer', 'once', 15000, 2250, 17250, 'exclusive', 'paid', '{"laws_offer": {"stage": "paid150"}}');

do $$
declare
  r jsonb;
  t record;
  u10 uuid := '00000000-0000-0000-0000-000000280010';
  o10 uuid := '00000000-0000-0000-0000-0000000e0a10';
begin
  -- the review's PB2: paid, the grant not run yet → a second order is refused
  r := public.laws_offer_paid_check(u10);
  if (r ->> 'ok')::boolean or r ->> 'error' is distinct from 'order_pending' or r ->> 'order_status' is distinct from 'paid'
     or r ->> 'stage' is distinct from public.laws_offer_stage(now()) then
    raise exception 'T11 FAIL: a paid, ungranted order answered % (want order_pending / paid / the stage)', r;
  end if;
  -- each status / age → what the check answers
  for t in select * from (values
      ('refunded',  interval '0',          null::text),
      ('failed',    interval '0',          null),
      ('cancelled', interval '0',          null),
      ('voided',    interval '0',          null),
      ('created',   interval '0',          'created'),
      ('initiated', interval '0',          'initiated'),
      ('initiated', interval '64 minutes', 'initiated'),
      ('initiated', interval '66 minutes', null),
      ('created',   interval '3 hours',    null)) v(st, age, want) loop
    update public.payment_orders set status = t.st, created_at = now() - t.age where id = o10;
    r := public.laws_offer_paid_check(u10);
    if t.want is null and ((r ->> 'ok')::boolean is not true or r ->> 'stage' is distinct from public.laws_offer_stage(now())) then
      raise exception 'T11 FAIL: a % order % old still blocks: %', t.st, t.age, r;
    end if;
    if t.want is not null and ((r ->> 'ok')::boolean or r ->> 'error' is distinct from 'order_pending' or r ->> 'order_status' is distinct from t.want) then
      raise exception 'T11 FAIL: a % order % old answered % (want order_pending / %)', t.st, t.age, r, t.want;
    end if;
  end loop;
  -- another item's open order never blocks
  update public.payment_orders set item_id = 'lib-m1', billing = 'monthly', status = 'created', created_at = now() where id = o10;
  r := public.laws_offer_paid_check(u10);
  if (r ->> 'ok')::boolean is not true then raise exception 'T11 FAIL: another item''s open order blocks: %', r; end if;
  -- the order of the refusals: claimed → order_pending → library_active
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata)
  values ('00000000-0000-0000-0000-0000000e0a11', '00000000-0000-0000-0000-000000280007', 'library', 'laws-offer', 'once', 15000, 2250, 17250, 'exclusive', 'created', '{}'),
         ('00000000-0000-0000-0000-0000000e0a12', '00000000-0000-0000-0000-000000280009', 'library', 'laws-offer', 'once', 15000, 2250, 17250, 'exclusive', 'created', '{}');
  if public.laws_offer_paid_check('00000000-0000-0000-0000-000000280007') ->> 'error' is distinct from 'order_pending' then
    raise exception 'T11 FAIL: a running library came before the pending order: %', public.laws_offer_paid_check('00000000-0000-0000-0000-000000280007');
  end if;
  if public.laws_offer_paid_check('00000000-0000-0000-0000-000000280009') ->> 'error' is distinct from 'already_claimed' then
    raise exception 'T11 FAIL: a pending order came before the claim: %', public.laws_offer_paid_check('00000000-0000-0000-0000-000000280009');
  end if;
  delete from public.payment_orders where id in ('00000000-0000-0000-0000-0000000e0a11', '00000000-0000-0000-0000-0000000e0a12');
  if public.laws_offer_paid_check('00000000-0000-0000-0000-000000280007') ->> 'error' is distinct from 'library_active' then
    raise exception 'T11 FAIL: the running library is no longer refused';
  end if;
  raise notice 'T11 PASS: paid-ungranted / created / initiated (< 65 min) → order_pending with order_status and the stage; refunded / failed / cancelled / voided / older / another item free the slot; claimed → order_pending → library_active';
end $$;

do $$ begin raise notice 'l28_laws_offer: ALL PASS'; end $$;
