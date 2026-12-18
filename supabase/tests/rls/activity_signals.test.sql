-- activity_signals.test.sql — proves 20270119_31 (owner v9 OWN15-02, the
-- activity label): one row per asked account, from the recorded signals only.
--
-- CHAIN (run.sh; stubs.sql loads first by itself): the chain of
-- l20_device_self_swap.test.sql without its test, then 20261201_30, the
-- auth_login_locks statement cut out of 20261202_20 (LOCKS), and 20270119_31
-- TWICE:
--   sed -n '/^create table if not exists public.auth_login_locks/,/^);/p' $M/20261202_20_access_login_lockout_test_kinds.sql > $LOCKS
-- NEGATIVE CONTROL: without the two 20270119_31 files it fails at T0.
-- Every assertion RAISES on failure.

do $$
begin
  if to_regprocedure('public.account_activity_signals(uuid[])') is null then
    raise exception 'T0 FAIL: account_activity_signals does not exist (20270119_31 not applied)';
  end if;
  if has_function_privilege('authenticated', 'public.account_activity_signals(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.account_activity_signals(uuid[])', 'EXECUTE') then
    raise exception 'T0 FAIL: a session may run account_activity_signals';
  end if;
end $$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000031a1'), ('00000000-0000-0000-0000-0000000031a2'), ('00000000-0000-0000-0000-0000000031a3');

-- a1: everything at once; a2: the same things, old or settled by an admin; a3: nothing recorded
insert into public.library_review_flags (user_id, rule, rules, cleared_at) values
  ('00000000-0000-0000-0000-0000000031a1', 'sustained', array['sustained', 'night'], null),
  ('00000000-0000-0000-0000-0000000031a2', 'sustained', array['sustained'], now());
insert into public.library_security_locks (user_id, reason, locked_at, lifted_at, lifted_by) values
  ('00000000-0000-0000-0000-0000000031a1', 'quota_breach', now() - interval '2 days', now() - interval '1 day', null),
  ('00000000-0000-0000-0000-0000000031a2', 'quota_breach', now() - interval '2 days', now() - interval '1 day', '00000000-0000-0000-0000-0000000031a1'),
  ('00000000-0000-0000-0000-0000000031a2', 'quota_breach', now() - interval '9 days', now() - interval '8 days', null);
insert into public.library_user_limits (user_id, daily_docs, source, until) values
  ('00000000-0000-0000-0000-0000000031a1', 10, 'auto_slow', now() + interval '1 hour'),
  ('00000000-0000-0000-0000-0000000031a2', 10, 'auto_slow', now() - interval '1 hour');
insert into public.auth_login_locks (key_hash, user_id, failures, locked_until) values
  ('i:one', '00000000-0000-0000-0000-0000000031a1', 5, now() + interval '10 minutes');
insert into public.user_devices (user_id, device_hash, first_seen)
  select '00000000-0000-0000-0000-0000000031a1', lpad(to_hex(g), 64, '0'), now() - interval '1 hour' from generate_series(1, 3) g;
insert into public.user_devices (user_id, device_hash, first_seen) values
  ('00000000-0000-0000-0000-0000000031a2', lpad('a', 64, '0'), now() - interval '20 days');
insert into public.account_device_self_swaps (user_id, removed_at) values
  ('00000000-0000-0000-0000-0000000031a1', now() - interval '3 days'), ('00000000-0000-0000-0000-0000000031a1', now() - interval '45 days');
insert into public.library_read_sessions (user_id, session_key, address_key, last_at) values
  ('00000000-0000-0000-0000-0000000031a1', 's:session01', 'address01', now()), ('00000000-0000-0000-0000-0000000031a1', 's:session02', 'address02', now()),
  ('00000000-0000-0000-0000-0000000031a1', 's:session03', 'address02', now()), ('00000000-0000-0000-0000-0000000031a1', 's:session04', 'address03', now() - interval '30 hours');
insert into public.library_activity_hourly (user_id, hour, requests, docs, searches) values
  ('00000000-0000-0000-0000-0000000031a1', date_trunc('hour', now()), 200, 40, 9),
  ('00000000-0000-0000-0000-0000000031a1', date_trunc('hour', now()) - interval '2 hours', 100, 5, 1),
  ('00000000-0000-0000-0000-0000000031a1', date_trunc('hour', now()) - interval '3 days', 999, 99, 9);

do $$
declare r record; n int;
begin
  select count(*) into n from public.account_activity_signals(array[
    '00000000-0000-0000-0000-0000000031a1', '00000000-0000-0000-0000-0000000031a2', '00000000-0000-0000-0000-0000000031a3',
    '00000000-0000-0000-0000-0000000031a1', null]::uuid[]);
  if n <> 3 then raise exception 'T1 FAIL: % rows (want one per account)', n; end if;

  select * into r from public.account_activity_signals(array['00000000-0000-0000-0000-0000000031a1']::uuid[]);
  if r.flag_rules <> array['sustained', 'night'] or r.flag_reference is null or r.auto_locks_7d <> 1 or r.auto_slow is not true
     or r.login_locked_at is null or r.new_devices_24h <> 3 or r.device_swaps_30d <> 1 or r.sessions_24h <> 3 or r.addresses_24h <> 2
     or r.requests_24h <> 300 or r.docs_24h <> 45 or r.searches_24h <> 10 or r.has_records is not true then
    raise exception 'T1 FAIL: the signals of a1 are %', to_jsonb(r);
  end if;

  -- settled by an admin, or old: not a signal any more, but the account has records
  select * into r from public.account_activity_signals(array['00000000-0000-0000-0000-0000000031a2']::uuid[]);
  if r.flag_reference is not null or r.auto_locks_7d <> 0 or r.auto_slow or r.login_locked_at is not null
     or r.new_devices_24h <> 0 or r.requests_24h <> 0 or r.has_records is not true then
    raise exception 'T1 FAIL: the signals of a2 are %', to_jsonb(r);
  end if;

  select * into r from public.account_activity_signals(array['00000000-0000-0000-0000-0000000031a3']::uuid[]);
  if r.has_records is not false then raise exception 'T1 FAIL: an account with nothing recorded answers %', to_jsonb(r); end if;
  raise notice 'T1 PASS';

  begin
    perform public.account_activity_signals((select array_agg(gen_random_uuid()) from generate_series(1, 201)));
    raise exception 'T2 FAIL: 201 accounts were accepted';
  exception when sqlstate '22023' then raise notice 'T2 PASS';
  end;
end $$;
