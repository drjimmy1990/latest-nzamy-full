-- =============================================================================
-- Migration: 20270113_10_lawyer_no_email_signup.sql
--            (release 18, the optional lawyer e-mail; verify id: lawyer_no_email_signup)
-- =============================================================================
-- PURPOSE
--   A lawyer may sign up without an e-mail. GoTrue still needs one, so the
--   sign-up form sends a random placeholder on the reserved «.invalid» domain
--   (`<uuid>@no-email.invalid`, src/lib/auth/noEmail.ts). GoTrue inserts
--   auth.users, handle_new_user (AFTER INSERT, 20260921_04, unchanged) inserts
--   public.profiles, and this file decides on that profile row:
--
--   1. public.is_no_email(text) → boolean — the rule of isNoEmailAddress
--      (noEmail.ts): trim the address with JavaScript's trim() set (Unicode
--      white space incl. the no-break space U+00A0 and the BOM), take the part
--      after the LAST «@», compare it lower-cased to exactly
--      `no-email.invalid`. NULL / '' / no «@» → false. IMMUTABLE (the
--      lower-casing is done under the "C" collation, so no locale enters it).
--   2. trg_profiles_no_email_signup — BEFORE INSERT on public.profiles. It acts
--      only when the new row's e-mail is the placeholder (every other insert
--      passes untouched). Under the same per-number advisory lock as
--      signup_phone_guard (20261215_41), it requires ALL of:
--        * user_type = 'lawyer' (lawyers only — firms and other cards keep a
--          required e-mail, D-4);
--        * a Saudi mobile (+9665XXXXXXXX; 9665… / 05… accepted) — without one
--          the account could never sign in;
--        * platform_settings 'signup_phone_otp' value.enabled = true (the
--          WhatsApp sign-up switch; a missing row refuses);
--        * no other profile holding that number, confirmed or not, in any of
--          its three stored spellings.
--      Any one missing → raise «no_email_signup_refused: …» (handle_new_user
--      has no EXCEPTION block, so the whole GoTrue sign-up rolls back: no
--      account; the browser only sees GoTrue's generic «Database error saving
--      new user»). Otherwise profiles.email := NULL — every sender reads
--      profiles.email and skips NULL; auth.users keeps the placeholder (the
--      password sign-in by mobile uses it).
--      BEFORE row triggers fire in name order: this one runs before
--      trg_signup_phone_guard, so it takes the lock itself (twice in one
--      transaction is harmless). Two e-mail-less sign-ups with one number at
--      the same moment: the second waits on the lock, then sees the first.
--   2b. trg_profiles_no_email_phone_change — BEFORE UPDATE OF phone on
--      public.profiles (final-review finding 1: the guard above covers INSERT
--      only). When an E-MAIL-LESS account (its auth.users e-mail is the
--      placeholder) changes to a non-empty number, under the same per-number
--      lock, the number (folded to +9665…) must not be held, in any of its
--      three stored spellings, by ANOTHER e-mail-less account that has it
--      UNCONFIRMED — exactly the holder the resolver's unconfirmed case counts
--      (deleted accounts included, as there) — otherwise raise 23505
--      «confirmed_phone_taken: …» (the app's existing matchers answer it with
--      the neutral «phone_taken»: phone-otp «تغيير الرقم» maps any 23505, the
--      profile route maps isConfirmedPhoneDbError → 409). It closes: sign up
--      e-mail-less with a free number, then move (phone-otp, the profile
--      route, or a direct PostgREST PATCH — authenticated holds the column
--      UPDATE grant on profiles.phone, 20261016_02) onto the number an
--      e-mail-less victim holds unconfirmed → the resolver would answer
--      'shared' and the victim (no e-mail, no WhatsApp reset before
--      confirming, D-5) could no longer sign in. Coordinator ruling: ONLY that
--      holder, so a refusal reveals nothing about other holders. NOT refused
--      here: a free number (the only fix for a mistyped one), an unchanged or
--      cleared number, a number an e-mail account holds unconfirmed (the
--      resolver ignores it), a number CONFIRMED elsewhere (the resolver's
--      confirmed search answers its holder first; the app refuses that move
--      before writing — confirmedPhoneTakenElsewhere; no database guard
--      refuses a plain change onto it, 20261208_50 C4), and every move by an
--      account with a real e-mail.
--   3. public.phone_sign_in_target(text) — re-created; the whole body of
--      20261208_20 is carried forward. ONE new case, only after the confirmed
--      search found no account: a profile holding the number UNCONFIRMED whose
--      auth.users e-mail is the placeholder, limit 2, answered only when
--      exactly one exists (two → 'shared'). An e-mail account holding the same
--      number unconfirmed does not count, so it can never lock the e-mail-less
--      lawyer out; an e-mail account that CONFIRMS the number wins (the
--      confirmed search runs first). The deleted / SSO / no-e-mail checks still
--      apply. This is what lets an e-mail-less lawyer who closed the tab before
--      the WhatsApp code sign in with mobile + password and land on
--      /verify-phone.
--      pw_reset_target_by_phone and pw_reset_target are NOT changed (D-5): an
--      unconfirmed number never gets a reset — pw_reset_target still answers
--      no_confirmed_phone for it.
--   4. Verify block — RAISES unless all of the above holds.
--   All four functions: SECURITY DEFINER, empty search_path; no session
--   (anon / authenticated) may execute them; the service role keeps the
--   resolver and is_no_email. Both guards stay VOLATILE: after the lock, the
--   next statement takes a fresh snapshot and sees a first racer's row.
--
-- ⚠ Re-running 20261208_20 after this file puts the old resolver back and the
--   e-mail-less lawyer can no longer sign in by mobile before confirming it.
--   Run this file again after any re-run of 20261208_20.
--
-- ORDER: after 20260921_04 (handle_new_user), 20261205_10 (phone_verified_at,
--   the signup_phone_otp switch), 20261208_20 (the resolver) and 20261215_41
--   (signup_phone_guard, the lock it shares). BEFORE the deploy of release 18:
--   until it runs, a placeholder sign-up would keep the placeholder in
--   profiles.email (the senders refuse it, but the row would be wrong) — so the
--   user runs this first.
-- HOW TO RUN (on the server, from the project folder):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270113_10_lawyer_no_email_signup.sql
--   Expect: NOTICE  lawyer_no_email_signup verify: OK …   and a final row with `t`.
--   Then _verify.sql, block lawyer_no_email_signup.
-- DATA: none. No row is read for change, changed or deleted.
-- SAFE TO RE-RUN: yes (create or replace / drop trigger if exists).
-- ROLLBACK (re-run 20261208_20 for the old resolver):
--   drop trigger if exists trg_profiles_no_email_phone_change on public.profiles;
--   drop function if exists public.profiles_no_email_phone_change();
--   drop trigger if exists trg_profiles_no_email_signup on public.profiles;
--   drop function if exists public.profiles_no_email_signup();
--   -- then run 20261208_20_phone_sign_in_resolver.sql again, and only then:
--   drop function if exists public.is_no_email(text);
-- TESTED: supabase/tests/rls/lawyer_no_email_signup.test.sql (Docker,
--   postgres:16, this file run twice; negative control in its header).
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ────────────────────────────────────────────────────────
do $pre$
declare
  c text;
begin
  if to_regclass('public.profiles') is null or to_regclass('auth.users') is null then
    raise exception '20270113_10: public.profiles / auth.users are missing';
  end if;
  foreach c in array array['email', 'user_type', 'phone', 'phone_verified_at'] loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'profiles' and column_name = c) then
      raise exception '20270113_10: profiles.% is missing (run 20260921_04 and 20261205_10 first)', c;
    end if;
  end loop;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'auth' and table_name = 'users' and column_name = 'email') then
    raise exception '20270113_10: auth.users.email is missing';
  end if;
  if to_regclass('public.platform_settings') is null then
    raise exception '20270113_10: public.platform_settings is missing (the signup_phone_otp switch, 20261205_10)';
  end if;
  if to_regprocedure('public.phone_sign_in_target(text)') is null then
    raise exception '20270113_10: public.phone_sign_in_target(text) is missing (run 20261208_20 first)';
  end if;
end
$pre$;

-- ── 1. the placeholder rule (noEmail.ts isNoEmailAddress) ───────────────────
-- The btrim set is exactly the code points JavaScript's trim() removes
-- (generated from Node: every c with String.fromCodePoint(c).trim() === '').
create or replace function public.is_no_email(p text)
returns boolean
language sql
immutable
parallel safe
security definer
set search_path = ''
as $fn$
  select coalesce(
    pg_catalog.lower(
      pg_catalog.substring(
        pg_catalog.btrim(p, E'\u0009\u000A\u000B\u000C\u000D                  　﻿'),
        '@([^@]*)$')
      collate pg_catalog."C") = 'no-email.invalid',
    false)
$fn$;

comment on function public.is_no_email(text) is
  '20270113_10 (release 18): true when the address is the no-email placeholder — trimmed as JavaScript trim(), the part after the LAST @, lower-cased, equal to no-email.invalid (src/lib/auth/noEmail.ts isNoEmailAddress). NULL / empty → false.';

-- ── 2. the guard on new profiles ────────────────────────────────────────────
create or replace function public.profiles_no_email_signup()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v text;
begin
  if not public.is_no_email(new.email) then
    return new;
  end if;
  -- Must stay VOLATILE: its race safety needs a fresh snapshot after the lock (a second racer then sees the first's row).
  -- one lock per number whatever its spelling (the same key as signup_phone_guard, 20261215_41)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmed_phone:' || pg_catalog.right(pg_catalog.btrim(new.phone), 9), 0));

  if new.user_type is distinct from 'lawyer' then
    raise exception 'no_email_signup_refused: only a lawyer may sign up without an e-mail';
  end if;

  -- fold the three spellings to +9665XXXXXXXX (as confirmed_phone_taken)
  v := pg_catalog.btrim(coalesce(new.phone, ''));
  if v ~ '^9665[0-9]{8}$' then
    v := '+' || v;
  elsif v ~ '^05[0-9]{8}$' then
    v := '+966' || pg_catalog.substr(v, 2);
  end if;
  if v !~ '^\+9665[0-9]{8}$' then
    raise exception 'no_email_signup_refused: a Saudi mobile is required without an e-mail';
  end if;

  -- the WhatsApp sign-up switch (20261205_10); a missing row or a non-true value refuses
  if (select s.value -> 'enabled' from public.platform_settings s where s.key = 'signup_phone_otp')
     is distinct from 'true'::jsonb then
    raise exception 'no_email_signup_refused: the WhatsApp sign-up is off';
  end if;

  -- the number on no other account, confirmed or not (the resolver's three spellings)
  if exists (select 1
               from public.profiles p
              where p.id is distinct from new.id
                and p.phone in (v, pg_catalog.substr(v, 2), '0' || pg_catalog.substr(v, 5))) then
    raise exception 'no_email_signup_refused: this mobile number is already on another account';
  end if;

  new.email := null;
  return new;
end
$fn$;

comment on function public.profiles_no_email_signup() is
  '20270113_10 (release 18): BEFORE INSERT on profiles (trg_profiles_no_email_signup) — a profile whose e-mail is the no-email placeholder is allowed only for a lawyer with a Saudi mobile no other account holds, while signup_phone_otp is on; it is stored with email NULL. Otherwise raises no_email_signup_refused (the sign-up rolls back). Other inserts are untouched.';

drop trigger if exists trg_profiles_no_email_signup on public.profiles;
create trigger trg_profiles_no_email_signup
  before insert on public.profiles
  for each row execute function public.profiles_no_email_signup();

-- ── 2b. the guard on a change of number ─────────────────────────────────────
create or replace function public.profiles_no_email_phone_change()
returns trigger
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v text;
begin
  -- the number did not change, or was cleared: nothing to guard
  if new.phone is not distinct from old.phone or coalesce(pg_catalog.btrim(new.phone), '') = '' then
    return new;
  end if;
  -- only an e-mail-less account (its GoTrue address is the no-email placeholder)
  if not exists (select 1 from auth.users u where u.id = new.id and public.is_no_email(u.email)) then
    return new;
  end if;
  -- Must stay VOLATILE: its race safety needs a fresh snapshot after the lock (a second racer then sees the first's row).
  -- one lock per number whatever its spelling (the same key as the sign-up guard above and signup_phone_guard)
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmed_phone:' || pg_catalog.right(pg_catalog.btrim(new.phone), 9), 0));

  -- fold the three spellings to +9665XXXXXXXX, as the sign-up guard does
  v := pg_catalog.btrim(new.phone);
  if v ~ '^9665[0-9]{8}$' then
    v := '+' || v;
  elsif v ~ '^05[0-9]{8}$' then
    v := '+966' || pg_catalog.substr(v, 2);
  end if;

  -- refused only when ANOTHER e-mail-less account holds it UNCONFIRMED, in any of its three
  -- spellings: the one holder the resolver's unconfirmed case counts (deleted ones too), so a
  -- second one would make it answer 'shared'. Other holders are not revealed by this guard.
  -- (A value that is not a Saudi mobile is compared as written; the E.164 CHECK refuses it anyway.)
  if exists (select 1
               from public.profiles p
              where p.id <> new.id
                and p.phone_verified_at is null
                and (p.phone = v
                     or (v ~ '^\+9665[0-9]{8}$'
                         and p.phone in (pg_catalog.substr(v, 2), '0' || pg_catalog.substr(v, 5))))
                and exists (select 1 from auth.users u where u.id = p.id and public.is_no_email(u.email))) then
    raise exception 'confirmed_phone_taken: this mobile number is already on another account (two e-mail-less accounts cannot share it)'
      using errcode = '23505', constraint = 'no_email_phone_unique';
  end if;
  return new;
end
$fn$;

comment on function public.profiles_no_email_phone_change() is
  '20270113_10 (release 18, final-review finding 1): BEFORE UPDATE OF phone on profiles (trg_profiles_no_email_phone_change) — an e-mail-less account (auth.users e-mail is the no-email placeholder) may not move onto a number another e-mail-less account holds UNCONFIRMED (+9665… / 9665… / 05… alike) — the one holder the sign-in resolver''s unconfirmed case counts; raises 23505 confirmed_phone_taken. Other holders are not revealed; unchanged, cleared and free numbers pass; accounts with a real e-mail are untouched. Under the per-number advisory lock; must stay VOLATILE.';

drop trigger if exists trg_profiles_no_email_phone_change on public.profiles;
create trigger trg_profiles_no_email_phone_change
  before update of phone on public.profiles
  for each row execute function public.profiles_no_email_phone_change();

-- ── 3. the resolver: one new case after the confirmed search ────────────────
create or replace function public.phone_sign_in_target(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_phone text := pg_catalog.btrim(coalesce(p_phone, ''));
  v_ids   uuid[];
  v_user  jsonb;
begin
  if v_phone !~ '^\+9665[0-9]{8}$' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'bad_number');
  end if;

  -- At most two rows are read: one is an answer, two is "shared".
  select pg_catalog.array_agg(m.id) into v_ids
    from (select p.id
            from public.profiles p
           where p.phone_verified_at is not null
             and p.phone in (v_phone,
                             pg_catalog.substr(v_phone, 2),
                             '0' || pg_catalog.substr(v_phone, 5))
           limit 2) m;

  -- 20270113_10 (release 18): nobody has it confirmed — an e-mail-less account
  -- (its GoTrue address is the no-email placeholder) that holds it UNCONFIRMED
  -- answers, so the lawyer who closed the tab before the WhatsApp code can
  -- still sign in and confirm it. E-mail accounts holding it unconfirmed do not
  -- count; an account that confirms it wins above.
  if coalesce(pg_catalog.array_length(v_ids, 1), 0) = 0 then
    select pg_catalog.array_agg(m.id) into v_ids
      from (select p.id
              from public.profiles p
              join auth.users u on u.id = p.id
             where p.phone_verified_at is null
               and p.phone in (v_phone,
                               pg_catalog.substr(v_phone, 2),
                               '0' || pg_catalog.substr(v_phone, 5))
               and public.is_no_email(u.email)
             limit 2) m;
  end if;

  if coalesce(pg_catalog.array_length(v_ids, 1), 0) = 0 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'no_account');
  end if;
  if pg_catalog.array_length(v_ids, 1) > 1 then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'shared');
  end if;

  -- to_jsonb keeps this readable whichever optional GoTrue columns exist.
  select pg_catalog.to_jsonb(u.*) into v_user from auth.users u where u.id = v_ids[1];
  if v_user is null or (v_user ->> 'deleted_at') is not null then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'no_account');
  end if;
  -- An SSO row cannot sign in with a password, and its address may also
  -- belong to a separate non-SSO row: never hand it out.
  if coalesce((v_user ->> 'is_sso_user')::boolean, false) then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'sso');
  end if;
  if coalesce(v_user ->> 'email', '') = '' then
    return pg_catalog.jsonb_build_object('ok', false, 'reason', 'no_email');
  end if;

  return pg_catalog.jsonb_build_object('ok', true, 'user_id', v_ids[1], 'email', v_user ->> 'email');
end
$fn$;

comment on function public.phone_sign_in_target(text) is
  '20261208_20 (batch l18) + 20270113_10 (release 18): {ok, user_id, email} when exactly one account has this Saudi mobile (E.164) confirmed (profiles.phone + phone_verified_at) — or, when none has, exactly one e-mail-less account (auth.users.email is the no-email placeholder) holds it unconfirmed — and that account is not deleted / SSO; otherwise {ok: false}. The reason is for tests only — the app never returns it. service_role only.';

-- ── grants ──────────────────────────────────────────────────────────────────
do $grants$
declare
  f text;
begin
  foreach f in array array[
    'public.is_no_email(text)',
    'public.profiles_no_email_signup()',
    'public.profiles_no_email_phone_change()',
    'public.phone_sign_in_target(text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  execute 'grant execute on function public.is_no_email(text) to service_role';
  execute 'grant execute on function public.phone_sign_in_target(text) to service_role';
end
$grants$;

-- ── 4. verify — raises, so a half-applied file cannot look successful ───────
do $verify$
declare
  missing text := '';
  f text;
  v_guard text;
  v_move text;
  v_resolver text;
begin
  foreach f in array array[
    'public.is_no_email(text)',
    'public.profiles_no_email_signup()',
    'public.profiles_no_email_phone_change()',
    'public.phone_sign_in_target(text)'] loop
    if to_regprocedure(f) is null then
      raise exception 'lawyer_no_email_signup verify FAILED: % is missing', f;
    end if;
    if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      missing := missing || pg_catalog.format(' a session may execute %s;', f);
    end if;
    if not exists (select 1 from pg_catalog.pg_proc
                    where oid = to_regprocedure(f) and prosecdef and proconfig @> array['search_path=""']) then
      missing := missing || pg_catalog.format(' %s is not SECURITY DEFINER with an empty search_path;', f);
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.phone_sign_in_target(text)', 'EXECUTE') then
    missing := missing || ' service_role cannot execute phone_sign_in_target;';
  end if;

  -- the rule, as noEmail.ts answers it
  if not (public.is_no_email('a@no-email.invalid')
          and public.is_no_email('a@b@no-email.invalid')
          and public.is_no_email('A@No-Email.Invalid')
          and public.is_no_email(E' a@no-email.invalid ')
          and not public.is_no_email('a@no-email.invalid.com')
          and not public.is_no_email('a@x-no-email.invalid')
          and not public.is_no_email('')
          and not public.is_no_email(null)) then
    missing := missing || ' is_no_email does not answer as isNoEmailAddress;';
  end if;

  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.profiles'::regclass and tgname = 'trg_profiles_no_email_signup'
                    and tgenabled <> 'D' and not tgisinternal and (tgtype & 7) = 7
                    and tgfoid = to_regprocedure('public.profiles_no_email_signup()')) then
    missing := missing || ' trg_profiles_no_email_signup is not a BEFORE INSERT row trigger on public.profiles;';
  end if;

  v_guard := pg_catalog.pg_get_functiondef('public.profiles_no_email_signup()'::regprocedure);
  if position('pg_advisory_xact_lock' in v_guard) = 0
     or position('pg_advisory_xact_lock' in v_guard) > position('no_email_signup_refused' in v_guard) then
    missing := missing || ' the guard does not take the per-number lock before its checks;';
  end if;

  -- the guard on a change of number: a BEFORE UPDATE row trigger (19 = ROW | BEFORE | UPDATE)
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.profiles'::regclass and tgname = 'trg_profiles_no_email_phone_change'
                    and tgenabled <> 'D' and not tgisinternal and (tgtype & 19) = 19
                    and tgfoid = to_regprocedure('public.profiles_no_email_phone_change()')) then
    missing := missing || ' trg_profiles_no_email_phone_change is not a BEFORE UPDATE row trigger on public.profiles;';
  end if;
  v_move := pg_catalog.pg_get_functiondef('public.profiles_no_email_phone_change()'::regprocedure);
  if position('pg_advisory_xact_lock' in v_move) = 0
     or position('pg_advisory_xact_lock' in v_move) > position('confirmed_phone_taken' in v_move)
     or position('public.is_no_email(' in v_move) = 0
     or position('23505' in v_move) = 0 then
    missing := missing || ' the phone-change guard does not take the per-number lock before refusing 23505 confirmed_phone_taken for an e-mail-less account;';
  end if;

  v_resolver := pg_catalog.pg_get_functiondef('public.phone_sign_in_target(text)'::regprocedure);
  if position('public.is_no_email(' in v_resolver) = 0 then
    missing := missing || ' phone_sign_in_target lacks the e-mail-less unconfirmed case;';
  end if;
  if position('''shared''' in v_resolver) = 0 or position('phone_verified_at is not null' in v_resolver) = 0 then
    missing := missing || ' phone_sign_in_target lost the exactly-one rule;';
  end if;

  if missing <> '' then
    raise exception 'lawyer_no_email_signup verify FAILED:%', missing;
  end if;
  raise notice 'lawyer_no_email_signup verify: OK — a placeholder sign-up is a lawyer with a free Saudi mobile while signup_phone_otp is on (profiles.email NULL); an e-mail-less account cannot change onto a number another e-mail-less account holds unconfirmed; an e-mail-less unconfirmed mobile signs in; all service_role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20270113_10 lawyer_no_email_signup' as migration, true as ok;
