-- staff_permissions.test.sql — proves 20270118_10 (v9 OWN16-02): the super admin
-- switches one staff member's permissions; nobody else can, on nobody else's
-- behalf, and nothing outside the closed list can be stored.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself), from the
-- worktree root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   bash $R/run.sh $R/prelude_l15_phone_otp.sql $R/prelude_team_controls.sql \
--     $M/20270118_10_staff_permissions.sql $M/20270118_10_staff_permissions.sql \
--     $R/staff_permissions.test.sql
--   (then the verify:staff_permissions block of $M/_verify.sql, expected t)
-- NEGATIVE CONTROL (must FAIL at S9): the same chain after deleting the trigger's
-- CREATE TRIGGER statement from a copy of the migration.
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: got %, want %', label, got, want; end if;
  raise notice '% PASS: %', label, got;
end $$;

insert into auth.users (id, created_at) select ('00000000-0000-0000-0000-0000000eb00' || n)::uuid, now() from generate_series(1, 6) n;
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000eb001', 'admin', 'owner'),
  ('00000000-0000-0000-0000-0000000eb002', 'admin', 'operations'),
  ('00000000-0000-0000-0000-0000000eb003', 'admin', 'marketing'),
  ('00000000-0000-0000-0000-0000000eb004', 'lawyer', 'leftover row'),
  ('00000000-0000-0000-0000-0000000eb005', 'admin', 'second super admin, no app'),
  ('00000000-0000-0000-0000-0000000eb006', 'admin', 'no row');
insert into public.platform_staff (user_id, staff_role) values
  ('00000000-0000-0000-0000-0000000eb001', 'super_admin'),
  ('00000000-0000-0000-0000-0000000eb002', 'operations'),
  ('00000000-0000-0000-0000-0000000eb003', 'marketing'),
  ('00000000-0000-0000-0000-0000000eb004', 'operations'),
  ('00000000-0000-0000-0000-0000000eb005', 'super_admin');
insert into auth.mfa_factors (user_id, factor_type, status) values
  ('00000000-0000-0000-0000-0000000eb001', 'totp', 'verified'),
  ('00000000-0000-0000-0000-0000000eb002', 'totp', 'verified'),
  ('00000000-0000-0000-0000-0000000eb005', 'totp', 'unverified');

create or replace function pg_temp.go(actor int, target int, extra text[], revoked text[], reason text default 'سبب واضح للتغيير', version timestamptz default null) returns text language sql as $$
  select public.staff_permissions_change(('00000000-0000-0000-0000-0000000eb00' || actor)::uuid,
    ('00000000-0000-0000-0000-0000000eb00' || target)::uuid, reason, extra, revoked, version);
$$;
create or replace function pg_temp.row2() returns text language sql as $$
  select array_to_string(extra_actions, ',') || '|' || array_to_string(revoked_actions, ',') from public.platform_staff where user_id = '00000000-0000-0000-0000-0000000eb002';
$$;

select pg_temp.expect('S1 nothing is switched after the migration', pg_temp.row2(), '|');
select pg_temp.expect('S2 operations cannot switch anyone', pg_temp.go(2, 3, '{}', '{}'), 'not_authorized');
select pg_temp.expect('S2 a super admin without a verified app cannot', pg_temp.go(5, 2, '{settings.write}', '{}'), 'not_authorized');
select pg_temp.expect('S2 nobody switches themselves', pg_temp.go(1, 1, '{}', '{}'), 'self');
select pg_temp.expect('S3 a short reason', pg_temp.go(1, 2, '{settings.write}', '{}', 'قصير'), 'invalid');
select pg_temp.expect('S4 a refund cannot be given', pg_temp.go(1, 2, '{payments.refund}', '{}'), 'invalid');
select pg_temp.expect('S4 the team cannot be given', pg_temp.go(1, 2, '{staff.manage}', '{}'), 'invalid');
select pg_temp.expect('S4 an action cannot be in both lists', pg_temp.go(1, 2, '{settings.write}', '{settings.write}'), 'invalid');
select pg_temp.expect('S4 a null action', pg_temp.go(1, 2, array[null]::text[], '{}'), 'invalid');
select pg_temp.expect('S4 and none of that was stored', pg_temp.row2(), '|');
select pg_temp.expect('S5 marketing is fixed', pg_temp.go(1, 3, '{settings.write}', '{}'), 'fixed_role');
select pg_temp.expect('S5 another super admin is fixed', pg_temp.go(1, 5, '{}', '{orders.manage}'), 'fixed_role');
select pg_temp.expect('S5 a leftover row of a non-admin', pg_temp.go(1, 4, '{settings.write}', '{}'), 'not_staff');
select pg_temp.expect('S5 an admin with no row', pg_temp.go(1, 6, '{settings.write}', '{}'), 'not_staff');
select pg_temp.expect('S6 the super admin switches a member', pg_temp.go(1, 2, '{settings.write,broadcasts.send,settings.write}', '{tickets.manage}'), 'ok');
select pg_temp.expect('S6 stored once each', pg_temp.row2(), 'broadcasts.send,settings.write|tickets.manage');
select pg_temp.expect('S6 one audit row with the reason, before and after',
  (select count(*) || '/' || max(metadata ->> 'reason') || '/' || max(before_state ->> 'extra') || '/' || max(after_state ->> 'revoked')
     from public.admin_audit_events where action = 'staff_permissions_changed'), '1/سبب واضح للتغيير/[]/["tickets.manage"]');
select pg_temp.expect('S7 a save against an old version is refused', pg_temp.go(1, 2, '{}', '{}'), 'stale');
select pg_temp.expect('S7 the version read now is accepted; the same lists change nothing',
  (select pg_temp.go(1, 2, '{settings.write,broadcasts.send}', '{tickets.manage}', 'سبب واضح للتغيير', permissions_updated_at)
     from public.platform_staff where user_id = '00000000-0000-0000-0000-0000000eb002'), 'unchanged');
select pg_temp.expect('S7 and wrote no second audit row',
  (select count(*)::text from public.admin_audit_events where action = 'staff_permissions_changed'), '1');
do $$ begin
  update public.platform_staff set extra_actions = '{payments.refund}' where user_id = '00000000-0000-0000-0000-0000000eb002';
  raise exception 'S8 FAIL: a direct write stored a refund';
exception when check_violation then raise notice 'S8 PASS: the table itself refuses a refund';
end $$;
update public.platform_staff set staff_role = 'auditor' where user_id = '00000000-0000-0000-0000-0000000eb002';
select pg_temp.expect('S9 a role change empties the switches', pg_temp.row2(), '|');
select pg_temp.expect('S9 an upsert of the same role too',
  (select pg_temp.go(1, 2, '{settings.write}', '{}', 'سبب واضح للتغيير', permissions_updated_at)
     from public.platform_staff where user_id = '00000000-0000-0000-0000-0000000eb002'), 'ok');
insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-0000-0000-0000000eb002', 'auditor')
  on conflict (user_id) do update set staff_role = excluded.staff_role;
select pg_temp.expect('S9 …the row is the role alone again', pg_temp.row2(), '|');
select pg_temp.expect('S10 anon and authenticated can neither call it nor write the table',
  (has_function_privilege('anon', 'public.staff_permissions_change(uuid,uuid,text,text[],text[],timestamptz)', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.staff_permissions_change(uuid,uuid,text,text[],text[],timestamptz)', 'EXECUTE')
   or has_table_privilege('authenticated', 'public.platform_staff', 'UPDATE'))::text, 'false');
