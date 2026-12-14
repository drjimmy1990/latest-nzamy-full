-- coupons_riyadh_end.test.sql — proves 20270112_20 (owner v6, 13 Dec 2026): the
-- two codes seeded with a UTC end (NEWCLIENT, NZAMY50) end at 23:59:59 on
-- 31 Dec 2027 Riyadh time — so the admin, which shows Riyadh dates, shows
-- 31 Dec 2027 and not 1 Jan 2028 — and nothing else moves; a second run
-- changes nothing.
--
-- CHAIN (run.sh, postgres:16). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_coupons_valid_until.sql \
--     $M/20270112_20_seeded_coupons_riyadh_end.sql \
--     $M/20270112_20_seeded_coupons_riyadh_end.sql \
--     $R/coupons_riyadh_end.test.sql
--
-- NEGATIVE CONTROL: the chain without the two 20270112_20 lines must FAIL here.
\set ON_ERROR_STOP 1
do $$
declare
  riyadh_end constant timestamptz := '2027-12-31 23:59:59+03';
begin
  if (select valid_until from public.coupons where code = 'NEWCLIENT') is distinct from riyadh_end then
    raise exception 'coupons_riyadh_end: NEWCLIENT does not end 31 Dec 2027 23:59:59 Riyadh time';
  end if;
  if (select valid_until from public.coupons where code = 'NZAMY50') is distinct from riyadh_end then
    raise exception 'coupons_riyadh_end: NZAMY50 does not end 31 Dec 2027 23:59:59 Riyadh time';
  end if;
  if (select (valid_until at time zone 'Asia/Riyadh')::date from public.coupons where code = 'NEWCLIENT') <> date '2027-12-31' then
    raise exception 'coupons_riyadh_end: the Riyadh date is not 31 Dec 2027';
  end if;
  if (select valid_until from public.coupons where code = 'DRASHRAF99') is distinct from '2026-12-31 20:59:59+00'::timestamptz then
    raise exception 'coupons_riyadh_end: a code saved from the admin moved';
  end if;
  if (select valid_until from public.coupons where code = 'OPENENDED') is not null then
    raise exception 'coupons_riyadh_end: an open-ended code got an end';
  end if;
  if (select bool_and(active) from public.coupons where code = 'NEWCLIENT') is not true
     or (select active from public.coupons where code = 'NZAMY50') then
    raise exception 'coupons_riyadh_end: an active flag moved';
  end if;
  raise notice 'coupons_riyadh_end test: OK';
end $$;
