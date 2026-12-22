-- contract_negotiations.test.sql — proves 20270123_10 (owner v10 «مفاوض العقود»): the sheet of a
-- negotiation is the service role's alone, bounded, goes with its account, and is cleaned up with the
-- words of the old runs; the clean-up still does all it did before.
--
-- CHAIN (run.sh, postgres:16), 20270123_10 TWICE, the _verify block before and after:
--   R=supabase/tests/rls; M=supabase/migrations; V=$M/_verify_parts/20270123_10_contract_negotiations.sql
--   bash $R/run.sh $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql $R/prelude_points_lots_fixture.sql \
--     $M/20261022_20_points_lots.sql $M/20261027_10_ai_runs.sql $M/20261202_40_l12_ai_history_draft_limits.sql \
--     $V $M/20270123_10_contract_negotiations.sql $M/20270123_10_contract_negotiations.sql $V $R/contract_negotiations.test.sql
-- And once more with `select set_config('search_path', '', false);` as the migration's first line: the
-- live database runs it after files that leave the path empty.
-- NEGATIVE CONTROL: without 20270123_10 it fails at T0.
-- Every assertion RAISES on failure.

do $$
begin
  if to_regclass('public.contract_negotiations') is null then
    raise exception 'T0 FAIL: contract_negotiations does not exist (20270123_10 not applied)';
  end if;
end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000012a1'), ('00000000-0000-0000-0000-0000000012a2');
insert into public.contract_negotiations (id, user_id, sheet) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000012a1', '{"party": "العميل", "issues": []}'),
  ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-0000000012a2', '{"party": "المورد", "issues": []}');

-- T1: what must not be stored is not
do $$
declare bad text; failed int := 0;
begin
  foreach bad in array array[
    $q$insert into public.contract_negotiations (user_id, sheet) values ('00000000-0000-0000-0000-0000000012a1', '[]')$q$,
    $q$insert into public.contract_negotiations (user_id, sheet) values ('00000000-0000-0000-0000-0000000012a1', jsonb_build_object('x', repeat('م', 250001)))$q$,
    $q$update public.contract_negotiations set rev = 0$q$] loop
    begin
      execute bad;
    exception when check_violation then failed := failed + 1;
    end;
  end loop;
  if failed <> 3 then raise exception 'T1 FAIL: only % of 3 bad writes were refused', failed; end if;
  insert into public.contract_negotiations (user_id, sheet) values ('00000000-0000-0000-0000-0000000012a1', jsonb_build_object('x', repeat('م', 200000)));
  delete from public.contract_negotiations where sheet ? 'x';
  raise notice 'T1 PASS';
end $$;

-- T2: a write at an old rev changes nothing
do $$
declare n int;
begin
  update public.contract_negotiations set rev = rev + 1 where id = '00000000-0000-0000-0000-00000000f001' and rev = 1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'T2 FAIL: the first write'; end if;
  update public.contract_negotiations set rev = rev + 1 where id = '00000000-0000-0000-0000-00000000f001' and rev = 1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'T2 FAIL: a stale write landed'; end if;
  raise notice 'T2 PASS';
end $$;

-- T3: no session reads or writes it, its own rows included; the service role does
do $$
declare r text; q text; failed int := 0;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000012a1', true);
  foreach r in array array['anon', 'authenticated'] loop
    foreach q in array array[
      'select 1 from public.contract_negotiations',
      $q$insert into public.contract_negotiations (user_id, sheet) values ('00000000-0000-0000-0000-0000000012a1', '{}')$q$,
      'update public.contract_negotiations set rev = 9',
      'delete from public.contract_negotiations',
      'select public.ai_runs_retention()'] loop
      begin
        execute format('set local role %I', r);
        execute q;
      exception when insufficient_privilege then failed := failed + 1;
      end;
      reset role;
    end loop;
  end loop;
  if failed <> 10 then raise exception 'T3 FAIL: only % of 10 session attempts were refused', failed; end if;
  raise notice 'T3 PASS';
end $$;

-- T4: the clean-up follows the admin's months, for the runs and for the sheets
insert into public.ai_runs (user_id, tool, class, price_points, idempotency_key, deadline_at, input, output, status, created_at)
  select '00000000-0000-0000-0000-0000000012a1', 'contract-negotiator', 'job', 0, 'negotiation-' || g, now(), '{"q": 1}', '{"a": 1}', 'succeeded', now() - make_interval(months => g)
    from (values (1), (13)) v(g);
do $$
declare n int;
begin
  update public.contract_negotiations set updated_at = now() - interval '13 months' where id = '00000000-0000-0000-0000-00000000f001';
  update public.contract_negotiations set updated_at = now() - interval '11 months' where id = '00000000-0000-0000-0000-00000000f002';
  if public.ai_runs_retention() <> 1 then raise exception 'T4 FAIL: the count is not the runs cleared'; end if;
  select count(*) into n from public.ai_runs where input is null and output is null;
  if n <> 1 then raise exception 'T4 FAIL: % runs cleared', n; end if;
  if (select array_agg(id::text) from public.contract_negotiations) <> array['00000000-0000-0000-0000-00000000f002'] then raise exception 'T4 FAIL: the wrong sheets are left'; end if;
  update public.platform_settings set value = '{"months": 3}' where key = 'ai_runs_retention';
  perform public.ai_runs_retention();
  if exists (select 1 from public.contract_negotiations) then raise exception 'T4 FAIL: the setting is not read'; end if;
  raise notice 'T4 PASS';
end $$;

-- T5: an account's deletion takes its negotiations
do $$
begin
  insert into public.contract_negotiations (user_id, sheet) values ('00000000-0000-0000-0000-0000000012a2', '{}');
  delete from auth.users where id = '00000000-0000-0000-0000-0000000012a2';
  if exists (select 1 from public.contract_negotiations) then raise exception 'T5 FAIL: a deleted account left its contract behind'; end if;
  raise notice 'T5 PASS';
end $$;
