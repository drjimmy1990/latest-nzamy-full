-- sayegh_l23.test.sql — batch l23 «sayegh» (owner file of 1 Dec 2026, §٦ س١٢ / س١٤).
-- Proves, on today's main (the LAWYER30 free memo 20261220_20 included), under
-- production's search_path (prelude_prod_search_path.sql):
--   T0  20261223_50's objects: ai_prompt_add / ai_prompt_set_status definer,
--       search_path '', service role only; ai_run_blank_fills RLS on, no policy,
--       no session privilege, the owner-run trigger.
--   T1  the stage texts: versions count up per (tool, stage); «activate» retires
--       the stage's previous active text in the same call; at most one active
--       text per stage after every step; re-activating an old version; retire;
--       the refusals (stage, body, model, status, unknown id) write nothing.
--   T2  a session (authenticated) can neither call the two functions nor read
--       ai_prompts / ai_run_blank_fills.
--   T3  the blank fills: only the run's own user, only a succeeded sayegh-v2
--       run; run_id / user_id never change; court_ready = (blanks_left = 0);
--       deleted with the run.
--   T4  the free-memo coupling after 20261220_50 + 51 (owner س١٢ «دون فتحها
--       للجمهور/المحامين»): sayegh_v2_enabled false → a LAWYER30 lawyer's free memo
--       is still the team's manual request, and ai_start_run_with_credit refuses
--       sayegh-v2 (credit_not_eligible) for both a LAWYER30 credit and a founder
--       credit; sayegh_v2_enabled true → free_memo_request_create answers
--       auto_mode — i.e. that flag IS the lawyers' switch and must stay false
--       until the lawyers' screens are built (SAYEGH_V2_LAWYER_PATH_BUILT).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash — the l21_free_memo chain, then the prod search_path,
-- 20261220_50 / 51 and 20261223_50 TWICE each, the two _verify blocks, this file:
--   T=supabase/tests/rls; M=supabase/migrations; D=$(mktemp -d)
--   sed -n '/^-- >>> verify:l21_sayegh_v2_staging/,/^-- <<< verify:l21_sayegh_v2_staging/p' $M/_verify.sql > "$D/v21.sql"
--   sed -n '/^-- >>> verify:l23_sayegh/,/^-- <<< verify:l23_sayegh/p' $M/_verify.sql > "$D/v23.sql"
--   bash $T/run.sh \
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
--     $M/20261127_10_founder_pay_before_verification.sql \
--     $M/20261108_41_drafter_daily_limit_excludes_sections.sql $M/20261108_50_free_daily_question.sql \
--     $M/20261127_40_points_wallets.sql $M/20261203_10_points_soonest_first.sql \
--     $M/20261209_50_l19_library_grant_points_topup.sql \
--     $M/20261215_10_verified_library_trial.sql $M/20261215_11_founder_activate_no_independent_output.sql \
--     $T/prelude_l21_free_memo.sql $M/20261220_20_lawyer30_free_memo.sql \
--     $T/prelude_prod_search_path.sql \
--     $M/20261220_50_sayegh_v2_prompts_stages_flag.sql $M/20261220_50_sayegh_v2_prompts_stages_flag.sql \
--     $M/20261220_51_sayegh_v2_credit_run.sql $M/20261220_51_sayegh_v2_credit_run.sql \
--     $M/20261223_50_l23_sayegh.sql $M/20261223_50_l23_sayegh.sql \
--     "$D/v21.sql" "$D/v23.sql" $T/sayegh_l23.test.sql
-- (20261129_40_library_read_log.sql is left out on purpose: it needs 20261030_80 /
-- 20261031_10 / 20261103_10, which this chain does not load, and nothing after it
-- here needs it — the same cut as l21_lawyer30_open.test.sql.)
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20261223_50 runs
-- and without "$D/v23.sql" → "T0 FAIL: ai_prompt_add / ai_prompt_set_status missing".
-- Every assertion RAISES.
\set ON_ERROR_STOP on

-- T0 objects and privileges
do $$
declare fn text;
begin
  foreach fn in array array['public.ai_prompt_add(text, text, text, text, text, uuid, boolean)',
                            'public.ai_prompt_set_status(uuid, text)'] loop
    if to_regprocedure(fn) is null then raise exception 'T0 FAIL: ai_prompt_add / ai_prompt_set_status missing (%)', fn; end if;
    if not (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = to_regprocedure(fn)) then
      raise exception 'T0 FAIL: % is not definer with search_path ''''', fn;
    end if;
    if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('anon', fn, 'EXECUTE')
       or not has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception 'T0 FAIL: privileges of %', fn;
    end if;
  end loop;
  if to_regclass('public.ai_run_blank_fills') is null then raise exception 'T0 FAIL: ai_run_blank_fills missing'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.ai_run_blank_fills'::regclass) then raise exception 'T0 FAIL: RLS off'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ai_run_blank_fills') then raise exception 'T0 FAIL: a policy'; end if;
  if has_table_privilege('authenticated', 'public.ai_run_blank_fills', 'SELECT') or has_table_privilege('authenticated', 'public.ai_run_blank_fills', 'INSERT')
     or has_table_privilege('anon', 'public.ai_run_blank_fills', 'SELECT') then
    raise exception 'T0 FAIL: a session may read or write ai_run_blank_fills';
  end if;
  if (select value from public.platform_settings where key = 'sayegh_v2_enabled') is distinct from 'false'::jsonb then
    raise exception 'T0 FAIL: sayegh_v2_enabled is not false';
  end if;
  raise notice 'T0 PASS: two definer functions (service role only), server-only fills table with its trigger, the lawyers'' flag false';
end $$;

-- actors (…e0NN): 1 the owner (super_admin, the admin who writes texts), 2 a lawyer with a
-- v2 run, 3 another lawyer, 4 a LAWYER30 advocate, 5 a founder advocate
insert into auth.users (id)
  select ('00000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 5) n;
insert into public.profiles (id, user_type, display_name)
  select ('00000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
         case n when 1 then 'admin' else 'lawyer' end, 'E' || n
    from generate_series(1, 5) n;
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
  select ('00000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid, 'verified', 'advocate'
    from generate_series(2, 5) n;

-- T1 the stage texts
do $$
declare r record; v1 uuid; v2 uuid; v3 uuid; owner uuid := '00000000-0000-0000-0000-0000000e0001';
begin
  select * into r from public.ai_prompt_add('sayegh-v2', 'draft', 'نص الصياغة الأول', 'مسودة', null, owner, false);
  v1 := r.id;
  if r.version <> 1 or r.status <> 'draft' or r.retired_id is not null then raise exception 'T1 FAIL: first add answered %', r; end if;
  select * into r from public.ai_prompt_add('sayegh-v2', 'draft', 'نص الصياغة الثاني', null, 'gemini-3.5-pro', owner, true);
  v2 := r.id;
  if r.version <> 2 or r.status <> 'active' or r.retired_id is not null then raise exception 'T1 FAIL: second add (active) answered %', r; end if;
  select * into r from public.ai_prompt_add('sayegh-v2', 'draft', 'نص الصياغة الثالث', null, null, owner, true);
  v3 := r.id;
  if r.version <> 3 or r.status <> 'active' or r.retired_id is distinct from v2 then raise exception 'T1 FAIL: third add answered %', r; end if;
  if (select status from public.ai_prompts where id = v2) <> 'retired' then raise exception 'T1 FAIL: v2 not retired'; end if;
  if (select count(*) from public.ai_prompts where tool = 'sayegh-v2' and stage = 'draft' and status = 'active') <> 1 then
    raise exception 'T1 FAIL: not exactly one active draft text';
  end if;
  if (select created_by from public.ai_prompts where id = v3) is distinct from owner
     or (select model from public.ai_prompts where id = v2) <> 'gemini-3.5-pro' then
    raise exception 'T1 FAIL: actor or model not stored';
  end if;
  -- another stage counts from 1
  select * into r from public.ai_prompt_add('sayegh-v2', 'najiz', 'نص ناجز', null, null, owner, true);
  if r.version <> 1 or r.status <> 'active' then raise exception 'T1 FAIL: najiz answered %', r; end if;
  -- re-activate the old v1 (a draft): v3 retired in the same call
  select * into r from public.ai_prompt_set_status(v1, 'active');
  if r.status <> 'active' or r.retired_id is distinct from v3 or r.stage <> 'draft' or r.version <> 1 then raise exception 'T1 FAIL: activate v1 answered %', r; end if;
  if (select status from public.ai_prompts where id = v3) <> 'retired' or (select status from public.ai_prompts where id = v1) <> 'active' then
    raise exception 'T1 FAIL: activate v1 did not swap';
  end if;
  -- repeating a status is a no-op
  select * into r from public.ai_prompt_set_status(v1, 'active');
  if r.retired_id is not null or (select count(*) from public.ai_prompts where stage = 'draft' and status = 'active') <> 1 then
    raise exception 'T1 FAIL: a repeated activate changed something (%)', r;
  end if;
  -- retire: no active draft text is left (the stage is «not ready»)
  perform * from public.ai_prompt_set_status(v1, 'retired');
  if exists (select 1 from public.ai_prompts where stage = 'draft' and status = 'active') then raise exception 'T1 FAIL: retire left an active text'; end if;
  raise notice 'T1 PASS: versions 1..3 per stage, activate retires the previous active in one call, re-activate and retire, one active at most';
end $$;

do $$
declare n0 int := (select count(*) from public.ai_prompts); bad text[];
begin
  foreach bad slice 1 in array array[
    array['sayegh-v2', 'summary', 'نص', 'invalid_stage'],
    array['Sayegh V2', 'draft', 'نص', 'invalid_tool'],
    array['sayegh-v2', 'draft', '   ', 'invalid_body']] loop
    begin
      perform * from public.ai_prompt_add(bad[1], bad[2], bad[3], null, null, null, true);
      raise exception 'T1 FAIL: % accepted', bad[4];
    exception when raise_exception then
      if sqlerrm <> bad[4] then raise exception 'T1 FAIL: expected %, got %', bad[4], sqlerrm; end if;
    end;
  end loop;
  begin
    perform * from public.ai_prompt_add('sayegh-v2', 'draft', 'نص', null, 'bad model; drop', null, true);
    raise exception 'T1 FAIL: a bad model accepted';
  exception when raise_exception then
    if sqlerrm <> 'invalid_model' then raise exception 'T1 FAIL: model answered %', sqlerrm; end if;
  end;
  begin
    perform * from public.ai_prompt_set_status(gen_random_uuid(), 'active');
    raise exception 'T1 FAIL: an unknown id accepted';
  exception when raise_exception then
    if sqlerrm <> 'not_found' then raise exception 'T1 FAIL: unknown id answered %', sqlerrm; end if;
  end;
  begin
    perform * from public.ai_prompt_set_status((select id from public.ai_prompts limit 1), 'draft');
    raise exception 'T1 FAIL: status draft accepted';
  exception when raise_exception then
    if sqlerrm <> 'invalid_status' then raise exception 'T1 FAIL: status answered %', sqlerrm; end if;
  end;
  if (select count(*) from public.ai_prompts) <> n0 then raise exception 'T1 FAIL: a refusal wrote a row'; end if;
  raise notice 'T1 PASS: invalid stage / tool / body / model / status and an unknown id are refused, nothing written';
end $$;

-- T2 a session cannot reach any of it
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000e0002', true);
  execute 'set local role authenticated';
  begin
    perform * from public.ai_prompt_add('sayegh-v2', 'draft', 'نص', null, null, null, true);
    raise exception 'T2 FAIL: a session called ai_prompt_add';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.ai_prompts;
    raise exception 'T2 FAIL: a session read ai_prompts';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.ai_run_blank_fills;
    raise exception 'T2 FAIL: a session read ai_run_blank_fills';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  raise notice 'T2 PASS: authenticated cannot call the functions or read the texts / fills';
end $$;

-- T3 the blank fills
insert into public.ai_runs (id, user_id, tool, class, status, price_points, idempotency_key, deadline_at, output)
values
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000e0002', 'sayegh-v2', 'job', 'succeeded', 0, 'l23-a1', now() + interval '1 hour',
   '{"title": "مذكرة", "sections": [{"heading": "الوقائع", "body": "في تاريخ [....] قام"}], "requests": ["إلغاء"], "pipeline": "v2", "court_ready": false}'),
  ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-0000000e0002', 'sayegh-v2', 'job', 'running', 0, 'l23-a2', now() + interval '1 hour', null),
  ('00000000-0000-0000-0000-00000000a003', '00000000-0000-0000-0000-0000000e0002', 'legal-drafter', 'job', 'succeeded', 0, 'l23-a3', now() + interval '1 hour', '{}'),
  ('00000000-0000-0000-0000-00000000a004', '00000000-0000-0000-0000-0000000e0003', 'sayegh-v2', 'job', 'succeeded', 0, 'l23-a4', now() + interval '1 hour', '{}');

do $$
declare
  me uuid := '00000000-0000-0000-0000-0000000e0002';
  v_filled jsonb := '{"title": "مذكرة", "sections": [{"heading": "الوقائع", "body": "في تاريخ ١٤٤٧/٠٥/١٠ قام"}], "requests": ["إلغاء"]}';
  bad record;
begin
  insert into public.ai_run_blank_fills (run_id, user_id, fill_values, filled, blanks_total, blanks_left, court_ready)
  values ('00000000-0000-0000-0000-00000000a001', me, '["١٤٤٧/٠٥/١٠"]', v_filled, 1, 0, true);
  -- someone else's run, a running run, another tool: refused by the trigger
  for bad in select * from (values
      ('00000000-0000-0000-0000-00000000a004'::uuid, me, 'another user''s run'),
      ('00000000-0000-0000-0000-00000000a002'::uuid, me, 'a running run'),
      ('00000000-0000-0000-0000-00000000a003'::uuid, me, 'a legal-drafter run'),
      ('00000000-0000-0000-0000-00000000a001'::uuid, '00000000-0000-0000-0000-0000000e0003'::uuid, 'the run under the wrong user')) v(run, usr, what) loop
    begin
      insert into public.ai_run_blank_fills (run_id, user_id, fill_values, filled, blanks_total, blanks_left, court_ready)
      values (bad.run, bad.usr, '[]', '{}', 0, 0, true)
      on conflict (run_id) do update set fill_values = excluded.fill_values, user_id = excluded.user_id;
      raise exception 'T3 FAIL: % accepted', bad.what;
    exception when raise_exception then
      if sqlerrm not in ('blank_fill_not_owner_run', 'blank_fill_owner_change') then raise exception 'T3 FAIL: % answered %', bad.what, sqlerrm; end if;
    end;
  end loop;
  -- court_ready must be blanks_left = 0
  begin
    update public.ai_run_blank_fills set blanks_left = 1, court_ready = true where run_id = '00000000-0000-0000-0000-00000000a001';
    raise exception 'T3 FAIL: court_ready true with a blank left';
  exception when check_violation then null;
  end;
  begin
    update public.ai_run_blank_fills set blanks_left = 2 where run_id = '00000000-0000-0000-0000-00000000a001';
    raise exception 'T3 FAIL: more blanks left than the memo has';
  exception when check_violation then null;
  end;
  begin
    update public.ai_run_blank_fills set fill_values = '{"a": 1}' where run_id = '00000000-0000-0000-0000-00000000a001';
    raise exception 'T3 FAIL: values that are not an array';
  exception when check_violation then null;
  end;
  -- the owner's own update goes through and keeps the original memo untouched
  update public.ai_run_blank_fills set fill_values = '[null]', blanks_left = 1, court_ready = false,
         filled = jsonb_set(filled, '{sections,0,body}', '"في تاريخ [....] قام"')
   where run_id = '00000000-0000-0000-0000-00000000a001';
  if (select output -> 'sections' -> 0 ->> 'body' from public.ai_runs where id = '00000000-0000-0000-0000-00000000a001') <> 'في تاريخ [....] قام' then
    raise exception 'T3 FAIL: the original memo changed';
  end if;
  -- deleted with the run
  delete from public.ai_runs where id = '00000000-0000-0000-0000-00000000a001';
  if exists (select 1 from public.ai_run_blank_fills where run_id = '00000000-0000-0000-0000-00000000a001') then
    raise exception 'T3 FAIL: the fill outlived its run';
  end if;
  raise notice 'T3 PASS: own succeeded sayegh-v2 run only (4 refusals), no owner change, court_ready = no blank left, original kept, cascade';
end $$;

-- T4 the free-memo coupling with 20261220_51 applied
do $$
declare r jsonb; ok boolean;
begin
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000e0004', 'drafting_work', 1, 1, now() + interval '20 days', 'lawyer30_offer_v4');
  -- (a) the flag false (today): the team's manual request, the credit spent once
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000e0004', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if (r ->> 'ok')::boolean is not true
     or (select status from public.service_requests where id = r ->> 'request_id') <> 'pending_manual_fulfillment' then
    raise exception 'T4 FAIL: with sayegh_v2_enabled false the free memo answered % (must be the manual request)', r;
  end if;
  -- (b) the flag false: sayegh-v2 never takes a drafting work — LAWYER30's or a founder's
  update public.membership_credits set remaining = 1 where user_id = '00000000-0000-0000-0000-0000000e0004';
  insert into public.founder_seats (campaign_id, user_id, status)
  values ('founder-2026', '00000000-0000-0000-0000-0000000e0005', 'active');
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at)
  select fs.id, fs.user_id, 'drafting_work', 6, 6, now() + interval '200 days'
    from public.founder_seats fs where fs.user_id = '00000000-0000-0000-0000-0000000e0005';
  foreach r in array array['"00000000-0000-0000-0000-0000000e0004"'::jsonb, '"00000000-0000-0000-0000-0000000e0005"'::jsonb] loop
    ok := false;
    begin
      perform * from public.ai_start_run_with_credit(
        (r #>> '{}')::uuid, 'sayegh-v2', null, 'job', 0, 10, 'l23-t4-' || (r #>> '{}'),
        now() + interval '1 hour', false, '{"kind": "claim"}'::jsonb, '{}', null, null, null, 'drafting_work');
    exception when raise_exception then
      ok := sqlerrm = 'credit_not_eligible';
      if not ok then raise exception 'T4 FAIL: sayegh-v2 credit run answered %', sqlerrm; end if;
    end;
    if not ok then raise exception 'T4 FAIL: sayegh-v2 took a drafting work while the flag is false (%)', r; end if;
  end loop;
  if exists (select 1 from public.ai_runs where tool = 'sayegh-v2' and idempotency_key like 'l23-t4-%') then
    raise exception 'T4 FAIL: a sayegh-v2 run was started';
  end if;
  -- (c) the flag true = the lawyers' switch: the free memo answers auto_mode (nothing spent)
  update public.platform_settings set value = 'true'::jsonb where key = 'sayegh_v2_enabled';
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000e0004', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' is distinct from 'auto_mode' then raise exception 'T4 FAIL: the flag on answered % (expected auto_mode)', r; end if;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000e0004') <> 1 then
    raise exception 'T4 FAIL: auto_mode spent the credit';
  end if;
  update public.platform_settings set value = 'false'::jsonb where key = 'sayegh_v2_enabled';
  raise notice 'T4 PASS: flag false → free memo manual + sayegh-v2 takes no credit (LAWYER30 or founder); flag true → auto_mode (the lawyers'' switch, keep it false)';
end $$;

select 'sayegh_l23: ALL PASS' as result;
