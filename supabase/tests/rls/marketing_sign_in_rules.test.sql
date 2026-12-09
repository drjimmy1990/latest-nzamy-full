-- marketing_sign_in_rules.test.sql — proves 20270102_10 (owner reply of 8 Dec
-- 2026, Section 1 decision 4): a «تسويق» (marketing) admin is held by
-- phone_otp_gate until its mobile is confirmed, and account_device_gate limits
-- it whatever the public switch says and never exempts it — while every other
-- account (super_admin, an ordinary admin, a lawyer, a lawyer with a leftover
-- marketing row) gets exactly the answer it had before.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). The
-- phone chain first (its platform_settings carries the description column
-- 20261205_10 writes), then the l20 device chain, production's search_path,
-- 20270102_10 TWICE, the _verify block, and this file. From the worktree root,
-- in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   sed -n '/^-- >>> verify:marketing_sign_in_rules/,/^-- <<< verify:marketing_sign_in_rules/p' $M/_verify.sql | tr -d '\r' > /tmp/v_msr.sql
--   bash $R/run.sh \
--     $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_auth_sessions_live.sql $R/prelude_community_live_schema.sql \
--     $M/20261016_06_community_access_and_counters.sql \
--     $M/20261030_80_library_read_quota.sql $M/20261031_10_library_activity_monitor.sql \
--     $M/20261103_10_library_auto_lock_hours.sql \
--     $M/20261108_20_library_device_limit.sql \
--     $R/prelude_platform_settings_min.sql $R/prelude_l7_community.sql \
--     $M/20261127_60_community_review_devices_freeze.sql \
--     $M/20261128_30_library_public_guard.sql \
--     $R/prelude_l9_read.sql \
--     $M/20261129_40_library_read_log.sql \
--     $M/20261201_10_l11_sec_fees_scope_device_phone.sql \
--     $R/l19_account_device_seed.fixture.sql \
--     $M/20261209_40_l19_account_device_limit.sql \
--     $M/20261215_60_l20_device_self_swap.sql \
--     $R/prelude_prod_search_path.sql \
--     $M/20270102_10_marketing_sign_in_rules.sql $M/20270102_10_marketing_sign_in_rules.sql \
--     /tmp/v_msr.sql $R/marketing_sign_in_rules.test.sql
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270102_10
-- lines → «P1 … FAIL: got off, want true/marketing» (behaviour, not a name).
-- Every assertion RAISES on failure. Synthetic users only.
--
--   dd001 MARKETING admin   dd002 super_admin   dd003 admin, no staff row
--   dd004 lawyer            dd005 lawyer with a leftover marketing row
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
create or replace function pg_temp.h(n int) returns text language sql as $$
  select encode(sha256(convert_to('msr-device-' || n, 'UTF8')), 'hex');
$$;
create or replace function pg_temp.gate(p_user uuid, n int, p_kind text) returns text language sql as $$
  select status from public.account_device_gate(p_user, pg_temp.h(n), case p_kind when 'mobile' then 'جوال — Safari / iPhone' else 'كمبيوتر — Chrome / Windows' end, p_kind);
$$;
create or replace function pg_temp.age(p_user uuid, n int) returns void language sql as $$
  update public.user_devices d set first_seen = now() - interval '3 minutes'
   where d.user_id = p_user and d.device_hash = pg_temp.h(n);
$$;

-- ── fixtures ─────────────────────────────────────────────────────────────────
insert into auth.users (id, created_at) values
  ('00000000-0000-0000-0000-0000000dd001', now() - interval '400 days'),
  ('00000000-0000-0000-0000-0000000dd002', now()),
  ('00000000-0000-0000-0000-0000000dd003', now()),
  ('00000000-0000-0000-0000-0000000dd004', now()),
  ('00000000-0000-0000-0000-0000000dd005', now())
on conflict do nothing;
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000dd001', 'admin',  'MK'),
  ('00000000-0000-0000-0000-0000000dd002', 'admin',  'SA'),
  ('00000000-0000-0000-0000-0000000dd003', 'admin',  'AD'),
  ('00000000-0000-0000-0000-0000000dd004', 'lawyer', 'LW'),
  ('00000000-0000-0000-0000-0000000dd005', 'lawyer', 'LM')
on conflict do nothing;
insert into public.platform_staff (user_id, staff_role) values
  ('00000000-0000-0000-0000-0000000dd001', 'marketing'),
  ('00000000-0000-0000-0000-0000000dd002', 'super_admin'),
  ('00000000-0000-0000-0000-0000000dd005', 'marketing')
on conflict do nothing;

-- Both switches OFF to begin with.
insert into public.platform_settings (key, value) values ('signup_phone_otp', '{"enabled": false}'::jsonb)
on conflict (key) do update set value = excluded.value;
update public.library_monitor_settings set account_device_limit_enabled = false, account_device_limit_test_users = '{}' where id;

-- ── P: phone_otp_gate ────────────────────────────────────────────────────────
select pg_temp.expect('P1 marketing, mobile not confirmed, switch off, an old account: held',
  pg_temp.phone('00000000-0000-0000-0000-0000000dd001'), 'true/marketing');
select pg_temp.expect('P2 super_admin, switch off: as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd002'), 'false/off');
select pg_temp.expect('P3 admin with no staff row, switch off: as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd003'), 'false/off');
select pg_temp.expect('P4 lawyer, switch off: as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd004'), 'false/off');
select pg_temp.expect('P5 a lawyer with a leftover marketing row is not a marketing account', pg_temp.phone('00000000-0000-0000-0000-0000000dd005'), 'false/off');
select pg_temp.expect('P6 null: as before', (public.phone_otp_gate(null) ->> 'reason'), 'no_user');

-- the sign-up switch ON (since an hour ago): the others as before, marketing unchanged
update public.platform_settings
   set value = pg_catalog.jsonb_build_object('enabled', true, 'enabled_at', now() - interval '1 hour')
 where key = 'signup_phone_otp';
-- (signup_phone_otp_setting_stamp stamps the first switch-on time itself: the four
-- other accounts are made newer than it; the marketing account stays 400 days old)
update auth.users set created_at = now() + interval '1 minute'
 where id in ('00000000-0000-0000-0000-0000000dd002', '00000000-0000-0000-0000-0000000dd003',
              '00000000-0000-0000-0000-0000000dd004', '00000000-0000-0000-0000-0000000dd005');
select pg_temp.expect('P7 marketing, switch on: still held', pg_temp.phone('00000000-0000-0000-0000-0000000dd001'), 'true/marketing');
select pg_temp.expect('P8 super_admin created after the switch-on: staff, as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd002'), 'false/staff');
select pg_temp.expect('P9 admin with no staff row: staff, as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd003'), 'false/staff');
select pg_temp.expect('P10 a new lawyer: held as unverified, as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd004'), 'true/unverified');
select pg_temp.expect('P11 lawyer with a leftover marketing row: staff (its row), as before', pg_temp.phone('00000000-0000-0000-0000-0000000dd005'), 'false/staff');

-- the marketing account confirms its mobile (phone_otp_verify sets the column as the definer;
-- here the superuser does, past the guard trigger)
alter table public.profiles disable trigger user;
update public.profiles set phone = '+966500000901', phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000dd001';
alter table public.profiles enable trigger user;
select pg_temp.expect('P12 marketing, mobile confirmed: free', pg_temp.phone('00000000-0000-0000-0000-0000000dd001'), 'false/verified');

-- the role is what counts: moved to super_admin, the staff rule applies again (switch on, old account)
update public.platform_staff set staff_role = 'super_admin' where user_id = '00000000-0000-0000-0000-0000000dd001';
alter table public.profiles disable trigger user;
update public.profiles set phone_verified_at = null where id = '00000000-0000-0000-0000-0000000dd001';
alter table public.profiles enable trigger user;
select pg_temp.expect('P13 the same account as super_admin: as before (older than the switch-on)',
  pg_temp.phone('00000000-0000-0000-0000-0000000dd001'), 'false/before_switch');
update public.platform_staff set staff_role = 'marketing' where user_id = '00000000-0000-0000-0000-0000000dd001';

-- ── D: account_device_gate (public switch OFF, no test accounts) ─────────────
select pg_temp.expect('D1 super_admin, switch off: disabled, as before', pg_temp.gate('00000000-0000-0000-0000-0000000dd002', 1, 'desktop'), 'disabled');
select pg_temp.expect('D2 admin without a row, switch off: disabled, as before', pg_temp.gate('00000000-0000-0000-0000-0000000dd003', 1, 'desktop'), 'disabled');
select pg_temp.expect('D3 lawyer, switch off: disabled, as before', pg_temp.gate('00000000-0000-0000-0000-0000000dd004', 1, 'desktop'), 'disabled');
select pg_temp.expect('D4 lawyer with a leftover marketing row, switch off: disabled', pg_temp.gate('00000000-0000-0000-0000-0000000dd005', 1, 'desktop'), 'disabled');

select pg_temp.expect('D5 marketing, switch off: limited — its first computer is a candidate',
  pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 1, 'desktop'), 'pending');
select pg_temp.age('00000000-0000-0000-0000-0000000dd001', 1);
select pg_temp.expect('D6 … confirmed after the wait', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 1, 'desktop'), 'registered');
select pg_temp.expect('D7 a second computer: refused', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 2, 'desktop'), 'refused');
select pg_temp.expect('D8 its first phone: a candidate', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 3, 'mobile'), 'pending');
select pg_temp.age('00000000-0000-0000-0000-0000000dd001', 3);
select pg_temp.expect('D9 … confirmed after the wait', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 3, 'mobile'), 'registered');
select pg_temp.expect('D10 a second phone: refused', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 4, 'mobile'), 'refused');
select pg_temp.expect('D11 the confirmed computer: ok', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 1, 'desktop'), 'ok');
select pg_temp.expect('D12 nothing written for the others',
  (select pg_catalog.count(*)::text from public.user_devices d
    where d.user_id in ('00000000-0000-0000-0000-0000000dd002', '00000000-0000-0000-0000-0000000dd003',
                        '00000000-0000-0000-0000-0000000dd004', '00000000-0000-0000-0000-0000000dd005')), '0');

-- the public switch ON: staff exempt as before, marketing still limited
update public.library_monitor_settings set account_device_limit_enabled = true where id;
select pg_temp.expect('D13 super_admin, switch on: exempt, as before', pg_temp.gate('00000000-0000-0000-0000-0000000dd002', 1, 'desktop'), 'exempt');
select pg_temp.expect('D14 admin without a row, switch on: exempt, as before', pg_temp.gate('00000000-0000-0000-0000-0000000dd003', 1, 'desktop'), 'exempt');
select pg_temp.expect('D15 lawyer with a leftover marketing row, switch on: exempt (its staff row), as before',
  pg_temp.gate('00000000-0000-0000-0000-0000000dd005', 1, 'desktop'), 'exempt');
select pg_temp.expect('D16 lawyer, switch on: limited, as before', pg_temp.gate('00000000-0000-0000-0000-0000000dd004', 1, 'desktop'), 'pending');
select pg_temp.expect('D17 marketing, switch on: never exempt', pg_temp.gate('00000000-0000-0000-0000-0000000dd001', 2, 'desktop'), 'refused');

-- ── G: grants unchanged ──────────────────────────────────────────────────────
select pg_temp.expect('G1 neither function is executable by anon / authenticated',
  (not pg_catalog.has_function_privilege('anon', 'public.phone_otp_gate(uuid)'::regprocedure, 'EXECUTE')
   and not pg_catalog.has_function_privilege('authenticated', 'public.phone_otp_gate(uuid)'::regprocedure, 'EXECUTE')
   and not pg_catalog.has_function_privilege('anon', 'public.account_device_gate(uuid,text,text,text)'::regprocedure, 'EXECUTE')
   and not pg_catalog.has_function_privilege('authenticated', 'public.account_device_gate(uuid,text,text,text)'::regprocedure, 'EXECUTE'))::text,
  'true');

do $$ begin raise notice 'marketing_sign_in_rules: ALL PASS'; end $$;
