-- lawyer_verified_at_sync.fixture.sql — rows that exist BEFORE 20270102_20
-- runs (lawyer_verified_at_sync.test.sql). Synthetic users only.
--   ee001 verified lawyer, verified_at empty      (the production gap)
--   ee002 verified lawyer, verified_at set earlier
--   ee003 pending lawyer, verified_at empty
--   ee004 rejected lawyer row, verified_at set     (the reverse case)
--   ee005 an individual with no lawyer row
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000ee001'), ('00000000-0000-0000-0000-0000000ee002'),
  ('00000000-0000-0000-0000-0000000ee003'), ('00000000-0000-0000-0000-0000000ee004'),
  ('00000000-0000-0000-0000-0000000ee005')
on conflict do nothing;
insert into public.profiles (id, user_type, display_name, verified_at) values
  ('00000000-0000-0000-0000-0000000ee001', 'lawyer', 'L1', null),
  ('00000000-0000-0000-0000-0000000ee002', 'lawyer', 'L2', '2026-01-01 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000ee003', 'lawyer', 'L3', null),
  ('00000000-0000-0000-0000-0000000ee004', 'lawyer', 'L4', '2026-01-01 00:00:00+00'),
  ('00000000-0000-0000-0000-0000000ee005', 'individual', 'I5', null)
on conflict do nothing;
insert into public.lawyer_profiles (user_id, verification_status) values
  ('00000000-0000-0000-0000-0000000ee001', 'verified'),
  ('00000000-0000-0000-0000-0000000ee002', 'verified'),
  ('00000000-0000-0000-0000-0000000ee003', 'pending'),
  ('00000000-0000-0000-0000-0000000ee004', 'rejected')
on conflict do nothing;
