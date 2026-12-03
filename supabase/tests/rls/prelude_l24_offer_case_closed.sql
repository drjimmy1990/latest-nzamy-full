-- prelude_l24_offer_case_closed.sql — a variant of l24_offer_lawyer30.test.sql's
-- chain: LAWYER30 was opened and then CLOSED on purpose (a real window, is_active
-- false). 20261224_10 must leave it closed and not move its end (rows changed 0).
update public.verified_library_trial_campaign
   set is_active = false, starts_at = '2026-12-01 00:00:00+03', ends_at = '2026-12-31 23:59:59+03'
 where slug = 'library_30d_launch_v3';
create table if not exists public._l24_offer_case (v text not null);
delete from public._l24_offer_case;
insert into public._l24_offer_case values ('closed');
