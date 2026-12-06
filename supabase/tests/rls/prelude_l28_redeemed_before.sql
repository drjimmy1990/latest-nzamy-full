-- prelude_l28_redeemed_before.sql — a lawyer who redeemed LAWYER30 BEFORE
-- 20261229_10 runs (production today: the free month is live since 1 Dec).
-- Runs after 20261224_10 (LAWYER30 open 2026-12-01 → 2027-01-31) and before
-- 20261229_10, so the migration's backfill must claim him, and the admin
-- switch must leave his month, points and memo credit exactly as they are.
-- Fails loudly when today is outside the LAWYER30 window (the test then
-- needs a fixed clock).
insert into auth.users (id) values ('00000000-0000-0000-0000-000000280001');
insert into public.profiles (id, user_type, display_name) values ('00000000-0000-0000-0000-000000280001', 'lawyer', 'E1');
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
values ('00000000-0000-0000-0000-000000280001', 'verified', 'advocate');

do $$
declare r jsonb;
begin
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-000000280001', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then
    raise exception 'prelude_l28_redeemed_before: the redemption before 20261229_10 answered % (today % outside the LAWYER30 window?)', r, now();
  end if;
end $$;

-- what he holds before the migration and the switch (compared by the test)
create table public._l28_before as
  select 'grant' as what, pg_catalog.row_to_json(g)::jsonb as row
    from public.library_access_grants g where g.user_id = '00000000-0000-0000-0000-000000280001'
  union all
  select 'credit', pg_catalog.row_to_json(mc)::jsonb
    from public.membership_credits mc where mc.user_id = '00000000-0000-0000-0000-000000280001'
  union all
  select 'redemption', pg_catalog.row_to_json(r)::jsonb
    from public.library_trial_coupon_redemptions r where r.user_id = '00000000-0000-0000-0000-000000280001';
