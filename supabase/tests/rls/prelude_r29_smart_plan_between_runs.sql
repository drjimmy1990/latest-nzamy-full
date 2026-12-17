-- prelude_r29_smart_plan_between_runs.sql — runs BEFORE each of the three runs
-- of 20270117_10 in the r29_smart_plan_yearly chain and walks the settings
-- through the migration's paths (a stage row keeps the count):
--   stage 0 → 1: the live state (5 / 2 a month, every bonus 0, no annual
--                discount row)           → run 1 must write the owner's values;
--   stage 1 → 2: assert them; delete the three rows → run 2 must INSERT them;
--   stage 2 → 3: assert them; an admin's own numbers → run 3 must LEAVE them.
-- The test file asserts the admin's numbers survived. Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
declare
  v_stage int := coalesce((select (value ->> 'stage')::int from public.platform_settings where key = 'r29_test_stage'), 0);
  v_fair  jsonb := (select value from public.platform_settings where key = 'ind_ai_fair_use');
  v_bonus jsonb := (select value from public.platform_settings where key = 'topup_bonus_pct');
  v_disc  jsonb := (select value from public.platform_settings where key = 'annual_topup_discount_pct');
  c_fair  constant jsonb := '{"questions_per_year": 60, "works_per_year": 5}';
  c_bonus constant jsonb := '{"topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50}';
  c_disc  constant jsonb := '{"ind-ai": {"topup-100": 5, "topup-250": 15}}';
begin
  if v_stage = 0 then
    if v_fair is distinct from '{"questions_per_month": 5, "works_per_month": 2}'::jsonb then
      raise exception 'P0 FAIL: the chain should start from 5 / 2 a month, got %', v_fair;
    end if;
    insert into public.platform_settings (key, value) values
      ('topup_bonus_pct', '{"topup-100": 0, "topup-250": 0, "topup-500": 0, "topup-1000": 0, "topup-2500": 0, "topup-5000": 0, "topup-10000": 0}');
  else
    if v_fair is distinct from c_fair then raise exception 'P% FAIL: ind_ai_fair_use is %', v_stage, v_fair; end if;
    if v_bonus is distinct from c_bonus then raise exception 'P% FAIL: topup_bonus_pct is %', v_stage, v_bonus; end if;
    if v_disc is distinct from c_disc then raise exception 'P% FAIL: annual_topup_discount_pct is %', v_stage, v_disc; end if;
    if v_stage = 1 then
      delete from public.platform_settings where key in ('ind_ai_fair_use', 'topup_bonus_pct', 'annual_topup_discount_pct');
    elsif v_stage = 2 then
      update public.platform_settings set value = '{"questions_per_year": 80, "works_per_year": 5}' where key = 'ind_ai_fair_use';
      update public.platform_settings set value = '{"topup-500": 10}' where key = 'topup_bonus_pct';
      update public.platform_settings set value = '{"ind-ai": {"topup-100": 0}}' where key = 'annual_topup_discount_pct';
    else
      raise exception 'prelude FAIL: unexpected stage %', v_stage;
    end if;
  end if;
  insert into public.platform_settings (key, value) values ('r29_test_stage', jsonb_build_object('stage', v_stage + 1))
    on conflict (key) do update set value = excluded.value;
  raise notice 'prelude stage % → % PASS', v_stage, v_stage + 1;
end $$;
