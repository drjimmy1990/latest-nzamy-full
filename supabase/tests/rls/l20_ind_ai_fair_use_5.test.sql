-- l20_ind_ai_fair_use_5.test.sql — proves 20261215_50 (batch l20, builder «ai», L20-04,
-- owner 28 Nov 2026: the ind-ai fair use is 5 questions + 2 simple contracts a Riyadh month):
--   * the setting: a missing row is inserted as 5 / 2; the l19 default 30 becomes 5
--     (works kept); a number someone chose (12) survives a re-run (the prelude walks
--     the three paths across three runs);
--   * a missing / malformed setting reads as 5 / 2 (the function's new default);
--   * an active ind-ai subscriber gets 5 questions at price 0, the 6th is refused
--     (plan_allowance_used); 2 works, the 3rd refused; the buckets stay separate;
--   * the l19 rules still hold: a failed run gives its use back, no plan → not
--     eligible, the l19 _verify fragments are still in the body;
--   * grants: service_role only.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; D=$(mktemp -d)
--   sed -n "/^-- >>> verify:l19_ind_ai_fair_use/,/^-- <<< verify:l19_ind_ai_fair_use/p" $M/_verify.sql > $D/v19.sql
--   sed -n "/^-- >>> verify:l20_ind_ai_fair_use_5/,/^-- <<< verify:l20_ind_ai_fair_use_5/p" $M/_verify.sql > $D/v20.sql
--   P=$R/prelude_l20_ind_ai_fair_use_between_runs.sql; N=$M/20261215_50_ind_ai_fair_use_5_questions.sql
--   bash $R/run.sh \
--     $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $R/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261027_10_ai_runs.sql $M/20261108_41_drafter_daily_limit_excludes_sections.sql \
--     $M/20261209_70_ind_ai_fair_use.sql $M/20261209_70_ind_ai_fair_use.sql \
--     $P $N $P $N $P $N \
--     $D/v19.sql $D/v20.sql $R/l20_ind_ai_fair_use_5.test.sql
-- NEGATIVE CONTROLS: (1) the chain with the three $N removed (preludes kept)
-- fails at P1 (no row inserted); (2) a copy of $N whose update predicate is
-- `is distinct from '5'` (overwrites a chosen number) fails at T1b (12 → 5);
-- (3) a copy whose default stays `v_q      int := 30;` (its own verify line
-- also removed) fails at T0 / T2a (missing row → 30).
--
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
begin
  if position('v_q      int := 5;' in coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)')), '')) = 0 then
    raise exception 'T0 FAIL: 20261215_50 is not applied (the status default is not 5)';
  end if;
end $$;

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
end $$;

create or replace function pg_temp.go(p_user uuid, p_tool text, p_key text)
returns table (run_id uuid, created boolean, charged boolean) language sql as $$
  select x.run_id, x.created, x.charged
    from public.ai_start_plan_allowance_run(p_user, p_tool, null, 'fast', 10, 100, p_key,
      now() + interval '90 seconds', false, '{"question":"سؤال قانوني للتجربة"}'::jsonb) x;
$$;
create or replace function pg_temp.refusal(p_user uuid, p_tool text, p_key text)
returns text language plpgsql as $$
begin
  perform * from pg_temp.go(p_user, p_tool, p_key);
  return 'started';
exception when sqlstate 'P0001' then
  return sqlerrm;
end $$;
create or replace function pg_temp.uses(p_user uuid, p_kind text) returns text language sql as $$
  select count(*)::text from public.ai_plan_allowance_uses u where u.user_id = p_user and u.kind = p_kind;
$$;
create or replace function pg_temp.limits(p_user uuid) returns text language sql as $$
  select questions_limit || '/' || works_limit from public.ai_plan_allowance_status(p_user);
$$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000a501'),   -- S  ind-ai subscriber
  ('00000000-0000-0000-0000-00000000a502')    -- N  individual, no plan
on conflict do nothing;
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-00000000a501', 'individual', 'S'),
  ('00000000-0000-0000-0000-00000000a502', 'individual', 'N')
on conflict do nothing;
insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_end) values
  ('00000000-0000-0000-0000-00000000a501', 'ind-ai', 'ai', 'yearly', 'active', now() + interval '300 days');
insert into public.platform_settings (key, value) values ('points_enforcement', 'true'::jsonb)
  on conflict (key) do update set value = excluded.value;

-- T1 the third run left a chosen number alone
do $$
begin
  perform pg_temp.expect('T1a stage', (select value ->> 'stage' from public.platform_settings where key = 'l20_test_stage'), '3');
  perform pg_temp.expect('T1b a chosen number (12) survives a re-run',
    (select value::text from public.platform_settings where key = 'ind_ai_fair_use'), '{"works_per_month": 2, "questions_per_month": 12}');
  perform pg_temp.expect('T1c and is used', pg_temp.limits('00000000-0000-0000-0000-00000000a502'), '12/2');
  delete from public.platform_settings where key = 'l20_test_stage';
  raise notice 'T1 PASS: a chosen number is never overwritten';
end $$;

-- T2 the function's default: missing / malformed → 5 / 2
do $$
begin
  delete from public.platform_settings where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T2a missing row → 5/2', pg_temp.limits('00000000-0000-0000-0000-00000000a502'), '5/2');
  insert into public.platform_settings (key, value) values ('ind_ai_fair_use', '{"questions_per_month": "lots", "works_per_month": null}'::jsonb);
  perform pg_temp.expect('T2b malformed → 5/2', pg_temp.limits('00000000-0000-0000-0000-00000000a502'), '5/2');
  update public.platform_settings set value = '{"questions_per_month": 5, "works_per_month": 2}'::jsonb where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T2c the owner''s 5/2', pg_temp.limits('00000000-0000-0000-0000-00000000a501'), '5/2');
  raise notice 'T2 PASS: default 5 questions / 2 works';
end $$;

-- T3 five questions free, the sixth refused
do $$
declare r record; i int;
begin
  for i in 1..5 loop
    select * into r from pg_temp.go('00000000-0000-0000-0000-00000000a501', 'quick-answer', 'l20-s-q-' || i);
    if not coalesce(r.created, false) or coalesce(r.charged, true) then
      raise exception 'T3a FAIL: question % was not a free start: %', i, r;
    end if;
  end loop;
  perform pg_temp.expect('T3b five use rows', pg_temp.uses('00000000-0000-0000-0000-00000000a501', 'question'), '5');
  perform pg_temp.expect('T3c the 6th refused',
    pg_temp.refusal('00000000-0000-0000-0000-00000000a501', 'quick-answer', 'l20-s-q-6'), 'plan_allowance_used');
  perform pg_temp.expect('T3d the refusal wrote no run',
    (select count(*)::text from public.ai_runs where user_id = '00000000-0000-0000-0000-00000000a501'), '5');
  raise notice 'T3 PASS: 5 questions, the 6th refused';
end $$;

-- T4 a failed run gives its question back (l19 rule kept)
do $$
declare r record;
begin
  update public.ai_runs set status = 'failed'
   where user_id = '00000000-0000-0000-0000-00000000a501' and idempotency_key = 'l20-s-q-3';
  perform pg_temp.expect('T4a used drops to 4',
    (select questions_used::text from public.ai_plan_allowance_status('00000000-0000-0000-0000-00000000a501')), '4');
  select * into r from pg_temp.go('00000000-0000-0000-0000-00000000a501', 'quick-answer', 'l20-s-q-7');
  perform pg_temp.expect('T4b the freed question starts free', (r.created and not r.charged)::text, 'true');
  perform pg_temp.expect('T4c then none is left',
    pg_temp.refusal('00000000-0000-0000-0000-00000000a501', 'quick-answer', 'l20-s-q-8'), 'plan_allowance_used');
  raise notice 'T4 PASS: a failed run gives its use back';
end $$;

-- T5 two works, the third refused; separate from the questions
do $$
declare r record;
begin
  select * into r from pg_temp.go('00000000-0000-0000-0000-00000000a501', 'simple-contract', 'l20-s-w-1');
  perform pg_temp.expect('T5a work 1 free', (r.created and not r.charged)::text, 'true');
  select * into r from pg_temp.go('00000000-0000-0000-0000-00000000a501', 'simple-contract', 'l20-s-w-2');
  perform pg_temp.expect('T5b work 2 free', (r.created and not r.charged)::text, 'true');
  perform pg_temp.expect('T5c work 3 refused',
    pg_temp.refusal('00000000-0000-0000-0000-00000000a501', 'simple-contract', 'l20-s-w-3'), 'plan_allowance_used');
  perform pg_temp.expect('T5d questions unchanged', pg_temp.uses('00000000-0000-0000-0000-00000000a501', 'question'), '6');
  raise notice 'T5 PASS: 2 works';
end $$;

-- T6 no plan → not eligible (the app then charges points: ٢٥١)
do $$
begin
  perform pg_temp.expect('T6 no plan',
    pg_temp.refusal('00000000-0000-0000-0000-00000000a502', 'quick-answer', 'l20-n-q-1'), 'plan_allowance_not_eligible');
  raise notice 'T6 PASS: no plan, not eligible';
end $$;

-- T7 the l19 _verify fragments and the grants
do $$
declare v_def text := pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'));
begin
  if position('Asia/Riyadh' in v_def) = 0 or position('r.status <> ''failed''' in v_def) = 0
     or position('least(1000, greatest(0,' in v_def) = 0 then
    raise exception 'T7a FAIL: an l19 _verify fragment is gone from ai_plan_allowance_status';
  end if;
  if has_function_privilege('anon', 'public.ai_plan_allowance_status(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.ai_plan_allowance_status(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.ai_plan_allowance_status(uuid)', 'EXECUTE')
     or not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                       where p.oid = to_regprocedure('public.ai_plan_allowance_status(uuid)')), false) then
    raise exception 'T7b FAIL: ai_plan_allowance_status is not SECURITY DEFINER / service_role only';
  end if;
  raise notice 'T7 PASS: l19 rules and grants kept';
end $$;

do $$ begin raise notice 'l20_ind_ai_fair_use_5: ALL PASS'; end $$;
