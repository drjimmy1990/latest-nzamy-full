-- prelude_l20_ind_ai_fair_use_between_runs.sql — runs BEFORE each of the three
-- runs of 20261215_50 in the l20_ind_ai_fair_use_5 chain, and walks the
-- setting through the migration's three paths (a stage row keeps the count):
--   stage 0 → 1: delete the setting row          → run 1 must INSERT 5 / 2;
--   stage 1 → 2: assert 5 / 2 inserted, set 30   → run 2 must UPDATE 30 → 5;
--   stage 2 → 3: assert 30 → 5 done, set 12      → run 3 must LEAVE 12 alone.
-- The test file then asserts the 12 survived. Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
declare
  v_stage int := coalesce((select (value ->> 'stage')::int from public.platform_settings where key = 'l20_test_stage'), 0);
  v_now   jsonb := (select value from public.platform_settings where key = 'ind_ai_fair_use');
begin
  if v_stage = 0 then
    -- 20261209_70 (run twice before this) inserted its own 30 / 2
    if v_now -> 'questions_per_month' is distinct from '30'::jsonb then
      raise exception 'P0 FAIL: 20261209_70 should have left 30 questions, got %', v_now;
    end if;
    delete from public.platform_settings where key = 'ind_ai_fair_use';
  elsif v_stage = 1 then
    if v_now is distinct from '{"questions_per_month": 5, "works_per_month": 2}'::jsonb then
      raise exception 'P1 FAIL: a missing setting should be inserted as 5 / 2, got %', v_now;
    end if;
    update public.platform_settings set value = '{"questions_per_month": 30, "works_per_month": 2}'::jsonb where key = 'ind_ai_fair_use';
  elsif v_stage = 2 then
    if v_now is distinct from '{"questions_per_month": 5, "works_per_month": 2}'::jsonb then
      raise exception 'P2 FAIL: the l19 default 30 should become 5 (works kept), got %', v_now;
    end if;
    if position('20261215_50' in coalesce((select description from public.platform_settings where key = 'ind_ai_fair_use'), '')) = 0 then
      raise exception 'P2 FAIL: the setting description was not refreshed';
    end if;
    update public.platform_settings set value = '{"questions_per_month": 12, "works_per_month": 2}'::jsonb where key = 'ind_ai_fair_use';
  else
    raise exception 'prelude FAIL: unexpected stage %', v_stage;
  end if;
  insert into public.platform_settings (key, value) values ('l20_test_stage', jsonb_build_object('stage', v_stage + 1))
    on conflict (key) do update set value = excluded.value;
  raise notice 'prelude stage % → % PASS', v_stage, v_stage + 1;
end $$;
