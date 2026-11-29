-- =============================================================================
-- Migration: 20261215_41_l20_signup_phone_guard.sql
--            (batch l20-sec, verify id: l20_signup_phone_guard)
-- =============================================================================
-- PURPOSE (owner live test 29 Nov 2026, LIVE-29-01 part 1)
--
--   Three accounts were found holding the same Saudi mobile: the sign-up form
--   creates the account (GoTrue → handle_new_user → profiles) before any
--   WhatsApp code, and 20261208_50 only refuses a second CONFIRMATION. Now a
--   NEW account cannot be created with a mobile that is
--     (a) confirmed on another account (profiles.phone + phone_verified_at;
--         +9665… / 9665… / 05… alike — public.confirmed_phone_taken), or
--     (b) reserved: held unconfirmed by another account that has a WhatsApp
--         code out for it right now (open, not a failed delivery, not
--         expired — 10 minutes).
--   An unconfirmed number with no code out is NOT reserved: typing someone
--   else's number on a form must not lock that person out.
--
--   1. public.signup_phone_unavailable(p_user, p_phone) → boolean — the one
--      rule, used by the trigger below and by the app's check before the
--      sign-up form sends anything (POST /api/v1/auth/signup-phone-check,
--      behind Turnstile and a per-visitor limit). service_role only.
--   2. trg_signup_phone_guard — BEFORE INSERT on public.profiles: refuses
--      (errcode 23505, message «signup_phone_unavailable…») a new profile
--      whose phone is unavailable. handle_new_user (AFTER INSERT on
--      auth.users, no EXCEPTION block) inserts the profile WITH the phone, so
--      the refusal rolls back the whole sign-up: no account is created. This
--      holds for any caller of GoTrue, not only the site's forms. Existing
--      rows are never touched (INSERT only).
--   3. Verify block — RAISES unless all of the above holds.
--
-- DATA: none. No row is read for change, changed or deleted.
-- ORDER: after 20261205_10 (phone_otp_challenges, phone_verified_at) and
--   20261208_50 (confirmed_phone_taken). Before or after the deploy: before
--   the deploy the form simply skips its early check (the route answers
--   «unavailable» and the form goes on), and the database refuses anyway.
-- HOW TO RUN (on the server, from the project folder):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_41_l20_signup_phone_guard.sql
--   Expect: NOTICE  l20_signup_phone_guard verify: OK …   and a final row with `t`.
-- SAFE TO RE-RUN: yes (create or replace / drop trigger if exists).
-- ROLLBACK:
--   drop trigger if exists trg_signup_phone_guard on public.profiles;
--   drop function if exists public.signup_phone_guard();
--   drop function if exists public.signup_phone_unavailable(uuid, text);
-- TESTED: supabase/tests/rls/l20_signup_phone_guard.test.sql (Docker,
--   postgres:16, this file run twice; negative control in its header).
-- =============================================================================

set lock_timeout = '10s';

begin;

set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.profiles') is null or to_regclass('public.phone_otp_challenges') is null then
    raise exception '20261215_41: public.profiles / public.phone_otp_challenges are missing (run 20261205_10 first)';
  end if;
  if to_regprocedure('public.confirmed_phone_taken(uuid, text)') is null then
    raise exception '20261215_41: public.confirmed_phone_taken is missing (run 20261208_50 first)';
  end if;
end
$pre$;

-- ── 1. the rule ─────────────────────────────────────────────────────────────
create or replace function public.signup_phone_unavailable(p_user uuid, p_phone text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v text := pg_catalog.btrim(coalesce(p_phone, ''));
begin
  if v = '' then
    return false;
  end if;
  if public.confirmed_phone_taken(p_user, v) then
    return true;
  end if;
  -- fold the three spellings to +9665XXXXXXXX (as confirmed_phone_taken)
  if v ~ '^9665[0-9]{8}$' then
    v := '+' || v;
  elsif v ~ '^05[0-9]{8}$' then
    v := '+966' || pg_catalog.substr(v, 2);
  end if;
  if v !~ '^\+9665[0-9]{8}$' then
    return false;
  end if;
  -- reserved: another account holds it unconfirmed with a live code out
  return exists (
    select 1
      from public.profiles p
      join public.phone_otp_challenges c on c.user_id = p.id
     where p.id is distinct from p_user
       and p.phone_verified_at is null
       and p.phone in (v, pg_catalog.substr(v, 2), '0' || pg_catalog.substr(v, 5))
       and c.consumed_at is null
       and c.delivery <> 'failed'
       and c.expires_at > pg_catalog.now());
end
$fn$;

comment on function public.signup_phone_unavailable(uuid, text) is
  '20261215_41 (LIVE-29-01): this mobile may not open a NEW account — confirmed on another account (confirmed_phone_taken), or held unconfirmed by another account with an open WhatsApp code right now. service_role only.';

-- ── 2. the guard on new profiles ────────────────────────────────────────────
create or replace function public.signup_phone_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if coalesce(pg_catalog.btrim(new.phone), '') = '' then
    return new;
  end if;
  -- one lock per number whatever its spelling (the same key as 20261208_50)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmed_phone:' || pg_catalog.right(pg_catalog.btrim(new.phone), 9), 0));
  if public.signup_phone_unavailable(new.id, new.phone) then
    raise exception 'signup_phone_unavailable: this mobile number is already used on another account'
      using errcode = '23505', constraint = 'signup_phone_unavailable';
  end if;
  return new;
end
$fn$;

comment on function public.signup_phone_guard() is
  '20261215_41 (LIVE-29-01): BEFORE INSERT on profiles (trg_signup_phone_guard) — refuses (23505 signup_phone_unavailable) a new profile whose phone is unavailable; the sign-up rolls back with it.';

do $g$
declare
  f text;
begin
  foreach f in array array['public.signup_phone_unavailable(uuid, text)', 'public.signup_phone_guard()'] loop
    execute pg_catalog.format('revoke all on function %s from public', f);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
      execute pg_catalog.format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
      execute pg_catalog.format('revoke all on function %s from authenticated', f);
    end if;
  end loop;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.signup_phone_unavailable(uuid, text) to service_role';
  end if;
end
$g$;

drop trigger if exists trg_signup_phone_guard on public.profiles;
create trigger trg_signup_phone_guard
  before insert on public.profiles
  for each row execute function public.signup_phone_guard();

-- ── 3. verify ───────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  f text;
  r text;
begin
  foreach f in array array['public.signup_phone_unavailable(uuid, text)', 'public.signup_phone_guard()'] loop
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
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.profiles'::regclass and tgname = 'trg_signup_phone_guard'
                    and tgenabled <> 'D' and not tgisinternal
                    and tgfoid = to_regprocedure('public.signup_phone_guard()')) then
    missing := missing || ' trg_signup_phone_guard is not on public.profiles;';
  end if;
  if missing <> '' then
    raise exception 'l20_signup_phone_guard verify FAILED:%', missing;
  end if;
  raise notice 'l20_signup_phone_guard verify: OK — a new account cannot take a mobile confirmed on another account or reserved by a live WhatsApp code; existing rows untouched';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select 'l20_signup_phone_guard: no new account with a confirmed or reserved mobile' as migration, true as ok;
