-- l20_device_self_swap.test.sql — proves 20261215_60 (L20-05 / owner ٢٥٣):
--   self-service removal from an own confirmed device (1 per 30 days, at most
--   2 per 90 days, an append-only ledger the gate's upsert cannot erase), idle
--   release at 60 days inside account_device_gate, the test-accounts list
--   (the public switch untouched), the grants.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). 20261215_60
-- runs TWICE. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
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
--     $M/20261215_60_l20_device_self_swap.sql $M/20261215_60_l20_device_self_swap.sql \
--     $R/l20_device_self_swap.test.sql
-- The l19 suite still passes on the new gate: the same chain with
-- $R/l19_account_device_gate.test.sql as the last file.
-- NEGATIVE CONTROLS (each must FAIL):
--   (a) 20261215_60 with step 2's «and d.last_seen >= pg_catalog.now() - v_idle;»
--       replaced by «;» (idle holders counted) → «I2 … FAIL: got refused, want pending»;
--   (b) 20261215_60 without the ledger insert («insert into
--       public.account_device_self_swaps (user_id, device_id, device_kind)» and
--       its values line deleted) → the file's own verify refuses it («l20_devices
--       verify: the self removal does not use the window, the caller check and
--       the ledger»), so the file rolls back;
--   (c) 20261215_60 with step 1's idle re-check «if v_taken >= 1 then» changed
--       to «if v_taken >= 100 then» → «I7 … FAIL: got ok, want refused»;
--   (d) the chain without the two 20261215_60 lines → the first helper fails
--       (function public.account_device_self_remove does not exist).
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.h(n int) returns text language sql as $$
  select encode(sha256(convert_to('l20-device-' || n, 'UTF8')), 'hex');
$$;
create or replace function pg_temp.gate(p_user uuid, n int, p_kind text) returns text language sql as $$
  select status from public.account_device_gate(p_user, pg_temp.h(n), case p_kind when 'mobile' then 'جوال — Safari / iPhone' else 'كمبيوتر — Chrome / Windows' end, p_kind);
$$;
create or replace function pg_temp.age(p_user uuid, n int) returns void language sql as $$
  update public.user_devices d set first_seen = now() - interval '3 minutes'
   where d.user_id = p_user and d.device_hash = pg_temp.h(n);
$$;
-- register a device: candidate, wait, confirmed
create or replace function pg_temp.reg(p_user uuid, n int, p_kind text) returns text language plpgsql as $$
declare a text; b text;
begin
  a := pg_temp.gate(p_user, n, p_kind);
  perform pg_temp.age(p_user, n);
  b := pg_temp.gate(p_user, n, p_kind);
  return a || '>' || b;
end $$;
create or replace function pg_temp.id_of(p_user uuid, n int) returns uuid language sql as $$
  select d.id from public.user_devices d where d.user_id = p_user and d.device_hash = pg_temp.h(n);
$$;
create or replace function pg_temp.rm(p_user uuid, n int, caller int) returns text language sql as $$
  select r.status from public.account_device_self_remove(p_user, pg_temp.id_of(p_user, n), pg_temp.h(caller)) r;
$$;
create or replace function pg_temp.idle(p_user uuid, n int) returns void language sql as $$
  update public.user_devices d set last_seen = now() - interval '61 days'
   where d.user_id = p_user and d.device_hash = pg_temp.h(n);
$$;
create or replace function pg_temp.reason(p_user uuid, n int) returns text language sql as $$
  select coalesce(d.revoke_reason, '<active>') from public.user_devices d where d.user_id = p_user and d.device_hash = pg_temp.h(n);
$$;

-- U lawyer, N not listed, A admin, V/Y/X/K idle cases
insert into auth.users (id) values
  ('9d000000-0000-0000-0000-0000000000d1'),
  ('9d000000-0000-0000-0000-0000000000d2'),
  ('9d000000-0000-0000-0000-0000000000d3'),
  ('9d000000-0000-0000-0000-0000000000d4'),
  ('9d000000-0000-0000-0000-0000000000d5'),
  ('9d000000-0000-0000-0000-0000000000d6'),
  ('9d000000-0000-0000-0000-0000000000d7')
on conflict do nothing;
insert into public.profiles (id, user_type, display_name) values
  ('9d000000-0000-0000-0000-0000000000d1', 'lawyer', 'U'),
  ('9d000000-0000-0000-0000-0000000000d2', 'lawyer', 'N'),
  ('9d000000-0000-0000-0000-0000000000d3', 'admin', 'A'),
  ('9d000000-0000-0000-0000-0000000000d4', 'lawyer', 'V'),
  ('9d000000-0000-0000-0000-0000000000d5', 'individual', 'Y'),
  ('9d000000-0000-0000-0000-0000000000d6', 'lawyer', 'X'),
  ('9d000000-0000-0000-0000-0000000000d7', 'lawyer', 'K')
on conflict do nothing;

-- T the public switch is untouched (off); the test list turns the limit on for its accounts only.
select pg_temp.expect('T0 the public switch is still off', (select s.account_device_limit_enabled::text from public.library_monitor_settings s where s.id), 'false');
select pg_temp.expect('T0 the test list ships empty', (select pg_catalog.cardinality(s.account_device_limit_test_users)::text from public.library_monitor_settings s where s.id), '0');
select pg_temp.expect('T1 off, not listed: disabled', pg_temp.gate('9d000000-0000-0000-0000-0000000000d1', 1, 'desktop'), 'disabled');
update public.library_monitor_settings
   set account_device_limit_test_users = array['9d000000-0000-0000-0000-0000000000d1', '9d000000-0000-0000-0000-0000000000d3',
                                               '9d000000-0000-0000-0000-0000000000d4', '9d000000-0000-0000-0000-0000000000d5',
                                               '9d000000-0000-0000-0000-0000000000d6', '9d000000-0000-0000-0000-0000000000d7']::uuid[]
 where id;
select pg_temp.expect('T2 a listed test account is checked', pg_temp.gate('9d000000-0000-0000-0000-0000000000d1', 1, 'desktop'), 'pending');
select pg_temp.expect('T3 an account not listed is still free', pg_temp.gate('9d000000-0000-0000-0000-0000000000d2', 1, 'desktop'), 'disabled');
select pg_temp.expect('T4 … and nothing is written for it',
  (select pg_catalog.count(*)::text from public.user_devices d where d.user_id = '9d000000-0000-0000-0000-0000000000d2'), '0');
select pg_temp.expect('T5 the removal for an account not listed: disabled (the old free removal)',
  (select r.status from public.account_device_self_remove('9d000000-0000-0000-0000-0000000000d2', gen_random_uuid(), pg_temp.h(1)) r), 'disabled');
do $$
begin
  update public.library_monitor_settings set account_device_limit_test_users = (select array_agg(gen_random_uuid()) from generate_series(1, 51)) where id;
  raise exception 'T6 FAIL: 51 test accounts were accepted';
exception when check_violation then
  raise notice 'T6 PASS: at most 50 test accounts';
end $$;

-- W the lawyer U: computer 1 + phone 2, then the window.
select pg_temp.age('9d000000-0000-0000-0000-0000000000d1', 1);
select pg_temp.expect('W0 computer 1 confirmed', pg_temp.gate('9d000000-0000-0000-0000-0000000000d1', 1, 'desktop'), 'registered');
select pg_temp.expect('W0 phone 2 confirmed', pg_temp.reg('9d000000-0000-0000-0000-0000000000d1', 2, 'mobile'), 'pending>registered');
select pg_temp.expect('W0 a new phone 3 is the extra one', pg_temp.gate('9d000000-0000-0000-0000-0000000000d1', 3, 'mobile'), 'refused');
select pg_temp.expect('W1 the refused phone 3 cannot remove phone 2 (not one of his devices)',
  pg_temp.rm('9d000000-0000-0000-0000-0000000000d1', 2, 3), 'caller_unregistered');
select pg_temp.expect('W1 … nor a device id that is not his',
  (select r.status from public.account_device_self_remove('9d000000-0000-0000-0000-0000000000d1', gen_random_uuid(), pg_temp.h(1)) r), 'not_found');
select pg_temp.expect('W1 … nor without a device cookie',
  (select r.status from public.account_device_self_remove('9d000000-0000-0000-0000-0000000000d1', pg_temp.id_of('9d000000-0000-0000-0000-0000000000d1', 2), null) r), 'caller_unregistered');
select pg_temp.expect('W2 from computer 1 he removes phone 2',
  (select r.status || '/' || r.used_30 || '/' || r.used_90 || '/' || (r.next_allowed_at between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour')::text
     from public.account_device_self_remove('9d000000-0000-0000-0000-0000000000d1', pg_temp.id_of('9d000000-0000-0000-0000-0000000000d1', 2), pg_temp.h(1)) r),
  'removed/1/1/true');
select pg_temp.expect('W2 … revoked as another device, in the ledger', pg_temp.reason('9d000000-0000-0000-0000-0000000000d1', 2)
  || '/' || (select pg_catalog.count(*)::text from public.account_device_self_swaps s where s.user_id = '9d000000-0000-0000-0000-0000000000d1'), 'other_device/1');
select pg_temp.expect('W2 … the computer is untouched', pg_temp.reason('9d000000-0000-0000-0000-0000000000d1', 1), '<active>');
select pg_temp.expect('W3 the new phone 3 takes the free phone slot', pg_temp.reg('9d000000-0000-0000-0000-0000000000d1', 3, 'mobile'), 'pending>registered');
select pg_temp.expect('W4 the old phone 2 is now the extra one', pg_temp.gate('9d000000-0000-0000-0000-0000000000d1', 2, 'mobile'), 'refused');
select pg_temp.expect('W5 a second removal within 30 days: refused (window)', pg_temp.rm('9d000000-0000-0000-0000-0000000000d1', 3, 1), 'window');
select pg_temp.expect('W5 … nothing changed', pg_temp.reason('9d000000-0000-0000-0000-0000000000d1', 3), '<active>');
-- the ledger survives the gate's upsert: an admin-style revoke + re-register clears revoke_reason, the window still holds
select pg_temp.expect('W6 the allowance after the removal', (select w.used_30 || '/' || w.used_90 from public.account_device_swap_window('9d000000-0000-0000-0000-0000000000d1') w), '1/1');
-- day 31: the first removal is 31 days old → one more is allowed
update public.account_device_self_swaps set removed_at = now() - interval '31 days' where user_id = '9d000000-0000-0000-0000-0000000000d1';
select pg_temp.expect('W7 day 31: allowed again', (select coalesce(w.next_allowed_at::text, 'now') from public.account_device_swap_window('9d000000-0000-0000-0000-0000000000d1') w), 'now');
select pg_temp.expect('W7 … he removes phone 3 from the computer', pg_temp.rm('9d000000-0000-0000-0000-0000000000d1', 3, 1), 'removed');
-- day 62: two removals within 90 days (−62 and −31) → refused until the older one is 90 days old (+28 days)
update public.account_device_self_swaps s set removed_at = now() - interval '62 days'
 where s.user_id = '9d000000-0000-0000-0000-0000000000d1' and s.removed_at < now() - interval '30 days';
update public.account_device_self_swaps s set removed_at = now() - interval '31 days'
 where s.user_id = '9d000000-0000-0000-0000-0000000000d1' and s.removed_at > now() - interval '1 day';
select pg_temp.expect('W8 phone 2 back in the free slot', pg_temp.reg('9d000000-0000-0000-0000-0000000000d1', 2, 'mobile'), 'pending>registered');
select pg_temp.expect('W8 … the upsert cleared its old revoke_reason', pg_temp.reason('9d000000-0000-0000-0000-0000000000d1', 2), '<active>');
select pg_temp.expect('W9 day 62: two in 90 days → window, next in 28 days',
  (select r.status || '/' || r.used_30 || '/' || r.used_90 || '/' || (r.next_allowed_at between now() + interval '27 days 23 hours' and now() + interval '28 days 1 hour')::text
     from public.account_device_self_remove('9d000000-0000-0000-0000-0000000000d1', pg_temp.id_of('9d000000-0000-0000-0000-0000000000d1', 2), pg_temp.h(1)) r),
  'window/0/2/true');
select pg_temp.expect('W10 an admin reset does not restore the allowance',
  public.library_device_revoke('9d000000-0000-0000-0000-0000000000d1', null, null, 'admin_reset', '9d000000-0000-0000-0000-0000000000d3')::text
  || '/' || (select w.used_90::text from public.account_device_swap_window('9d000000-0000-0000-0000-0000000000d1') w), '2/2');
select pg_temp.expect('W11 removing his own (current) device counts as «self»', pg_temp.reg('9d000000-0000-0000-0000-0000000000d1', 5, 'desktop'), 'pending>registered');
update public.account_device_self_swaps set removed_at = now() - interval '100 days' where user_id = '9d000000-0000-0000-0000-0000000000d1';
select pg_temp.expect('W11 … allowed after 90 days', pg_temp.rm('9d000000-0000-0000-0000-0000000000d1', 5, 5), 'removed');
select pg_temp.expect('W11 … reason self', pg_temp.reason('9d000000-0000-0000-0000-0000000000d1', 5), 'self');

-- E admins / staff: exempt (the app keeps the free removal).
select pg_temp.expect('E1 the admin', (select r.status from public.account_device_self_remove('9d000000-0000-0000-0000-0000000000d3', gen_random_uuid(), pg_temp.h(1)) r), 'exempt');

-- I idle release (60 days)
-- V: computer 1 idle 61 days; a new computer 2 takes the slot, 1 is released when 2 is confirmed.
select pg_temp.expect('I1 V computer 1', pg_temp.reg('9d000000-0000-0000-0000-0000000000d4', 1, 'desktop'), 'pending>registered');
select pg_temp.idle('9d000000-0000-0000-0000-0000000000d4', 1);
select pg_temp.expect('I2 a new computer beside the idle one: a candidate (the idle one holds no slot)', pg_temp.gate('9d000000-0000-0000-0000-0000000000d4', 2, 'desktop'), 'pending');
select pg_temp.age('9d000000-0000-0000-0000-0000000000d4', 2);
select pg_temp.expect('I3 … confirmed', pg_temp.gate('9d000000-0000-0000-0000-0000000000d4', 2, 'desktop'), 'registered');
select pg_temp.expect('I4 … the idle one released', pg_temp.reason('9d000000-0000-0000-0000-0000000000d4', 1), 'idle_release');
select pg_temp.expect('I5 the idle one comes back: the extra one now', pg_temp.gate('9d000000-0000-0000-0000-0000000000d4', 1, 'desktop'), 'refused');
-- Y: an idle phone that comes back while its slot is free keeps working.
select pg_temp.expect('I6 Y phone 1', pg_temp.reg('9d000000-0000-0000-0000-0000000000d5', 1, 'mobile'), 'pending>registered');
select pg_temp.idle('9d000000-0000-0000-0000-0000000000d5', 1);
select pg_temp.expect('I6 … back after 61 days, slot free: ok', pg_temp.gate('9d000000-0000-0000-0000-0000000000d5', 1, 'mobile'), 'ok');
select pg_temp.expect('I6 … and fresh again',
  (select (d.last_seen > now() - interval '1 minute')::text from public.user_devices d
    where d.user_id = '9d000000-0000-0000-0000-0000000000d5' and d.device_hash = pg_temp.h(1)), 'true');
-- X: an idle confirmed computer and another confirmed computer (a grandfathered pair) — the idle one is refused and released.
select pg_temp.expect('I7 X computer 1', pg_temp.reg('9d000000-0000-0000-0000-0000000000d6', 1, 'desktop'), 'pending>registered');
insert into public.user_devices (user_id, device_hash, label, kind, verified_at)
values ('9d000000-0000-0000-0000-0000000000d6', pg_temp.h(2), 'كمبيوتر — Edge / Windows', 'desktop', now());
select pg_temp.idle('9d000000-0000-0000-0000-0000000000d6', 1);
select pg_temp.expect('I7 the idle computer while another holds the class', pg_temp.gate('9d000000-0000-0000-0000-0000000000d6', 1, 'desktop'), 'refused');
select pg_temp.expect('I7 … released', pg_temp.reason('9d000000-0000-0000-0000-0000000000d6', 1), 'idle_release');
select pg_temp.expect('I8 the active computer: ok', pg_temp.gate('9d000000-0000-0000-0000-0000000000d6', 2, 'desktop'), 'ok');
-- K: removing an idle device from the settings is free (not counted).
select pg_temp.expect('I9 K computer 1', pg_temp.reg('9d000000-0000-0000-0000-0000000000d7', 1, 'desktop'), 'pending>registered');
select pg_temp.expect('I9 K phone 2', pg_temp.reg('9d000000-0000-0000-0000-0000000000d7', 2, 'mobile'), 'pending>registered');
select pg_temp.idle('9d000000-0000-0000-0000-0000000000d7', 2);
select pg_temp.expect('I10 the idle phone removed: released free', pg_temp.rm('9d000000-0000-0000-0000-0000000000d7', 2, 1), 'released_idle');
select pg_temp.expect('I10 … not in the ledger',
  (select pg_catalog.count(*)::text from public.account_device_self_swaps s where s.user_id = '9d000000-0000-0000-0000-0000000000d7'), '0');

-- O the public switch on: everyone is checked (the list no longer matters); off again: free.
update public.library_monitor_settings set account_device_limit_enabled = true where id;
select pg_temp.expect('O1 the public switch on: N is checked', pg_temp.gate('9d000000-0000-0000-0000-0000000000d2', 1, 'desktop'), 'pending');
update public.library_monitor_settings set account_device_limit_enabled = false, account_device_limit_test_users = '{}' where id;
select pg_temp.expect('O2 both off: a refused device passes', pg_temp.gate('9d000000-0000-0000-0000-0000000000d4', 1, 'desktop'), 'disabled');

-- V the revoke reasons and the grants.
do $$
begin
  update public.user_devices set revoke_reason = 'bogus' where user_id = '9d000000-0000-0000-0000-0000000000d4';
  raise exception 'V1 FAIL: an unknown revoke reason was accepted';
exception when check_violation then
  raise notice 'V1 PASS: revoke_reason is still a closed list';
end $$;
select pg_temp.expect('V2 the older reasons are still allowed',
  (select pg_catalog.count(*)::text from (values ('self'), ('other_device'), ('sign_out'), ('admin_reset'), ('idle_release')) v(r)
    where exists (select 1 from pg_catalog.pg_constraint con
                   where con.conrelid = 'public.user_devices'::regclass and con.contype = 'c'
                     and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(con.oid), quote_literal(v.r)) > 0)), '5');
select pg_temp.expect('V3 authenticated cannot remove', has_function_privilege('authenticated', 'public.account_device_self_remove(uuid,uuid,text)', 'EXECUTE')::text, 'false');
select pg_temp.expect('V4 anon cannot read the window', has_function_privilege('anon', 'public.account_device_swap_window(uuid)', 'EXECUTE')::text, 'false');
select pg_temp.expect('V5 authenticated cannot call the gate', has_function_privilege('authenticated', 'public.account_device_gate(uuid,text,text,text)', 'EXECUTE')::text, 'false');
select pg_temp.expect('V6 service_role can remove', has_function_privilege('service_role', 'public.account_device_self_remove(uuid,uuid,text)', 'EXECUTE')::text, 'true');
select pg_temp.expect('V7 authenticated cannot read the ledger', has_table_privilege('authenticated', 'public.account_device_self_swaps', 'SELECT')::text, 'false');
select pg_temp.expect('V8 the ledger has RLS on', (select c.relrowsecurity::text from pg_catalog.pg_class c where c.oid = 'public.account_device_self_swaps'::regclass), 'true');
-- the ledger rows are readable to RLS-bound sessions? none (no policy, no grant)
set role authenticated;
do $$
begin
  perform 1 from public.account_device_self_swaps;
  raise exception 'V9 FAIL: an authenticated session read the ledger';
exception when insufficient_privilege then
  raise notice 'V9 PASS: an authenticated session cannot read the ledger';
end $$;
reset role;

do $$ begin raise notice 'l20_device_self_swap: ALL PASS'; end $$;
