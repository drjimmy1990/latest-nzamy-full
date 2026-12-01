-- l21_lawyer30_open.test.sql — proves 20261220_11 (owner P-02 / TC-02: LAWYER30
-- open 2026-12-01 00:00+03 → 2026-12-31 23:59:59+03):
--   T1  the row: active, the owner's window, still lib-m1 / 30 days / code
--       LAWYER30 / 25 fallback points (nothing else touched), one row;
--   T2  the window as the redeem function reads it: closed one second before
--       the start and at the end, open inside (checked against the stored
--       bounds, so the test does not depend on today's date);
--   T3  TODAY (only while now() is inside the window): a verified advocate
--       redeems → lib-m1 'campaign_trial' 30 days; a consultant is refused
--       (Article 18). Outside the window T3 is skipped with a NOTICE.
-- 20261220_11 runs TWICE (re-runnable) and the l21_lawyer30_open block of
-- _verify.sql after it.
--
-- CHAIN (run.sh, postgres:16). From the repo root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; D=$(mktemp -d)
--   sed -n '/^-- >>> verify:l21_lawyer30_open/,/^-- <<< verify:l21_lawyer30_open/p' $M/_verify.sql > $D/v11.sql
--   L20="<the l20_library_trial.test.sql chain up to and including both 20261215_10 runs,
--        WITHOUT 20261129_40_library_read_log.sql (it needs 20261030_80 / 20261031_10 /
--        20261103_10, which that chain does not load; 20261215_10 does not need it)>"
--   N=$M/20261220_11_l21_lawyer30_open.sql
--   seed:            bash $T/run.sh $L20 $N $N $D/v11.sql $T/l21_lawyer30_open.test.sql
--   opened by hand:  bash $T/run.sh $L20 $T/prelude_l21_lawyer30_opened_by_hand.sql $N $N $D/v11.sql $T/l21_lawyer30_open.test.sql
--   closed + force:  printf "set nzamy.l21_reopen_lawyer30 = 'REOPEN LAWYER30';\n" | cat - $N > $D/n11_force.sql
--                    bash $T/run.sh $L20 $T/prelude_l21_lawyer30_closed_on_purpose.sql $D/n11_force.sql $N $D/v11.sql $T/l21_lawyer30_open.test.sql
--
-- NEGATIVE CONTROLS (each must FAIL):
--   (1) closed on purpose, no force: `$L20 $T/prelude_l21_lawyer30_closed_on_purpose.sql $N`
--       → the file leaves it closed and its verify raises «… is not active …»;
--   (2) the seed chain without $N → T1 FAIL (the seed is closed, starts = ends).

do $$
declare c record;
begin
  if (select count(*) from public.verified_library_trial_campaign) <> 1 then
    raise exception 'T1 FAIL: expected exactly one campaign row';
  end if;
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if not c.is_active
     or c.starts_at <> '2026-12-01 00:00:00+03'::timestamptz
     or c.ends_at <> '2026-12-31 23:59:59+03'::timestamptz then
    raise exception 'T1 FAIL: the campaign is % % → %', c.is_active, c.starts_at, c.ends_at;
  end if;
  if c.coupon_code <> 'LAWYER30' or c.plan_ref <> 'lib-m1' or c.trial_days <> 30 or c.fallback_ai_points <> 25 or c.max_redemptions is not null then
    raise exception 'T1 FAIL: another column changed: %', row_to_json(c);
  end if;
  raise notice 'T1 PASS: LAWYER30 active 2026-12-01 00:00+03 → 2026-12-31 23:59:59+03, the rest untouched';
end $$;

-- T2 the redeem function's own test: closed when not is_active or now() < starts_at or now() >= ends_at
do $$
declare c record;
  open_at  boolean;
begin
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  -- same predicate as redeem_verified_lawyer_trial_coupon (20261215_10), at three instants
  open_at := not (not c.is_active or ('2026-11-30 23:59:59+03'::timestamptz) < c.starts_at or ('2026-11-30 23:59:59+03'::timestamptz) >= c.ends_at);
  if open_at then raise exception 'T2 FAIL: open on 30 Nov'; end if;
  open_at := not (not c.is_active or ('2026-12-15 12:00:00+03'::timestamptz) < c.starts_at or ('2026-12-15 12:00:00+03'::timestamptz) >= c.ends_at);
  if not open_at then raise exception 'T2 FAIL: closed on 15 Dec'; end if;
  open_at := not (not c.is_active or ('2026-12-31 23:59:59+03'::timestamptz) < c.starts_at or ('2026-12-31 23:59:59+03'::timestamptz) >= c.ends_at);
  if open_at then raise exception 'T2 FAIL: still open at the closing second'; end if;
  open_at := not (not c.is_active or ('2026-12-31 23:59:58+03'::timestamptz) < c.starts_at or ('2026-12-31 23:59:58+03'::timestamptz) >= c.ends_at);
  if not open_at then raise exception 'T2 FAIL: closed one second before the end'; end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'::regprocedure),
       'if not v_camp.is_active or now() < v_camp.starts_at or now() >= v_camp.ends_at then') = 0 then
    raise exception 'T2 FAIL: the redeem function no longer tests the window this way — update T2';
  end if;
  raise notice 'T2 PASS: closed before 1 Dec 00:00+03 and from 31 Dec 23:59:59+03, open between';
end $$;

-- T3 a real redemption today (only inside the window)
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000d2101'), ('00000000-0000-0000-0000-0000000d2102');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000d2101', 'lawyer', 'Adv'), ('00000000-0000-0000-0000-0000000d2102', 'lawyer', 'Con');
insert into public.lawyer_profiles (user_id, verification_status, practice_kind) values
  ('00000000-0000-0000-0000-0000000d2101', 'verified', 'advocate'), ('00000000-0000-0000-0000-0000000d2102', 'verified', 'consultant');
do $$
declare r jsonb; g record;
begin
  if now() < '2026-12-01 00:00:00+03'::timestamptz or now() >= '2026-12-31 23:59:59+03'::timestamptz then
    raise notice 'T3 SKIPPED: today (%) is outside the campaign window', now();
    return;
  end if;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000d2101', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then raise exception 'T3 FAIL: the verified advocate was refused: %', r; end if;
  select * into g from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000d2101';
  if g.plan_ref <> 'lib-m1' or g.source <> 'campaign_trial' or abs(extract(epoch from (g.ends_at - g.starts_at)) - 30 * 86400) > 1 then
    raise exception 'T3 FAIL: the pass is % / % / %', g.plan_ref, g.source, g.ends_at - g.starts_at;
  end if;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000d2102', 'LAWYER30');
  if r ->> 'error' is distinct from 'not_advocate_lawyer' then raise exception 'T3 FAIL: the consultant answered %', r; end if;
  raise notice 'T3 PASS: today a verified advocate gets lib-m1 for 30 days (campaign_trial); a consultant is refused';
end $$;
