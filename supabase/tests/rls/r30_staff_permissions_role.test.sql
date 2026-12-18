-- r30_staff_permissions_role.test.sql — proves 20270119_54 (release 30, L3): the
-- switches computed for one role are not stored on a member who holds another.
-- Run on a database that carries the migration chain up to 20270119_54.
-- NEGATIVE CONTROL (must FAIL): the same without 20270119_54 (no such function).
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000ec00' || n)::uuid, 'ec' || n || '@r30.test' from generate_series(1, 2) n;
insert into public.profiles (id, user_type) select ('00000000-0000-0000-0000-0000000ec00' || n)::uuid, 'admin' from generate_series(1, 2) n
  on conflict (id) do update set user_type = 'admin';
insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-0000-0000-0000000ec001', 'super_admin'), ('00000000-0000-0000-0000-0000000ec002', 'auditor')
  on conflict (user_id) do update set staff_role = excluded.staff_role;
insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
  values (gen_random_uuid(), '00000000-0000-0000-0000-0000000ec001', 'totp', 'verified', now(), now());
do $$
declare
  a constant uuid := '00000000-0000-0000-0000-0000000ec001'; m constant uuid := '00000000-0000-0000-0000-0000000ec002';
  r text;
begin
  r := public.staff_permissions_change(a, m, 'سبب واضح للتغيير', array['settings.write'], '{}'::text[], null, 'operations');
  if r <> 'stale' or (select extra_actions from public.platform_staff where user_id = m) <> '{}' then
    raise exception 'L3 FAIL: lists computed for operations were answered % on an auditor', r; end if;
  r := public.staff_permissions_change(a, m, 'سبب واضح للتغيير', array['settings.write'], '{}'::text[], null, 'auditor');
  if r <> 'ok' or (select extra_actions from public.platform_staff where user_id = m) <> array['settings.write'] then
    raise exception 'L3 FAIL: the right role answered %', r; end if;
  if public.staff_permissions_change(a, m, 'سبب واضح للتغيير', '{}'::text[], '{}'::text[], null, 'auditor') <> 'stale' then
    raise exception 'L3 FAIL: an old version was accepted'; end if;
  if public.staff_permissions_change(m, a, 'سبب واضح للتغيير', '{}'::text[], '{}'::text[], null, 'super_admin') <> 'not_authorized' then
    raise exception 'L3 FAIL: the first form''s own checks are gone'; end if;
  raise notice 'ALL PASS r30 staff permissions role';
end $$;
