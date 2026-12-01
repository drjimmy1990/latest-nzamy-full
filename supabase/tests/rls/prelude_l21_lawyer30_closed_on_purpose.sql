-- prelude_l21_lawyer30_closed_on_purpose.sql — a variant of l21_lawyer30_open.test.sql's
-- chain: the campaign was opened (a real window) and then CLOSED by hand.
-- 20261220_11 must leave it closed (its verify then raises) unless the
-- operator sets nzamy.l21_reopen_lawyer30 = 'REOPEN LAWYER30' in the session.
update public.verified_library_trial_campaign
   set is_active = false, starts_at = '2026-11-01 00:00:00+03', ends_at = '2026-11-20 23:59:59+03'
 where slug = 'library_30d_launch_v3';
