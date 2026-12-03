-- sayegh_v2_l21.test.sql — proves 20261220_50 (ai_prompts, ai_run_stages, the
-- sayegh_v2_enabled flag) and 20261220_51 (ai_start_run_with_credit pays
-- sayegh-v2 with a drafting work — founder or the LAWYER30 free memo — only
-- while the flag is on). Branch staging/sayegh-v2, batch l21.
--
-- CHAIN (run.sh, postgres:16) — the chain of founder_rejoinder_410.test.sql,
-- then 20261122_10 and 20261124_10 (the latest body of the credit function),
-- then 20261220_50 and 20261220_51 TWICE each (idempotent). From the repo root,
-- in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_lawyer_profiles_live.sql \
--     $T/prelude_signup_metadata_live.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql \
--     $M/20261016_10_lawyer_profiles_select_column_lock.sql \
--     $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql \
--     $M/20261019_20_lawyer_practice_kind.sql \
--     $M/20261021_50_founder_campaign.sql \
--     $M/20261026_01_founder_no_signup_grant.sql \
--     $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20261022_10_payments_core.sql \
--     $T/prelude_points_lots_fixture.sql \
--     $M/20261022_20_points_lots.sql \
--     $M/20261022_30_claim_payment_order.sql \
--     $M/20261027_10_ai_runs.sql \
--     $M/20261030_65_library_grant_admin.sql \
--     $M/20261101_10_founder_membership.sql \
--     $M/20261107_60_founder_rejoinder_410.sql \
--     $M/20261122_10_founder_campaign_nov18.sql \
--     $M/20261124_10_founder_hold_15min_and_library_points.sql \
--     $M/20261220_50_sayegh_v2_prompts_stages_flag.sql \
--     $M/20261220_50_sayegh_v2_prompts_stages_flag.sql \
--     $M/20261220_51_sayegh_v2_credit_run.sql \
--     $M/20261220_51_sayegh_v2_credit_run.sql \
--     $T/sayegh_v2_l21.test.sql
--
-- NEGATIVE CONTROL / RED (must FAIL) — the same chain without the two
-- 20261220_51 files: → "T0c FAIL: not SECURITY DEFINER with search_path = ''"
-- (the 20261124_10 body: public, pg_temp, and no sayegh-v2 — seen red 2026-12-01).
--
-- The memo builder's schema (membership_credits.seat_id nullable + a `source`
-- column) is NOT in this chain: T1–T3 run without it (order tolerance), then
-- the test adds it itself, as the memo migration would, before T4–T7.
\set ON_ERROR_STOP on

-- T0 20261220_50: the two tables are server only; the flag is off by default
do $$
declare
  t text;
  r text;
begin
  foreach t in array array['public.ai_prompts', 'public.ai_run_stages'] loop
    if to_regclass(t) is null then raise exception 'T0 FAIL: % is missing', t; end if;
    if not (select relrowsecurity from pg_class where oid = to_regclass(t)) then raise exception 'T0 FAIL: RLS off on %', t; end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT') then
        raise exception 'T0 FAIL: % can read or write %', r, t;
      end if;
    end loop;
    if not has_table_privilege('service_role', t, 'SELECT') or not has_table_privilege('service_role', t, 'INSERT') then
      raise exception 'T0 FAIL: service_role cannot use %', t;
    end if;
  end loop;
  if (select value from public.platform_settings where key = 'sayegh_v2_enabled') is distinct from 'false'::jsonb then
    raise exception 'T0 FAIL: sayegh_v2_enabled is not false by default';
  end if;
  -- one active text per (tool, stage)
  insert into public.ai_prompts (tool, stage, version, body, status) values ('sayegh-v2', 'draft', 1, 'نص', 'active');
  begin
    insert into public.ai_prompts (tool, stage, version, body, status) values ('sayegh-v2', 'draft', 2, 'نص آخر', 'active');
    raise exception 'T0 FAIL: a second active draft text was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.ai_prompts (tool, stage, version, body) values ('sayegh-v2', 'system', 1, 'x');
    raise exception 'T0 FAIL: an unknown stage was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.ai_prompts (tool, stage, version, body, model) values ('sayegh-v2', 'refine', 1, 'x', 'x; drop table');
    raise exception 'T0 FAIL: a malformed model id was accepted';
  exception when check_violation then null;
  end;
  raise notice 'T0 PASS: ai_prompts / ai_run_stages server only (RLS, no grant), one active text per stage, the flag off';
end $$;

-- T0b an authenticated user cannot read the texts even with a guessable query
set role authenticated;
do $$
begin
  perform 1 from public.ai_prompts;
  raise exception 'T0b FAIL: authenticated read ai_prompts';
exception when insufficient_privilege then
  raise notice 'T0b PASS: authenticated is refused on ai_prompts';
end $$;
reset role;

-- T0c the contract is unchanged; definer with an empty search_path; service role only
do $$
declare
  fn text := 'public.ai_start_run_with_credit(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb, text)';
  a_args text;
  c_args text;
begin
  select pg_get_function_arguments(p.oid) into a_args from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'ai_start_run';
  select pg_get_function_arguments(p.oid) into c_args from pg_proc p where p.oid = to_regprocedure(fn);
  if c_args is distinct from a_args || ', p_credit_kind text DEFAULT NULL::text' then
    raise exception 'T0c FAIL: arguments changed: %', c_args;
  end if;
  if not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = to_regprocedure(fn)), false) then
    raise exception 'T0c FAIL: not SECURITY DEFINER with search_path = ''''';
  end if;
  if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE')
     or not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception 'T0c FAIL: privileges changed';
  end if;
  if (select count(*) from pg_proc where proname = 'ai_start_run_with_credit') <> 1 then
    raise exception 'T0c FAIL: more than one overload';
  end if;
  raise notice 'T0c PASS: same contract, definer with search_path '''', service role only, one overload';
end $$;

-- ── Setup ────────────────────────────────────────────────────────────────────
-- F1 a founder (6 works), L1 / L2 LAWYER30 lawyers (no seat), N a lawyer with nothing
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000fc01'), ('00000000-0000-0000-0000-0000000013a1'),
  ('00000000-0000-0000-0000-0000000013a2'), ('00000000-0000-0000-0000-0000000013ff');
insert into public.profiles (id, user_type, display_name)
  select id, 'lawyer', 'محامٍ ' || right(id::text, 2) from auth.users where id in ('00000000-0000-0000-0000-00000000fc01', '00000000-0000-0000-0000-0000000013a1', '00000000-0000-0000-0000-0000000013a2', '00000000-0000-0000-0000-0000000013ff');
insert into public.lawyer_profiles (user_id, verification_status)
  select id, 'verified' from auth.users where id in ('00000000-0000-0000-0000-00000000fc01', '00000000-0000-0000-0000-0000000013a1', '00000000-0000-0000-0000-0000000013a2', '00000000-0000-0000-0000-0000000013ff');
insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, paid_at)
values ('00000000-0000-0000-0000-00000000fb11', '00000000-0000-0000-0000-00000000fc01', 'membership',
        'lawyer-founder-2026', 'once', 299600, 44940, 344540, 'exclusive', 'paid', now());
do $$
begin
  if public.founder_activate('00000000-0000-0000-0000-00000000fb11') is distinct from 'activated' then
    raise exception 'SETUP FAIL: founder_activate';
  end if;
end $$;

create function pg_temp.spend(p_user uuid, p_tool text, p_draft text, p_key text)
returns table (run_id uuid, created boolean, status text, charged boolean, charged_points int, credit_used boolean)
language sql as $$
  select x.run_id, x.created, x.status, x.charged, x.charged_points, x.credit_used
    from public.ai_start_run_with_credit(
           p_user => p_user, p_tool => p_tool, p_variant => null, p_class => 'job', p_price => 800,
           p_daily_limit => 100, p_idempotency_key => p_key, p_deadline => now() + interval '20 minutes',
           p_exempt => false, p_input => jsonb_build_object('kind', p_draft), p_file_ids => '{}',
           p_pages => null, p_conversation => null, p_source_ids => null, p_credit_kind => 'drafting_work') x;
$$;
create function pg_temp.err_of(p_user uuid, p_tool text, p_draft text, p_key text)
returns text language plpgsql as $$
begin
  perform 1 from pg_temp.spend(p_user, p_tool, p_draft, p_key);
  return 'no error';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
create function pg_temp.works(p_user uuid) returns int language sql as $$
  select coalesce(sum(c.remaining), 0)::int from public.membership_credits c where c.user_id = p_user and c.kind = 'drafting_work';
$$;

update public.platform_settings set value = 'true'::jsonb where key = 'points_enforcement';

-- T1 flag off (the default): sayegh-v2 takes no credit; legal-drafter unchanged
do $$
declare e text;
begin
  e := pg_temp.err_of('00000000-0000-0000-0000-00000000fc01', 'sayegh-v2', 'appeal', 'sv2-key-0001');
  if e is distinct from 'P0001 credit_not_eligible' then raise exception 'T1 FAIL: flag off, sayegh-v2 → %', e; end if;
  e := pg_temp.err_of('00000000-0000-0000-0000-00000000fc01', 'legal-drafter', 'appeal', 'sv2-key-0002');
  if e is distinct from 'no error' then raise exception 'T1 FAIL: legal-drafter with a founder work → %', e; end if;
  if pg_temp.works('00000000-0000-0000-0000-00000000fc01') <> 5 then raise exception 'T1 FAIL: F1 has % works', pg_temp.works('00000000-0000-0000-0000-00000000fc01'); end if;
  raise notice 'T1 PASS: flag off → sayegh-v2 credit_not_eligible; legal-drafter spends a founder work as before';
end $$;

update public.platform_settings set value = 'true'::jsonb where key = 'sayegh_v2_enabled';

-- T2 flag on: a founder work pays sayegh-v2 (before the memo schema exists)
do $$
declare x record;
begin
  begin
    select * into x from pg_temp.spend('00000000-0000-0000-0000-00000000fc01', 'sayegh-v2', 'appeal', 'sv2-key-0003');
  exception when others then
    raise exception 'T2 FAIL: flag on, a founder work for sayegh-v2 → % %', sqlstate, sqlerrm;
  end;
  if not x.created or not x.credit_used or x.charged then raise exception 'T2 FAIL: %', row_to_json(x); end if;
  if pg_temp.works('00000000-0000-0000-0000-00000000fc01') <> 4 then raise exception 'T2 FAIL: F1 has % works, not 4', pg_temp.works('00000000-0000-0000-0000-00000000fc01'); end if;
  if not exists (select 1 from public.membership_credit_uses u where u.run_id = x.run_id and u.tool = 'sayegh-v2') then
    raise exception 'T2 FAIL: no credit use row for the sayegh-v2 run';
  end if;
  raise notice 'T2 PASS: flag on → a founder drafting work pays sayegh-v2 (works 5 → 4, one credit use)';
end $$;

-- T3 enforcement off: legal-drafter runs free and spends nothing (unchanged);
--    sayegh-v2 still needs and spends a real credit
update public.platform_settings set value = 'false'::jsonb where key = 'points_enforcement';
do $$
declare x record; e text;
begin
  select * into x from pg_temp.spend('00000000-0000-0000-0000-00000000fc01', 'legal-drafter', 'claim', 'sv2-key-0004');
  if x.credit_used or pg_temp.works('00000000-0000-0000-0000-00000000fc01') <> 4 then
    raise exception 'T3 FAIL: enforcement off, legal-drafter spent a work (%)', row_to_json(x);
  end if;
  e := pg_temp.err_of('00000000-0000-0000-0000-0000000013ff', 'sayegh-v2', 'claim', 'sv2-key-0005');
  if e is distinct from 'P0001 no_credit' then raise exception 'T3 FAIL: enforcement off, no credit, sayegh-v2 → %', e; end if;
  select * into x from pg_temp.spend('00000000-0000-0000-0000-00000000fc01', 'sayegh-v2', 'claim', 'sv2-key-0006');
  if not x.credit_used or pg_temp.works('00000000-0000-0000-0000-00000000fc01') <> 3 then
    raise exception 'T3 FAIL: enforcement off, sayegh-v2 did not spend a work (%)', row_to_json(x);
  end if;
  raise notice 'T3 PASS: enforcement off → legal-drafter free as before; sayegh-v2 still needs and spends a credit';
end $$;
update public.platform_settings set value = 'true'::jsonb where key = 'points_enforcement';

-- ── the memo builder's schema lands (as its migration would) ─────────────────
alter table public.membership_credits alter column seat_id drop not null;
alter table public.membership_credits add column if not exists source text;
insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source) values
  (null, '00000000-0000-0000-0000-0000000013a1', 'drafting_work', 1, 1, now() + interval '30 days', 'lawyer30_offer_v4'),
  (null, '00000000-0000-0000-0000-0000000013a2', 'drafting_work', 1, 1, now() + interval '30 days', 'lawyer30_offer_v4'),
  (null, '00000000-0000-0000-0000-00000000fc01', 'drafting_work', 1, 1, now() + interval '30 days', 'lawyer30_offer_v4');

-- T4 the LAWYER30 free memo: pays sayegh-v2 once; never legal-drafter; a retry never spends twice
do $$
declare x record; y record; e text;
begin
  e := pg_temp.err_of('00000000-0000-0000-0000-0000000013a1', 'legal-drafter', 'appeal', 'sv2-key-0101');
  if e is distinct from 'P0001 no_credit' then raise exception 'T4 FAIL: a LAWYER30 credit paid legal-drafter (%)', e; end if;
  select * into x from pg_temp.spend('00000000-0000-0000-0000-0000000013a1', 'sayegh-v2', 'cassation', 'sv2-key-0102');
  if not x.created or not x.credit_used then raise exception 'T4 FAIL: the free memo did not pay sayegh-v2 (%)', row_to_json(x); end if;
  if pg_temp.works('00000000-0000-0000-0000-0000000013a1') <> 0 then raise exception 'T4 FAIL: L1 still has a work'; end if;
  select * into y from pg_temp.spend('00000000-0000-0000-0000-0000000013a1', 'sayegh-v2', 'cassation', 'sv2-key-0102');
  if y.created or y.credit_used or y.run_id <> x.run_id then raise exception 'T4 FAIL: a retry of the same key spent again (%)', row_to_json(y); end if;
  e := pg_temp.err_of('00000000-0000-0000-0000-0000000013a1', 'sayegh-v2', 'claim', 'sv2-key-0103');
  if e is distinct from 'P0001 no_credit' then raise exception 'T4 FAIL: a second free memo → %', e; end if;
  raise notice 'T4 PASS: the LAWYER30 credit pays one sayegh-v2 memo, never legal-drafter, a retry spends nothing';
end $$;

-- T5 a failed run gives the free memo back, once
do $$
declare r uuid;
begin
  select u.run_id into r from public.membership_credit_uses u
    join public.membership_credits c on c.id = u.credit_id
   where c.user_id = '00000000-0000-0000-0000-0000000013a1';
  perform public.ai_fail_run(r, 'model_error', 'test');
  perform public.ai_fail_run(r, 'model_error', 'test');
  if pg_temp.works('00000000-0000-0000-0000-0000000013a1') <> 1 then
    raise exception 'T5 FAIL: after a failed run L1 has % works, not 1', pg_temp.works('00000000-0000-0000-0000-0000000013a1');
  end if;
  raise notice 'T5 PASS: a failed sayegh-v2 run restores the free memo once';
end $$;

-- T6 earliest ending first: a founder who also holds the free memo spends it first on sayegh-v2;
--    legal-drafter still takes only the founder works
do $$
declare x record; offer_left int;
begin
  select * into x from pg_temp.spend('00000000-0000-0000-0000-00000000fc01', 'sayegh-v2', 'reply', 'sv2-key-0201');
  select c.remaining into offer_left from public.membership_credits c
   where c.user_id = '00000000-0000-0000-0000-00000000fc01' and c.source = 'lawyer30_offer_v4';
  if offer_left <> 0 then raise exception 'T6 FAIL: the 30-day free memo was not spent first'; end if;
  select * into x from pg_temp.spend('00000000-0000-0000-0000-00000000fc01', 'legal-drafter', 'reply', 'sv2-key-0202');
  if not x.credit_used then raise exception 'T6 FAIL: legal-drafter did not take a founder work'; end if;
  raise notice 'T6 PASS: sayegh-v2 spends the earliest-ending credit (the free memo); legal-drafter only founder works';
end $$;

-- T7 flag off again: the free memo is not spendable on sayegh-v2 (the manual path keeps it)
update public.platform_settings set value = 'false'::jsonb where key = 'sayegh_v2_enabled';
do $$
declare e text;
begin
  e := pg_temp.err_of('00000000-0000-0000-0000-0000000013a2', 'sayegh-v2', 'appeal', 'sv2-key-0301');
  if e is distinct from 'P0001 credit_not_eligible' then raise exception 'T7 FAIL: flag off, L2 sayegh-v2 → %', e; end if;
  if pg_temp.works('00000000-0000-0000-0000-0000000013a2') <> 1 then raise exception 'T7 FAIL: L2 lost the free memo'; end if;
  raise notice 'T7 PASS: flag off → the free memo stays for the manual path';
end $$;

-- T8 ai_run_stages: one row per (run, stage), deleted with its run
do $$
declare r uuid;
begin
  select a.id into r from public.ai_runs a where a.tool = 'sayegh-v2' limit 1;
  insert into public.ai_run_stages (run_id, stage, output) values (r, 'extraction', '{"items": []}');
  begin
    insert into public.ai_run_stages (run_id, stage) values (r, 'extraction');
    raise exception 'T8 FAIL: a second row for the same stage';
  exception when unique_violation then null;
  end;
  delete from public.membership_credit_uses u where u.run_id = r;
  delete from public.ai_runs a where a.id = r;
  if exists (select 1 from public.ai_run_stages s where s.run_id = r) then raise exception 'T8 FAIL: the stage outlived its run'; end if;
  raise notice 'T8 PASS: ai_run_stages one row per stage, deleted with its run';
end $$;

select 'sayegh_v2_l21: ALL PASS' as result;
