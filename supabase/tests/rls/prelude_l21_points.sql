-- prelude_l21_points.sql — runs once before the first 20261220_10 in
-- l21_points.test.sql's chain (batch l21 «points»):
--   * actors: P1 …c001 lawyer with 130 points, P0 …c002 individual with 0,
--     PA …c003 admin with 0;
--   * points_enforcement as on production today: false (seeded by 20261022_20);
--   * ai_tools as an admin left it: quick-answer for staff with a daily limit of
--     12, the assistant live — 20261220_12 must keep both and change only the
--     mode. The variant chain (prelude_l21_points_no_ai_tools.sql after this
--     one) deletes the row, so 20261220_12 must insert it.
insert into auth.users values
  ('00000000-0000-0000-0000-00000000c001'),
  ('00000000-0000-0000-0000-00000000c002'),
  ('00000000-0000-0000-0000-00000000c003');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-00000000c001', 'lawyer', 'P1'),
  ('00000000-0000-0000-0000-00000000c002', 'individual', 'P0'),
  ('00000000-0000-0000-0000-00000000c003', 'admin', 'PA');
insert into public.points_lots (id, user_id, source, points_total, points_left, expires_at) values
  ('00000000-0000-0000-0000-0000000c0b01', '00000000-0000-0000-0000-00000000c001', 'grant', 130, 130, now() + interval '1 year');
update public.platform_settings set value = 'false'::jsonb where key = 'points_enforcement';
insert into public.platform_settings (key, value, description) values
  ('ai_tools', '{"quick-answer": {"mode": "staff", "daily_limit": 12}, "assistant": {"mode": "live"}}'::jsonb, 'fixture')
on conflict (key) do update set value = excluded.value;
