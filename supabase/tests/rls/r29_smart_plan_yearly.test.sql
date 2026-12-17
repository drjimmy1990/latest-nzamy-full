-- r29_smart_plan_yearly.test.sql — proves 20270117_10 (release 29 track B, owner v9
-- OWN16-09 + decision 12, 16 Dec 2026):
--   * the ind-ai fair use is 60 questions + 5 simple contracts per SUBSCRIPTION
--     YEAR (the paid period's own start), not a calendar month or year;
--   * renewed period → fresh allowance; EARLY renewal (the new row starts in the
--     future) → the running year still counts; a period longer than a year → one
--     allowance per subscription year; two active rows → one window; a null
--     current_period_start → started_at;
--   * the l19 rules still hold: a failed run gives its use back, the two buckets
--     are separate, no plan / expired → not eligible, a bad setting reads as the
--     owner's default, the 0..1000 clamp, service_role only;
--   * the settings: the all-zero bonus map and missing rows take the owner's
--     values, an admin's own numbers survive a re-run (the prelude walks it).
--
-- CHAIN (run.sh; stubs.sql loads first by itself). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; N=$M/20270117_10_smart_plan_yearly_quota.sql
--   P=$R/prelude_r29_smart_plan_between_runs.sql
--   PG_IMAGE=postgres:15-alpine bash $R/run.sh \
--     $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $R/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261027_10_ai_runs.sql $M/20261108_41_drafter_daily_limit_excludes_sections.sql \
--     $M/20261209_70_ind_ai_fair_use.sql $M/20261215_50_ind_ai_fair_use_5_questions.sql \
--     $P $N $P $N $P $N $R/r29_smart_plan_yearly.test.sql
--
-- NEGATIVE CONTROL: a copy of $N whose `floored` step never subtracts a year
-- (`then y.n else y.n end`) fails at T5x1 (the first day's use stops counting).
--
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
begin
  if position('v_q      int := 60;' in coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)')), '')) = 0 then
    raise exception 'T0 FAIL: 20270117_10 is not applied (the status default is not 60)';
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
    from public.ai_start_plan_allowance_run(p_user, p_tool, null, 'fast', 10, 1000, p_key,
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
create or replace function pg_temp.used(p_user uuid) returns text language sql as $$
  select questions_used || '/' || works_used from public.ai_plan_allowance_status(p_user);
$$;
create or replace function pg_temp.limits(p_user uuid) returns text language sql as $$
  select questions_limit || '/' || works_limit from public.ai_plan_allowance_status(p_user);
$$;
-- one used question of `p_user`, created at p_at
create or replace function pg_temp.use_at(p_user uuid, p_tool text, p_key text, p_at timestamptz) returns void language plpgsql as $$
declare r record;
begin
  select * into r from pg_temp.go(p_user, p_tool, p_key);
  if not coalesce(r.created, false) or coalesce(r.charged, true) then raise exception 'use_at % FAIL: not a free start: %', p_key, r; end if;
  update public.ai_runs set created_at = p_at, status = 'succeeded' where id = r.run_id;
end $$;
create or replace function pg_temp.person(p_user uuid) returns uuid language plpgsql as $$
begin
  insert into auth.users (id) values (p_user) on conflict do nothing;
  insert into public.profiles (id, user_type, display_name) values (p_user, 'individual', 'T') on conflict do nothing;
  return p_user;
end $$;
create or replace function pg_temp.sub(p_user uuid, p_start timestamptz, p_end timestamptz) returns void language sql as $$
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start, current_period_end)
  values (p_user, 'ind-ai', 'ai', 'yearly', 'active', p_start, p_start, p_end);
$$;

insert into public.platform_settings (key, value) values ('points_enforcement', 'true'::jsonb)
  on conflict (key) do update set value = excluded.value;

-- T1 the third run left an admin's numbers alone, and they are used
do $$
declare n uuid := pg_temp.person('00000000-0000-0000-0000-00000029b001');
begin
  perform pg_temp.expect('T1a stage', (select value ->> 'stage' from public.platform_settings where key = 'r29_test_stage'), '3');
  perform pg_temp.expect('T1b 80 a year survives', (select value::text from public.platform_settings where key = 'ind_ai_fair_use'), '{"works_per_year": 5, "questions_per_year": 80}');
  perform pg_temp.expect('T1c an admin''s bonus survives', (select value::text from public.platform_settings where key = 'topup_bonus_pct'), '{"topup-500": 10}');
  perform pg_temp.expect('T1d an admin''s discount survives', (select value::text from public.platform_settings where key = 'annual_topup_discount_pct'), '{"ind-ai": {"topup-100": 0}}');
  perform pg_temp.expect('T1e and is used', pg_temp.limits(n), '80/5');
  delete from public.platform_settings where key = 'r29_test_stage';
  raise notice 'T1 PASS: an admin''s numbers are never overwritten';
end $$;

-- T2 the defaults and the clamp
do $$
declare n uuid := '00000000-0000-0000-0000-00000029b001';
begin
  delete from public.platform_settings where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T2a missing row', pg_temp.limits(n), '60/5');
  insert into public.platform_settings (key, value) values ('ind_ai_fair_use', '{"questions_per_year": "lots", "works_per_year": null}');
  perform pg_temp.expect('T2b malformed', pg_temp.limits(n), '60/5');
  update public.platform_settings set value = '{"questions_per_year": 1e12, "works_per_year": -3}' where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T2c clamped', pg_temp.limits(n), '1000/0');
  update public.platform_settings set value = '{"questions_per_month": 5, "works_per_month": 2}' where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T2d the old month keys are not read as a year', pg_temp.limits(n), '60/5');
  update public.platform_settings set value = '{"questions_per_year": 60, "works_per_year": 5}' where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T2e nobody''s window', (select coalesce(month_start::text, 'none') || ' ' || plan_active || ' ' || questions_used from public.ai_plan_allowance_status(n)), 'none false 0');
  raise notice 'T2 PASS: defaults 60 / 5, clamp 0..1000';
end $$;

-- T3 60 questions and 5 works free, the next refused, the buckets separate; a failed run gives its use back
do $$
declare s uuid := pg_temp.person('00000000-0000-0000-0000-00000029b002'); r record; i int;
begin
  perform pg_temp.sub(s, now() - interval '100 days', now() + interval '265 days');
  for i in 1..60 loop
    select * into r from pg_temp.go(s, 'quick-answer', 'r29-key-q-' || i);
    if not coalesce(r.created, false) or coalesce(r.charged, true) then raise exception 'T3a FAIL: question % not free: %', i, r; end if;
  end loop;
  perform pg_temp.expect('T3b the 61st refused', pg_temp.refusal(s, 'quick-answer', 'r29-key-q-61'), 'plan_allowance_used');
  for i in 1..5 loop
    select * into r from pg_temp.go(s, 'simple-contract', 'r29-key-w-' || i);
    if not coalesce(r.created, false) or coalesce(r.charged, true) then raise exception 'T3c FAIL: work % not free: %', i, r; end if;
  end loop;
  perform pg_temp.expect('T3d the 6th work refused', pg_temp.refusal(s, 'simple-contract', 'r29-key-w-6'), 'plan_allowance_used');
  perform pg_temp.expect('T3e the refusals wrote no run', (select count(*)::text from public.ai_runs where user_id = s), '65');
  -- 20 of them happened in earlier calendar months of the same subscription year: still used
  update public.ai_runs set created_at = now() - interval '70 days' where user_id = s and idempotency_key in (select 'r29-key-q-' || g from generate_series(1, 20) g);
  perform pg_temp.expect('T3f a past month of the year still counts', pg_temp.used(s), '60/5');
  perform pg_temp.expect('T3g so the next is refused', pg_temp.refusal(s, 'quick-answer', 'r29-key-q-62'), 'plan_allowance_used');
  update public.ai_runs set status = 'failed' where user_id = s and idempotency_key = 'r29-key-q-30';
  select * into r from pg_temp.go(s, 'quick-answer', 'r29-key-q-63');
  perform pg_temp.expect('T3h a failed run gives its question back', (r.created and not r.charged)::text, 'true');
  perform pg_temp.expect('T3i then none is left', pg_temp.refusal(s, 'quick-answer', 'r29-key-q-64'), 'plan_allowance_used');
  select * into r from pg_temp.go(s, 'quick-answer', 'r29-key-q-63');
  perform pg_temp.expect('T3j a retried request is its duplicate, one use', (not r.created)::text || ' ' || pg_temp.used(s), 'true 60/5');
  raise notice 'T3 PASS: 60 questions + 5 works a subscription year';
end $$;

-- T4 uses from before the paid period do not count; the window is the period's own start, not 1 January
do $$
declare s uuid := pg_temp.person('00000000-0000-0000-0000-00000029b003'); v_start timestamptz := now() - interval '10 days';
begin
  perform pg_temp.sub(s, v_start, now() + interval '355 days');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-b-1', v_start - interval '1 second');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-b-2', v_start);
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-b-3', now());
  perform pg_temp.expect('T4a from the period''s start on', pg_temp.used(s), '2/0');
  perform pg_temp.expect('T4b the window''s first day', (select month_start::text from public.ai_plan_allowance_status(s)), (v_start at time zone 'Asia/Riyadh')::date::text);
  raise notice 'T4 PASS: the window is the paid period';
end $$;

-- T5 renewal after the end → fresh; EARLY renewal → the running year still counts
do $$
declare
  a uuid := pg_temp.person('00000000-0000-0000-0000-00000029b004');
  b uuid := pg_temp.person('00000000-0000-0000-0000-00000029b005');
  v_old_start timestamptz := now() - interval '330 days';
  v_old_end   timestamptz := ((v_old_start at time zone 'Asia/Riyadh') + interval '1 year') at time zone 'Asia/Riyadh';
begin
  perform pg_temp.sub(a, now() - interval '370 days', now() + interval '1 hour');
  perform pg_temp.use_at(a, 'quick-answer', 'r29-key-r-1', now() - interval '200 days');
  update public.subscriptions set status = 'cancelled' where user_id = a;
  perform pg_temp.sub(a, now() - interval '1 hour', now() + interval '365 days');
  perform pg_temp.expect('T5a a renewed period starts fresh', pg_temp.used(a), '0/0');

  perform pg_temp.sub(b, v_old_start, v_old_end);
  perform pg_temp.use_at(b, 'quick-answer', 'r29-key-e-1', now() - interval '200 days');
  perform pg_temp.use_at(b, 'quick-answer', 'r29-key-e-2', now());
  perform pg_temp.expect('T5b before the renewal', pg_temp.used(b), '2/0');
  -- grant_plan_subscription: the old row cancelled, the new one starts at the old one's END
  update public.subscriptions set status = 'cancelled' where user_id = b;
  perform pg_temp.sub(b, v_old_end, v_old_end + interval '1 year');
  perform pg_temp.expect('T5c an early renewal keeps counting the running year', pg_temp.used(b), '2/0');
  perform pg_temp.expect('T5d with the running year''s first day', (select month_start::text from public.ai_plan_allowance_status(b)), (v_old_start at time zone 'Asia/Riyadh')::date::text);
  update public.platform_settings set value = '{"questions_per_year": 2, "works_per_year": 5}' where key = 'ind_ai_fair_use';
  perform pg_temp.expect('T5e so it is not unlimited', pg_temp.refusal(b, 'quick-answer', 'r29-key-e-3'), 'plan_allowance_used');
  update public.platform_settings set value = '{"questions_per_year": 60, "works_per_year": 5}' where key = 'ind_ai_fair_use';
  raise notice 'T5 PASS: renewal fresh, early renewal counted';
end $$;

-- T5x the last days of a year that began in the previous calendar year, before and after an early renewal
do $$
declare
  c uuid := pg_temp.person('00000000-0000-0000-0000-00000029b011');
  v_start timestamptz := ((now() at time zone 'Asia/Riyadh') - interval '1 year' + interval '8 days') at time zone 'Asia/Riyadh';
  v_end   timestamptz := ((v_start at time zone 'Asia/Riyadh') + interval '1 year') at time zone 'Asia/Riyadh';
begin
  perform pg_temp.sub(c, v_start, v_end);
  perform pg_temp.use_at(c, 'quick-answer', 'r29-key-x-1', v_start + interval '1 day');
  perform pg_temp.expect('T5x1 the first day''s use still counts in the last week', pg_temp.used(c), '1/0');
  update public.subscriptions set status = 'cancelled' where user_id = c;
  perform pg_temp.sub(c, v_end, v_end + interval '1 year');
  perform pg_temp.expect('T5x2 and after the early renewal', pg_temp.used(c), '1/0');
  raise notice 'T5x PASS: the year is counted to its last day';
end $$;

-- T6 a period longer than a year: one allowance per subscription year; open-ended too
do $$
declare s uuid := pg_temp.person('00000000-0000-0000-0000-00000029b006'); v_start timestamptz := now() - interval '400 days'; v_y2 timestamptz;
begin
  v_y2 := ((v_start at time zone 'Asia/Riyadh') + interval '1 year') at time zone 'Asia/Riyadh';
  perform pg_temp.sub(s, v_start, now() + interval '330 days');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-y-1', now() - interval '390 days');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-y-2', v_y2 - interval '1 second');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-y-3', v_y2);
  perform pg_temp.expect('T6a only the second year''s use', pg_temp.used(s), '1/0');
  update public.subscriptions set current_period_end = null where user_id = s;
  perform pg_temp.expect('T6b open-ended the same', pg_temp.used(s), '1/0');
  raise notice 'T6 PASS: one allowance per subscription year';
end $$;

-- T7 two active rows → the latest started one, one window
do $$
declare s uuid := pg_temp.person('00000000-0000-0000-0000-00000029b007');
begin
  perform pg_temp.sub(s, now() - interval '200 days', now() + interval '165 days');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-t-1', now() - interval '100 days');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-t-2', now() - interval '5 days');
  perform pg_temp.sub(s, now() - interval '20 days', now() + interval '345 days');
  perform pg_temp.sub(s, now() + interval '165 days', now() + interval '530 days');
  perform pg_temp.expect('T7a one row answered', (select count(*)::text from public.ai_plan_allowance_window(s)), '1');
  perform pg_temp.expect('T7b the latest started row''s window', pg_temp.used(s), '1/0');
  perform pg_temp.expect('T7c its first day', (select month_start::text from public.ai_plan_allowance_status(s)), ((now() - interval '20 days') at time zone 'Asia/Riyadh')::date::text);
  raise notice 'T7 PASS: two active rows, one window';
end $$;

-- T8 a null current_period_start falls back to started_at (never to «nothing used»)
do $$
declare s uuid := pg_temp.person('00000000-0000-0000-0000-00000029b008');
begin
  alter table public.subscriptions alter column current_period_start drop not null;
  perform pg_temp.sub(s, now() - interval '50 days', now() + interval '315 days');
  perform pg_temp.use_at(s, 'quick-answer', 'r29-key-n-1', now() - interval '40 days');
  update public.subscriptions set current_period_start = null where user_id = s;
  perform pg_temp.expect('T8 counted from started_at', pg_temp.used(s), '1/0');
  raise notice 'T8 PASS: null period start';
end $$;

-- T9 no plan / expired → not eligible (the app then takes the points path)
do $$
declare n uuid := '00000000-0000-0000-0000-00000029b001'; x uuid := pg_temp.person('00000000-0000-0000-0000-00000029b009');
begin
  perform pg_temp.sub(x, now() - interval '366 days', now() - interval '1 day');
  perform pg_temp.expect('T9a no plan', pg_temp.refusal(n, 'quick-answer', 'r29-key-0-1'), 'plan_allowance_not_eligible');
  perform pg_temp.expect('T9b expired', pg_temp.refusal(x, 'quick-answer', 'r29-key-0-2'), 'plan_allowance_not_eligible');
  perform pg_temp.expect('T9c no window', (select count(*)::text from public.ai_plan_allowance_window(x)), '0');
  raise notice 'T9 PASS: no plan, not eligible';
end $$;

-- T10 a leap-day subscriber: contiguous windows
do $$
declare s uuid := pg_temp.person('00000000-0000-0000-0000-00000029b010'); w record; v_now timestamptz := now();
begin
  perform pg_temp.sub(s, timestamptz '2024-02-29 10:00+03', null);
  select * into w from public.ai_plan_allowance_window(s);
  if not (w.window_from <= v_now and v_now < w.window_to and (w.window_from at time zone 'Asia/Riyadh')::time = '10:00') then
    raise exception 'T10 FAIL: %', w;
  end if;
  raise notice 'T10 PASS: the window always holds now()';
end $$;

-- T11 the grants, and the fragments the older _verify block reads
do $$
declare fn text; v_def text := pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'));
begin
  foreach fn in array array['public.ai_plan_allowance_window(uuid)', 'public.ai_plan_allowance_status(uuid)'] loop
    if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE')
       or not has_function_privilege('service_role', fn, 'EXECUTE')
       or not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p where p.oid = to_regprocedure(fn)), false) then
      raise exception 'T11a FAIL: % is not SECURITY DEFINER / service_role only', fn;
    end if;
  end loop;
  if position('Asia/Riyadh' in v_def) = 0 or position('r.status <> ''failed''' in v_def) = 0 or position('least(1000, greatest(0,' in v_def) = 0 then
    raise exception 'T11b FAIL: an l19 _verify fragment is gone from ai_plan_allowance_status';
  end if;
  raise notice 'T11 PASS: grants and the l19 rules kept';
end $$;

do $$ begin raise notice 'r29_smart_plan_yearly: ALL PASS'; end $$;
