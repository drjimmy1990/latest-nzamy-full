-- prelude_l21_lawyer30_opened_by_hand.sql — a variant of l21_lawyer30_open.test.sql's
-- chain: the operator already opened LAWYER30 with the l20 run sheet's
-- statement (starts_at = now(), some other end). 20261220_11 must move it to
-- the owner's window (1 row).
update public.verified_library_trial_campaign
   set is_active = true, starts_at = now() - interval '2 hours', ends_at = '2026-12-15 23:59:59+03'
 where slug = 'library_30d_launch_v3';
