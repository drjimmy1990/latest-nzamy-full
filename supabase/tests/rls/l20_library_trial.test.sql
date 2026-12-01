-- l20_library_trial.test.sql — proves 20261215_10 (LAWYER30 v3.4 + lib-m1 +
-- L20-02) and 20261215_11 (founder_activate without independent_output):
--   T0  objects, privileges (service role only), the seed campaign is CLOSED;
--   T1  a closed campaign / an unknown code answer and write nothing;
--   T2  a new verified advocate: lib-m1 'campaign_trial' 30 days, no points
--       (his 10 welcome questions stay — no double grant), the code in any
--       letter case; a second try → already_redeemed (T-LIB30-02 / 05);
--   T3  a verified advocate with 8 of 10 welcome questions used → 25 points,
--       one library_agent 'grant' lot ending with the pass;
--   T4  Article 18: consultant / individual / firm / corporate refused with
--       their role; nothing written (T-LIB30-03);
--   T5  a pending licence → license_verification_required, nothing written;
--   T6  a running library grant (a paid subscriber) → library_active;
--   T7  max_redemptions → campaign_full; past ends_at → campaign_closed (T-LIB30-06);
--   T8  founder stacking: the founder's lib-founder 365 days start at the end
--       of the free month (395 days in all) and founder_activate writes no
--       independent_output (T-LIB30-13 / 21);
--   T9  lib-m1 paid grant accepted by the plan_ref CHECK; the read gate is 0
--       and the l19 admin-grant top-up answers gate_off (L20-02).
-- Both migrations run TWICE (re-runnable) and the l20_library_trial block of
-- _verify.sql after them.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_l20_library_trial.sql
--   sed -n '/^-- >>> verify:l20_library_trial/,/^-- <<< verify:l20_library_trial/p' $M/_verify.sql > "$B"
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
--     $M/20261215_10_verified_library_trial.sql $M/20261215_10_verified_library_trial.sql \
--     $M/20261215_11_founder_activate_no_independent_output.sql $M/20261215_11_founder_activate_no_independent_output.sql \
--     "$B" $T/l20_library_trial.test.sql
--
-- NEGATIVE CONTROL 1 (must FAIL): the same chain without the four 20261215_*
-- files and the verify block → "T0 FAIL: redeem_verified_lawyer_trial_coupon does not exist".
-- NEGATIVE CONTROL 2 (must FAIL): a copy of 20261215_10 whose «v_left < 5»
-- is changed to «v_left < 50» (the self-check's text too) → "T2 FAIL: a new
-- lawyer got fallback points on top of his welcome questions".
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
begin
  if to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)') is null then
    raise exception 'T0 FAIL: redeem_verified_lawyer_trial_coupon does not exist (20261215_10 not applied)';
  end if;
  if has_function_privilege('anon', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE') then
    raise exception 'T0 FAIL: privileges';
  end if;
  if has_table_privilege('authenticated', 'public.library_trial_coupon_redemptions', 'SELECT')
     or has_table_privilege('anon', 'public.verified_library_trial_campaign', 'SELECT') then
    raise exception 'T0 FAIL: a campaign table is readable by a session';
  end if;
  if (select count(*) from public.verified_library_trial_campaign) <> 1
     or (select is_active from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3') then
    raise exception 'T0 FAIL: the seed campaign is missing, duplicated by the re-run, or open';
  end if;
  raise notice 'T0 PASS: objects, service role only, one seed campaign, closed';
end $$;

-- actors (…e0NN): 1 new advocate, 2 advocate with 8 used, 3 consultant,
-- 4 pending advocate, 5 individual, 6 firm, 7 advocate with a paid pass,
-- 8 advocate (cap), 9 corporate, 10 advocate for the founder stacking
insert into auth.users (id)
  select ('00000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 10) n;
insert into public.profiles (id, user_type, display_name)
  select ('00000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
         case n when 5 then 'individual' when 6 then 'firm' when 9 then 'corporate' else 'lawyer' end, 'U' || n
    from generate_series(1, 10) n;
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
  select ('00000000-0000-0000-0000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
         case n when 4 then 'pending' else 'verified' end,
         case n when 3 then 'consultant' else 'advocate' end
    from generate_series(1, 10) n where n not in (5, 6, 9);

-- T1 closed / unknown
do $$
declare r jsonb;
begin
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0001', 'LAWYER30');
  if (r ->> 'error') || '/' || (r ->> 'reason') <> 'campaign_closed_or_invalid_coupon/closed' then raise exception 'T1 FAIL: closed campaign answered %', r; end if;
  update public.verified_library_trial_campaign
     set is_active = true, starts_at = now() - interval '1 minute', ends_at = now() + interval '20 days'
   where slug = 'library_30d_launch_v3';
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0001', 'NOSUCH30');
  if (r ->> 'error') || '/' || (r ->> 'reason') <> 'campaign_closed_or_invalid_coupon/invalid' then raise exception 'T1 FAIL: unknown code answered %', r; end if;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0001', 'bad code!');
  if (r ->> 'error') || '/' || (r ->> 'reason') <> 'campaign_closed_or_invalid_coupon/invalid' then raise exception 'T1 FAIL: malformed code answered %', r; end if;
  if exists (select 1 from public.library_trial_coupon_redemptions) or exists (select 1 from public.library_access_grants) then
    raise exception 'T1 FAIL: a refusal wrote a row';
  end if;
  raise notice 'T1 PASS: closed and unknown codes write nothing';
end $$;

-- T2 the new advocate
do $$
declare r jsonb; g record;
begin
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0001', ' lawyer30 ', 'whatsapp', 'lib30', 'clid-1');
  if (r ->> 'ok')::boolean is not true then raise exception 'T2 FAIL: answered %', r; end if;
  select * into g from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000e0001';
  if g.plan_ref <> 'lib-m1' or g.source <> 'campaign_trial'
     or abs(extract(epoch from (g.ends_at - g.starts_at)) - 30 * 86400) > 1 then
    raise exception 'T2 FAIL: the pass is % / % / %', g.plan_ref, g.source, g.ends_at - g.starts_at;
  end if;
  if (r ->> 'fallback_points')::int <> 0 or exists (select 1 from public.points_lots where user_id = '00000000-0000-0000-0000-0000000e0001') then
    raise exception 'T2 FAIL: a new lawyer got fallback points on top of his welcome questions';
  end if;
  if (r ->> 'free_questions_left')::int <> 10 or (r ->> 'auto_renew')::boolean then
    raise exception 'T2 FAIL: answer %', r;
  end if;
  if (select utm_source || '/' || utm_campaign || '/' || ctwa_clid from public.library_trial_coupon_redemptions
       where user_id = '00000000-0000-0000-0000-0000000e0001') <> 'whatsapp/lib30/clid-1' then
    raise exception 'T2 FAIL: the attribution was not kept';
  end if;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0001', 'LAWYER30');
  if r ->> 'error' <> 'already_redeemed' then raise exception 'T2 FAIL: second try answered %', r; end if;
  if (select count(*) from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000e0001') <> 1 then
    raise exception 'T2 FAIL: the second try granted again';
  end if;
  raise notice 'T2 PASS: 30 days of lib-m1, welcome questions kept (no double grant), once only';
end $$;

-- T3 the returning advocate (8 of 10 welcome questions used)
do $$
declare r jsonb; lot record; g record; i int;
begin
  for i in 1..9 loop
    insert into public.ai_runs (id, user_id, tool, class, status, price_points, idempotency_key, deadline_at)
    values (('00000000-0000-0000-0000-0000000f00' || lpad(i::text, 2, '0'))::uuid, '00000000-0000-0000-0000-0000000e0002',
            'library-assistant', 'fast', case when i = 9 then 'failed' else 'succeeded' end, 0, 'k' || i, now() + interval '1 hour');
    insert into public.ai_free_question_uses (run_id, user_id, tool)
    values (('00000000-0000-0000-0000-0000000f00' || lpad(i::text, 2, '0'))::uuid, '00000000-0000-0000-0000-0000000e0002', 'library-assistant');
  end loop;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0002', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true or (r ->> 'fallback_points')::int <> 25 or (r ->> 'free_questions_left')::int <> 2 then
    raise exception 'T3 FAIL: answered %', r;
  end if;
  select * into lot from public.points_lots where user_id = '00000000-0000-0000-0000-0000000e0002';
  select * into g from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000e0002';
  if lot.points_total <> 25 or lot.wallet_scope <> 'library_agent' or lot.source <> 'grant' or lot.expires_at <> g.ends_at then
    raise exception 'T3 FAIL: the lot is % / % / % / %', lot.points_total, lot.wallet_scope, lot.source, lot.expires_at;
  end if;
  if (select count(*) from public.points_ledger where user_id = '00000000-0000-0000-0000-0000000e0002') <> 1 then
    raise exception 'T3 FAIL: not one ledger row';
  end if;
  raise notice 'T3 PASS: fewer than 5 welcome questions left → 25 library-assistant points ending with the pass';
end $$;

-- T4 Article 18 / T5 pending licence
do $$
declare r jsonb; u text; want text;
begin
  foreach u in array array['3:consultant', '5:individual', '6:firm', '9:corporate'] loop
    r := public.redeem_verified_lawyer_trial_coupon(('00000000-0000-0000-0000-0000000e00' || lpad(split_part(u, ':', 1), 2, '0'))::uuid, 'LAWYER30');
    if r ->> 'error' <> 'not_advocate_lawyer' then raise exception 'T4 FAIL: % answered %', u, r; end if;
    want := split_part(u, ':', 2);
    if coalesce(r ->> 'practice_kind', r ->> 'user_type') <> want then raise exception 'T4 FAIL: % role answer %', u, r; end if;
  end loop;
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0004', 'LAWYER30');
  if r ->> 'error' <> 'license_verification_required' or r ->> 'verification_status' <> 'pending' then
    raise exception 'T5 FAIL: pending licence answered %', r;
  end if;
  if exists (select 1 from public.library_access_grants
              where user_id in ('00000000-0000-0000-0000-0000000e0003', '00000000-0000-0000-0000-0000000e0004',
                                '00000000-0000-0000-0000-0000000e0005', '00000000-0000-0000-0000-0000000e0006',
                                '00000000-0000-0000-0000-0000000e0009'))
     or (select count(*) from public.library_trial_coupon_redemptions) <> 2 then
    raise exception 'T4 FAIL: a refused account got something';
  end if;
  raise notice 'T4/T5 PASS: consultant / individual / firm / corporate refused (Article 18), pending licence refused, nothing written';
end $$;

-- T6 a running library grant / T7 cap and end
do $$
declare r jsonb;
begin
  perform public.library_grant_access('00000000-0000-0000-0000-0000000e0007', 'lib-q1', 'purchase', 90, null, null, null, null);
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0007', 'LAWYER30');
  if r ->> 'error' <> 'library_active' then raise exception 'T6 FAIL: a subscriber answered %', r; end if;
  update public.verified_library_trial_campaign set max_redemptions = 2 where slug = 'library_30d_launch_v3';
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0008', 'LAWYER30');
  if r ->> 'error' <> 'campaign_full' then raise exception 'T7 FAIL: the cap answered %', r; end if;
  update public.verified_library_trial_campaign set max_redemptions = null, ends_at = now() - interval '1 second', starts_at = now() - interval '1 day'
   where slug = 'library_30d_launch_v3';
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0008', 'LAWYER30');
  if (r ->> 'error') || '/' || (r ->> 'reason') <> 'campaign_closed_or_invalid_coupon/closed' then raise exception 'T7 FAIL: past the end answered %', r; end if;
  update public.verified_library_trial_campaign set ends_at = now() + interval '20 days' where slug = 'library_30d_launch_v3';
  raise notice 'T6/T7 PASS: a subscriber, the cap and the end are refused';
end $$;

-- T8 founder stacking + no independent_output
do $$
declare r jsonb; trial record; f record; a text;
begin
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-0000000e0010', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then raise exception 'T8 FAIL: trial answered %', r; end if;
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, paid_at, live)
  values ('00000000-0000-0000-0000-0000000e1010', '00000000-0000-0000-0000-0000000e0010', 'membership',
          'lawyer-founder-2026', 'once', 299600, 44940, 344540, 'exclusive', 'paid', now(), true);
  a := public.founder_activate('00000000-0000-0000-0000-0000000e1010');
  if a <> 'activated' then raise exception 'T8 FAIL: founder_activate answered %', a; end if;
  select * into trial from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000e0010' and source = 'campaign_trial';
  select * into f from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000e0010' and plan_ref = 'lib-founder';
  if f.starts_at <> trial.ends_at or abs(extract(epoch from (f.ends_at - trial.starts_at)) - 395 * 86400) > 1 then
    raise exception 'T8 FAIL: founder library % → % after trial % → %', f.starts_at, f.ends_at, trial.starts_at, trial.ends_at;
  end if;
  if exists (select 1 from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000e0010' and kind = 'independent_output') then
    raise exception 'T8 FAIL: founder_activate still writes independent_output';
  end if;
  -- the founder SEAT's credits (since 20261220_20 the LAWYER30 redemption
  -- above also left its seat-less free memo credit: 6 + 1, owner v4.5 §2)
  if (select string_agg(kind || ':' || total, ',' order by kind) from public.membership_credits
       where user_id = '00000000-0000-0000-0000-0000000e0010' and seat_id is not null) <> 'drafting_work:6,library_question:20' then
    raise exception 'T8 FAIL: founder credits are %', (select string_agg(kind || ':' || total, ',') from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000e0010');
  end if;
  raise notice 'T8 PASS: the founder year starts after the free month (395 days), credits drafting_work 6 + library_question 20 only';
end $$;

-- T9 lib-m1 paid / read gate 0 / admin top-up off
do $$
declare r jsonb; g uuid;
begin
  perform public.library_grant_access('00000000-0000-0000-0000-0000000e0008', 'lib-m1', 'purchase', 30, null, null, null, null);
  if (select (value -> 'points')::int from public.platform_settings where key = 'library_min_points_to_browse') <> 0 then
    raise exception 'T9 FAIL: the read gate is not 0';
  end if;
  r := public.library_grant_access('00000000-0000-0000-0000-0000000e0005', 'lib-admin', 'admin', 30, null, null, 'test', null);
  g := (r ->> 'id')::uuid;
  if public.library_grant_points_topup(g) ->> 'status' <> 'gate_off' then
    raise exception 'T9 FAIL: the admin-grant top-up still credits';
  end if;
  raise notice 'T9 PASS: lib-m1 accepted, read gate 0, the l19 admin top-up is off';
end $$;

select 'l20_library_trial: all PASS' as result;
