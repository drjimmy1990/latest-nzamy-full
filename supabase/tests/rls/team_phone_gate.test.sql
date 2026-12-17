-- team_phone_gate.test.sql — proves 20270117_20 (v9 OWN16-02): a linked and
-- ENABLED team member is not held by phone_otp_gate; a disabled one, an
-- unlinked lawyer and a marketing admin are held exactly as before; nothing
-- marks the member's mobile as confirmed.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself), from the
-- worktree root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   bash $R/run.sh $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_team_controls.sql $M/20270115_40_manual_phone_verification.sql \
--     $M/20270116_10_team_controls.sql \
--     $M/20270117_20_team_phone_gate.sql $M/20270117_20_team_phone_gate.sql \
--     $R/team_phone_gate.test.sql
--   (then the verify:team_phone_gate block of $M/_verify.sql, expected t)
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270117_20 lines.
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.phone(p_user uuid) returns text language sql as $$
  select (public.phone_otp_gate(p_user) ->> 'gated') || '/' || (public.phone_otp_gate(p_user) ->> 'reason');
$$;

update public.platform_settings set value = '{"enabled": true}'::jsonb where key = 'signup_phone_otp';

insert into auth.users (id, created_at) values
  ('00000000-0000-0000-0000-0000000ea001', now() + interval '1 minute'),
  ('00000000-0000-0000-0000-0000000ea002', now() + interval '1 minute'),
  ('00000000-0000-0000-0000-0000000ea003', now() + interval '1 minute'),
  ('00000000-0000-0000-0000-0000000ea004', now() + interval '1 minute');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000ea001', 'lawyer', 'team enabled', null),
  ('00000000-0000-0000-0000-0000000ea002', 'lawyer', 'team disabled', null),
  ('00000000-0000-0000-0000-0000000ea003', 'lawyer', 'ordinary lawyer', null),
  ('00000000-0000-0000-0000-0000000ea004', 'admin', 'marketing', null);
insert into public.team_controls (user_id, member, address, enabled) values
  ('00000000-0000-0000-0000-0000000ea001', 'fawzan', 'fawzan@nezamy.sa', true),
  ('00000000-0000-0000-0000-0000000ea002', 'bassam', 'bassam@nezamy.sa', false);
insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-0000-0000-0000000ea004', 'marketing');

select pg_temp.expect('T1 an enabled team member with no mobile is not held',
  pg_temp.phone('00000000-0000-0000-0000-0000000ea001'), 'false/team');
select pg_temp.expect('T2 a disabled team member is held like anyone',
  pg_temp.phone('00000000-0000-0000-0000-0000000ea002'), 'true/unverified');
select pg_temp.expect('T3 an unlinked lawyer is held like before',
  pg_temp.phone('00000000-0000-0000-0000-0000000ea003'), 'true/unverified');
select pg_temp.expect('T4 a marketing admin is still held',
  pg_temp.phone('00000000-0000-0000-0000-0000000ea004'), 'true/marketing');
select pg_temp.expect('T5 the exemption does not mark the mobile confirmed',
  (select (phone_verified_at is null)::text from public.profiles where id = '00000000-0000-0000-0000-0000000ea001'), 'true');
update public.team_controls set enabled = false where user_id = '00000000-0000-0000-0000-0000000ea001';
select pg_temp.expect('T6 switching the member off ends the exemption at once',
  pg_temp.phone('00000000-0000-0000-0000-0000000ea001'), 'true/unverified');
select pg_temp.expect('T7 anon and authenticated cannot call the gate',
  (has_function_privilege('anon', 'public.phone_otp_gate(uuid)', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.phone_otp_gate(uuid)', 'EXECUTE'))::text, 'false');
