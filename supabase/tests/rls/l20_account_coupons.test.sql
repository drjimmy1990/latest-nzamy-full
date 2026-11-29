-- l20_account_coupons.test.sql — proves 20261215_30 (batch l20, owner package
-- of 28 Nov, L20-09): library-days and bundle codes redeemed once per account
-- in one transaction under the coupon's row lock — the days stacked AFTER the
-- end of the running grant (library_grant_access), the bundle's points
-- credited, the free-activation record (full price → 100 % → net 0) — the
-- account type and the lawyer's practice kind, uses left, a discount code
-- never consumed, the new CHECKs, server-only, own-row read of the days, the
-- l16 points path unchanged, and the verify blocks of l16_pay / l18_pay /
-- l20_coupons.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). 20261215_30
-- runs TWICE (idempotent); the _verify blocks run before it (their checks
-- print f, never raise) and after. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_l20_coupons.sql
--   for id in l16_pay l18_pay l20_coupons; do sed -n "/^-- >>> verify:$id\b/,/^-- <<< verify:$id\b/p" $M/_verify.sql; done > "$B"
--   bash $R/run.sh \
--     $M/20260626_legal_library_schema.sql \
--     $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $R/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261027_10_ai_runs.sql $M/20261108_41_drafter_daily_limit_excludes_sections.sql \
--     $M/20261127_40_points_wallets.sql \
--     $M/20261026_20_coupons_server_only.sql \
--     $M/20261030_65_library_grant_admin.sql \
--     $M/20261126_60_pay_prorata_coupon_lock.sql \
--     $M/20261206_30_pay_coupon_redemptions.sql \
--     $M/20261208_30_l18_pay_free_activation.sql \
--     "$B" \
--     $M/20261215_30_account_coupons.sql \
--     $M/20261215_30_account_coupons.sql \
--     "$B" \
--     $R/l20_account_coupons.test.sql
--
-- NEGATIVE CONTROL: the chain without the two 20261215_30 files → "T0 FAIL".
-- Every assertion RAISES on failure.

-- fixture: the practice kind of 20261019_20 (this chain does not load it)
alter table public.lawyer_profiles add column if not exists practice_kind text not null default 'advocate';

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000020a1'), ('00000000-0000-0000-0000-0000000020a2'),
  ('00000000-0000-0000-0000-0000000020a3'), ('00000000-0000-0000-0000-0000000020a4'),
  ('00000000-0000-0000-0000-0000000020a5');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000020a1', 'lawyer', 'advocate with a running grant'),
  ('00000000-0000-0000-0000-0000000020a2', 'lawyer', 'consultant'),
  ('00000000-0000-0000-0000-0000000020a3', 'individual', 'individual'),
  ('00000000-0000-0000-0000-0000000020a4', 'lawyer', 'advocate, no lawyer_profiles row'),
  ('00000000-0000-0000-0000-0000000020a5', 'lawyer', 'advocate');
insert into public.lawyer_profiles (user_id, practice_kind) values
  ('00000000-0000-0000-0000-0000000020a1', 'advocate'),
  ('00000000-0000-0000-0000-0000000020a2', 'consultant'),
  ('00000000-0000-0000-0000-0000000020a5', 'advocate');

-- T0 the objects exist (negative control stops here)
do $$
begin
  if to_regprocedure('public.redeem_account_coupon(uuid, text, integer, integer, timestamptz)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.coupons'::regclass and attname = 'library_days_granted') then
    raise exception 'T0 FAIL: 20261215_30 not applied';
  end if;
  raise notice 'T0 PASS: redeem_account_coupon + coupons.library_days_granted exist';
end $$;

insert into public.coupons (code, discount_type, discount_value, points_granted, library_days_granted, gift_points_valid_days,
                            eligible_user_types, max_uses, used_count, valid_from, valid_until, active, metadata) values
  ('LIB30',   'library_days', 0, 0,  30, null, '{}',           10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{}'),
  ('BUND15',  'bundle_grant', 0, 50, 15, 20,   '{}',           10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{}'),
  ('BUNDDEF', 'bundle_grant', 0, 40, 7,  null, '{}',           10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{}'),
  ('INDONLY', 'library_days', 0, 0,  7,  null, '{individual}', 10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{}'),
  ('ADVOC',   'library_days', 0, 0,  7,  null, '{lawyer}',     10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{"lawyer_scope": "advocate"}'),
  ('ONCE1',   'library_days', 0, 0,  7,  null, '{}',           1,  0, now() - interval '1 day', now() + interval '30 days', true,  '{}'),
  ('OLDLIB',  'library_days', 0, 0,  7,  null, '{}',           10, 0, now() - interval '30 days', now() - interval '1 day', true, '{}'),
  ('OFFLIB',  'library_days', 0, 0,  7,  null, '{}',           10, 0, now() - interval '1 day', now() + interval '30 days', false, '{}'),
  ('DISC10',  'percentage',   10, 0, null, null, '{}',         10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{}'),
  ('PTS500',  'points_grant', 0, 500, null, null, '{}',        10, 0, now() - interval '1 day', now() + interval '30 days', true,  '{}');

-- a running grant of a1: 10 days left
insert into public.library_access_grants (user_id, plan_ref, source, starts_at, ends_at)
values ('00000000-0000-0000-0000-0000000020a1', 'lib-q1', 'admin', now() - interval '80 days', now() + interval '10 days');

-- T1 sessions cannot call the function; anon reads nothing
set role anon;
do $$ begin
  perform public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a1', 'LIB30', 1, null, null);
  raise exception 'T1 FAIL: anon called redeem_account_coupon';
exception when insufficient_privilege then raise notice 'T1 PASS (a): anon cannot EXECUTE redeem_account_coupon'; end $$;
reset role;
select set_config('test.uid', '00000000-0000-0000-0000-0000000020a1', false);
set role authenticated;
do $$ begin
  perform public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a1', 'LIB30', 1, null, null);
  raise exception 'T1 FAIL: an authenticated session called redeem_account_coupon';
exception when insufficient_privilege then raise notice 'T1 PASS (b): authenticated cannot EXECUTE redeem_account_coupon'; end $$;
reset role;

-- T2 a library-days code: the days start at the END of the running grant, recorded full price → 100 % → 0, the use counted
do $$
declare r jsonb; red record; g record; prior_end timestamptz;
begin
  select max(ends_at) into prior_end from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000020a1';
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a1', ' lib30 ', 66333, null, now());
  if r ->> 'status' <> 'granted' or r ->> 'kind' <> 'library_days' or (r ->> 'library_days')::int <> 30 then raise exception 'T2 FAIL: answered %', r; end if;
  select * into red from public.coupon_redemptions where id = (r ->> 'id')::uuid;
  if red.status <> 'granted' or red.kind <> 'library_days' or red.library_days <> 30 or red.points is not null
     or red.list_net_halalas <> 66333 or red.discount_halalas <> 66333 or red.net_halalas <> 0 or red.vat_halalas <> 0
     or red.receipt_number not like 'NZ-%' or red.library_grant_id is null then
    raise exception 'T2 FAIL: the record is wrong: %', row_to_json(red);
  end if;
  select * into g from public.library_access_grants where id = red.library_grant_id;
  if g.starts_at <> prior_end or g.ends_at <> prior_end + interval '30 days' or g.plan_ref <> 'lib-admin' or g.source <> 'admin' then
    raise exception 'T2 FAIL: the days do not stack after the running grant (prior end %, grant %)', prior_end, row_to_json(g);
  end if;
  if (r ->> 'starts_at')::timestamptz <> prior_end then raise exception 'T2 FAIL: the answer''s starts_at is not the prior end'; end if;
  if not exists (select 1 from public.library_access_grant_admin a where a.grant_id = g.id and a.reason = 'تفعيل بكود هدية LIB30') then
    raise exception 'T2 FAIL: the grant carries no reason';
  end if;
  if (select used_count from public.coupons where code = 'LIB30') <> 1 then raise exception 'T2 FAIL: used_count did not move'; end if;
  if not exists (select 1 from public.coupon_usage where order_id = 'redemption:' || red.id::text) then raise exception 'T2 FAIL: no coupon_usage row'; end if;
  raise notice 'T2 PASS: 30 days stacked after the running grant, recorded full price → 100 %% → 0, the use counted';

  -- T3 the same account again → already_used, nothing new
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a1', 'LIB30', 66333, null, now());
  if r ->> 'status' <> 'already_used' then raise exception 'T3 FAIL: a second redemption answered %', r; end if;
  if (select count(*) from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000020a1') <> 2 then
    raise exception 'T3 FAIL: a second grant was written';
  end if;
  raise notice 'T3 PASS: once per account';
end $$;

-- T4 a bundle: days + points in one go; the code's own validity, else the default; without a running grant the days start now
do $$
declare r jsonb; red record; lot record; g record; t0 timestamptz := now();
begin
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'BUND15', 26111, 90, t0);
  if r ->> 'status' <> 'granted' or r ->> 'kind' <> 'bundle' or (r ->> 'points')::int <> 50 then raise exception 'T4 FAIL: answered %', r; end if;
  select * into red from public.coupon_redemptions where id = (r ->> 'id')::uuid;
  if red.kind <> 'bundle' or red.library_days <> 15 or red.points <> 50 or red.points_lot_id is null or red.library_grant_id is null then
    raise exception 'T4 FAIL: the record is wrong: %', row_to_json(red);
  end if;
  select * into lot from public.points_lots where id = red.points_lot_id;
  if lot.points_total <> 50 or lot.source <> 'gift' or lot.wallet_scope <> 'general' or lot.expires_at <> t0 + interval '20 days' then
    raise exception 'T4 FAIL: the lot is wrong (the code''s 20 days): %', row_to_json(lot);
  end if;
  select * into g from public.library_access_grants where id = red.library_grant_id;
  if g.ends_at - g.starts_at <> interval '15 days' or g.starts_at > now() + interval '1 second' then raise exception 'T4 FAIL: the grant is wrong: %', row_to_json(g); end if;
  -- the platform's validity when the code has none
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'BUNDDEF', 11000, 90, t0);
  select pl.* into lot from public.points_lots pl join public.coupon_redemptions cr on cr.points_lot_id = pl.id where cr.id = (r ->> 'id')::uuid;
  if lot.expires_at <> t0 + interval '90 days' then raise exception 'T4 FAIL: the default validity was not used: %', row_to_json(lot); end if;
  -- the second days stack after the first bundle's days
  if (select starts_at from public.library_access_grants where id = (select library_grant_id from public.coupon_redemptions where id = (r ->> 'id')::uuid)) <> g.ends_at then
    raise exception 'T4 FAIL: the second bundle''s days do not follow the first';
  end if;
  raise notice 'T4 PASS: a bundle credits its points (own validity, else the default) and stacks its days, in one call';
end $$;

-- T5 the audience: the account type, the practice kind (a missing row is an advocate)
do $$
declare r jsonb; n int;
begin
  select count(*) into n from public.coupon_redemptions;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a1', 'INDONLY', 1000, null, now());
  if r ->> 'status' <> 'invalid' then raise exception 'T5 FAIL: a lawyer took an individuals-only code: %', r; end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a2', 'ADVOC', 1000, null, now());
  if r ->> 'status' <> 'invalid' then raise exception 'T5 FAIL: a consultant took an advocates-only code: %', r; end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a3', 'ADVOC', 1000, null, now());
  if r ->> 'status' <> 'invalid' then raise exception 'T5 FAIL: an individual took an advocates-only code: %', r; end if;
  if (select count(*) from public.coupon_redemptions) <> n then raise exception 'T5 FAIL: a refusal wrote a row'; end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a4', 'ADVOC', 1000, null, now());
  if r ->> 'status' <> 'granted' then raise exception 'T5 FAIL: an advocate without a lawyer_profiles row was refused: %', r; end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'ADVOC', 1000, null, now());
  if r ->> 'status' <> 'granted' then raise exception 'T5 FAIL: an advocate was refused: %', r; end if;
  raise notice 'T5 PASS: eligible_user_types and metadata.lawyer_scope hold';
end $$;

-- T6 uses left; expired / switched off / unknown; a discount code is never consumed; a points / plan code is not this function's
do $$
declare r jsonb; n int;
begin
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a4', 'ONCE1', 1000, null, now());
  if r ->> 'status' <> 'granted' then raise exception 'T6 FAIL: the first use → %', r; end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'ONCE1', 1000, null, now());
  if r ->> 'status' <> 'exhausted' then raise exception 'T6 FAIL: past max_uses → %', r; end if;
  select count(*) into n from public.coupon_redemptions;
  if public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'OLDLIB', 1000, null, now()) ->> 'status' <> 'invalid'
     or public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'OFFLIB', 1000, null, now()) ->> 'status' <> 'invalid'
     or public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'NOSUCH', 1000, null, now()) ->> 'status' <> 'invalid'
     or public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', '', 1000, null, now()) ->> 'status' <> 'invalid' then
    raise exception 'T6 FAIL: an expired / inactive / unknown code was not refused';
  end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'DISC10', 1000, null, now());
  if r ->> 'status' <> 'discount' then raise exception 'T6 FAIL: a discount code → %', r; end if;
  r := public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a5', 'PTS500', 1000, null, now());
  if r ->> 'status' <> 'other_grant' then raise exception 'T6 FAIL: a points code → %', r; end if;
  if (select count(*) from public.coupon_redemptions) <> n or (select used_count from public.coupons where code = 'DISC10') <> 0 then
    raise exception 'T6 FAIL: a refusal or a discount code wrote something';
  end if;
  raise notice 'T6 PASS: uses left, dates, active, unknown; a discount code never consumed; points / plan left to the l16 function';
end $$;

-- T7 no listed value → refused before anything is written (the whole call rolls back)
do $$
declare n int;
begin
  select count(*) into n from public.coupon_redemptions;
  begin
    perform public.redeem_account_coupon('00000000-0000-0000-0000-0000000020a2', 'LIB30', null, null, now());
    raise exception 'T7 FAIL: a call without p_list_net went through';
  exception when invalid_parameter_value then null;
  end;
  if (select count(*) from public.coupon_redemptions) <> n then raise exception 'T7 FAIL: a refused call left a row'; end if;
  raise notice 'T7 PASS: p_list_net is required (22023), nothing written';
end $$;

-- T8 the CHECKs: the six kinds only; a days code carries its days, a bundle its points; days within 1..3660
do $$
begin
  begin
    insert into public.coupons (code, discount_type) values ('BADKIND', 'bogus');
    raise exception 'T8 FAIL: an unknown discount_type was stored';
  exception when check_violation then null; end;
  begin
    insert into public.coupons (code, discount_type) values ('NODAYS', 'library_days');
    raise exception 'T8 FAIL: a library_days code without days was stored';
  exception when check_violation then null; end;
  begin
    insert into public.coupons (code, discount_type, library_days_granted, points_granted) values ('NOPTS', 'bundle_grant', 7, 0);
    raise exception 'T8 FAIL: a bundle without points was stored';
  exception when check_violation then null; end;
  begin
    insert into public.coupons (code, discount_type, library_days_granted) values ('TOOLONG', 'library_days', 3661);
    raise exception 'T8 FAIL: 3661 days were stored';
  exception when check_violation then null; end;
  begin
    insert into public.coupons (code, discount_type, points_granted, gift_points_valid_days) values ('BADGIFT', 'points_grant', 10, 0);
    raise exception 'T8 FAIL: a validity of 0 days was stored';
  exception when check_violation then null; end;
  begin
    insert into public.coupon_redemptions (coupon_code, kind, library_days, list_net_halalas, discount_halalas, receipt_number)
    values ('X', 'bundle', 7, 100, 100, 'NZ-T8');
    raise exception 'T8 FAIL: a bundle redemption without points was stored';
  exception when check_violation then null; end;
  begin
    insert into public.coupon_redemptions (coupon_code, kind, points, library_days, list_net_halalas, discount_halalas, receipt_number)
    values ('X', 'points', 5, 7, 500, 500, 'NZ-T8b');
    raise exception 'T8 FAIL: a points redemption carrying days was stored';
  exception when check_violation then null; end;
  -- the older kinds still save
  insert into public.coupons (code, discount_type, points_granted) values ('STILLPTS', 'points_grant', 10);
  insert into public.coupons (code, discount_type, discount_value) values ('STILLPCT', 'percentage', 10);
  raise notice 'T8 PASS: the kind / days / points / validity CHECKs hold, the older kinds still save';
end $$;

-- T9 the l16 path is unchanged: a points code through coupon_redeem_open
do $$
declare r jsonb;
begin
  r := public.coupon_redeem_open('00000000-0000-0000-0000-0000000020a5', (select id from public.coupons where code = 'PTS500'), null, now() + interval '90 days', now());
  if r ->> 'status' <> 'granted' or (r ->> 'points')::int <> 500 then raise exception 'T9 FAIL: the l16 points path answered %', r; end if;
  raise notice 'T9 PASS: coupon_redeem_open still grants a points code';
end $$;

-- T10 the owner reads the days of his own rows, never another's, never library_grant_id
select set_config('test.uid', '00000000-0000-0000-0000-0000000020a1', false);
set role authenticated;
do $$
declare n int; d int;
begin
  select count(*), max(library_days) into n, d from public.coupon_redemptions;
  if n <> 1 or d <> 30 then raise exception 'T10 FAIL: a1 reads % rows (days %)', n, d; end if;
  begin
    perform library_grant_id from public.coupon_redemptions;
    raise exception 'T10 FAIL: library_grant_id is readable';
  exception when insufficient_privilege then null; end;
  raise notice 'T10 PASS: own rows only, library_days readable, library_grant_id not';
end $$;
reset role;
