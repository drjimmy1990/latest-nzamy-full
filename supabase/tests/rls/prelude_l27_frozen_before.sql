-- prelude_l27_frozen_before.sql — chain step (NOT a migration) for
-- l27_frozen_identity_release.test.sql: the live state BEFORE 20270105_10.
-- An account the admin froze earlier (account E) still holds its confirmed
-- mobile and its licence number; a self freeze (account F) too. The migration's
-- backfill must release E and leave F alone. Synthetic fixtures only.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000027e1'), ('00000000-0000-0000-0000-0000000027f1');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000027e1', 'lawyer', 'هـ مجمّد قديم', '+966500027501'),
  ('00000000-0000-0000-0000-0000000027f1', 'lawyer', 'و تجميد ذاتي', '+966500027601');
update public.profiles set phone_verified_at = now()
 where id in ('00000000-0000-0000-0000-0000000027e1', '00000000-0000-0000-0000-0000000027f1');
insert into public.lawyer_profiles (user_id, license_number, verification_status) values
  ('00000000-0000-0000-0000-0000000027e1', '275010', 'verified'),
  ('00000000-0000-0000-0000-0000000027f1', '276010', 'verified');
insert into public.account_deletion_requests (user_id, status, requested_by, reason) values
  ('00000000-0000-0000-0000-0000000027e1', 'requested', 'admin', 'تجميد قديم'),
  ('00000000-0000-0000-0000-0000000027f1', 'requested', 'self',  'تجميد ذاتي قديم');
