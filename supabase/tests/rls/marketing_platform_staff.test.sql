-- marketing_platform_staff.test.sql — proves 20261231_10 (marketing role
-- unlock, 2026-12-07): a `marketing` admin — an admin by profiles.user_type
-- that holds only outreach.manage — is not platform staff in the eight
-- database functions that read user_type = 'admin' as "full staff", while
-- super_admin, operations, auditor (and an admin with no platform_staff row)
-- and partner_ops keep exactly what they had.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). From
-- the worktree root, in Git Bash: bash /d/nzwt/reports/mktrole-docker/run.sh
--   platform_staff + the marketing role: the outreach chain (20261016_09,
--   20261019_30, 20261220_30, 20261127_50, 20261230_10 and their preludes),
--   then prelude_marketing_platform_staff_before.sql (the eight functions as
--   on production, owned by a NON-superuser like production's postgres), then
--   prelude_prod_search_path.sql, then 20261231_10 TWICE, the _verify block,
--   and this file.
-- NEGATIVE CONTROL: the same chain without 20261231_10 must FAIL at T1 (a
-- marketing admin gets the admins' notice) — behaviour, not a missing name.
-- Every assertion RAISES on failure. Synthetic users only.
--
--   bb001 super_admin   bb002 operations   bb003 auditor   bb004 admin, no row
--   bb005 partner_ops   bb006 MARKETING    bb007 lawyer with a leftover
--   super_admin row     bb008 client

-- ── fixtures (superuser, no session id) ─────────────────────────────────────
select set_config('test.uid', '', false);
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000bb001'), ('00000000-0000-0000-0000-0000000bb002'),
  ('00000000-0000-0000-0000-0000000bb003'), ('00000000-0000-0000-0000-0000000bb004'),
  ('00000000-0000-0000-0000-0000000bb005'), ('00000000-0000-0000-0000-0000000bb006'),
  ('00000000-0000-0000-0000-0000000bb007'), ('00000000-0000-0000-0000-0000000bb008')
on conflict do nothing;
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000bb001', 'admin', 'مدير عام'),
  ('00000000-0000-0000-0000-0000000bb002', 'admin', 'تشغيل'),
  ('00000000-0000-0000-0000-0000000bb003', 'admin', 'مراجع'),
  ('00000000-0000-0000-0000-0000000bb004', 'admin', 'بلا دور'),
  ('00000000-0000-0000-0000-0000000bb005', 'admin', 'شريك'),
  ('00000000-0000-0000-0000-0000000bb006', 'admin', 'تسويق'),
  ('00000000-0000-0000-0000-0000000bb007', 'lawyer', 'محامٍ'),
  ('00000000-0000-0000-0000-0000000bb008', 'client', 'عميل');
delete from public.platform_staff where user_id in (
  '00000000-0000-0000-0000-0000000bb001', '00000000-0000-0000-0000-0000000bb002', '00000000-0000-0000-0000-0000000bb003',
  '00000000-0000-0000-0000-0000000bb004', '00000000-0000-0000-0000-0000000bb005', '00000000-0000-0000-0000-0000000bb006',
  '00000000-0000-0000-0000-0000000bb007');
insert into public.platform_staff (user_id, staff_role) values
  ('00000000-0000-0000-0000-0000000bb001', 'super_admin'),
  ('00000000-0000-0000-0000-0000000bb002', 'operations'),
  ('00000000-0000-0000-0000-0000000bb003', 'auditor'),
  ('00000000-0000-0000-0000-0000000bb005', 'partner_ops'),
  ('00000000-0000-0000-0000-0000000bb006', 'marketing'),
  ('00000000-0000-0000-0000-0000000bb007', 'super_admin');

create temp table staff_ids (id uuid primary key, label text, is_staff boolean) on commit preserve rows;
insert into staff_ids values
  ('00000000-0000-0000-0000-0000000bb001', 'super_admin', true),
  ('00000000-0000-0000-0000-0000000bb002', 'operations', true),
  ('00000000-0000-0000-0000-0000000bb003', 'auditor', true),
  ('00000000-0000-0000-0000-0000000bb004', 'admin with no row', true),
  ('00000000-0000-0000-0000-0000000bb005', 'partner_ops', true),
  ('00000000-0000-0000-0000-0000000bb006', 'marketing', false),
  ('00000000-0000-0000-0000-0000000bb007', 'lawyer with a super_admin row', false),
  ('00000000-0000-0000-0000-0000000bb008', 'client', false);
grant select on staff_ids to service_role, authenticated;

-- ── T1: the admins' notice (library_monitor_notify_admins), as the service role
set role service_role;
select public.library_monitor_notify_admins('T1 notice', 'body', '/dashboard/admin/security');
reset role;
do $$
declare r record; n int;
begin
  for r in select * from staff_ids loop
    select count(*) into n from public.notifications where user_id = r.id and title = 'T1 notice';
    if n <> (case when r.is_staff then 1 else 0 end) then
      raise exception 'T1 FAIL: % got % copies of the admins'' notice (want %)', r.label, n, case when r.is_staff then 1 else 0 end;
    end if;
  end loop;
  if not exists (select 1 from public.notifications where title = 'T1 notice' and href = '/dashboard/admin/security') then
    raise exception 'T1 FAIL: the href branch did not write the link';
  end if;
end $$;
select 'T1 PASS: the admins'' notice reaches every staff role, never marketing' as result;

-- ── T2: a hold-lift request's notice to the admins (request_attachment_hold_lift)
insert into public.service_requests (id, requester_user_id, title, assigned_to)
  values ('MKT-T2', '00000000-0000-0000-0000-0000000bb008', 'طلب', '00000000-0000-0000-0000-0000000bb007');
insert into public.attachments (request_id, owner_user_id, file_name, storage_path, legal_hold)
  values ('MKT-T2', '00000000-0000-0000-0000-0000000bb007', 'مذكرة.pdf', 'x/y.pdf', true);
select set_config('test.uid', '00000000-0000-0000-0000-0000000bb008', false);
set role authenticated;
select public.request_attachment_hold_lift((select id from public.attachments where request_id = 'MKT-T2'), 'نحتاجه');
reset role;
select set_config('test.uid', '', false);
do $$
declare r record; n int;
begin
  for r in select * from staff_ids where label <> 'lawyer with a super_admin row' loop
    select count(*) into n from public.notifications where user_id = r.id and title = 'طلب رفع الحجز عن ملف';
    if n <> (case when r.is_staff then 1 else 0 end) then
      raise exception 'T2 FAIL: % got % hold-lift notices (want %)', r.label, n, case when r.is_staff then 1 else 0 end;
    end if;
  end loop;
  -- the file's owner (the lawyer) is told as before
  if (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-0000000bb007' and title = 'طلب رفع الحجز عن ملف') <> 1 then
    raise exception 'T2 FAIL: the file owner was not told';
  end if;
end $$;
select 'T2 PASS: the hold-lift notice reaches the staff and the owner, never marketing' as result;

-- ── T3: the library (library_access_for), as the service role ───────────────
set role service_role;
do $$
declare r record; a record;
begin
  for r in select * from staff_ids where label not in ('lawyer with a super_admin row', 'client') loop
    select * into a from public.library_access_for(r.id);
    if r.is_staff and not (a.allowed and a.account_key = 'admin' and a.via = 'admin') then
      raise exception 'T3 FAIL: % lost the admin opening: %', r.label, row_to_json(a);
    end if;
    if not r.is_staff and (a.allowed or a.account_key is not null or a.via <> 'type') then
      raise exception 'T3 FAIL: % should be closed by type with no key: %', r.label, row_to_json(a);
    end if;
  end loop;
end $$;
reset role;
-- an exception still opens it, as for any account
insert into public.library_access_user_overrides (user_id, allowed) values ('00000000-0000-0000-0000-0000000bb006', true);
set role service_role;
do $$
declare a record;
begin
  select * into a from public.library_access_for('00000000-0000-0000-0000-0000000bb006');
  if not (a.allowed and a.account_key is null and a.via = 'override') then
    raise exception 'T3 FAIL: marketing with an exception: %', row_to_json(a);
  end if;
end $$;
reset role;
select 'T3 PASS: the library opens to staff as admin; marketing only by an exception' as result;

-- ── T4: the device limit (library_device_check) ─────────────────────────────
insert into public.library_monitor_settings (id, device_limit_enabled, device_limit) values (true, true, 2)
  on conflict (id) do update set device_limit_enabled = true, device_limit = 2;
set role service_role;
do $$
declare st text;
begin
  select status into st from public.library_device_check('00000000-0000-0000-0000-0000000bb001', repeat('a', 64), 'جهاز');
  if st <> 'exempt' then raise exception 'T4 FAIL: super_admin answered % (want exempt)', st; end if;
  select status into st from public.library_device_check('00000000-0000-0000-0000-0000000bb004', repeat('a', 64), 'جهاز');
  if st <> 'exempt' then raise exception 'T4 FAIL: an admin with no row answered % (want exempt)', st; end if;
  select status into st from public.library_device_check('00000000-0000-0000-0000-0000000bb006', repeat('a', 64), 'جهاز');
  if st <> 'registered' then raise exception 'T4 FAIL: marketing answered % (want registered — counted like anyone)', st; end if;
end $$;
reset role;
select 'T4 PASS: staff is exempt from the device limit; marketing is counted' as result;

-- ── T5: the library lock (library_security_lock_create) ─────────────────────
set role service_role;
do $$
declare r record; refused boolean; lock record;
begin
  for r in select * from staff_ids where is_staff loop
    refused := false;
    begin
      perform public.library_security_lock_create(r.id, '00000000-0000-0000-0000-0000000bb001', 'اختبار');
    exception when others then
      refused := sqlerrm = 'admin_target';
    end;
    if not refused then raise exception 'T5 FAIL: % could be locked (want admin_target)', r.label; end if;
  end loop;
  begin
    select * into lock from public.library_security_lock_create('00000000-0000-0000-0000-0000000bb006', '00000000-0000-0000-0000-0000000bb001', 'اختبار');
  exception when others then
    raise exception 'T5 FAIL: marketing could not be locked (%)', sqlerrm;
  end;
  if lock.id is null or lock.reason <> 'admin' then
    raise exception 'T5 FAIL: marketing could not be locked: %', row_to_json(lock);
  end if;
end $$;
reset role;
select 'T5 PASS: staff cannot be locked; a marketing account can' as result;

-- ── T6: community pre-publication review (community_review_on_write) ────────
select set_config('test.uid', '00000000-0000-0000-0000-0000000bb001', false);
set role authenticated;
insert into public.mkt_community_probe (author, body) values (auth.uid(), 'super_admin');
reset role;
select set_config('test.uid', '00000000-0000-0000-0000-0000000bb003', false);
set role authenticated;
insert into public.mkt_community_probe (author, body) values (auth.uid(), 'auditor');
reset role;
select set_config('test.uid', '00000000-0000-0000-0000-0000000bb006', false);
set role authenticated;
insert into public.mkt_community_probe (author, body) values (auth.uid(), 'marketing');
reset role;
select set_config('test.uid', '', false);
do $$
begin
  if (select status from public.mkt_community_probe where body = 'super_admin') <> 'active'
     or (select status from public.mkt_community_probe where body = 'auditor') <> 'active' then
    raise exception 'T6 FAIL: staff no longer publishes at once';
  end if;
  if (select status from public.mkt_community_probe where body = 'marketing') <> 'pending_review' then
    raise exception 'T6 FAIL: a marketing text skipped the review: %', (select status from public.mkt_community_probe where body = 'marketing');
  end if;
end $$;
select 'T6 PASS: staff publishes at once; a marketing text waits for review' as result;

-- ── T7: the request limit (service_requests_request_limit) — 3 per 15 minutes
select set_config('test.uid', '00000000-0000-0000-0000-0000000bb002', false);
set role authenticated;
do $$
declare i int;
begin
  for i in 1..4 loop
    insert into public.service_requests (id, requester_user_id, title) values ('MKT-T7-op-' || i, auth.uid(), 'طلب');
  end loop;
exception when others then
  raise exception 'T7 FAIL: operations was refused (staff is exempt): %', sqlerrm;
end $$;
reset role;
select set_config('test.uid', '00000000-0000-0000-0000-0000000bb006', false);
set role authenticated;
do $$
declare i int; refused boolean := false;
begin
  begin
    for i in 1..4 loop
      insert into public.service_requests (id, requester_user_id, title) values ('MKT-T7-mk-' || i, auth.uid(), 'طلب');
    end loop;
  exception when others then
    if sqlerrm <> 'service_request_rate_limited' then raise; end if;
    refused := true;
  end;
  if not refused then
    raise exception 'T7 FAIL: a marketing account sent 4 requests in 15 minutes';
  end if;
end $$;
reset role;
select set_config('test.uid', '', false);
select 'T7 PASS: staff is not rate-limited; a marketing account is' as result;

-- ── T8: the library grant top-up (library_grant_points_topup) ───────────────
insert into public.platform_settings (key, value) values ('library_min_points_to_browse', '{"points": 50}')
  on conflict (key) do update set value = excluded.value;
insert into public.library_access_grants (id, user_id, source, ends_at) values
  ('00000000-0000-0000-0000-0000000bb801', '00000000-0000-0000-0000-0000000bb001', 'admin', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000bb802', '00000000-0000-0000-0000-0000000bb005', 'admin', now() + interval '30 days'),
  ('00000000-0000-0000-0000-0000000bb806', '00000000-0000-0000-0000-0000000bb006', 'admin', now() + interval '30 days');
set role service_role;
do $$
declare j jsonb;
begin
  j := public.library_grant_points_topup('00000000-0000-0000-0000-0000000bb801');
  if j ->> 'status' <> 'not_gated' then raise exception 'T8 FAIL: super_admin: % (want not_gated)', j; end if;
  j := public.library_grant_points_topup('00000000-0000-0000-0000-0000000bb802');
  if j ->> 'status' <> 'not_gated' then raise exception 'T8 FAIL: partner_ops: % (want not_gated)', j; end if;
  j := public.library_grant_points_topup('00000000-0000-0000-0000-0000000bb806');
  if j ->> 'status' <> 'credited' or (j ->> 'points')::int <> 50 then
    raise exception 'T8 FAIL: marketing: % (want credited 50 — the app gates it)', j;
  end if;
end $$;
reset role;
select 'T8 PASS: a staff grant needs no top-up; a marketing grant is topped up to the gate' as result;

-- ── T9: the helper itself ───────────────────────────────────────────────────
do $$
declare r record;
begin
  for r in select * from staff_ids loop
    if public.acts_as_platform_staff(r.id) is distinct from r.is_staff then
      raise exception 'T9 FAIL: acts_as_platform_staff(%) = % (want %)', r.label, public.acts_as_platform_staff(r.id), r.is_staff;
    end if;
  end loop;
  if public.acts_as_platform_staff(null) is distinct from false then raise exception 'T9 FAIL: null'; end if;
  if public.acts_as_platform_staff('00000000-0000-0000-0000-0000000bb999') is distinct from false then raise exception 'T9 FAIL: no profile'; end if;
  if has_function_privilege('anon', 'public.acts_as_platform_staff(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.acts_as_platform_staff(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.acts_as_platform_staff(uuid)', 'EXECUTE')
     or not has_function_privilege('nz_fn_owner', 'public.acts_as_platform_staff(uuid)', 'EXECUTE') then
    raise exception 'T9 FAIL: EXECUTE is not service_role + the owners only';
  end if;
  -- the owner and the grants of the eight are kept by CREATE OR REPLACE
  if exists (select 1 from pg_proc p where p.oid in (
               'public.library_access_for(uuid)'::regprocedure, 'public.library_monitor_notify_admins(text,text,text)'::regprocedure,
               'public.request_attachment_hold_lift(bigint,text)'::regprocedure, 'public.library_device_check(uuid,text,text)'::regprocedure,
               'public.library_security_lock_create(uuid,uuid,text,timestamptz)'::regprocedure, 'public.community_review_on_write()'::regprocedure,
               'public.service_requests_request_limit()'::regprocedure, 'public.library_grant_points_topup(uuid)'::regprocedure)
              and pg_get_userbyid(p.proowner) <> 'nz_fn_owner') then
    raise exception 'T9 FAIL: an owner changed';
  end if;
  if not has_function_privilege('service_role', 'public.library_access_for(uuid)', 'EXECUTE') then
    raise exception 'T9 FAIL: a caller grant was lost';
  end if;
end $$;
select 'T9 PASS: the helper answers per role; EXECUTE is service_role + the owners; owners and grants kept' as result;

select 'marketing_platform_staff: ALL PASS' as result;
