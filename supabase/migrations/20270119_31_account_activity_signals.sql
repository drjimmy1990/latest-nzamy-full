-- =============================================================================
-- Migration: 20270119_31_account_activity_signals.sql   (verify id: activity_signals)
-- =============================================================================
-- PURPOSE (owner package v9, 16 Dec 2026, OWN15-02 item 4: the activity label
-- «طبيعي» / «مشبوه» on the account page and in the library activity monitor).
--
--   public.account_activity_signals(p_users uuid[]) — ONE row per asked account
--   (at most 200) with the numbers the platform already records, so a list of
--   accounts costs one call, never one query per account:
--     flag_reference / flag_rules / flag_at  the open review flag of the library
--                        monitor (library_review_flags, not cleared);
--     auto_locks_7d      automatic library locks in 7 days an admin did not lift
--                        (library_security_locks, quota_breach / activity_flag);
--     auto_slow          the automatic slow-down is running (library_user_limits);
--     login_locked_at    the last time sign-in was locked after repeated wrong
--                        passwords (auth_login_locks keeps one row per identifier,
--                        so this is «when», never «how many times»);
--     new_devices_24h, device_swaps_30d   (user_devices, account_device_self_swaps)
--     sessions_24h, addresses_24h         library reading sessions and distinct
--                        network addresses (library_read_sessions: hashes, kept
--                        two days; no address is returned);
--     requests_24h, docs_24h, searches_24h (library_activity_hourly)
--     last_activity_at, has_records       whether anything at all is recorded.
--   The rule and its thresholds are in src/lib/admin/activityLabel.ts; this
--   function only counts. It writes nothing and blocks nobody.
--
-- RUN ORDER: any time after 20261201_30, 20261202_20, 20261209_40, 20261215_60.
--   Before it runs the label reads «غير متاح الآن». Idempotent.
--
-- ROLLBACK: drop function if exists public.account_activity_signals(uuid[]);
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
declare t text;
begin
  foreach t in array array['public.library_review_flags', 'public.library_security_locks', 'public.library_user_limits',
                           'public.library_activity_hourly', 'public.library_read_sessions', 'public.user_devices',
                           'public.account_device_self_swaps', 'public.auth_login_locks'] loop
    if to_regclass(t) is null then
      raise exception '20270119_31: % is missing — run its migration first', t;
    end if;
  end loop;
end
$pre$;

create or replace function public.account_activity_signals(p_users uuid[])
returns table (
  user_id          uuid,
  flag_reference   text,
  flag_rules       text[],
  flag_at          timestamptz,
  auto_locks_7d    integer,
  auto_slow        boolean,
  login_locked_at  timestamptz,
  new_devices_24h  integer,
  device_swaps_30d integer,
  sessions_24h     integer,
  addresses_24h    integer,
  requests_24h     bigint,
  docs_24h         bigint,
  searches_24h     bigint,
  last_activity_at timestamptz,
  has_records      boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
#variable_conflict use_column
begin
  if coalesce(pg_catalog.cardinality(p_users), 0) > 200 then
    raise exception 'activity_signals_too_many_accounts' using errcode = '22023';
  end if;
  return query
  select a.uid,
         f.reference,
         f.rules,
         f.created_at,
         k.n,
         coalesce(s.slow, false),
         l.at,
         d.fresh,
         w.n,
         r.sessions,
         r.addresses,
         h.requests,
         h.docs,
         h.searches,
         greatest(h.last_hour, r.last_at, d.last_seen),
         (f.reference is not null or k.n > 0 or l.at is not null or d.total > 0 or r.total > 0 or h.total > 0)
    from (select distinct u as uid from pg_catalog.unnest(p_users) u where u is not null) a
    left join lateral (
      select x.reference, case when pg_catalog.cardinality(x.rules) > 0 then x.rules else array[x.rule] end as rules, x.created_at
        from public.library_review_flags x
       where x.user_id = a.uid and x.cleared_at is null
       order by x.created_at desc limit 1) f on true
    cross join lateral (
      select pg_catalog.count(*)::integer as n
        from public.library_security_locks x
       where x.user_id = a.uid and x.reason in ('quota_breach', 'activity_flag')
         and x.locked_at > pg_catalog.now() - interval '7 days' and x.lifted_by is null) k
    left join lateral (
      select true as slow from public.library_user_limits x
       where x.user_id = a.uid and x.source = 'auto_slow' and (x.until is null or x.until > pg_catalog.now())) s on true
    cross join lateral (
      select pg_catalog.max(x.created_at) as at from public.auth_login_locks x where x.user_id = a.uid) l
    cross join lateral (
      select (pg_catalog.count(*) filter (where x.first_seen > pg_catalog.now() - interval '24 hours'))::integer as fresh,
             pg_catalog.count(*)::integer as total, pg_catalog.max(x.last_seen) as last_seen
        from public.user_devices x where x.user_id = a.uid) d
    cross join lateral (
      select pg_catalog.count(*)::integer as n from public.account_device_self_swaps x
       where x.user_id = a.uid and x.removed_at > pg_catalog.now() - interval '30 days') w
    cross join lateral (
      select (pg_catalog.count(*) filter (where x.last_at > pg_catalog.now() - interval '24 hours'))::integer as sessions,
             (pg_catalog.count(distinct x.address_key) filter (where x.last_at > pg_catalog.now() - interval '24 hours'))::integer as addresses,
             pg_catalog.count(*)::integer as total, pg_catalog.max(x.last_at) as last_at
        from public.library_read_sessions x where x.user_id = a.uid) r
    cross join lateral (
      select coalesce(pg_catalog.sum(x.requests) filter (where x.hour > pg_catalog.now() - interval '24 hours'), 0)::bigint as requests,
             coalesce(pg_catalog.sum(x.docs) filter (where x.hour > pg_catalog.now() - interval '24 hours'), 0)::bigint as docs,
             coalesce(pg_catalog.sum(x.searches) filter (where x.hour > pg_catalog.now() - interval '24 hours'), 0)::bigint as searches,
             pg_catalog.count(*)::integer as total, pg_catalog.max(x.hour) as last_hour
        from public.library_activity_hourly x where x.user_id = a.uid) h;
end
$fn$;

comment on function public.account_activity_signals(uuid[]) is
  'Owner v9 OWN15-02 (20270119_31): the recorded signals of up to 200 accounts, one row each, for the activity label. Read-only. Service role only.';

revoke all on function public.account_activity_signals(uuid[]) from public, anon, authenticated;
grant execute on function public.account_activity_signals(uuid[]) to service_role;

do $verify$
begin
  if has_function_privilege('authenticated', 'public.account_activity_signals(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.account_activity_signals(uuid[])', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.account_activity_signals(uuid[])', 'EXECUTE') then
    raise exception '20270119_31 verify: account_activity_signals has the wrong privileges';
  end if;
  raise notice '20270119_31 verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20270119_31 account_activity_signals (one row per account, service role only)' as step,
       (to_regprocedure('public.account_activity_signals(uuid[])') is not null) as ok;
