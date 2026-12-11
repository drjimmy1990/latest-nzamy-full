-- =============================================================================
-- Migration: 20270107_40_l27_freeze_keeps_identity.sql
--            (owner package v3 12-11, L-27 reversed; verify id: l27rev_freeze_keeps_identity)
-- =============================================================================
-- PURPOSE
--   The owner's v3 decision (11 Dec 2026) reverses L-27: an admin freeze KEEPS
--   the account's e-mail, mobile and licence number reserved; only the
--   permanent delete frees them (the purge's deleteUser — profiles and
--   lawyer_profiles cascade with auth.users; L-21 removes the licence photos).
--   A freeze must not free them.
--
--   20270105_10 had an ACTIVE request made by the administration move
--   profiles.phone (with phone_verified_at) and lawyer_profiles.license_number
--   onto account_deletion_requests.released_identity, and its backfill did so
--   for the admin freezes already open. This file:
--
--   1. replaces account_deletion_identity_hold() — the function of the trigger
--      trg_account_deletion_requests_identity — WITHOUT the release: no active
--      request (admin or self) releases anything again. Kept:
--        → cancelled, from a row that still holds a released_identity →
--          account_identity_reclaim (the admin's «استعادة» gives back what was
--          taken; a collision still raises 23505 ACCOUNT_RESTORE_PHONE_TAKEN /
--          ACCOUNT_RESTORE_LICENCE_TAKEN and the restore rolls back);
--        → purged → the json is dropped.
--   2. gives back every OPEN request (requested / purging / blocked) that still
--      holds a released_identity: account_identity_reclaim writes the mobile,
--      its confirmation and the licence back onto the account (the existing
--      guards judge it), the freeze stays, the json is nulled. One row at a
--      time, each atomic. A row is SKIPPED — it keeps its json, its account is
--      left exactly as it was, and the file still commits — when:
--        ACCOUNT_RESTORE_PHONE_TAKEN   another account confirmed the mobile
--                                      (or a verified one uses it) meanwhile;
--        ACCOUNT_RESTORE_LICENCE_TAKEN another lawyer was verified on the licence;
--        SLOT_REFILLED                 the account already has another mobile /
--                                      licence (the reclaim writes only onto an
--                                      empty slot), so not everything came back;
--        OTHER                         any other refusal.
--      Each skip is a NOTICE with the request id and the token only (no
--      personal data). The admin's «استعادة» or a purge resolves such a row;
--      until then it is listed by _verify (l27rev_freeze_keeps_identity = f).
--   3. leaves the column and the two functions in place: rows still holding a
--      json and the cancel path need them. Their comments now say that the
--      freeze no longer calls them.
--   4. admin_user_frozen(profiles) — a PostgREST computed field (the pattern
--      of 20261224_50's admin_user_status_key): true while the account has an
--      open deletion request (requested / purging / blocked = frozen). The
--      admin users list's «المجمَّدون» (owner's L-27 request) filters on it
--      (GET /api/v1/admin/users?frozen=1). STABLE SECURITY DEFINER, empty
--      search_path, service role only — a signed-in user cannot ask it about
--      an account he can see.
--   5. verify block — RAISES unless the trigger function no longer releases,
--      still reclaims, is bound and enabled, the grants are unchanged, and
--      admin_user_frozen is in place.
--
-- NEVER re-run 20270105_10 after this file: it would put the release back and
--   its backfill would release every open admin freeze again.
--
-- ORDER: after 20270105_10 (it refuses to run before it). Any time relative to
--   the deploy: the app reads the same columns either way; until it runs, only
--   «المجمَّدون» answers «needs a database update» (503).
-- DATA: writes profiles.phone / phone_verified_at and
--   lawyer_profiles.license_number back onto the frozen accounts that
--   20270105_10 released (only onto empty slots, through the guards), and nulls
--   their released_identity. The final SELECT counts what is left.
-- SAFE TO RE-RUN: yes (create or replace / drop trigger if exists; the
--   give-back only touches rows that still hold a json — a skipped row is
--   tried, and NOTICEd, again).
-- BEFORE RUNNING on production: the read-only collision count in the l27rev
--   report (counts only).
-- RUN: docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        < supabase/migrations/20270107_40_l27_freeze_keeps_identity.sql
--   Expect: NOTICE  l27rev_freeze_keeps_identity: N frozen account(s) given back …, M skipped
--           (one «request … NOT given back (TOKEN …)» NOTICE per skipped row)
--           NOTICE  l27rev_freeze_keeps_identity verify: OK …   and a row with ok = t.
-- ROLLBACK (only on an owner decision — it puts the L-27 release back and
--   re-releases every open admin freeze at once, through 20270105_10's backfill):
--   run 20270105_10 again;
--   drop function if exists public.admin_user_frozen(public.profiles);
-- =============================================================================

SET search_path = public, extensions;

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.account_deletion_requests') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'account_deletion_requests'
                       and column_name = 'released_identity') then
    raise exception '20270107_40: account_deletion_requests.released_identity is missing (run 20270105_10_l27_frozen_identity_release.sql first)';
  end if;
  if to_regprocedure('public.account_identity_reclaim(uuid, jsonb)') is null
     or to_regprocedure('public.account_identity_release(uuid)') is null
     or to_regprocedure('public.account_deletion_identity_hold()') is null then
    raise exception '20270107_40: the functions of 20270105_10 are missing (run 20270105_10_l27_frozen_identity_release.sql first)';
  end if;
end
$pre$;

-- ── 1. the trigger function, without the release ────────────────────────────
-- (FIRST: the give-back below updates active rows; the old function would
-- release them again on that very update.)
create or replace function public.account_deletion_identity_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  -- An active request (requested / purging / blocked) holds nothing: the
  -- frozen account keeps its mobile and licence until it is deleted.
  if new.status = 'cancelled' then
    -- a row released before 20270107_40: the restore gives the values back
    -- (refused, 23505 ACCOUNT_RESTORE_*_TAKEN, when another account took one)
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
  '20270107_40 (owner v3, L-27 reversed): BEFORE INSERT OR UPDATE on account_deletion_requests (trg_account_deletion_requests_identity). A freeze no longer releases anything (20270105_10 did, for admin requests). Kept for rows released before: cancelled reclaims released_identity (refused 23505 ACCOUNT_RESTORE_*_TAKEN on a collision); purged drops it.';

comment on function public.account_identity_release(uuid) is
  '20270105_10 (L-27): took the mobile (with its confirmation) and the licence number off a frozen account. No longer called on freeze since 20270107_40 (owner v3: a freeze keeps them reserved). Kept for history; service_role only.';

comment on function public.account_identity_reclaim(uuid, jsonb) is
  '20270105_10 (L-27): puts a released_identity back through the existing guards; a collision raises 23505 ACCOUNT_RESTORE_PHONE_TAKEN / ACCOUNT_RESTORE_LICENCE_TAKEN. Not reached by a freeze since 20270107_40: called by the cancel of a row released before it, and by 20270107_40''s give-back. service_role only.';

comment on column public.account_deletion_requests.released_identity is
  '20270105_10 (L-27): what an admin freeze took off the account — {phone, phone_verified_at, license_number}. No longer written on freeze since 20270107_40 (owner v3: a freeze keeps them); 20270107_40 gave the open ones back. A row still holding one was skipped there (collision): the admin''s restore puts it back (or is refused), a purge drops it. null = nothing held.';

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

-- ── 2. give back what 20270105_10 released ──────────────────────────────────
do $give$
declare
  r       record;
  v_phone text;
  v_lic   text;
  v_token text;
  n_back  integer := 0;
  n_skip  integer := 0;
begin
  for r in
    select d.id, d.user_id, d.released_identity as held
      from public.account_deletion_requests d
     where d.status in ('requested', 'purging', 'blocked')
       and d.released_identity is not null
     order by d.requested_at, d.id
       for update
  loop
    v_phone := nullif(pg_catalog.btrim(coalesce(r.held->>'phone', '')), '');
    v_lic   := nullif(pg_catalog.btrim(coalesce(r.held->>'license_number', '')), '');
    begin
      perform public.account_identity_reclaim(r.user_id, r.held);
      -- the reclaim writes only onto an EMPTY slot: everything held must be on
      -- the account now, or the row is skipped whole (this block rolls back)
      if (v_phone is not null
          and not exists (select 1 from public.profiles p
                           where p.id = r.user_id and p.phone = v_phone
                             and (r.held->>'phone_verified_at' is null or p.phone_verified_at is not null)))
         or (v_lic is not null and to_regclass('public.lawyer_profiles') is not null
             and not exists (select 1 from public.lawyer_profiles lp
                              where lp.user_id = r.user_id and lp.license_number = v_lic)) then
        raise exception using errcode = 'P0001', message = 'L27REV_SLOT_REFILLED';
      end if;
      update public.account_deletion_requests set released_identity = null where id = r.id;
      n_back := n_back + 1;
    exception when others then
      v_token := case
        when sqlerrm like 'ACCOUNT_RESTORE_PHONE_TAKEN%'   then 'ACCOUNT_RESTORE_PHONE_TAKEN'
        when sqlerrm like 'ACCOUNT_RESTORE_LICENCE_TAKEN%' then 'ACCOUNT_RESTORE_LICENCE_TAKEN'
        when sqlerrm like 'L27REV_SLOT_REFILLED%'          then 'SLOT_REFILLED'
        else 'OTHER'
      end;
      n_skip := n_skip + 1;
      raise notice 'l27rev_freeze_keeps_identity: request % NOT given back (% / SQLSTATE %) — it keeps released_identity, its account is unchanged; resolve it by hand',
        r.id, v_token, sqlstate;
    end;
  end loop;
  raise notice 'l27rev_freeze_keeps_identity: % frozen account(s) given back their mobile / licence, % skipped', n_back, n_skip;
end
$give$;

-- ── 3. «المجمَّدون»: the admin list's computed field ─────────────────────────
create or replace function public.admin_user_frozen(p public.profiles)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (select 1 from public.account_deletion_requests r
                  where r.user_id = p.id and r.status in ('requested', 'purging', 'blocked'))
$fn$;

comment on function public.admin_user_frozen(public.profiles) is
  '20270107_40 (owner L-27, kept by v3): the admin users list''s «المجمَّدون» — true while the account has an open deletion request (requested / purging / blocked). A PostgREST computed field; service role only.';

do $priv$
begin
  revoke all on function public.admin_user_frozen(public.profiles) from public;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    revoke all on function public.admin_user_frozen(public.profiles) from anon;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    revoke all on function public.admin_user_frozen(public.profiles) from authenticated;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    grant execute on function public.admin_user_frozen(public.profiles) to service_role;
  end if;
end
$priv$;

-- ── 4. verify ───────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  f       text;
  r       text;
  v_src   text;
  v_left  integer;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'account_deletion_requests'
                    and column_name = 'released_identity' and data_type = 'jsonb') then
    missing := missing || ' account_deletion_requests.released_identity (jsonb) is missing;';
  end if;
  select p.prosrc into v_src from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_deletion_identity_hold()');
  if v_src is null then
    missing := missing || ' account_deletion_identity_hold() is missing;';
  else
    if pg_catalog.strpos(v_src, 'account_identity_release') > 0 then
      missing := missing || ' account_deletion_identity_hold() still releases on freeze;';
    end if;
    if pg_catalog.strpos(v_src, 'account_identity_reclaim') = 0 then
      missing := missing || ' account_deletion_identity_hold() no longer reclaims on cancel;';
    end if;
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
  f := 'public.admin_user_frozen(public.profiles)';
  if to_regprocedure(f) is null then
    missing := missing || pg_catalog.format(' %s is missing;', f);
  else
    if not exists (select 1 from pg_catalog.pg_proc where oid = to_regprocedure(f)
                      and prosecdef and provolatile = 's' and proconfig @> array['search_path=""']) then
      missing := missing || pg_catalog.format(' %s is not a STABLE SECURITY DEFINER with an empty search_path;', f);
    end if;
    if has_function_privilege('public', f, 'EXECUTE') then
      missing := missing || pg_catalog.format(' PUBLIC may execute %s;', f);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r) and has_function_privilege(r, f, 'EXECUTE') then
        missing := missing || pg_catalog.format(' %s may execute %s;', r, f);
      end if;
    end loop;
  end if;
  if missing <> '' then
    raise exception 'l27rev_freeze_keeps_identity verify FAILED:%', missing;
  end if;
  select pg_catalog.count(*) into v_left from public.account_deletion_requests
   where status in ('requested', 'purging', 'blocked') and released_identity is not null;
  raise notice 'l27rev_freeze_keeps_identity verify: OK — a freeze keeps the mobile and the licence number; the restore of a row released before still reclaims (or is refused, 23505 ACCOUNT_RESTORE_*_TAKEN); a purge drops the json; admin_user_frozen is in place. % open request(s) still hold a released identity (the skipped rows above)', v_left;
end
$verify$;

notify pgrst, 'reload schema';

commit;

select '20270107_40 l27 freeze keeps identity' as migration,
       (select pg_catalog.count(*) from public.account_deletion_requests
         where status in ('requested', 'purging', 'blocked') and released_identity is not null) as open_requests_still_released,
       true as ok;
