-- l24_offer_lawyer30.test.sql — proves 20261224_10 (owner replies of 1–2 Dec
-- 2026, file 01 item ١١ / س٢: LAWYER30 extended to 2027-01-31 23:59:59 Riyadh):
--   T1  the row per case:
--         main    active, 2026-12-01 00:00+03 → 2027-01-31 23:59:59+03;
--         closed  closed on purpose → still closed, end NOT moved;
--         later   a later end (2027-02-28) → never shortened;
--       and in every case the code, lib-m1, 30 days, 25 points and the cap
--       untouched, one row;
--   T2  (main) the redeem function's window, at fixed instants (independent
--       of today): open on 31 Dec 23:59:59 (the old end), 15 Jan and 31 Jan
--       23:59:58; closed at 31 Jan 23:59:59 and 1 Feb 00:00; and the function
--       still tests [starts_at, ends_at);
--   T3  (main) TODAY a verified advocate redeems → lib-m1 'campaign_trial' 30
--       days from now (not from the campaign end); a consultant is refused
--       (Article 18). Skipped with a NOTICE when today is outside the window;
--   T4  the _verify.sql predicates of l21_lawyer30_open (widened by l24) and
--       l24_offer both read true.
-- The variant is chosen by public._l24_offer_case (written by a variant
-- prelude); absent = main.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash — the full script is D:\nzwt\reports\l24-offer-docker.sh:
--   L20 = the l20_library_trial.test.sql chain up to and including both
--         20261215_10 runs and both 20261215_11 runs, WITHOUT
--         20261129_40_library_read_log.sql (as l21_lawyer30_open.test.sql);
--   O   = supabase/migrations/20261220_11_l21_lawyer30_open.sql
--   N   = supabase/migrations/20261224_10_l24_offer_lawyer30_jan31.sql
--   V   = the l21_lawyer30_open + l24_offer blocks of _verify.sql
--   main:    $L20 $O $N $N $V l24_offer_lawyer30.test.sql            (×2 runs)
--   closed:  $L20 prelude_l24_offer_case_closed.sql $N $N $V l24_offer_lawyer30.test.sql
--   later:   $L20 $O prelude_l24_offer_case_later.sql $N $N $V l24_offer_lawyer30.test.sql
--
-- NEGATIVE CONTROLS (each must FAIL):
--   (1) main without $N → «T1 FAIL: … ends 2026-12-31 20:59:59+00»;
--   (2) $L20 prelude_l21_lawyer30_opened_by_hand.sql $N (opened by hand with
--       another start, 20261220_11 not run) → 20261224_10's own verify raises
--       «the campaign is active but ends …».
-- NOTE: l21_lawyer30_open.test.sql (T1 pins 2026-12-31) fails when it is run
-- AFTER this file — expected; it proves 20261220_11 alone.
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
declare
  c     record;
  v_case text := 'main';
begin
  if to_regclass('public._l24_offer_case') is not null then
    execute 'select v from public._l24_offer_case limit 1' into v_case;
  end if;
  if (select count(*) from public.verified_library_trial_campaign) <> 1 then
    raise exception 'T1 FAIL: expected exactly one campaign row';
  end if;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if c.coupon_code <> 'LAWYER30' or c.plan_ref <> 'lib-m1' or c.trial_days <> 30 or c.fallback_ai_points <> 25 or c.max_redemptions is not null then
    raise exception 'T1 FAIL (%): another column changed: %', v_case, row_to_json(c);
  end if;
  if v_case = 'main' then
    if not c.is_active
       or c.starts_at <> '2026-12-01 00:00:00+03'::timestamptz
       or c.ends_at <> '2027-01-31 23:59:59+03'::timestamptz then
      raise exception 'T1 FAIL (main): the campaign is active=% % → % (expected 2026-12-01 00:00+03 → 2027-01-31 23:59:59+03)', c.is_active, c.starts_at, c.ends_at;
    end if;
  elsif v_case = 'closed' then
    if c.is_active or c.ends_at <> '2026-12-31 23:59:59+03'::timestamptz then
      raise exception 'T1 FAIL (closed): a campaign closed on purpose was touched: active=% ends=%', c.is_active, c.ends_at;
    end if;
  elsif v_case = 'later' then
    if not c.is_active or c.ends_at <> '2027-02-28 23:59:59+03'::timestamptz then
      raise exception 'T1 FAIL (later): a later end was moved: active=% ends=%', c.is_active, c.ends_at;
    end if;
  else
    raise exception 'T1 FAIL: unknown case %', v_case;
  end if;
  raise notice 'T1 PASS (%): active=% % → %, the rest untouched', v_case, c.is_active, c.starts_at, c.ends_at;
end $$;

-- T2 (main) the window as redeem_verified_lawyer_trial_coupon reads it
do $$
declare
  c       record;
  t       timestamptz;
  open_at boolean;
begin
  if to_regclass('public._l24_offer_case') is not null then
    raise notice 'T2 SKIPPED: not the main case';
    return;
  end if;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  foreach t in array array['2026-12-31 23:59:59+03', '2027-01-15 12:00:00+03', '2027-01-31 23:59:58+03']::timestamptz[] loop
    open_at := not (not c.is_active or t < c.starts_at or t >= c.ends_at);
    if not open_at then raise exception 'T2 FAIL: closed at %', t; end if;
  end loop;
  foreach t in array array['2026-11-30 23:59:59+03', '2027-01-31 23:59:59+03', '2027-02-01 00:00:00+03']::timestamptz[] loop
    open_at := not (not c.is_active or t < c.starts_at or t >= c.ends_at);
    if open_at then raise exception 'T2 FAIL: open at %', t; end if;
  end loop;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'::regprocedure),
       'if not v_camp.is_active or now() < v_camp.starts_at or now() >= v_camp.ends_at then') = 0 then
    raise exception 'T2 FAIL: the redeem function no longer tests the window this way — update T2';
  end if;
  raise notice 'T2 PASS: open from 1 Dec through 31 Jan 23:59:58 Riyadh (incl. the old end 31 Dec 23:59:59), closed from 31 Jan 23:59:59';
end $$;

-- T3 (main) a real redemption today
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000d2401'), ('00000000-0000-0000-0000-0000000d2402');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000d2401', 'lawyer', 'Adv'), ('00000000-0000-0000-0000-0000000d2402', 'lawyer', 'Con');
insert into public.lawyer_profiles (user_id, verification_status, practice_kind) values
  ('00000000-0000-0000-0000-0000000d2401', 'verified', 'advocate'), ('00000000-0000-0000-0000-0000000d2402', 'verified', 'consultant');
do $$
declare r jsonb; g record;
begin
  if to_regclass('public._l24_offer_case') is not null then
    raise notice 'T3 SKIPPED: not the main case';
    return;
  end if;
  if now() < '2026-12-01 00:00:00+03'::timestamptz or now() >= '2027-01-31 23:59:59+03'::timestamptz then
    raise notice 'T3 SKIPPED: today (%) is outside the campaign window', now();
    return;
  end if;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000d2401', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then raise exception 'T3 FAIL: the verified advocate was refused: %', r; end if;
  select * into g from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000d2401';
  if g.plan_ref <> 'lib-m1' or g.source <> 'campaign_trial' or abs(extract(epoch from (g.ends_at - g.starts_at)) - 30 * 86400) > 1
     or abs(extract(epoch from (g.starts_at - now()))) > 60 then
    raise exception 'T3 FAIL: the pass is % / % / % from %', g.plan_ref, g.source, g.ends_at - g.starts_at, g.starts_at;
  end if;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000d2402', 'LAWYER30');
  if r ->> 'error' is distinct from 'not_advocate_lawyer' then raise exception 'T3 FAIL: the consultant answered %', r; end if;
  raise notice 'T3 PASS: today a verified advocate gets lib-m1 for 30 days from now (campaign_trial); a consultant is refused';
end $$;

-- T4 the _verify.sql predicates (same text as the l21_lawyer30_open and l24_offer blocks)
do $$
begin
  if not coalesce((select not c.is_active
                          or (c.starts_at = '2026-12-01 00:00:00+03'::timestamptz
                              and c.ends_at in ('2026-12-31 23:59:59+03'::timestamptz, '2027-01-31 23:59:59+03'::timestamptz)
                              and c.plan_ref = 'lib-m1')
                     from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3'), false)
     and to_regclass('public._l24_offer_case') is null then
    raise exception 'T4 FAIL: the widened l21_lawyer30_open verify row reads false';
  end if;
  if to_regclass('public._l24_offer_case') is null
     and not coalesce((select not c.is_active
                          or (c.starts_at = '2026-12-01 00:00:00+03'::timestamptz
                              and c.ends_at = '2027-01-31 23:59:59+03'::timestamptz
                              and c.plan_ref = 'lib-m1' and c.coupon_code = 'LAWYER30' and c.trial_days = 30)
                         from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3'), false) then
    raise exception 'T4 FAIL: the l24_offer verify row reads false';
  end if;
  raise notice 'T4 PASS: the _verify rows read true';
end $$;

do $$ begin raise notice 'l24_offer_lawyer30: ALL PASS'; end $$;
