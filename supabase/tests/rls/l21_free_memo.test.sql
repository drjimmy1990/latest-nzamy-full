-- l21_free_memo.test.sql — proves 20261220_20 (LAWYER30 v4 free memo, owner
-- package v4.5 file 03 §2–§5, TC-10 / TC-11 manual half / TC-13 rows):
--   T0  objects, privileges (service role only), the switch seeded false,
--       seat_id nullable, the status CHECK widened (an unknown status refused);
--   T1  a new verified advocate redeems LAWYER30 → ONE drafting_work credit,
--       total 1, remaining 1, ~30 days, source lawyer30_offer_v4, no seat;
--   T2  a founder seat (pending_verification) → the pass, but NO credit
--       (free_memo_reason founder); a lawyer who had a credit → 'already';
--   T3  the once-per-lawyer index refuses a second LAWYER30 credit;
--   T4  free_memo_request_create refusals: a consultant, an individual, a bad
--       kind, no credit — nothing written;
--   T5  the request: service_requests ai_draft / ai_workspace /
--       pending_manual_fulfillment, metadata campaign_code LAWYER30 +
--       memo_kind + estimated_points (admin price), free_memo_uses row,
--       remaining 0; a replay of the same id writes nothing more; a new id →
--       no_credit used; the owner's 7 kinds accepted, the rejoinder refused
--       (l21 fixer: «الأنواع السبعة»);
--   T10 (l21 fixer, review H1 — runs right after T5) the lawyer's own session
--       cannot hop his free-memo row's status (pending_assignment → cancelled
--       → pending_manual_fulfillment) to get his credit back and ask again,
--       cannot cancel it, cannot forge a free-memo row; the team's cancel
--       gives the credit back once; nobody revives a cancelled free memo or
--       moves one into a market status;
--   T11 (l21 fixer, review L5) a licence no longer verified → licence_not_verified;
--   T6  a cancel gives the credit back ONCE; a delivered request never does,
--       also when a revision request put it back to in_review;
--   T7  an expired credit → no_credit expired; the switch on WITHOUT the
--       sayegh stage D credit run → still the manual request (l21 fixer,
--       review M3); the switch on WITH a stage D body (a stub overload of
--       ai_start_run_with_credit naming 'lawyer30_offer_v4') → auto_mode;
--   T8  ai_start_run_with_credit (unchanged) never spends the seat-less
--       credit: with points_enforcement on it answers no_credit — the auto
--       path waits for the sayegh builder's stage D;
--   T9  admin_free_memo_usage: the credit and use rows, sources and paths.
-- The migration runs TWICE (re-runnable) and the l21_free_memo block of
-- _verify.sql after it.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash — the l20_library_trial chain, then this prelude and file:
--   T=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_l21_free_memo.sql
--   sed -n '/^-- >>> verify:l21_free_memo/,/^-- <<< verify:l21_free_memo/p' $M/_verify.sql > "$B"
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
--     $M/20261129_40_library_read_log.sql $M/20261209_50_l19_library_grant_points_topup.sql \
--     $M/20261215_10_verified_library_trial.sql $M/20261215_11_founder_activate_no_independent_output.sql \
--     $T/prelude_l21_free_memo.sql \
--     $M/20261220_20_lawyer30_free_memo.sql $M/20261220_20_lawyer30_free_memo.sql \
--     "$B" $T/l21_free_memo.test.sql
--
-- NEGATIVE CONTROL 1 (must FAIL): the same chain without the two 20261220_20
-- runs and the verify block → "T0 FAIL: free_memo_request_create does not exist".
-- NEGATIVE CONTROL 2 (must FAIL): a copy of 20261220_20 whose founder rule
-- lists only 'active' («'reserved', 'pending_verification', 'active'» →
-- «'active'», the verify's 'pending_verification' check removed with it) →
-- "T2 FAIL: a founder seat got the free memo credit".
-- NEGATIVE CONTROL 3 (must FAIL): a copy of 20261220_20 without the
-- «deliveredAt» early return in free_memo_restore_on_cancel (the verify's
-- deliveredAt check removed with it) → "T6 FAIL: a delivered memo in revision
-- gave its credit back on cancel".
-- NEGATIVE CONTROL 4 (l21 fixer, must FAIL): a copy of 20261220_20 without
-- section 7b (the trg_01 lock: from «-- ── 7b.» up to «-- ── 8.») and without
-- the in-file verify's trg_01 check → "T10 FAIL: the session hop loop ran …
-- a second free memo answered {"ok": true …}" (the loop succeeds without the
-- trigger). The copy removes exactly section 7b («-- ── 7b.» up to «-- ── 8.»)
-- and the in-file verify's six-line trg_01 check (the l21 fixer's
-- make_negs.py does exactly this); run it twice in place of the two
-- 20261220_20 runs, without the _verify block.
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
begin
  if to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)') is null then
    raise exception 'T0 FAIL: free_memo_request_create does not exist (20261220_20 not applied)';
  end if;
  if has_function_privilege('authenticated', 'public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)', 'EXECUTE')
     or has_function_privilege('anon', 'public.admin_free_memo_usage(integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.admin_free_memo_usage(integer)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)', 'EXECUTE') then
    raise exception 'T0 FAIL: privileges';
  end if;
  if has_table_privilege('authenticated', 'public.free_memo_uses', 'SELECT')
     or has_table_privilege('authenticated', 'public.free_memo_nudges', 'SELECT') then
    raise exception 'T0 FAIL: a free memo table is readable by a session';
  end if;
  if (select value from public.platform_settings where key = 'sayegh_v2_enabled') is distinct from 'false'::jsonb then
    raise exception 'T0 FAIL: sayegh_v2_enabled is not seeded false';
  end if;
  begin
    insert into public.service_requests (id, title, status) values ('t0-bogus', 'x', 'bogus');
    raise exception 'T0 FAIL: the status CHECK accepted an unknown status';
  exception when check_violation then null;
  end;
  insert into public.service_requests (id, title, status) values ('t0-ok', 'x', 'pending_manual_fulfillment');
  delete from public.service_requests where id = 't0-ok';
  raise notice 'T0 PASS: objects, service role only, switch false, status widened (unknown refused)';
end $$;

-- actors (…f0NN): 1 new advocate, 2 founder (pending_verification) advocate,
-- 3 consultant, 4 individual, 5 advocate who already had a credit,
-- 6 advocate for the expiry / switch, 7 advocate with the 7 kinds,
-- 8 advocate for the session loop (T10), 9 advocate whose licence is
-- revoked (T11), 10 advocate for the switch without stage D (T7)
insert into auth.users (id)
  select ('00000000-0000-0000-0000-0000000f00' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 10) n;
insert into public.profiles (id, user_type, display_name)
  select ('00000000-0000-0000-0000-0000000f00' || lpad(n::text, 2, '0'))::uuid,
         case n when 4 then 'individual' else 'lawyer' end, 'F' || n
    from generate_series(1, 10) n;
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
  select ('00000000-0000-0000-0000-0000000f00' || lpad(n::text, 2, '0'))::uuid, 'verified',
         case n when 3 then 'consultant' else 'advocate' end
    from generate_series(1, 10) n where n <> 4;
update public.verified_library_trial_campaign
   set is_active = true, starts_at = now() - interval '1 minute', ends_at = now() + interval '20 days'
 where slug = 'library_30d_launch_v3';

-- T1 the credit on redemption
do $$
declare r jsonb; c record;
begin
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000f0001', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true or (r ->> 'free_memo')::boolean is not true or r ->> 'free_memo_credit_id' is null then
    raise exception 'T1 FAIL: answered %', r;
  end if;
  select * into c from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0001';
  if c.kind <> 'drafting_work' or c.total <> 1 or c.remaining <> 1 or c.seat_id is not null
     or c.source is distinct from 'lawyer30_offer_v4' or c.id::text <> r ->> 'free_memo_credit_id'
     or abs(extract(epoch from (c.ends_at - now())) - 30 * 86400) > 60 then
    raise exception 'T1 FAIL: the credit is % / % / % / % / % / %', c.kind, c.total, c.remaining, c.seat_id, c.source, c.ends_at - now();
  end if;
  if (select count(*) from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0001') <> 1 then
    raise exception 'T1 FAIL: more than one credit row';
  end if;
  raise notice 'T1 PASS: one drafting_work credit, 1 of 1, 30 days, lawyer30_offer_v4, no seat';
end $$;

-- T2 a founder seat and an earlier credit
do $$
declare r jsonb;
begin
  insert into public.founder_seats (campaign_id, user_id, status)
  values ('founder-2026', '00000000-0000-0000-0000-0000000f0002', 'pending_verification');
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000f0002', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then raise exception 'T2 FAIL: the founder''s redemption answered %', r; end if;
  if (r ->> 'free_memo')::boolean or exists (select 1 from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0002') then
    raise exception 'T2 FAIL: a founder seat got the free memo credit (%)', r;
  end if;
  if r ->> 'free_memo_reason' <> 'founder' then raise exception 'T2 FAIL: reason %', r; end if;

  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0005', 'drafting_work', 1, 0, now() - interval '1 day', 'lawyer30_offer_v4');
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000f0005', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true or (r ->> 'free_memo')::boolean or r ->> 'free_memo_reason' <> 'already' then
    raise exception 'T2 FAIL: a second grant answered %', r;
  end if;
  if (select count(*) from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0005') <> 1 then
    raise exception 'T2 FAIL: a lawyer got a second LAWYER30 credit';
  end if;
  raise notice 'T2 PASS: a founder seat gets the month but no memo; once per lawyer ever';
end $$;

-- T3 the index itself
do $$
begin
  begin
    insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
    values (null, '00000000-0000-0000-0000-0000000f0001', 'drafting_work', 1, 1, now() + interval '1 day', 'lawyer30_offer_v4');
    raise exception 'T3 FAIL: a second LAWYER30 credit was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
    values (null, '00000000-0000-0000-0000-0000000f0003', 'drafting_work', 6, 6, now() + interval '1 day', null);
    raise exception 'T3 FAIL: a seat-less founder credit was accepted';
  exception when check_violation then null;
  end;
  raise notice 'T3 PASS: once-per-lawyer index; a founder row still needs its seat';
end $$;

-- T4 refusals write nothing
do $$
declare r jsonb; n0 int := (select count(*) from public.service_requests);
begin
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0003', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' <> 'not_advocate_lawyer' then raise exception 'T4 FAIL: consultant answered %', r; end if;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0004', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' <> 'not_advocate_lawyer' then raise exception 'T4 FAIL: individual answered %', r; end if;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0001', gen_random_uuid()::text, 'arbitration', 'حكم', '', null, null);
  if r ->> 'error' <> 'invalid_kind' then raise exception 'T4 FAIL: a bad kind answered %', r; end if;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0002', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' || '/' || (r ->> 'reason') <> 'no_credit/none' then raise exception 'T4 FAIL: no credit answered %', r; end if;
  if (select count(*) from public.service_requests) <> n0 or exists (select 1 from public.free_memo_uses) then
    raise exception 'T4 FAIL: a refusal wrote a row';
  end if;
  raise notice 'T4 PASS: consultant / individual / bad kind / no credit refused, nothing written';
end $$;

-- T5 the request, its replay, a second request
do $$
declare r jsonb; r2 jsonb; s record; id1 text := '11111111-1111-4111-8111-111111111111';
        n0 int := (select count(*) from public.service_requests);
begin
  update public.platform_settings set value = value || '{"appeal": 900}'::jsonb where key = 'ai_draft_prices';
  if not found then
    insert into public.platform_settings (key, value) values ('ai_draft_prices', '{"appeal": 900}'::jsonb);
  end if;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0001', id1, 'appeal', 'لائحة اعتراض بالاستئناف — تجاري',
         'وقائع', '{"name": "F1"}'::jsonb, '{"intake": {"memoType": "appeal"}, "free_memo": false}'::jsonb);
  if (r ->> 'ok')::boolean is not true or (r ->> 'replayed')::boolean or (r ->> 'estimated_points')::int <> 900 then
    raise exception 'T5 FAIL: answered %', r;
  end if;
  select * into s from public.service_requests where id = id1;
  if s.type <> 'ai_draft' or s.receiver <> 'ai_workspace' or s.status <> 'pending_manual_fulfillment'
     or s.assigned_to is not null or s.requester_user_id <> '00000000-0000-0000-0000-0000000f0001'
     or s.metadata ->> 'campaign_code' <> 'LAWYER30' or s.metadata ->> 'memo_kind' <> 'appeal'
     or s.metadata ->> 'free_memo' <> 'true' or s.metadata ->> 'service' <> 'draft'
     or s.metadata #>> '{intake,memoType}' <> 'appeal' or s.payment ->> 'status' <> 'not_required' then
    raise exception 'T5 FAIL: the request row is %', to_jsonb(s);
  end if;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0001') <> 0
     or (select count(*) from public.free_memo_uses where request_id = id1) <> 1 then
    raise exception 'T5 FAIL: the credit was not spent once';
  end if;
  r2 := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0001', id1, 'appeal', 'x', '', null, null);
  if (r2 ->> 'ok')::boolean is not true or (r2 ->> 'replayed')::boolean is not true
     or (select count(*) from public.service_requests) <> n0 + 1 then
    raise exception 'T5 FAIL: the replay answered % or wrote again', r2;
  end if;
  r2 := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0002', id1, 'appeal', 'x', '', null, null);
  if r2 ->> 'error' <> 'request_id_taken' then raise exception 'T5 FAIL: another user''s replay answered %', r2; end if;
  r2 := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0001', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r2 ->> 'error' || '/' || (r2 ->> 'reason') <> 'no_credit/used' then raise exception 'T5 FAIL: a second memo answered %', r2; end if;
  raise notice 'T5 PASS: one pending_manual_fulfillment request (LAWYER30, appeal, 900 pts estimate), replay-safe, once';
end $$;

do $$
declare k text; r jsonb;
begin
  foreach k in array array['claim', 'reply', 'supplementary', 'closing', 'appeal', 'cassation', 'petition'] loop
    delete from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0007';
    insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
    values (null, '00000000-0000-0000-0000-0000000f0007', 'drafting_work', 1, 1, now() + interval '5 days', 'lawyer30_offer_v4');
    r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0007', gen_random_uuid()::text, k, 'مذكرة ' || k, '', null, null);
    if (r ->> 'ok')::boolean is not true then raise exception 'T5 FAIL: kind % answered %', k, r; end if;
  end loop;
  delete from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0007';
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0007', 'drafting_work', 1, 1, now() + interval '5 days', 'lawyer30_offer_v4');
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0007', gen_random_uuid()::text, 'rejoinder', 'مذكرة تعقيب', '', null, null);
  if r ->> 'error' is distinct from 'invalid_kind' then raise exception 'T5 FAIL: the rejoinder (not one of the seven) answered %', r; end if;
  raise notice 'T5 PASS: the owner''s seven kinds take the free memo; the rejoinder is refused';
end $$;

-- T10 (l21 fixer, review H1) the session loop is closed — run right after T5
do $$
declare r jsonb;
begin
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0008', 'drafting_work', 1, 1, now() + interval '20 days', 'lawyer30_offer_v4');
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0008', '88888888-8888-4888-8888-888888888888', 'claim', 'دعوى', '', null, null);
  if (r ->> 'ok')::boolean is not true then raise exception 'T10 FAIL: setup answered %', r; end if;
  perform set_config('t10.hops', '0', false);
  perform set_config('t10.forged', '0', false);
end $$;

set role app_user;
do $$
declare v_id text := '88888888-8888-4888-8888-888888888888'; hops int := 0; forged int := 0; v_before text;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000f0008', true);
  -- a hop is a status that really moved: re-writing the status the row already
  -- has is a no-op the lock lets through on purpose, so it is not counted
  v_before := (select status from public.service_requests where id = v_id);
  -- the loop of review H1, step by step, as the lawyer's own session
  begin
    update public.service_requests set status = 'pending_assignment', updated_at = now() where id = v_id;
    if found and v_before is distinct from 'pending_assignment' then hops := hops + 1; v_before := 'pending_assignment'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    update public.service_requests set status = 'cancelled', updated_at = now() where id = v_id;
    if found and v_before is distinct from 'cancelled' then hops := hops + 1; v_before := 'cancelled'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    update public.service_requests set status = 'pending_manual_fulfillment', updated_at = now() where id = v_id;
    if found and v_before is distinct from 'pending_manual_fulfillment' then hops := hops + 1; v_before := 'pending_manual_fulfillment'; end if;
  exception when insufficient_privilege then null;
  end;
  -- a forged free-memo row (no credit spent) in the team queue
  begin
    insert into public.service_requests (id, requester_user_id, type, title, receiver, status, payment, metadata)
    values ('t10-forged-1', auth.uid(), 'ai_draft', 'مزوّر', 'ai_workspace', 'pending_assignment',
            '{"amount": 0, "status": "not_required"}'::jsonb, '{"free_memo": true, "campaign_code": "LAWYER30"}'::jsonb);
    forged := forged + 1;
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.service_requests (id, requester_user_id, type, title, receiver, status)
    values ('t10-forged-2', auth.uid(), 'ai_draft', 'مزوّر', 'ai_workspace', 'pending_manual_fulfillment');
    forged := forged + 1;
  exception when insufficient_privilege then null;
  end;
  perform set_config('t10.hops', hops::text, false);
  perform set_config('t10.forged', forged::text, false);
end $$;
reset role;

do $$
declare v_id text := '88888888-8888-4888-8888-888888888888'; r jsonb; hops int := current_setting('t10.hops')::int;
        refused boolean;
begin
  -- the loop's pay-off: a second free memo while the first is live
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0008', gen_random_uuid()::text, 'claim', 'دعوى ثانية', '', null, null);
  if hops > 0 or (r ->> 'ok')::boolean is true then
    raise exception 'T10 FAIL: the session hop loop ran (% hop(s)); a second free memo answered %', hops, r;
  end if;
  if current_setting('t10.forged')::int > 0 then
    raise exception 'T10 FAIL: a session inserted a free-memo row (% row(s))', current_setting('t10.forged');
  end if;
  if (select status from public.service_requests where id = v_id) <> 'pending_manual_fulfillment' then
    raise exception 'T10 FAIL: the free memo request moved to %', (select status from public.service_requests where id = v_id);
  end if;
  -- the team (trusted role) never puts a free memo into a market status
  refused := false;
  begin
    update public.service_requests set status = 'pending_assignment' where id = v_id;
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'T10 FAIL: a free memo entered pending_assignment (the market)'; end if;
  -- the team claims and cancels it: the credit comes back once
  update public.service_requests set status = 'in_review' where id = v_id;
  update public.service_requests set status = 'cancelled' where id = v_id;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0008') <> 1 then
    raise exception 'T10 FAIL: the team''s cancel did not give the credit back';
  end if;
  -- nobody revives a cancelled free memo (its credit came back)
  refused := false;
  begin
    update public.service_requests set status = 'pending_manual_fulfillment' where id = v_id;
  exception when insufficient_privilege then refused := true;
  end;
  if not refused then raise exception 'T10 FAIL: a cancelled free memo was revived'; end if;
  raise notice 'T10 PASS: a session cannot hop, cancel or forge a free memo; no market status; the team''s cancel restores once; no revival';
end $$;

-- T11 (l21 fixer, review L5) a licence no longer verified
do $$
declare r jsonb; n0 int := (select count(*) from public.service_requests);
begin
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0009', 'drafting_work', 1, 1, now() + interval '20 days', 'lawyer30_offer_v4');
  update public.lawyer_profiles set verification_status = 'pending' where user_id = '00000000-0000-0000-0000-0000000f0009';
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0009', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' is distinct from 'licence_not_verified' then raise exception 'T11 FAIL: a revoked licence answered %', r; end if;
  if (select count(*) from public.service_requests) <> n0
     or (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0009') <> 1 then
    raise exception 'T11 FAIL: the refusal wrote a row or spent the credit';
  end if;
  raise notice 'T11 PASS: a licence no longer verified cannot use the free memo';
end $$;

-- T6 cancel gives the credit back once; a delivered request never does
do $$
declare id1 text := '11111111-1111-4111-8111-111111111111'; r jsonb; id2 text;
begin
  update public.service_requests set status = 'in_review' where id = id1;
  update public.service_requests set status = 'cancelled' where id = id1;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0001') <> 1
     or (select restored_at from public.free_memo_uses where request_id = id1) is null then
    raise exception 'T6 FAIL: a cancelled request did not give its credit back';
  end if;
  update public.service_requests set status = 'cancelled', updated_at = now() where id = id1;
  -- l21 fixer (H1): a cancelled free memo never leaves cancelled (it used to be
  -- revived here to prove the restore runs once)
  begin
    update public.service_requests set status = 'pending_manual_fulfillment' where id = id1;
    raise exception 'T6 FAIL: a cancelled free memo was revived';
  exception when insufficient_privilege then null;
  end;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0001') <> 1 then
    raise exception 'T6 FAIL: the credit came back twice';
  end if;
  id2 := gen_random_uuid()::text;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0001', id2, 'claim', 'لائحة دعوى', '', null, null);
  if (r ->> 'ok')::boolean is not true or (r ->> 'estimated_points')::int <> 200 then raise exception 'T6 FAIL: the restored credit answered %', r; end if;
  update public.service_requests set status = 'completed' where id = id2;
  update public.service_requests set status = 'cancelled' where id = id2;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0001') <> 0 then
    raise exception 'T6 FAIL: a delivered request gave its credit back';
  end if;
  -- put the delivered row back for T9 (fixture only: since the l21 fixer's
  -- trg_01 a cancelled free memo never leaves cancelled, so the lock is set
  -- aside for this one write)
  alter table public.service_requests disable trigger trg_01_service_requests_free_memo_lock;
  update public.service_requests set status = 'completed' where id = id2;
  alter table public.service_requests enable trigger trg_01_service_requests_free_memo_lock;
  -- a delivered memo put back to in_review by a revision request, then cancelled → no credit back
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0004', 'drafting_work', 1, 1, now() + interval '5 days', 'lawyer30_offer_v4');
  update public.profiles set user_type = 'lawyer' where id = '00000000-0000-0000-0000-0000000f0004';
  insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
  values ('00000000-0000-0000-0000-0000000f0004', 'verified', 'advocate');
  id2 := gen_random_uuid()::text;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0004', id2, 'reply', 'مذكرة رد', '', null, null);
  if (r ->> 'ok')::boolean is not true then raise exception 'T6 FAIL: revision case answered %', r; end if;
  update public.service_requests
     set status = 'completed', metadata = metadata || '{"deliverable": {"deliveredAt": "2026-12-01T10:00:00Z"}}'::jsonb
   where id = id2;
  update public.service_requests set status = 'in_review' where id = id2;
  update public.service_requests set status = 'cancelled' where id = id2;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0004') <> 0 then
    raise exception 'T6 FAIL: a delivered memo in revision gave its credit back on cancel';
  end if;
  raise notice 'T6 PASS: cancel restores once, a delivered work never (also after a revision request)';
end $$;

-- T7 expiry and the switch
do $$
declare r jsonb;
begin
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0006', 'drafting_work', 1, 1, now() - interval '1 minute', 'lawyer30_offer_v4');
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0006', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' || '/' || (r ->> 'reason') <> 'no_credit/expired' then raise exception 'T7 FAIL: expired answered %', r; end if;
  update public.membership_credits set ends_at = now() + interval '3 days' where user_id = '00000000-0000-0000-0000-0000000f0006';
  update public.platform_settings set value = 'true'::jsonb where key = 'sayegh_v2_enabled';
  -- l21 fixer (M3): the switch alone (no stage D credit run) → still the team's request, no auto path
  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  values (null, '00000000-0000-0000-0000-0000000f0010', 'drafting_work', 1, 1, now() + interval '3 days', 'lawyer30_offer_v4');
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0010', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if (r ->> 'ok')::boolean is not true
     or (select status from public.service_requests where id = r ->> 'request_id') <> 'pending_manual_fulfillment' then
    raise exception 'T7 FAIL: the switch without stage D answered % (must stay manual)', r;
  end if;
  -- a stage D body (a stub overload naming the seat-less credit) → auto_mode, nothing spent
  create function public.ai_start_run_with_credit(p_l21_stage_d_stub text) returns text
    language sql as $stub$ select 'lawyer30_offer_v4'::text $stub$;
  r := public.free_memo_request_create('00000000-0000-0000-0000-0000000f0006', gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  drop function public.ai_start_run_with_credit(text);
  if r ->> 'error' is distinct from 'auto_mode' then raise exception 'T7 FAIL: the switch with stage D answered %', r; end if;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0006') <> 1 then
    raise exception 'T7 FAIL: auto_mode spent the credit';
  end if;
  update public.platform_settings set value = 'false'::jsonb where key = 'sayegh_v2_enabled';
  raise notice 'T7 PASS: expired → no_credit expired; switch alone → still manual; switch + stage D → auto_mode, nothing spent';
end $$;

-- T8 the auto path's function is unchanged: it never spends a seat-less credit
do $$
declare ok boolean := false;
begin
  insert into public.platform_settings (key, value) values ('points_enforcement', 'true'::jsonb)
  on conflict (key) do update set value = excluded.value;
  begin
    perform * from public.ai_start_run_with_credit(
      '00000000-0000-0000-0000-0000000f0006', 'legal-drafter', null, 'job', 0, 10, 't8-key',
      now() + interval '1 hour', false, '{"kind": "claim"}'::jsonb, '{}', null, null, null, 'drafting_work');
  exception when sqlstate 'P0001' then
    ok := sqlerrm = 'no_credit';
  end;
  if not ok then raise exception 'T8 FAIL: ai_start_run_with_credit spent (or did not refuse) the seat-less credit'; end if;
  if (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000f0006') <> 1 then
    raise exception 'T8 FAIL: the credit moved';
  end if;
  raise notice 'T8 PASS: ai_start_run_with_credit answers no_credit for a seat-less LAWYER30 credit (stage D is the sayegh builder''s)';
end $$;

-- T9 the admin rows
do $$
declare n_credit int; n_use int;
begin
  select count(*) filter (where row_type = 'credit' and source = 'lawyer30'),
         count(*) filter (where row_type = 'use' and path = 'manual' and source = 'lawyer30')
    into n_credit, n_use
    from public.admin_free_memo_usage(500);
  if n_credit < 4 or n_use < 3 then
    raise exception 'T9 FAIL: % credit row(s), % use row(s)', n_credit, n_use;
  end if;
  if not exists (select 1 from public.admin_free_memo_usage(500)
                  where row_type = 'use' and user_id = '00000000-0000-0000-0000-0000000f0001' and status = 'cancelled' and kind = 'appeal') then
    raise exception 'T9 FAIL: the cancelled appeal is not shown as cancelled';
  end if;
  if not exists (select 1 from public.admin_free_memo_usage(500)
                  where row_type = 'use' and user_id = '00000000-0000-0000-0000-0000000f0001' and status = 'completed' and delivered_at is not null) then
    raise exception 'T9 FAIL: the delivered claim has no delivery time';
  end if;
  raise notice 'T9 PASS: admin_free_memo_usage answers credits and manual uses with status and delivery';
end $$;

\echo 'l21_free_memo: ALL PASS'
