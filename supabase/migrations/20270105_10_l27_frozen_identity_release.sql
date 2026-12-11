-- =============================================================================
-- Migration: 20270105_10_l27_frozen_identity_release.sql
--            (owner package 12-10, L-27; verify id: l27_frozen_identity_release)
-- =============================================================================
-- SUPERSEDED by 20270107_40_l27_freeze_keeps_identity.sql (owner v3 12-11, L-27
--   reversed): a freeze KEEPS the mobile and the licence number. NEVER re-run
--   this file after 20270107_40 — its trigger and its backfill would release
--   every open admin freeze again. Kept for history and for fresh databases
--   (20270107_40 needs its column and functions).
-- =============================================================================
-- PURPOSE
--   The admin's «حذف» is a 60-day freeze (20261026_70). The frozen account kept
--   its mobile and its licence number reserved, so the same person could not
--   sign up again: the new account was held at /verify-phone for ever
--   (confirmed_phone_taken / trg_phone_verified_unique / the partial unique
--   index profiles_confirmed_phone_unique, 20261208_50), and could not be
--   verified (R6 verified_phone_taken, 20261201_10; the licence index
--   lawyer_profiles_verified_licence_uniq and the registry check's
--   other_verified_claims, 20261122_40 / 20261124_70).
--
--   A partial index cannot read the freeze table, and four rules (plus their
--   app mirrors and the phone sign-in resolver) read the same two columns. So
--   the frozen row stops HOLDING the values, instead of every rule learning to
--   skip it:
--
--   1. account_deletion_requests.released_identity jsonb — what a freeze took
--      off the account: {phone, phone_verified_at, license_number}. null =
--      nothing released (a self freeze, or a row older than this file).
--   2. account_identity_release(user) — moves profiles.phone (and with it
--      phone_verified_at: trg_phone_verified_guard clears it) and
--      lawyer_profiles.license_number into that json and clears them.
--   3. account_identity_reclaim(user, held) — writes them back, the number
--      first and the confirmation second, so the existing guards judge the
--      restore exactly like a new confirmation / verification. A collision
--      (another account took the number or the licence meanwhile) raises
--      23505 with a stable token — ACCOUNT_RESTORE_PHONE_TAKEN or
--      ACCOUNT_RESTORE_LICENCE_TAKEN — and the restore's own transaction rolls
--      back: the request stays, the account stays frozen, no duplicate.
--   4. BEFORE INSERT OR UPDATE trigger trg_account_deletion_requests_identity:
--        an ACTIVE request (requested / purging / blocked) made by the
--        ADMINISTRATION (requested_by = 'admin': the admin's freeze, a self
--        request the admin took over, «حذف نهائي الآن») that has released
--        nothing yet → release;
--        → cancelled (account_deletion_close: the admin's «استعادة») → reclaim;
--        → purged → the json is dropped (the row is kept after the account;
--        the phone and licence are not).
--      A self freeze (the user's own «احذف حسابي») is NOT released: the user
--      restores it himself and keeps signing in by his mobile meanwhile.
--   5. Backfill: the admin freezes already open get the same release.
--   6. Verify block — RAISES unless 1–4 hold.
--
--   NOT here — the e-mail. A frozen account's address is auth.users.email,
--   held by GoTrue itself; no SQL rule reaches it (see the report of L-27).
--
-- ORDER: after 20261026_70 (the table), 20261205_10 (phone_verified_at) and
--   20261208_50. Any time relative to the deploy: the app reads the same
--   columns either way; the deploy of L-27 only words the restore's refusal.
-- DATA: clears profiles.phone / phone_verified_at and
--   lawyer_profiles.license_number of the accounts the ADMIN froze (now and
--   later), keeping them on their deletion request; the admin's «استعادة»
--   puts them back. The final SELECT shows how many accounts were released.
-- SAFE TO RE-RUN: yes (add column if not exists / create or replace / drop
--   trigger if exists; the backfill only touches rows still unreleased).
-- RUN: docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        < supabase/migrations/20270105_10_l27_frozen_identity_release.sql
--   Expect: NOTICE  l27_frozen_identity_release: N admin freeze(s) released now
--           NOTICE  l27_frozen_identity_release verify: OK …   and a row with ok = t.
-- ROLLBACK (puts every held value back first; refuses nothing):
--   begin;
--   drop trigger if exists trg_account_deletion_requests_identity on public.account_deletion_requests;
--   select public.account_identity_reclaim(user_id, released_identity)
--     from public.account_deletion_requests where released_identity is not null;
--   update public.account_deletion_requests set released_identity = null where released_identity is not null;
--   drop function if exists public.account_deletion_identity_hold();
--   drop function if exists public.account_identity_reclaim(uuid, jsonb);
--   drop function if exists public.account_identity_release(uuid);
--   alter table public.account_deletion_requests drop column if exists released_identity;
--   commit;
-- =============================================================================

SET search_path = public, extensions;

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.account_deletion_requests') is null then
    raise exception '20270105_10: public.account_deletion_requests is missing (run 20261026_70_account_deletion.sql first)';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'phone_verified_at') then
    raise exception '20270105_10: profiles.phone_verified_at is missing (run 20261205_10_phone_otp.sql first)';
  end if;
  if to_regprocedure('public.confirmed_phone_guard()') is null then
    raise exception '20270105_10: confirmed_phone_guard() is missing (run 20261208_50_l18_confirmed_phone_unique.sql first)';
  end if;
end
$pre$;

-- ── 1. where the released values wait ───────────────────────────────────────
alter table public.account_deletion_requests add column if not exists released_identity jsonb;

comment on column public.account_deletion_requests.released_identity is
  '20270105_10 (L-27): what an ADMIN freeze took off the account so the same person can sign up again — {phone, phone_verified_at, license_number}. Put back by the admin''s restore (refused on a collision); dropped when the account is purged. null = nothing released.';

-- ── 2. release ──────────────────────────────────────────────────────────────
create or replace function public.account_identity_release(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_held  jsonb := '{}'::jsonb;
  v_phone text;
  v_at    timestamptz;
  v_lic   text;
begin
  if p_user is null then
    return v_held;
  end if;
  select p.phone, p.phone_verified_at into v_phone, v_at from public.profiles p where p.id = p_user;
  if coalesce(pg_catalog.btrim(v_phone), '') <> '' then
    v_held := v_held || pg_catalog.jsonb_build_object('phone', v_phone, 'phone_verified_at', v_at);
    -- trg_phone_verified_guard clears phone_verified_at on a change of number;
    -- it is written here too, so the release never depends on that trigger.
    update public.profiles set phone = null, phone_verified_at = null where id = p_user;
  end if;
  if to_regclass('public.lawyer_profiles') is not null then
    select lp.license_number into v_lic from public.lawyer_profiles lp where lp.user_id = p_user;
    if coalesce(pg_catalog.btrim(v_lic), '') <> '' then
      v_held := v_held || pg_catalog.jsonb_build_object('license_number', v_lic);
      update public.lawyer_profiles set license_number = null where user_id = p_user;
    end if;
  end if;
  return v_held;
end
$fn$;

comment on function public.account_identity_release(uuid) is
  '20270105_10 (L-27): takes the mobile (with its confirmation) and the licence number off a frozen account and returns them as json, for account_deletion_requests.released_identity. Called by trg_account_deletion_requests_identity. service_role only.';

-- ── 3. reclaim ──────────────────────────────────────────────────────────────
create or replace function public.account_identity_reclaim(p_user uuid, p_held jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_phone text := nullif(pg_catalog.btrim(coalesce(p_held->>'phone', '')), '');
  v_at    timestamptz := (p_held->>'phone_verified_at')::timestamptz;
  v_lic   text := nullif(pg_catalog.btrim(coalesce(p_held->>'license_number', '')), '');
begin
  if p_user is null or p_held is null then
    return;
  end if;
  if v_phone is not null then
    begin
      -- the number first (R6, trg_verified_phone_unique, judges a verified
      -- account), then the confirmation (trg_phone_verified_unique and the
      -- partial unique index judge it): two writes, because the guard of
      -- 20261205_10 clears a confirmation written with a change of number.
      -- Only onto an empty number: one an admin set meanwhile is kept.
      update public.profiles set phone = v_phone where id = p_user and phone is null;
      if found and v_at is not null then
        update public.profiles set phone_verified_at = v_at where id = p_user and phone = v_phone;
      end if;
    exception when unique_violation then
      raise exception using errcode = '23505',
        message = 'ACCOUNT_RESTORE_PHONE_TAKEN: another account took this mobile number while the account was frozen — not restored (20270105_10)';
    end;
  end if;
  if v_lic is not null and to_regclass('public.lawyer_profiles') is not null then
    begin
      update public.lawyer_profiles set license_number = v_lic where user_id = p_user and license_number is null;
    exception when unique_violation then
      raise exception using errcode = '23505',
        message = 'ACCOUNT_RESTORE_LICENCE_TAKEN: another verified lawyer took this licence number while the account was frozen — not restored (20270105_10)';
    end;
  end if;
end
$fn$;

comment on function public.account_identity_reclaim(uuid, jsonb) is
  '20270105_10 (L-27): puts released_identity back on a restored account through the existing guards; a collision raises 23505 ACCOUNT_RESTORE_PHONE_TAKEN / ACCOUNT_RESTORE_LICENCE_TAKEN, so the restore rolls back. service_role only.';

-- ── 4. the trigger ──────────────────────────────────────────────────────────
create or replace function public.account_deletion_identity_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.status in ('requested', 'purging', 'blocked') then
    if new.requested_by = 'admin' and new.released_identity is null then
      new.released_identity := public.account_identity_release(new.user_id);
    end if;
  elsif new.status = 'cancelled' then
    if tg_op = 'UPDATE' and old.status is distinct from 'cancelled' and old.released_identity is not null then
      perform public.account_identity_reclaim(new.user_id, old.released_identity);
    end if;
    new.released_identity := null;
  elsif new.status = 'purged' then
    new.released_identity := null;
  end if;
  return new;
end
$fn$;

comment on function public.account_deletion_identity_hold() is
  '20270105_10 (L-27): BEFORE INSERT OR UPDATE on account_deletion_requests (trg_account_deletion_requests_identity) — an active ADMIN request releases the mobile and licence number; cancelled reclaims them (refused on a collision); purged drops them.';

do $g$
declare
  f text;
begin
  foreach f in array array['public.account_identity_release(uuid)', 'public.account_identity_reclaim(uuid, jsonb)',
                           'public.account_deletion_identity_hold()'] loop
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
$g$;

drop trigger if exists trg_account_deletion_requests_identity on public.account_deletion_requests;
create trigger trg_account_deletion_requests_identity
  before insert or update on public.account_deletion_requests
  for each row execute function public.account_deletion_identity_hold();

-- ── 5. backfill: the admin freezes already open ─────────────────────────────
do $bf$
declare
  n integer;
begin
  update public.account_deletion_requests r
     set released_identity = public.account_identity_release(r.user_id)
   where r.status in ('requested', 'purging', 'blocked')
     and r.requested_by = 'admin'
     and r.released_identity is null;
  get diagnostics n = row_count;
  raise notice 'l27_frozen_identity_release: % admin freeze(s) released now', n;
end
$bf$;

-- ── 6. verify ───────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  f text;
  r text;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'account_deletion_requests'
                    and column_name = 'released_identity' and data_type = 'jsonb') then
    missing := missing || ' account_deletion_requests.released_identity (jsonb) is missing;';
  end if;
  foreach f in array array['public.account_identity_release(uuid)', 'public.account_identity_reclaim(uuid, jsonb)',
                           'public.account_deletion_identity_hold()'] loop
    if to_regprocedure(f) is null then
      missing := missing || pg_catalog.format(' %s is missing;', f);
      continue;
    end if;
    if not exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure(f) and prosecdef and proconfig @> array['search_path=""']) then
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
  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.account_deletion_requests'::regclass
                    and t.tgname = 'trg_account_deletion_requests_identity'
                    and not t.tgisinternal and t.tgenabled <> 'D'
                    and t.tgfoid = to_regprocedure('public.account_deletion_identity_hold()')) then
    missing := missing || ' account_deletion_requests has no enabled trg_account_deletion_requests_identity;';
  end if;
  if exists (select 1 from public.account_deletion_requests
              where status in ('requested', 'purging', 'blocked') and requested_by = 'admin' and released_identity is null) then
    missing := missing || ' an open admin freeze has not been released;';
  end if;
  if missing <> '' then
    raise exception 'l27_frozen_identity_release verify FAILED:%', missing;
  end if;
  raise notice 'l27_frozen_identity_release verify: OK — an admin freeze releases the mobile and the licence number; the admin''s restore puts them back or is refused (23505 ACCOUNT_RESTORE_*_TAKEN); a purge drops them';
end
$verify$;

notify pgrst, 'reload schema';

commit;

select '20270105_10 l27 frozen identity release' as migration,
       (select pg_catalog.count(*) from public.account_deletion_requests
         where status in ('requested', 'purging', 'blocked') and released_identity is not null) as admin_freezes_released,
       true as ok;
