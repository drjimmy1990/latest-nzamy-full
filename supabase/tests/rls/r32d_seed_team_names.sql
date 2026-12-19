-- r32d_seed_team_names.sql — the state 20270121_40 and 20270121_41 meet, on top of
-- seed_team_two_step.sql. Synthetic users only.
update public.profiles set display_name = 'مستخدم جديد' where id in
  ('00000000-0000-0000-0000-0000000ec002','00000000-0000-0000-0000-0000000ec003','00000000-0000-0000-0000-0000000ec004');
update public.profiles set display_name = 'رامي بن سعد' where id = '00000000-0000-0000-0000-0000000ec006';
insert into public.team_controls (user_id, member, address, enabled) values
  ('00000000-0000-0000-0000-0000000ec003', 'bassam', 'bassam@nezamy.sa', false),
  ('00000000-0000-0000-0000-0000000ec006', 'rami', 'rami@nezamy.sa', true);
-- ec004: suspended, and under an open permanent ban
update public.profiles set phone = '+966500000004' where id = '00000000-0000-0000-0000-0000000ec004';
update auth.users set banned_until = now() + interval '30 days' where id = '00000000-0000-0000-0000-0000000ec004';
insert into public.account_bans (account_id, phone_key, reason, banned_by) values
  ('00000000-0000-0000-0000-0000000ec004', '966500000004', 'انتحال صفة محام', '00000000-0000-0000-0000-0000000ec001');
