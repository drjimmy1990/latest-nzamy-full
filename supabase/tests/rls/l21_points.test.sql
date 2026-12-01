-- l21_points.test.sql — proves 20261220_10 (points_enforcement ON, owner P-01)
-- and 20261220_12 (quick-answer live, ٢٥١) with ai_start_run's real charge
-- (20261027_10 + 20261108_41) at the P-12 price of 5:
--   T1  points_enforcement is the JSON boolean true (not the string "true");
--   T2  a 5-point quick-answer run: the individual with 0 points → P0001
--       insufficient_points and no run left behind (the app's 402 «اشحن رصيدك»);
--   T3  the lawyer with 130 points → charged 5, balance 125, one usage row;
--   T4  the admin (p_exempt, runCore isAdmin) with 0 points → a run, not charged;
--   T5  ai_tools: quick-answer live; the admin's daily_limit 12 and the
--       assistant's entry kept (main chain) — or, with no row, exactly
--       {"quick-answer": {"mode": "live"}} inserted (variant chain);
--   T6  both _verify blocks' checks are true.
-- Both migrations run TWICE (re-runnable); the _verify blocks after them.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; D=$(mktemp -d)
--   sed -n '/^-- >>> verify:l21_points_enforcement/,/^-- <<< verify:l21_points_enforcement/p' $M/_verify.sql > $D/v10.sql
--   sed -n '/^-- >>> verify:l21_quick_answer_live/,/^-- <<< verify:l21_quick_answer_live/p' $M/_verify.sql > $D/v12.sql
--   BASE="$M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $R/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261027_10_ai_runs.sql $M/20261108_41_drafter_daily_limit_excludes_sections.sql \
--     $R/prelude_l21_points.sql"
--   N10=$M/20261220_10_l21_points_enforcement_on.sql; N12=$M/20261220_12_l21_quick_answer_live.sql
--   main:    bash $R/run.sh $BASE $N10 $N10 $N12 $N12 $D/v10.sql $D/v12.sql $R/l21_points.test.sql
--   variant: bash $R/run.sh $BASE $R/prelude_l21_points_no_ai_tools.sql $N10 $N12 $N12 $D/v12.sql $R/l21_points.test.sql
--
-- NEGATIVE CONTROLS (each must FAIL):
--   (1) $N12 BEFORE $N10 (`… $BASE $N12 $N10 …`) → ERROR «points_enforcement is not
--       on — run 20261220_10 … first»: the tool is never opened with charging off;
--   (2) the main chain without the two $N10 (and v10) → $N12 refuses as in (1);
--       with $N12 also removed → T1 FAIL;
--   (3) a copy of $N10 whose value is '"true"'::jsonb (the string) → its own
--       verify block raises «not the JSON boolean true», and T2 would start a
--       free run (ai_start_run compares = 'true'::jsonb).

-- T1
do $$
begin
  if not coalesce((select value = 'true'::jsonb from public.platform_settings where key = 'points_enforcement'), false) then
    raise exception 'T1 FAIL: points_enforcement is not JSON true: %',
      coalesce((select value::text from public.platform_settings where key = 'points_enforcement'), 'no row');
  end if;
  if jsonb_typeof((select value from public.platform_settings where key = 'points_enforcement')) <> 'boolean' then
    raise exception 'T1 FAIL: points_enforcement is not a JSON boolean';
  end if;
end $$;

-- T2 / T3 / T4 through ai_start_run as the server calls it
set role service_role;
do $$
declare r record;
begin
  -- T2
  begin
    perform public.ai_start_run('00000000-0000-0000-0000-00000000c002', 'quick-answer', null, 'fast',
      5, 30, 'key-l21-t2-000', now() + interval '1 minute');
    raise exception 'T2 FAIL: the individual with 0 points started a 5-point quick answer';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'insufficient_points' then raise; end if;
  end;
  if exists (select 1 from public.ai_runs where idempotency_key = 'key-l21-t2-000') then
    raise exception 'T2 FAIL: a refused run was left behind';
  end if;

  -- T3
  select * into r from public.ai_start_run('00000000-0000-0000-0000-00000000c001', 'quick-answer', null, 'fast',
    5, 30, 'key-l21-t3-000', now() + interval '1 minute');
  if not r.created or not r.charged or r.charged_points <> 5 then
    raise exception 'T3 FAIL: expected a charged 5-point run, got %', r;
  end if;
  if public.points_balance('00000000-0000-0000-0000-00000000c001') <> 125 then
    raise exception 'T3 FAIL: balance after the debit is % (expected 125)', public.points_balance('00000000-0000-0000-0000-00000000c001');
  end if;
  if (select count(*) from public.points_ledger where ref = 'ai_run:' || r.run_id and reason = 'usage') <> 1 then
    raise exception 'T3 FAIL: expected one usage ledger row';
  end if;

  -- T4
  select * into r from public.ai_start_run('00000000-0000-0000-0000-00000000c003', 'quick-answer', null, 'fast',
    5, 30, 'key-l21-t4-000', now() + interval '1 minute', true);
  if not r.created or r.charged or r.charged_points <> 0 then
    raise exception 'T4 FAIL: the exempt admin was charged or refused: %', r;
  end if;
end $$;
reset role;

-- T5
do $$
declare v jsonb := (select value from public.platform_settings where key = 'ai_tools');
begin
  if v is null or v -> 'quick-answer' ->> 'mode' is distinct from 'live' then
    raise exception 'T5 FAIL: quick-answer is not live: %', coalesce(v::text, 'no row');
  end if;
  if v ? 'assistant' then
    -- main chain: the admin's other choices survive
    if v -> 'quick-answer' -> 'daily_limit' is distinct from '12'::jsonb then
      raise exception 'T5 FAIL: the admin''s daily_limit 12 was lost: %', v;
    end if;
    if v -> 'assistant' is distinct from '{"mode": "live"}'::jsonb then
      raise exception 'T5 FAIL: another tool''s entry changed: %', v;
    end if;
  elsif v is distinct from '{"quick-answer": {"mode": "live"}}'::jsonb then
    raise exception 'T5 FAIL: the inserted row is not exactly {"quick-answer": {"mode": "live"}}: %', v;
  end if;
end $$;

-- T6 the _verify checks
do $$
begin
  if not (coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false)
          and coalesce((select ps.value -> 'quick-answer' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false)) then
    raise exception 'T6 FAIL: a _verify check is false';
  end if;
  raise notice 'l21_points.test: ALL PASS (T1–T6)';
end $$;
