-- l21_library_counter.test.sql — proves 20261220_40 (the library / founder
-- counter, owner file 04 §1, TC-19) and 20261220_41 (verified platform
-- reviews, owner file 04 §2, TC-21):
--   C0  objects; tables server-only; functions service role only;
--   C1  real_count: a subscriber counts at once, a lawyer / office after one
--       hour (59 min no, 61 min yes); staff, platform_staff, test, banned,
--       deleted and deletion-requested accounts never; a plain individual
--       never; before launch_at the library shows 71 + real, the founder 0 + real;
--   C2  no flicker: the same answer on repeated calls;
--   C3  stored steps: 7 days after launch_at = 3 cycles, each 1..5, stored
--       once; the number is base + steps + real and stays put on refresh;
--   C4  the one-hour rule moves a lawyer in;
--   C5  never down: a subscriber leaves and the base offset is lowered — the
--       number stays;
--   C6  crossover: real_count reaches the threshold → no more steps, for good
--       (even with the threshold raised again); real_count above the last
--       number → the real number;
--   C7  founder: within the seat capacity (capacity - 1 while a seat is free);
--   C7b founder: cycles filled while the sale is paused are stored as 0;
--   C8  an authenticated session can neither call the functions nor read the
--       tables;
--   R1  reviews: only a verified lawyer submits; bad input is 'invalid';
--   R2  pending is never published; approved is; at most p_limit rows with the
--       total; a resubmission goes back to pending; a test account is never
--       published; (l21 fixer, money L3) approving with the updated_at of a
--       text that was resubmitted since answers 'changed' and writes nothing;
--   R3  RLS: a lawyer reads only his own row (not moderated_by / reject_reason) and writes nothing.
-- Both migrations run TWICE (re-runnable), then their _verify.sql blocks.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_l21.sql
--   sed -n '/^-- >>> verify:l21_library_counter/,/^-- <<< verify:l21_platform_reviews/p' $M/_verify.sql > "$B"
--   bash $T/run.sh $T/prelude_l21_counter.sql \
--     $T/prelude_lawyer_profiles_live.sql $T/prelude_signup_metadata_live.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql $M/20261016_10_lawyer_profiles_select_column_lock.sql \
--     $M/20260627_platform_settings.sql $M/20261019_10_library_access_grants.sql \
--     $M/20261019_20_lawyer_practice_kind.sql $M/20261021_50_founder_campaign.sql \
--     $M/20261026_01_founder_no_signup_grant.sql $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20261022_10_payments_core.sql $T/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261022_30_claim_payment_order.sql $M/20261027_10_ai_runs.sql $M/20261030_65_library_grant_admin.sql \
--     $M/20261101_10_founder_membership.sql $M/20261107_60_founder_rejoinder_410.sql \
--     $M/20261122_10_founder_campaign_nov18.sql $M/20261124_10_founder_hold_15min_and_library_points.sql \
--     $M/20261017_44_test_accounts_never_listed.sql $M/20261125_50_demo_accounts.sql \
--     $M/20261127_80_test_account_mode.sql $T/prelude_account_deletion_requests_stub.sql \
--     $M/20261220_40_library_counter.sql $M/20261220_40_library_counter.sql \
--     $M/20261220_41_platform_reviews.sql $M/20261220_41_platform_reviews.sql \
--     "$B" $T/l21_library_counter.test.sql
--
-- NEGATIVE CONTROL 1 (must FAIL): the same chain without the 20261220_* files
--   and the verify blocks → "C0 FAIL: library_counter_public does not exist".
-- NEGATIVE CONTROL 2 (must FAIL): a copy of 20261220_40 whose
--   «greatest(v_shown, v_last)» is replaced by «v_shown» (the self-check's
--   text too) → "C5 FAIL: the number went down".
-- NEGATIVE CONTROL 3 (l21 fixer, must FAIL): a copy of 20261220_41 whose
--   «where id = p_id and updated_at = p_seen_at» is «where id = p_id» (and
--   its own verify's 'updated_at = p_seen_at' check removed) → "R2 FAIL (L3):
--   a text changed since it was read was approved".
-- NEGATIVE CONTROL 4 (l21 fixer, correctness L8): the "$B" verify blocks alone
--   on a chain WITHOUT 20261220_40 / _41 must answer f on every row and NOT
--   raise (before the CASE guards, has_table_privilege on a missing table
--   raised «relation does not exist»).
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
begin
  if to_regprocedure('public.library_counter_public()') is null then
    raise exception 'C0 FAIL: library_counter_public does not exist (20261220_40 not applied)';
  end if;
  if to_regprocedure('public.platform_reviews_published(integer)') is null then
    raise exception 'C0 FAIL: platform_reviews_published does not exist (20261220_41 not applied)';
  end if;
  if has_function_privilege('anon', 'public.library_counter_public()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.library_counter_tick(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.platform_review_submit(uuid, integer, text, text)', 'EXECUTE') then
    raise exception 'C0 FAIL: a counter / review function is callable by anon / authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.library_counter_public()', 'EXECUTE') then
    raise exception 'C0 FAIL: service_role cannot call library_counter_public';
  end if;
  if has_table_privilege('authenticated', 'public.library_counter_state', 'SELECT')
     or has_table_privilege('anon', 'public.library_counter_steps', 'SELECT') then
    raise exception 'C0 FAIL: the counter tables are readable by anon / authenticated';
  end if;
  if (select value ->> 'base_offset' from public.platform_settings where key = 'library_counter') <> '71' then
    raise exception 'C0 FAIL: library_counter base_offset is not 71';
  end if;
  raise notice 'C0 ok';
end
$$;

-- ── fixtures ────────────────────────────────────────────────────────────────
-- launch_at a day ahead: no step yet
update public.platform_settings
   set value = value || jsonb_build_object('launch_at', (now() + interval '1 day')::text)
 where key in ('library_counter', 'founder_counter');

insert into auth.users (id, created_at) values
  ('00000000-0000-4021-8000-0000000000a1', now() - interval '3 hours'),  -- L1 lawyer 3 h
  ('00000000-0000-4021-8000-0000000000a2', now() - interval '59 minutes'), -- L2 lawyer 59 min
  ('00000000-0000-4021-8000-0000000000a3', now() - interval '61 minutes'), -- L3 lawyer 61 min
  ('00000000-0000-4021-8000-0000000000a4', now() - interval '5 minutes'),  -- L4 lawyer, founder seat
  ('00000000-0000-4021-8000-0000000000b1', now() - interval '1 minute'),   -- S1 individual, library grant
  ('00000000-0000-4021-8000-0000000000b2', now() - interval '3 hours'),    -- I1 individual, nothing
  ('00000000-0000-4021-8000-0000000000b3', now() - interval '3 hours'),    -- F1 office 3 h
  ('00000000-0000-4021-8000-0000000000c1', now() - interval '3 hours'),    -- A1 admin
  ('00000000-0000-4021-8000-0000000000c2', now() - interval '3 hours'),    -- ST1 lawyer + platform_staff
  ('00000000-0000-4021-8000-0000000000c3', now() - interval '3 hours'),    -- T1 lawyer, test account
  ('00000000-0000-4021-8000-0000000000c4', now() - interval '3 hours'),    -- B1 lawyer, banned
  ('00000000-0000-4021-8000-0000000000c5', now() - interval '3 hours'),    -- D1 lawyer, deleted
  ('00000000-0000-4021-8000-0000000000c6', now() - interval '3 hours'),    -- R1 lawyer, deletion requested
  ('00000000-0000-4021-8000-0000000000c7', now() - interval '3 hours');    -- T2 lawyer, test, founder seat

insert into public.profiles (id, user_type, created_at) values
  ('00000000-0000-4021-8000-0000000000a1', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000a2', 'lawyer', now() - interval '59 minutes'),
  ('00000000-0000-4021-8000-0000000000a3', 'lawyer', now() - interval '61 minutes'),
  ('00000000-0000-4021-8000-0000000000a4', 'lawyer', now() - interval '5 minutes'),
  ('00000000-0000-4021-8000-0000000000b1', 'individual', now() - interval '1 minute'),
  ('00000000-0000-4021-8000-0000000000b2', 'individual', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000b3', 'firm', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c1', 'admin', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c2', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c3', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c4', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c5', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c6', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4021-8000-0000000000c7', 'lawyer', now() - interval '3 hours');

insert into public.library_access_grants (user_id, plan_ref, source, starts_at, ends_at)
values ('00000000-0000-4021-8000-0000000000b1', 'lib-q1', 'admin', now() - interval '1 minute', now() + interval '30 days');
insert into public.founder_seats (user_id, status, activated_at, ends_at) values
  ('00000000-0000-4021-8000-0000000000a4', 'active', now(), now() + interval '12 months'),
  ('00000000-0000-4021-8000-0000000000c7', 'active', now(), now() + interval '12 months');
insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-4021-8000-0000000000c2', 'operations');
insert into public.test_accounts (user_id) values
  ('00000000-0000-4021-8000-0000000000c3'), ('00000000-0000-4021-8000-0000000000c7');
update auth.users set banned_until = now() + interval '10 years' where id = '00000000-0000-4021-8000-0000000000c4';
update auth.users set deleted_at = now() where id = '00000000-0000-4021-8000-0000000000c5';
insert into public.account_deletion_requests (user_id, status) values ('00000000-0000-4021-8000-0000000000c6', 'requested');

-- ── C1 / C2 ─────────────────────────────────────────────────────────────────
do $$
declare
  a jsonb;
  b jsonb;
begin
  if public.library_counter_real('library') <> 5 then
    raise exception 'C1 FAIL: library real_count = % (expected 5: L1, L3, L4 seat, S1 grant, F1)', public.library_counter_real('library');
  end if;
  if public.library_counter_real('founder') <> 1 then
    raise exception 'C1 FAIL: founder real_count = % (expected 1: the test seat is excluded)', public.library_counter_real('founder');
  end if;
  a := public.library_counter_public();
  if (a -> 'library' ->> 'count')::int <> 76 then
    raise exception 'C1 FAIL: library shows % before launch (expected 71 + 5 = 76)', a -> 'library' ->> 'count';
  end if;
  if (a -> 'founder' ->> 'count')::int <> 1 or (a -> 'founder' ->> 'cap')::int <> 1096 then
    raise exception 'C1 FAIL: founder shows % (expected count 1, cap 1096)', a -> 'founder';
  end if;
  if exists (select 1 from public.library_counter_steps) then
    raise exception 'C1 FAIL: a step was stored before launch_at';
  end if;
  b := public.library_counter_public();
  if a <> b then
    raise exception 'C2 FAIL: two calls answered % then %', a, b;
  end if;
  if a ? 'real' or (a -> 'library') ? 'real' then
    raise exception 'C1 FAIL: the public answer carries the real count';
  end if;
  raise notice 'C1/C2 ok: %', a;
end
$$;

-- ── C3 ──────────────────────────────────────────────────────────────────────
update public.platform_settings
   set value = value || jsonb_build_object('launch_at', (now() - interval '7 days')::text)
 where key = 'library_counter';

do $$
declare
  v1 int;
  v2 int;
  v3 int;
  steps int;
  n int;
begin
  v1 := public.library_counter_tick('library');
  select count(*), sum(step) into n, steps from public.library_counter_steps where counter = 'library';
  if n <> 3 then
    raise exception 'C3 FAIL: % steps stored after 7 days (expected 3)', n;
  end if;
  if exists (select 1 from public.library_counter_steps where step not between 1 and 5) then
    raise exception 'C3 FAIL: a step is outside 1..5';
  end if;
  if v1 <> 71 + steps + 5 then
    raise exception 'C3 FAIL: shows % (expected 71 + % + 5)', v1, steps;
  end if;
  v2 := public.library_counter_tick('library');
  v3 := (public.library_counter_public() -> 'library' ->> 'count')::int;
  if v2 <> v1 or v3 <> v1 or (select count(*) from public.library_counter_steps where counter = 'library') <> 3 then
    raise exception 'C3 FAIL: refresh changed the number (% / % / %) or the steps', v1, v2, v3;
  end if;
  raise notice 'C3 ok: % (steps %)', v1, steps;
end
$$;

-- ── C4 ──────────────────────────────────────────────────────────────────────
update public.profiles set created_at = now() - interval '61 minutes' where id = '00000000-0000-4021-8000-0000000000a2';
do $$
declare
  before_v int := (select last_displayed from public.library_counter_state where counter = 'library');
  v int;
begin
  v := public.library_counter_tick('library');
  if v <> before_v + 1 then
    raise exception 'C4 FAIL: the 61-minute lawyer moved the number from % to % (expected +1)', before_v, v;
  end if;
  raise notice 'C4 ok: %', v;
end
$$;

-- ── C5 ──────────────────────────────────────────────────────────────────────
update public.library_access_grants set starts_at = now() - interval '2 days', ends_at = now() - interval '1 second'
 where user_id = '00000000-0000-4021-8000-0000000000b1';
update public.platform_settings set value = value || '{"base_offset": 0}'::jsonb where key = 'library_counter';
do $$
declare
  before_v int := (select last_displayed from public.library_counter_state where counter = 'library');
  v int;
begin
  if public.library_counter_real('library') <> 5 then
    raise exception 'C5 FAIL: real_count = % after the grant ended (expected 5)', public.library_counter_real('library');
  end if;
  v := public.library_counter_tick('library');
  if v < before_v then
    raise exception 'C5 FAIL: the number went down from % to %', before_v, v;
  end if;
  if v <> before_v then
    raise exception 'C5 FAIL: the number moved from % to % with nothing new', before_v, v;
  end if;
  raise notice 'C5 ok: % held', v;
end
$$;

-- ── C6 ──────────────────────────────────────────────────────────────────────
update public.platform_settings set value = value || '{"crossover_threshold": 3}'::jsonb where key = 'library_counter';
do $$
declare
  before_v int := (select last_displayed from public.library_counter_state where counter = 'library');
  v int;
  n int;
begin
  v := public.library_counter_tick('library');
  if (select crossed_at from public.library_counter_state where counter = 'library') is null then
    raise exception 'C6 FAIL: crossed_at not set at real_count >= threshold';
  end if;
  if v <> before_v then
    raise exception 'C6 FAIL: crossover moved the number from % to % (expected MAX(real, last) = last)', before_v, v;
  end if;
  -- the threshold raised again and 30 days later: still no step
  update public.platform_settings
     set value = value || jsonb_build_object('crossover_threshold', 100000, 'launch_at', (now() - interval '30 days')::text)
   where key = 'library_counter';
  n := (select count(*) from public.library_counter_steps where counter = 'library');
  v := public.library_counter_tick('library');
  if v <> before_v or (select count(*) from public.library_counter_steps where counter = 'library') <> n then
    raise exception 'C6 FAIL: steps resumed after the crossover (% → %)', before_v, v;
  end if;
  raise notice 'C6 ok: % held after crossover', v;
end
$$;

-- real_count above the last number → the real number
insert into auth.users (id, created_at)
select ('00000000-0000-4021-8001-' || lpad(g::text, 12, '0'))::uuid, now() - interval '2 hours'
  from generate_series(1, 120) g;
insert into public.profiles (id, user_type, created_at)
select ('00000000-0000-4021-8001-' || lpad(g::text, 12, '0'))::uuid, 'lawyer', now() - interval '2 hours'
  from generate_series(1, 120) g;
do $$
declare
  v int;
begin
  v := public.library_counter_tick('library');
  if v <> 125 then
    raise exception 'C6 FAIL: after crossover with 125 real the number is % (expected 125)', v;
  end if;
  raise notice 'C6 ok: real % shown', v;
end
$$;

-- ── C7 founder within capacity ──────────────────────────────────────────────
update public.platform_settings set value = value || '{"capacity": 3}'::jsonb where key = 'founder_campaign';
update public.platform_settings set value = value || '{"base_offset": 50}'::jsonb where key = 'founder_counter';
do $$
declare
  a jsonb;
begin
  a := public.library_counter_public();
  if (a -> 'founder' ->> 'cap')::int <> 3 then
    raise exception 'C7 FAIL: cap % (expected the live capacity 3)', a -> 'founder' ->> 'cap';
  end if;
  if (a -> 'founder' ->> 'count')::int <> 2 then
    raise exception 'C7 FAIL: founder shows % with 1 real seat of 3 (expected capacity - 1 = 2)', a -> 'founder' ->> 'count';
  end if;
  raise notice 'C7 ok: %', a -> 'founder';
end
$$;
update public.platform_settings set value = value || '{"capacity": 1096}'::jsonb where key = 'founder_campaign';

-- C7b: the founder sale paused → the founder cycles filled now are 0, for good
update public.platform_settings set value = value || '{"sale_paused": true}'::jsonb where key = 'founder_campaign';
update public.platform_settings
   set value = value || jsonb_build_object('launch_at', (now() - interval '7 days')::text)
 where key = 'founder_counter';
do $$
declare
  before_v int := (select last_displayed from public.library_counter_state where counter = 'founder');
  v int;
begin
  if coalesce((select on_sale from public.founder_seat_summary()), true) then
    raise exception 'C7b FAIL: the fixture did not pause the founder sale';
  end if;
  v := public.library_counter_tick('founder');
  if (select count(*) from public.library_counter_steps where counter = 'founder') <> 3
     or (select sum(step) from public.library_counter_steps where counter = 'founder') <> 0 then
    raise exception 'C7b FAIL: founder steps while the sale is paused: % rows, sum %',
      (select count(*) from public.library_counter_steps where counter = 'founder'),
      (select sum(step) from public.library_counter_steps where counter = 'founder');
  end if;
  if v <> before_v + 49 then  -- base 50 + 0 steps + 1 real, previously capped at 2 by capacity 3
    raise exception 'C7b FAIL: founder shows % (expected % : base 50 + 0 steps + 1 real)', v, before_v + 49;
  end if;
  raise notice 'C7b ok: paused sale, 3 zero steps, founder %', v;
end
$$;
update public.platform_settings set value = value || '{"sale_paused": false}'::jsonb where key = 'founder_campaign';

-- ── C8 an authenticated session ─────────────────────────────────────────────
set role authenticated;
select set_config('test.uid', '00000000-0000-4021-8000-0000000000a1', false);
do $$
begin
  begin
    perform public.library_counter_public();
    raise exception 'C8 FAIL: authenticated called library_counter_public';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.library_counter_state;
    raise exception 'C8 FAIL: authenticated read library_counter_state';
  exception when insufficient_privilege then null;
  end;
  raise notice 'C8 ok';
end
$$;
reset role;

-- ── R1 / R2 reviews ─────────────────────────────────────────────────────────
insert into public.lawyer_profiles (user_id, verification_status) values
  ('00000000-0000-4021-8000-0000000000a1', 'verified'),
  ('00000000-0000-4021-8000-0000000000a3', 'pending'),
  ('00000000-0000-4021-8000-0000000000c3', 'verified')
on conflict (user_id) do update set verification_status = excluded.verification_status;
insert into public.lawyer_profiles (user_id, verification_status)
select ('00000000-0000-4021-8001-' || lpad(g::text, 12, '0'))::uuid, 'verified' from generate_series(1, 4) g
on conflict (user_id) do update set verification_status = 'verified';

do $$
declare
  r jsonb;
  rid uuid;
  seen timestamptz;
  n int;
  tot bigint;
begin
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000a3', 5, 'المكتبة ممتازة وتوفّر الوقت في البحث اليومي', null);
  if r ->> 'status' <> 'not_verified_lawyer' then raise exception 'R1 FAIL: a pending licence got %', r; end if;
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000b2', 5, 'المكتبة ممتازة وتوفّر الوقت في البحث اليومي', null);
  if r ->> 'status' <> 'not_verified_lawyer' then raise exception 'R1 FAIL: an individual got %', r; end if;
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000a1', 6, 'المكتبة ممتازة وتوفّر الوقت في البحث اليومي', null);
  if r ->> 'status' <> 'invalid' then raise exception 'R1 FAIL: rating 6 got %', r; end if;
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000a1', 5, 'قصير', null);
  if r ->> 'status' <> 'invalid' then raise exception 'R1 FAIL: a short body got %', r; end if;

  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000a1', 5, 'المكتبة ممتازة وتوفّر الوقت في البحث اليومي', 'أ. خالد');
  if r ->> 'status' <> 'submitted' then raise exception 'R2 FAIL: a verified lawyer got %', r; end if;
  rid := (r ->> 'id')::uuid;
  if exists (select 1 from public.platform_reviews_published(3)) then
    raise exception 'R2 FAIL: a pending review is published';
  end if;
  if public.platform_review_moderate(rid, '00000000-0000-4021-8000-0000000000c1', 'approve', null, (select x.updated_at from public.platform_reviews x where x.id = rid)) <> 'approved' then
    raise exception 'R2 FAIL: approve did not answer approved';
  end if;
  select count(*), max(total) into n, tot from public.platform_reviews_published(3);
  if n <> 1 or tot <> 1 then raise exception 'R2 FAIL: published % rows, total % (expected 1 / 1)', n, tot; end if;

  -- a resubmission goes back to pending
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000a1', 4, 'تحديث: المكتبة ممتازة والإحالات مفيدة جداً', null);
  if (select status from public.platform_reviews where id = rid) <> 'pending' or exists (select 1 from public.platform_reviews_published(3)) then
    raise exception 'R2 FAIL: an edited review stayed published';
  end if;
  -- l21 fixer (money L3): the moderator read v2; the lawyer resubmits v3; «نشر» on v2 → 'changed', v3 stays pending
  seen := (select updated_at from public.platform_reviews where id = rid);
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000a1', 2, 'نص ثالث لم يقرأه المشرف بعد إطلاقاً هنا', null);
  if public.platform_review_moderate(rid, '00000000-0000-4021-8000-0000000000c1', 'approve', null, seen) <> 'changed'
     or (select status from public.platform_reviews where id = rid) <> 'pending' then
    raise exception 'R2 FAIL (L3): a text changed since it was read was approved';
  end if;
  perform public.platform_review_moderate(rid, '00000000-0000-4021-8000-0000000000c1', 'approve', null, (select x.updated_at from public.platform_reviews x where x.id = rid));

  -- a test account is never published
  r := public.platform_review_submit('00000000-0000-4021-8000-0000000000c3', 5, 'رأي من حساب تجريبي للاختبار فقط هنا', null);
  perform public.platform_review_moderate((r ->> 'id')::uuid, '00000000-0000-4021-8000-0000000000c1', 'approve', null, (select x.updated_at from public.platform_reviews x where x.id = (r ->> 'id')::uuid));
  if exists (select 1 from public.platform_reviews_published(12) p where p.body like 'رأي من حساب تجريبي%') then
    raise exception 'R2 FAIL: a test account''s review is published';
  end if;

  -- four approved → 3 rows, total 4
  for n in 1..3 loop
    r := public.platform_review_submit(('00000000-0000-4021-8001-' || lpad(n::text, 12, '0'))::uuid, 5,
                                       'تجربة ممتازة مع مكتبة نظامي رقم ' || n, null);
    perform public.platform_review_moderate((r ->> 'id')::uuid, '00000000-0000-4021-8000-0000000000c1', 'approve', null, (select x.updated_at from public.platform_reviews x where x.id = (r ->> 'id')::uuid));
  end loop;
  r := public.platform_review_submit('00000000-0000-4021-8001-000000000004', 3, 'رأي سيُرفض لأنه لا يخص المكتبة', null);
  if public.platform_review_moderate((r ->> 'id')::uuid, '00000000-0000-4021-8000-0000000000c1', 'reject', 'خارج الموضوع', (select x.updated_at from public.platform_reviews x where x.id = (r ->> 'id')::uuid)) <> 'rejected' then
    raise exception 'R2 FAIL: reject did not answer rejected';
  end if;
  select count(*), max(total) into n, tot from public.platform_reviews_published(3);
  if n <> 3 or tot <> 4 then raise exception 'R2 FAIL: % rows, total % (expected 3 / 4)', n, tot; end if;
  if public.platform_review_moderate(gen_random_uuid(), null, 'approve', null, now()) <> 'not_found' then
    raise exception 'R2 FAIL: an unknown id is not not_found';
  end if;
  raise notice 'R1/R2 ok';
end
$$;

-- ── R3 RLS ──────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('test.uid', '00000000-0000-4021-8000-0000000000a1', false);
do $$
begin
  if (select count(*) from public.platform_reviews) <> 1 then
    raise exception 'R3 FAIL: a lawyer sees % platform_reviews rows (expected only his own)', (select count(*) from public.platform_reviews);
  end if;
  begin
    perform r.reject_reason from public.platform_reviews r;
    raise exception 'R3 FAIL: the author read reject_reason';
  exception when insufficient_privilege then null;
  end;
  begin
    perform r.moderated_by from public.platform_reviews r;
    raise exception 'R3 FAIL: the author read moderated_by';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.platform_reviews (user_id, rating, body) values (auth.uid(), 5, 'محاولة كتابة مباشرة بلا موافقة الإدارة');
    raise exception 'R3 FAIL: authenticated inserted a review directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.platform_reviews set status = 'approved';
    raise exception 'R3 FAIL: authenticated approved his own review';
  exception when insufficient_privilege then null;
  end;
  raise notice 'R3 ok';
end
$$;
reset role;

select 'l21_library_counter: ALL PASSED' as result;
