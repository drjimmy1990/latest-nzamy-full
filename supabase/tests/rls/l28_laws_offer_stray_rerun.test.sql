-- l28_laws_offer_stray_rerun.test.sql — fix round 1 of 20261229_10 (batch
-- l28, Track O; review I3): the STAGE is the single source of truth. After
-- the switch a stray re-run of 20261224_10 (or 20261220_11, or a hand edit)
-- reopens the LAWYER30 row; in paid150 / paid300 the free coupon must stay
-- closed whatever the row says, and the guard must never refuse in free or
-- legacy.
--   S0 the chain re-ran 20261224_10 after the switch: the row is back to
--      2027-01-31 23:59:59+03;
--   S1 the clock in paid150 (the key written directly, start = now() − 15 d:
--      the setter would close the row and hide the guard), the row open at
--      now() → redeem answers campaign_closed_or_invalid_coupon / closed and
--      writes nothing; the stage says paid150;
--   S2 paid300 (start = now() − 41 d, rolled back): the same refusal;
--   S3 free (start = now() + 1 d, rolled back) and legacy (no key, rolled
--      back): the guard does not refuse — the redemption goes through.
-- Relative to now(): holds on any day.
-- CHAIN (D:\nzwt\reports\l28-offer-docker.sh, mode «stray»): the l28 chain,
--   20261229_10 ×2, l28_laws_offer_switch.fixture.sql, 20261224_10 AGAIN,
--   this file. NEGATIVE CONTROL (must FAIL «S1 FAIL»): 20261229_10 without
--   the guard (the commit before fix round 1).
\set ON_ERROR_STOP on

do $$
declare c record;
begin
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if c.ends_at is distinct from '2027-01-31 23:59:59+03'::timestamptz then
    raise exception 'S0 FAIL: the chain did not re-run 20261224_10 after the switch (row ends %)', c.ends_at;
  end if;
  raise notice 'S0 PASS: the stray re-run of 20261224_10 put the LAWYER30 end back to 2027-01-31';
end $$;

-- the row open at now() on any day (a hand edit after 31 Jan 2027 too) and the clock in paid150
update public.verified_library_trial_campaign
   set starts_at = least(starts_at, now() - interval '1 hour'), ends_at = greatest(ends_at, now() + interval '1 day'), is_active = true
 where slug = 'library_30d_launch_v3';
update public.platform_settings
   set value = pg_catalog.to_jsonb(pg_catalog.to_char((now() - interval '15 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
 where key = 'laws_offer_stage1_starts_at';

insert into auth.users (id) values ('00000000-0000-0000-0000-000000280020');
insert into public.profiles (id, user_type, display_name) values ('00000000-0000-0000-0000-000000280020', 'lawyer', 'E20');
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
values ('00000000-0000-0000-0000-000000280020', 'verified', 'advocate');

do $$
declare
  r jsonb;
  c record;
  u uuid := '00000000-0000-0000-0000-000000280020';
begin
  select * into c from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3';
  if not (c.is_active and c.starts_at <= now() and now() < c.ends_at) then
    raise exception 'S1 FAIL: the fixture did not leave the row open now (% → %)', c.starts_at, c.ends_at;
  end if;
  if public.laws_offer_stage(now()) <> 'paid150' then
    raise exception 'S1 FAIL: the stage is % (want paid150)', public.laws_offer_stage(now());
  end if;
  r := public.redeem_verified_lawyer_trial_coupon(u, 'LAWYER30');
  if (r ->> 'ok')::boolean is not false or r ->> 'error' is distinct from 'campaign_closed_or_invalid_coupon' or r ->> 'reason' is distinct from 'closed' then
    raise exception 'S1 FAIL: in paid150 an open LAWYER30 row redeemed: %', r;
  end if;
  if exists (select 1 from public.library_trial_coupon_redemptions where user_id = u)
     or exists (select 1 from public.laws_offer_claims where user_id = u)
     or exists (select 1 from public.library_access_grants where user_id = u) then
    raise exception 'S1 FAIL: a refused redemption wrote something';
  end if;
  raise notice 'S1 PASS: paid150 with the LAWYER30 row open → closed, nothing written; the stage says paid150';

  -- S2 paid300
  begin
    update public.platform_settings
       set value = pg_catalog.to_jsonb(pg_catalog.to_char((now() - interval '41 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
     where key = 'laws_offer_stage1_starts_at';
    if public.laws_offer_stage(now()) <> 'paid300' then raise exception 'S2 FAIL: the stage is %', public.laws_offer_stage(now()); end if;
    r := public.redeem_verified_lawyer_trial_coupon(u, 'LAWYER30');
    if (r ->> 'ok')::boolean is not false or r ->> 'reason' is distinct from 'closed' then
      raise exception 'S2 FAIL: in paid300 an open LAWYER30 row redeemed: %', r;
    end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  raise notice 'S2 PASS: paid300 with the row open → closed';

  -- S3 free and legacy: the guard never refuses
  begin
    update public.platform_settings
       set value = pg_catalog.to_jsonb(pg_catalog.to_char((now() + interval '1 day') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
     where key = 'laws_offer_stage1_starts_at';
    if public.laws_offer_stage(now()) <> 'free' then raise exception 'S3 FAIL: the stage is %', public.laws_offer_stage(now()); end if;
    r := public.redeem_verified_lawyer_trial_coupon(u, 'LAWYER30');
    if (r ->> 'ok')::boolean is not true then raise exception 'S3 FAIL: in free the redemption answered %', r; end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  begin
    delete from public.platform_settings where key = 'laws_offer_stage1_starts_at';
    if public.laws_offer_stage(now()) <> 'legacy' then raise exception 'S3 FAIL: the stage is %', public.laws_offer_stage(now()); end if;
    r := public.redeem_verified_lawyer_trial_coupon(u, 'LAWYER30');
    if (r ->> 'ok')::boolean is not true then raise exception 'S3 FAIL: in legacy the redemption answered %', r; end if;
    raise exception using errcode = 'ZZ999', message = 'rollback';
  exception when sqlstate 'ZZ999' then null;
  end;
  if exists (select 1 from public.library_trial_coupon_redemptions where user_id = u) then
    raise exception 'S3 FAIL: the rollback did not hold';
  end if;
  raise notice 'S3 PASS: in free and in legacy the guard does not refuse';
end $$;

do $$ begin raise notice 'l28_laws_offer_stray_rerun: ALL PASS'; end $$;
