-- 20270112_20_seeded_coupons_riyadh_end.sql — owner package v6 (13 Dec 2026):
-- the admin showed NEWCLIENT ending 1 Jan 2028 while the owner's record says it
-- ends 31 Dec 2027. The admin is right about the row: two codes were seeded
-- (20260603_phase1_003 / 20261026_20) with valid_until '2027-12-31T23:59:59Z' —
-- UTC — which is 02:59 on 1 Jan 2028 in Riyadh. Codes saved from the admin are
-- already stored at 23:59:59 Riyadh time (20:59:59 UTC); these two now match.
--
-- Only a row still holding the exact seeded value moves (an admin edit since is
-- kept), nothing else on the row changes, and a second run changes nothing.
-- Tested: supabase/tests/rls/coupons_riyadh_end.test.sql.
begin;

update public.coupons
   set valid_until = timestamptz '2027-12-31 23:59:59+03'
 where code in ('NEWCLIENT', 'NZAMY50')
   and valid_until = timestamptz '2027-12-31 23:59:59+00';

do $$
begin
  if exists (select 1 from public.coupons
              where code in ('NEWCLIENT', 'NZAMY50')
                and valid_until = timestamptz '2027-12-31 23:59:59+00') then
    raise exception '20270112_20: a seeded code still ends at 23:59:59 UTC';
  end if;
end $$;

commit;
