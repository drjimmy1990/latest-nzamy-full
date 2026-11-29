-- =============================================================================
-- Migration: 20261215_40_l20_whatsapp_otp_limits.sql
--            (batch l20-sec, verify id: l20_whatsapp_otp_limits)
-- =============================================================================
-- PURPOSE (owner package 28 Nov 2026, L20-01 — «الواتس أهم: لا يكون في حد
-- بيعمل هجمة علينا»)
--
--   Every WhatsApp code the platform sends (the sign-up / mobile confirmation
--   code, 20261205_10, and the password-reset code, 20261207_10) is issued by
--   one of two SECURITY DEFINER functions BEFORE the app calls Zernio. This
--   file tightens both and makes the limits hold across the two paths:
--
--   1. ip_hash on both code tables — a keyed HMAC of the visitor's address
--      (computed by the app with the code pepper; never the address itself),
--      with an index for the count. Retention: hashes older than 48 hours are
--      cleared at the next code request that carries a visitor hash (on a
--      quiet day that can be later than 48 h; nothing runs on a schedule).
--   2. public.whatsapp_otp_shared_limits(target hash, ip hash) — the limits
--      that count BOTH tables (sign-up and reset codes alike), so an attacker
--      cannot alternate the two paths:
--        per number : 60 s between two codes (a failed delivery does not
--                     start it); 5 delivered-or-pending codes per 24 h; 10
--                     attempts per 24 h counting failed deliveries too;
--        per visitor: 10 codes per hour and 20 per 24 h, failed included
--                     (skipped only when the app passes no ip hash).
--   3. phone_otp_issue / pw_reset_issue gain a FIFTH argument, p_ip_hash. The
--      new 5-argument functions take, in this order, the account's own lock,
--      then one lock per number shared by both paths, then one per visitor,
--      and apply:
--        per account: 60 s cooldown and 5 per hour skipping failed deliveries
--                     (unchanged), 10 per 24 h now COUNTING failed ones (as
--                     the l19 e-mail fix, 20261209_30: a provider failure does
--                     not burn the cooldown, but it does count toward the
--                     daily cap);
--        plus the shared limits of 2.
--      The 4-argument functions stay (the code before this deploy calls them,
--      and _verify checks them by that signature); each now forwards to its
--      5-argument twin with no ip hash, so they enforce the new limits too.
--      Return shape unchanged: {ok, id, expires_at} or {ok:false, reason,
--      retry_after}; new reason 'ip_limit'.
--   4. Verify block — RAISES unless all of the above holds.
--
-- DATA: no row is deleted. Old rows get ip_hash = null (the column is new).
-- ORDER: after 20261205_10 and 20261207_10. BEFORE the deploy of batch l20:
--   the new code calls the 5-argument functions and refuses to send (an honest
--   «الخدمة غير متاحة مؤقتًا») until this file has run.
-- HOW TO RUN (on the server, from the project folder):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_40_l20_whatsapp_otp_limits.sql
--   Expect: NOTICE  l20_whatsapp_otp_limits verify: OK …   and a final row with `t`.
-- SAFE TO RE-RUN: yes (if not exists / create or replace). Ends with
--   notify pgrst, 'reload schema' (PostgREST must see the new signatures).
-- ROLLBACK: re-run section 3a of 20261205_10 and section 2b of 20261207_10
--   (the 4-argument bodies), then
--   drop function if exists public.phone_otp_issue(uuid, text, text, text, text);
--   drop function if exists public.pw_reset_issue(uuid, text, text, text, text);
--   drop function if exists public.whatsapp_otp_shared_limits(text, text);
-- TESTED: supabase/tests/rls/l20_whatsapp_otp_limits.test.sql (Docker,
--   postgres:16, this file run twice; negative control in its header).
-- =============================================================================

set lock_timeout = '10s';

begin;

set local lock_timeout = '10s';

-- ── 0. preconditions ────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.phone_otp_challenges') is null then
    raise exception '20261215_40: public.phone_otp_challenges is missing (run 20261205_10_phone_otp.sql first)';
  end if;
  if to_regclass('public.password_reset_challenges') is null then
    raise exception '20261215_40: public.password_reset_challenges is missing (run 20261207_10_password_reset_whatsapp.sql first)';
  end if;
end
$pre$;

-- ── 1. the visitor's keyed hash on both code tables ─────────────────────────
alter table public.phone_otp_challenges add column if not exists ip_hash text;
alter table public.password_reset_challenges add column if not exists ip_hash text;

do $con$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'poc_ip_hash' and conrelid = 'public.phone_otp_challenges'::regclass) then
    alter table public.phone_otp_challenges
      add constraint poc_ip_hash check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conname = 'prc_ip_hash' and conrelid = 'public.password_reset_challenges'::regclass) then
    alter table public.password_reset_challenges
      add constraint prc_ip_hash check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$');
  end if;
end
$con$;

create index if not exists phone_otp_challenges_ip_idx
  on public.phone_otp_challenges (ip_hash, created_at desc) where ip_hash is not null;
create index if not exists password_reset_challenges_ip_idx
  on public.password_reset_challenges (ip_hash, created_at desc) where ip_hash is not null;

comment on column public.phone_otp_challenges.ip_hash is
  '20261215_40 (L20-01): keyed HMAC of the visitor address that asked for this code (never the address); hashes older than 48 h are cleared at the next code request.';
comment on column public.password_reset_challenges.ip_hash is
  '20261215_40 (L20-01): keyed HMAC of the visitor address that asked for this code (never the address); hashes older than 48 h are cleared at the next code request.';

-- ── 2. the limits shared by the sign-up and the reset codes ─────────────────
-- Called by the two issue functions AFTER they hold the number's and the
-- visitor's locks. null = allowed; otherwise {ok:false, reason, retry_after}.
create or replace function public.whatsapp_otp_shared_limits(p_target_hash text, p_ip_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_last timestamptz;
  v_n    integer;
  v_old  timestamptz;
begin
  -- per number: 60 s between two codes; a failed delivery reached nobody and
  -- does not start it
  select max(s.created_at) into v_last from (
    select c.created_at from public.phone_otp_challenges c
     where c.target_hash = p_target_hash and c.delivery <> 'failed'
       and c.created_at > pg_catalog.now() - interval '1 hour'
    union all
    select r.created_at from public.password_reset_challenges r
     where r.target_hash = p_target_hash and r.delivery <> 'failed'
       and r.created_at > pg_catalog.now() - interval '1 hour') s;
  if v_last is not null and v_last > pg_catalog.now() - interval '60 seconds' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'cooldown',
      'retry_after', greatest(1, pg_catalog.ceil(60 - extract(epoch from pg_catalog.now() - v_last)))::integer);
  end if;

  -- per number: 5 codes that went out (or are going out) per 24 h
  select count(*)::integer, min(s.created_at) into v_n, v_old from (
    select c.created_at from public.phone_otp_challenges c
     where c.target_hash = p_target_hash and c.delivery <> 'failed'
       and c.created_at > pg_catalog.now() - interval '24 hours'
    union all
    select r.created_at from public.password_reset_challenges r
     where r.target_hash = p_target_hash and r.delivery <> 'failed'
       and r.created_at > pg_catalog.now() - interval '24 hours') s;
  if v_n >= 5 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'target_limit',
      'retry_after', greatest(1, pg_catalog.ceil(86400 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  -- per number: 10 attempts per 24 h, failed deliveries included (a send that
  -- timed out may still have been delivered; the provider is not hammered)
  select count(*)::integer, min(s.created_at) into v_n, v_old from (
    select c.created_at from public.phone_otp_challenges c
     where c.target_hash = p_target_hash and c.created_at > pg_catalog.now() - interval '24 hours'
    union all
    select r.created_at from public.password_reset_challenges r
     where r.target_hash = p_target_hash and r.created_at > pg_catalog.now() - interval '24 hours') s;
  if v_n >= 10 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'target_limit',
      'retry_after', greatest(1, pg_catalog.ceil(86400 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  if p_ip_hash is null then
    return null;
  end if;

  -- retention: visitor hashes older than 48 h are forgotten now (at the next request, not on a schedule)
  update public.phone_otp_challenges set ip_hash = null
   where ip_hash is not null and created_at < pg_catalog.now() - interval '48 hours';
  update public.password_reset_challenges set ip_hash = null
   where ip_hash is not null and created_at < pg_catalog.now() - interval '48 hours';

  -- per visitor: 10 per hour, failed deliveries included
  select count(*)::integer, min(s.created_at) into v_n, v_old from (
    select c.created_at from public.phone_otp_challenges c
     where c.ip_hash = p_ip_hash and c.created_at > pg_catalog.now() - interval '1 hour'
    union all
    select r.created_at from public.password_reset_challenges r
     where r.ip_hash = p_ip_hash and r.created_at > pg_catalog.now() - interval '1 hour') s;
  if v_n >= 10 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'ip_limit',
      'retry_after', greatest(1, pg_catalog.ceil(3600 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  -- per visitor: 20 per 24 h, failed deliveries included
  select count(*)::integer, min(s.created_at) into v_n, v_old from (
    select c.created_at from public.phone_otp_challenges c
     where c.ip_hash = p_ip_hash and c.created_at > pg_catalog.now() - interval '24 hours'
    union all
    select r.created_at from public.password_reset_challenges r
     where r.ip_hash = p_ip_hash and r.created_at > pg_catalog.now() - interval '24 hours') s;
  if v_n >= 20 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'ip_limit',
      'retry_after', greatest(1, pg_catalog.ceil(86400 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  return null;
end
$fn$;

comment on function public.whatsapp_otp_shared_limits(text, text) is
  '20261215_40 (L20-01): limits counted over BOTH WhatsApp code tables (sign-up + reset) — per number 60 s (failed deliveries skip it), 5 delivered/pending per 24 h, 10 attempts per 24 h incl. failed; per visitor hash 10 per hour and 20 per 24 h incl. failed. Called by phone_otp_issue / pw_reset_issue (5 args) under their locks. null = allowed. service_role only.';

-- ── 3a. the sign-up / confirmation code ─────────────────────────────────────
create or replace function public.phone_otp_issue(
  p_user uuid, p_target_hash text, p_target_hint text, p_code_hash text, p_ip_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_last   timestamptz;
  v_n      integer;
  v_old    timestamptz;
  v_id     uuid;
  v_exp    timestamptz;
  v_shared jsonb;
begin
  if p_user is null or p_target_hash is null or p_code_hash is null then
    raise exception 'phone_otp_issue: bad arguments' using errcode = '22023';
  end if;
  if p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'phone_otp_issue: bad ip hash' using errcode = '22023';
  end if;
  -- one order everywhere: the account, then the number (shared with the
  -- reset codes), then the visitor
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('phone_otp:' || p_user::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp_otp_target:' || p_target_hash, 0));
  if p_ip_hash is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp_otp_ip:' || p_ip_hash, 0));
  end if;

  -- per account: a failed delivery does not start the cooldown …
  select max(created_at) into v_last from public.phone_otp_challenges
   where user_id = p_user and delivery <> 'failed';
  if v_last is not null and v_last > pg_catalog.now() - interval '60 seconds' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'cooldown',
      'retry_after', greatest(1, pg_catalog.ceil(60 - extract(epoch from pg_catalog.now() - v_last)))::integer);
  end if;

  -- … nor use one of the 5 hourly codes …
  select count(*)::integer, min(created_at) into v_n, v_old from public.phone_otp_challenges
   where user_id = p_user and delivery <> 'failed' and created_at > pg_catalog.now() - interval '1 hour';
  if v_n >= 5 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'user_limit',
      'retry_after', greatest(1, pg_catalog.ceil(3600 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  -- … but it does count toward the daily cap (L20-01, as 20261209_30)
  select count(*)::integer, min(created_at) into v_n, v_old from public.phone_otp_challenges
   where user_id = p_user and created_at > pg_catalog.now() - interval '24 hours';
  if v_n >= 10 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily_limit',
      'retry_after', greatest(1, pg_catalog.ceil(86400 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  v_shared := public.whatsapp_otp_shared_limits(p_target_hash, p_ip_hash);
  if v_shared is not null then
    return v_shared;
  end if;

  insert into public.phone_otp_challenges (user_id, target_hash, target_hint, code_hash, ip_hash)
  values (p_user, p_target_hash, p_target_hint, p_code_hash, p_ip_hash)
  returning id, expires_at into v_id, v_exp;

  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id, 'expires_at', v_exp);
end
$fn$;

comment on function public.phone_otp_issue(uuid, text, text, text, text) is
  '20261215_40 (L20-01): issue a WhatsApp sign-up code — per account 60 s and 5 per hour (failed deliveries skip both), 10 per 24 h counting failed ones; plus whatsapp_otp_shared_limits (per number and per visitor, across sign-up and reset codes). Stores hashes only. service_role only.';

-- The 4-argument form (the code before batch l20) now enforces the same limits.
create or replace function public.phone_otp_issue(
  p_user uuid, p_target_hash text, p_target_hint text, p_code_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
begin
  return public.phone_otp_issue(p_user, p_target_hash, p_target_hint, p_code_hash, null::text);
end
$fn$;

comment on function public.phone_otp_issue(uuid, text, text, text) is
  '20261205_10, re-created by 20261215_40: forwards to phone_otp_issue(…, p_ip_hash => null) — the L20-01 limits without the per-visitor count. service_role only.';

-- ── 3b. the password-reset code ─────────────────────────────────────────────
create or replace function public.pw_reset_issue(
  p_user uuid, p_target_hash text, p_target_hint text, p_code_hash text, p_ip_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_last   timestamptz;
  v_n      integer;
  v_old    timestamptz;
  v_id     uuid;
  v_exp    timestamptz;
  v_shared jsonb;
begin
  if p_user is null or p_target_hash is null or p_code_hash is null then
    raise exception 'pw_reset_issue: bad arguments' using errcode = '22023';
  end if;
  if p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'pw_reset_issue: bad ip hash' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pw_reset:' || p_user::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp_otp_target:' || p_target_hash, 0));
  if p_ip_hash is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('whatsapp_otp_ip:' || p_ip_hash, 0));
  end if;

  select max(created_at) into v_last from public.password_reset_challenges
   where user_id = p_user and delivery <> 'failed';
  if v_last is not null and v_last > pg_catalog.now() - interval '60 seconds' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'cooldown',
      'retry_after', greatest(1, pg_catalog.ceil(60 - extract(epoch from pg_catalog.now() - v_last)))::integer);
  end if;

  select count(*)::integer, min(created_at) into v_n, v_old from public.password_reset_challenges
   where user_id = p_user and delivery <> 'failed' and created_at > pg_catalog.now() - interval '1 hour';
  if v_n >= 5 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'user_limit',
      'retry_after', greatest(1, pg_catalog.ceil(3600 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  select count(*)::integer, min(created_at) into v_n, v_old from public.password_reset_challenges
   where user_id = p_user and created_at > pg_catalog.now() - interval '24 hours';
  if v_n >= 10 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'daily_limit',
      'retry_after', greatest(1, pg_catalog.ceil(86400 - extract(epoch from pg_catalog.now() - v_old)))::integer);
  end if;

  v_shared := public.whatsapp_otp_shared_limits(p_target_hash, p_ip_hash);
  if v_shared is not null then
    return v_shared;
  end if;

  insert into public.password_reset_challenges (user_id, target_hash, target_hint, code_hash, ip_hash)
  values (p_user, p_target_hash, p_target_hint, p_code_hash, p_ip_hash)
  returning id, expires_at into v_id, v_exp;

  return pg_catalog.jsonb_build_object('ok', true, 'id', v_id, 'expires_at', v_exp);
end
$fn$;

comment on function public.pw_reset_issue(uuid, text, text, text, text) is
  '20261215_40 (L20-01): issue a WhatsApp password-reset code — per account 60 s and 5 per hour (failed deliveries skip both), 10 per 24 h counting failed ones; plus whatsapp_otp_shared_limits (per number and per visitor, across sign-up and reset codes). Hashes only. service_role only.';

create or replace function public.pw_reset_issue(
  p_user uuid, p_target_hash text, p_target_hint text, p_code_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
begin
  return public.pw_reset_issue(p_user, p_target_hash, p_target_hint, p_code_hash, null::text);
end
$fn$;

comment on function public.pw_reset_issue(uuid, text, text, text) is
  '20261207_10, re-created by 20261215_40: forwards to pw_reset_issue(…, p_ip_hash => null) — the L20-01 limits without the per-visitor count. service_role only.';

-- ── grants: service_role only ───────────────────────────────────────────────
do $grants$
declare
  f text;
begin
  foreach f in array array[
    'public.whatsapp_otp_shared_limits(text, text)',
    'public.phone_otp_issue(uuid, text, text, text, text)',
    'public.phone_otp_issue(uuid, text, text, text)',
    'public.pw_reset_issue(uuid, text, text, text, text)',
    'public.pw_reset_issue(uuid, text, text, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public', f);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
      execute pg_catalog.format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
      execute pg_catalog.format('revoke all on function %s from authenticated', f);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
      execute pg_catalog.format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end
$grants$;

-- ── 4. verify ───────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  f text;
  r text;
begin
  foreach f in array array[
    'public.whatsapp_otp_shared_limits(text, text)',
    'public.phone_otp_issue(uuid, text, text, text, text)',
    'public.phone_otp_issue(uuid, text, text, text)',
    'public.pw_reset_issue(uuid, text, text, text, text)',
    'public.pw_reset_issue(uuid, text, text, text)'] loop
    if to_regprocedure(f) is null then
      missing := missing || pg_catalog.format(' %s is missing;', f);
      continue;
    end if;
    if not exists (select 1 from pg_catalog.pg_proc
                    where oid = to_regprocedure(f) and prosecdef and proconfig @> array['search_path=""']) then
      missing := missing || pg_catalog.format(' %s is not SECURITY DEFINER with an empty search_path;', f);
    end if;
    if has_function_privilege('public', f, 'EXECUTE') then
      missing := missing || pg_catalog.format(' PUBLIC may execute %s;', f);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r) and has_function_privilege(r, f, 'EXECUTE') then
        missing := missing || pg_catalog.format(' %s may execute %s;', r, f);
      end if;
    end loop;
  end loop;
  if position('whatsapp_otp_shared_limits' in coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_otp_issue(uuid, text, text, text, text)')), '')) = 0
     or position('whatsapp_otp_shared_limits' in coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_issue(uuid, text, text, text, text)')), '')) = 0 then
    missing := missing || ' an issue function does not apply the shared limits;';
  end if;
  if position('null::text' in coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_otp_issue(uuid, text, text, text)')), '')) = 0
     or position('null::text' in coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_issue(uuid, text, text, text)')), '')) = 0 then
    missing := missing || ' a 4-argument issue function does not forward to its 5-argument twin;';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'phone_otp_challenges' and column_name = 'ip_hash')
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'password_reset_challenges' and column_name = 'ip_hash') then
    missing := missing || ' ip_hash is missing on a code table;';
  end if;
  if missing <> '' then
    raise exception 'l20_whatsapp_otp_limits verify FAILED:%', missing;
  end if;
  raise notice 'l20_whatsapp_otp_limits verify: OK — sign-up and reset codes share per-number (60 s, 5 sent / 10 attempts per 24 h) and per-visitor (10 per hour, 20 per 24 h) limits; failed deliveries skip the cooldowns but count toward the daily caps; service_role only';
end
$verify$;

commit;

-- PostgREST reads the new 5-argument functions only after a schema reload.
notify pgrst, 'reload schema';

select 'l20_whatsapp_otp_limits: shared per-number + per-visitor WhatsApp code limits' as migration, true as ok;
