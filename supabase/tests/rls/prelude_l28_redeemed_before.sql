-- prelude_l28_redeemed_before.sql — a lawyer who redeemed LAWYER30 BEFORE
-- 20261229_10 runs (production today: the free month is live since 1 Dec).
-- Runs after 20261224_10 (LAWYER30 open 2026-12-01 → 2027-01-31) and before
-- 20261229_10, so the migration's backfill must claim him, and the admin
-- switch must leave his month, points and memo credit exactly as they are.
-- Fix round 1 (review M8): never time-bombed — the row is widened around
-- now() for this one redemption (a no-op while today is inside 20261224_10's
-- window), then 20261224_10's exact window is put back, so T1 / T4 keep their
-- fixed dates on any day.
insert into auth.users (id) values ('00000000-0000-0000-0000-000000280001');
insert into public.profiles (id, user_type, display_name) values ('00000000-0000-0000-0000-000000280001', 'lawyer', 'E1');
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
values ('00000000-0000-0000-0000-000000280001', 'verified', 'advocate');

create table public._l28_row_window as
  select c.starts_at, c.ends_at from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3';
update public.verified_library_trial_campaign
   set starts_at = least(starts_at, now() - interval '1 hour'), ends_at = greatest(ends_at, now() + interval '1 hour')
 where slug = 'library_30d_launch_v3';

do $$
declare r jsonb;
begin
  r := public.redeem_verified_lawyer_trial_coupon('00000000-0000-0000-0000-000000280001', 'LAWYER30');
  if (r ->> 'ok')::boolean is not true then
    raise exception 'prelude_l28_redeemed_before: the redemption before 20261229_10 answered % (now %)', r, now();
  end if;
end $$;

update public.verified_library_trial_campaign c
   set starts_at = w.starts_at, ends_at = w.ends_at
  from public._l28_row_window w
 where c.slug = 'library_30d_launch_v3';
drop table public._l28_row_window;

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
