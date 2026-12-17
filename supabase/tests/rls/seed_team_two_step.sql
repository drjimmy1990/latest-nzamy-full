-- seed_team_two_step.sql — the accounts team_two_step.test.sql needs BEFORE
-- 20270118_20 runs: one member already linked (ec002). Synthetic users only.
alter table auth.users add column if not exists raw_app_meta_data jsonb;
insert into auth.users (id, created_at, email, email_confirmed_at, raw_app_meta_data)
  select ('00000000-0000-0000-0000-0000000ec00' || n)::uuid, now(), a, now(), '{"provider":"email"}'::jsonb
    from unnest(array['owner@example.test','fawzan@nezamy.sa','bassam@nezamy.sa','lawyer@example.test','operations@example.test','rami@nezamy.sa']) with ordinality x(a, n);
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000ec001', 'admin', 'owner'),
  ('00000000-0000-0000-0000-0000000ec002', 'lawyer', 'linked before'),
  ('00000000-0000-0000-0000-0000000ec003', 'lawyer', 'linked by the test'),
  ('00000000-0000-0000-0000-0000000ec004', 'lawyer', 'ordinary lawyer'),
  ('00000000-0000-0000-0000-0000000ec005', 'admin', 'operations'),
  ('00000000-0000-0000-0000-0000000ec006', 'admin', 'rami');
insert into public.platform_staff (user_id, staff_role) values
  ('00000000-0000-0000-0000-0000000ec001', 'super_admin'),
  ('00000000-0000-0000-0000-0000000ec005', 'operations'),
  ('00000000-0000-0000-0000-0000000ec006', 'operations');
insert into auth.mfa_factors (user_id, factor_type, status) values
  ('00000000-0000-0000-0000-0000000ec001', 'totp', 'verified'),
  ('00000000-0000-0000-0000-0000000ec005', 'totp', 'verified'),
  ('00000000-0000-0000-0000-0000000ec006', 'totp', 'verified');
insert into public.team_controls (user_id, member, address, enabled) values
  ('00000000-0000-0000-0000-0000000ec002', 'fawzan', 'fawzan@nezamy.sa', true);
