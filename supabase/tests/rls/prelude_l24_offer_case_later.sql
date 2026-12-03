-- prelude_l24_offer_case_later.sql — a variant of l24_offer_lawyer30.test.sql's
-- chain (after 20261220_11): the admin already moved LAWYER30's end LATER than
-- 31 Jan 2027. 20261224_10 must never shorten it (rows changed 0).
update public.verified_library_trial_campaign
   set ends_at = '2027-02-28 23:59:59+03'
 where slug = 'library_30d_launch_v3';
create table if not exists public._l24_offer_case (v text not null);
delete from public._l24_offer_case;
insert into public._l24_offer_case values ('later');
