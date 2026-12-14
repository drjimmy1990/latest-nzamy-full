-- lawyer_no_email_signup.test.sql — proves 20270113_10 (release 18, the
-- optional lawyer e-mail): a sign-up whose GoTrue address is the no-email
-- placeholder (<uuid>@no-email.invalid) is allowed only for a lawyer, with a
-- Saudi mobile no other account holds, while the WhatsApp sign-up switch is
-- on; its profile keeps e-mail NULL; and the mobile + password sign-in finds
-- that account before its mobile is confirmed. N16 (final-review finding 1,
-- narrowed by the coordinator's ruling): a CHANGE of number cannot move an
-- e-mail-less account onto a number ANOTHER e-mail-less account holds
-- UNCONFIRMED (trg_profiles_no_email_phone_change, 23505
-- confirmed_phone_taken) — on the service path and from the account's own
-- session (the PostgREST PATCH); a free number, an unchanged number, a number
-- an e-mail account holds unconfirmed, a number confirmed elsewhere (no
-- database guard refuses a plain change onto it; the resolver still answers
-- its confirmed holder) and every e-mail account's move still pass.
--
-- The real sign-up path runs: insert auth.users → on_auth_user_created →
-- handle_new_user (20260921_04) → insert public.profiles → the BEFORE INSERT
-- triggers in name order (trg_profiles_no_email_signup before
-- trg_signup_phone_guard, both in the chain).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). 20270113_10
-- runs TWICE. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_lawyer_profiles_live.sql \
--     $R/prelude_signup_metadata_live.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql \
--     $R/prelude_l18_signup.sql \
--     $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_l17_pwreset.sql $M/20261207_10_password_reset_whatsapp.sql \
--     $M/20261208_20_phone_sign_in_resolver.sql \
--     $M/20261208_50_l18_confirmed_phone_unique.sql \
--     $M/20261215_41_l20_signup_phone_guard.sql \
--     $M/20270113_10_lawyer_no_email_signup.sql $M/20270113_10_lawyer_no_email_signup.sql \
--     $R/lawyer_no_email_signup.test.sql
--   Expect from each run of 20270113_10: «lawyer_no_email_signup verify: OK …»,
--   then every N* PASS and «lawyer_no_email_signup: ALL PASS».
--   Also once with $R/prelude_prod_search_path.sql as the FIRST file.
-- Why each link:
--   prelude_lawyer_profiles_live   lawyer_profiles.is_accepting_clients (the
--       lawyer branch of handle_new_user writes it); first, before the
--       sign-up trigger exists.
--   prelude_signup_metadata_live + 20260921_04 + prelude_l18_signup   the
--       real handle_new_user, wired to auth.users (on_auth_user_created).
--   prelude_l15_phone_otp + 20261205_10   phone_verified_at, the
--       signup_phone_otp switch (and its enabled_at stamp), the OTP codes.
--   prelude_l17_pwreset + 20261207_10 + 20261208_20   pw_reset_target and the
--       resolver this migration re-creates.
--   20261208_50 + 20261215_41   the live neighbours on profiles
--       (trg_phone_verified_unique, trg_signup_phone_guard).
-- NEGATIVE CONTROL (must FAIL): drop the two 20270113_10 lines →
--   «N1 the placeholder lawyer's profile keeps e-mail NULL FAIL: got
--   …@no-email.invalid, want <null>».
-- NEGATIVE CONTROL 2 (must FAIL): add $R/sabotage_no_email_phone_change.sql
--   after the two 20270113_10 lines → «N16a an e-mail-less account moving onto
--   a number another e-mail-less account holds unconfirmed is refused (23505)
--   FAIL: got ok, want refused:23505:confirmed_phone_taken».
-- Synthetic fixtures only (no real numbers or addresses). Every assertion RAISES on failure.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
  raise notice '% PASS: %', label, got;
end $$;
-- 'ok', or 'refused:' + the start of the error message (the guard's id).
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return 'refused:' || split_part(sqlerrm, ':', 1);
end $$;
-- The same, with the SQLSTATE too: 'refused:23505:confirmed_phone_taken' (the
-- phone-change guard) is told apart from a grant / RLS refusal (42501).
create or replace function pg_temp.try_state(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return 'refused:' || sqlstate || ':' || split_part(sqlerrm, ':', 1);
end $$;
-- A sign-up as GoTrue makes it: the auth row (handle_new_user files the profile).
create or replace function pg_temp.signup(p_id uuid, p_email text, p_meta jsonb) returns text language plpgsql as $$
begin
  return pg_temp.try(format(
    'insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values (%L, %L, %L, %L)',
    p_id, p_email, '{"provider":"email","providers":["email"]}', p_meta::text));
end $$;
create or replace function pg_temp.lawyer(p_phone text) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object('user_type', 'lawyer', 'full_name', 'محامٍ', 'phone', p_phone,
                                              'onboarding_completed', true))
$$;
create or replace function pg_temp.account(p_id uuid) returns text language sql as $$
  select case when exists (select 1 from auth.users where id = p_id) then 'created' else 'absent' end
$$;
create or replace function pg_temp.switch_on(p_on boolean) returns void language sql as $$
  update public.platform_settings set value = jsonb_build_object('enabled', p_on) where key = 'signup_phone_otp'
$$;

-- The WhatsApp sign-up switch on (20261205_10 stores it off).
select pg_temp.switch_on(true);
select pg_temp.expect('N0 the switch is on',
  (select value ->> 'enabled' from public.platform_settings where key = 'signup_phone_otp'), 'true');

-- ── N1 a lawyer, the placeholder, a mobile, the switch on → allowed, e-mail NULL ──
select pg_temp.expect('N1 the placeholder lawyer signs up',
  pg_temp.signup('e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001@no-email.invalid',
                 pg_temp.lawyer('+966512345678')), 'ok');
select pg_temp.expect('N1 the placeholder lawyer''s profile keeps e-mail NULL',
  (select coalesce(email, '<null>') from public.profiles where id = 'e1000000-0000-4000-8000-000000000001'), '<null>');
select pg_temp.expect('N1 … a lawyer with the mobile',
  (select user_type || '|' || phone from public.profiles where id = 'e1000000-0000-4000-8000-000000000001'),
  'lawyer|+966512345678');
select pg_temp.expect('N1 … GoTrue keeps the placeholder (the password sign-in uses it)',
  (select email from auth.users where id = 'e1000000-0000-4000-8000-000000000001'),
  'e1000000-0000-4000-8000-000000000001@no-email.invalid');
select pg_temp.expect('N1 … the rest of the sign-up ran (lawyer_profiles, user_settings)',
  (select (exists (select 1 from public.lawyer_profiles where user_id = 'e1000000-0000-4000-8000-000000000001')
           and exists (select 1 from public.user_settings where user_id = 'e1000000-0000-4000-8000-000000000001'))::text),
  'true');
select pg_temp.expect('N1b the placeholder in any case, NBSP-padded, is recognised too',
  pg_temp.signup('e1000000-0000-4000-8000-0000000000b1',
                 E'  E1000000-0000-4000-8000-0000000000B1@No-Email.Invalid  ',
                 pg_temp.lawyer('+966512345601')), 'ok');
select pg_temp.expect('N1b … and its profile keeps e-mail NULL',
  (select coalesce(email, '<null>') from public.profiles where id = 'e1000000-0000-4000-8000-0000000000b1'), '<null>');

-- ── N2 not a lawyer → refused, no account ───────────────────────────────────
select pg_temp.expect('N2 an individual with the placeholder is refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000002', 'e1000000-0000-4000-8000-000000000002@no-email.invalid',
                 '{"user_type":"individual","full_name":"ف","phone":"+966512345602"}'),
  'refused:no_email_signup_refused');
select pg_temp.expect('N2 … and no account is created', pg_temp.account('e1000000-0000-4000-8000-000000000002'), 'absent');
select pg_temp.expect('N2 no user_type (handle_new_user files an individual) is refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000021', 'e1000000-0000-4000-8000-000000000021@no-email.invalid',
                 '{"full_name":"ف","phone":"+966512345602"}'),
  'refused:no_email_signup_refused');
select pg_temp.expect('N2 a firm with the placeholder is refused (lawyers only, D-4)',
  pg_temp.signup('e1000000-0000-4000-8000-000000000022', 'e1000000-0000-4000-8000-000000000022@no-email.invalid',
                 '{"user_type":"firm","company_name":"ش","phone":"+966512345602"}'),
  'refused:no_email_signup_refused');
select pg_temp.expect('N2 … no account for either', pg_temp.account('e1000000-0000-4000-8000-000000000021')
  || '|' || pg_temp.account('e1000000-0000-4000-8000-000000000022'), 'absent|absent');

-- ── N3 the switch off, or no switch row → refused ───────────────────────────
select pg_temp.switch_on(false);
select pg_temp.expect('N3 the switch off: the placeholder lawyer is refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000003@no-email.invalid',
                 pg_temp.lawyer('+966512345603')), 'refused:no_email_signup_refused');
select pg_temp.expect('N3 … and no account is created', pg_temp.account('e1000000-0000-4000-8000-000000000003'), 'absent');
delete from public.platform_settings where key = 'signup_phone_otp';
select pg_temp.expect('N3b no switch row: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000003', 'e1000000-0000-4000-8000-000000000003@no-email.invalid',
                 pg_temp.lawyer('+966512345603')), 'refused:no_email_signup_refused');
insert into public.platform_settings (key, value) values ('signup_phone_otp', '{"enabled": true}'::jsonb);
select pg_temp.expect('N3 the switch is back on',
  (select value ->> 'enabled' from public.platform_settings where key = 'signup_phone_otp'), 'true');

-- ── N4 no usable mobile → refused ───────────────────────────────────────────
select pg_temp.expect('N4 no mobile: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004@no-email.invalid',
                 pg_temp.lawyer(null)), 'refused:no_email_signup_refused');
select pg_temp.expect('N4 an empty mobile: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004@no-email.invalid',
                 pg_temp.lawyer('')), 'refused:no_email_signup_refused');
select pg_temp.expect('N4 a number handle_new_user cannot use (stored NULL): refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000004', 'e1000000-0000-4000-8000-000000000004@no-email.invalid',
                 pg_temp.lawyer('12345')), 'refused:no_email_signup_refused');
select pg_temp.expect('N4 … and no account is created', pg_temp.account('e1000000-0000-4000-8000-000000000004'), 'absent');

-- ── N5 the mobile already on another account, confirmed or not → refused ────
select pg_temp.expect('N5 setup: an e-mail account holds +966512345605 unconfirmed',
  pg_temp.signup('e1000000-0000-4000-8000-000000000051', 'held.unconfirmed@example.test',
                 '{"user_type":"individual","full_name":"ف","phone":"+966512345605"}'), 'ok');
select pg_temp.expect('N5 a number held unconfirmed elsewhere: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000005@no-email.invalid',
                 pg_temp.lawyer('+966512345605')), 'refused:no_email_signup_refused');
select pg_temp.expect('N5 setup: an e-mail account holds +966512345606 confirmed',
  pg_temp.signup('e1000000-0000-4000-8000-000000000052', 'held.confirmed@example.test',
                 '{"user_type":"individual","full_name":"ف","phone":"+966512345606"}'), 'ok');
update public.profiles set phone_verified_at = now() where id = 'e1000000-0000-4000-8000-000000000052';
-- Refused by THIS guard (it fires before trg_signup_phone_guard, which would say signup_phone_unavailable).
select pg_temp.expect('N5 a number confirmed elsewhere: refused by this guard first',
  pg_temp.signup('e1000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000005@no-email.invalid',
                 pg_temp.lawyer('+966512345606')), 'refused:no_email_signup_refused');
select pg_temp.expect('N5 a second placeholder sign-up with N1''s number: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000005', 'e1000000-0000-4000-8000-000000000005@no-email.invalid',
                 pg_temp.lawyer('+966512345678')), 'refused:no_email_signup_refused');
select pg_temp.expect('N5 … and no account is created', pg_temp.account('e1000000-0000-4000-8000-000000000005'), 'absent');

-- ── N6 a normal e-mail sign-up is untouched ─────────────────────────────────
select pg_temp.expect('N6 a lawyer with an e-mail signs up',
  pg_temp.signup('e1000000-0000-4000-8000-000000000006', 'lawyer.six@example.test', pg_temp.lawyer('+966512345609')), 'ok');
select pg_temp.expect('N6 … profiles.email is the address',
  (select email from public.profiles where id = 'e1000000-0000-4000-8000-000000000006'), 'lawyer.six@example.test');
select pg_temp.switch_on(false);
select pg_temp.expect('N6 with the switch off, a lawyer with an e-mail and no mobile still signs up',
  pg_temp.signup('e1000000-0000-4000-8000-000000000061', 'lawyer.sixone@example.test', pg_temp.lawyer(null)), 'ok');
select pg_temp.expect('N6 … profiles.email is the address',
  (select email from public.profiles where id = 'e1000000-0000-4000-8000-000000000061'), 'lawyer.sixone@example.test');
select pg_temp.switch_on(true);
select pg_temp.expect('N6 an address that only looks close is not the placeholder',
  pg_temp.signup('e1000000-0000-4000-8000-000000000062', 'x@no-email.invalid.com',
                 '{"user_type":"individual","full_name":"ف"}'), 'ok');
select pg_temp.expect('N6 … and is kept as typed',
  (select email from public.profiles where id = 'e1000000-0000-4000-8000-000000000062'), 'x@no-email.invalid.com');

-- ── N7 / N8 / N10 the resolver before the mobile is confirmed ────────────────
set role service_role;
select pg_temp.expect('N7 the e-mail-less lawyer''s unconfirmed mobile finds the account',
  (select public.phone_sign_in_target('+966512345678') ->> 'ok'), 'true');
select pg_temp.expect('N7 … its id',
  (select public.phone_sign_in_target('+966512345678') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000001');
select pg_temp.expect('N7 … and the placeholder for the password sign-in',
  (select public.phone_sign_in_target('+966512345678') ->> 'email'), 'e1000000-0000-4000-8000-000000000001@no-email.invalid');
select pg_temp.expect('N8 an e-mail account''s unconfirmed mobile still finds nobody (unchanged)',
  (select public.phone_sign_in_target('+966512345605')::text), '{"ok": false, "reason": "no_account"}');
select pg_temp.expect('N8 … the same for the e-mail lawyer of N6',
  (select public.phone_sign_in_target('+966512345609') ->> 'reason'), 'no_account');
select pg_temp.expect('N10 no WhatsApp reset to an unconfirmed number (D-5)',
  (select public.pw_reset_target_by_phone('+966512345678')::text), '{"ok": false, "reason": "no_confirmed_phone"}');
reset role;

-- ── N8b a later e-mail account with the same number does not lock N1 out ─────
select pg_temp.expect('N8b a later e-mail sign-up with N1''s number (unconfirmed) is allowed',
  pg_temp.signup('e1000000-0000-4000-8000-000000000081', 'later.same.number@example.test',
                 '{"user_type":"individual","full_name":"ف","phone":"+966512345678"}'), 'ok');
set role service_role;
select pg_temp.expect('N8b … the mobile still finds the e-mail-less lawyer',
  (select public.phone_sign_in_target('+966512345678') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000001');
reset role;

-- ── N9 once confirmed, the old path answers and the reset opens ──────────────
update public.profiles set phone_verified_at = now() where id = 'e1000000-0000-4000-8000-000000000001';
set role service_role;
select pg_temp.expect('N9 the confirmed mobile finds the e-mail-less lawyer',
  (select public.phone_sign_in_target('+966512345678')::text),
  '{"ok": true, "email": "e1000000-0000-4000-8000-000000000001@no-email.invalid", "user_id": "e1000000-0000-4000-8000-000000000001"}');
select pg_temp.expect('N9 the WhatsApp reset by number opens for it',
  (select public.pw_reset_target_by_phone('+966512345678') ->> 'ok'), 'true');
select pg_temp.expect('N9 … for that account',
  (select public.pw_reset_target_by_phone('+966512345678') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000001');
reset role;

-- ── N11 a squatter: the e-mail sign-up that confirms the number wins ─────────
select pg_temp.expect('N11 setup: an e-mail-less lawyer takes +966512345611 (unconfirmed)',
  pg_temp.signup('e1000000-0000-4000-8000-000000000011', 'e1000000-0000-4000-8000-000000000011@no-email.invalid',
                 pg_temp.lawyer('+966512345611')), 'ok');
select pg_temp.expect('N11 setup: the real owner signs up with an e-mail and the same number',
  pg_temp.signup('e1000000-0000-4000-8000-000000000012', 'real.owner@example.test',
                 '{"user_type":"lawyer","full_name":"م","phone":"+966512345611"}'), 'ok');
set role service_role;
select pg_temp.expect('N11 before the owner confirms: the e-mail-less account answers',
  (select public.phone_sign_in_target('+966512345611') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000011');
reset role;
update public.profiles set phone_verified_at = now() where id = 'e1000000-0000-4000-8000-000000000012';
set role service_role;
select pg_temp.expect('N11 once the owner confirms it: the owner''s account answers (the confirmed search runs first)',
  (select public.phone_sign_in_target('+966512345611')::text),
  '{"ok": true, "email": "real.owner@example.test", "user_id": "e1000000-0000-4000-8000-000000000012"}');
reset role;

-- ── N16 a change of number cannot move an e-mail-less account onto a held one ─
-- trg_profiles_no_email_phone_change (BEFORE UPDATE OF phone). The attack it
-- closes: sign up e-mail-less with a free number, then move onto the number an
-- e-mail-less victim holds unconfirmed → the resolver would answer 'shared'
-- and the victim (no e-mail, no WhatsApp reset before confirming, D-5) could
-- no longer sign in. The victim here is N1b (+966512345601, unconfirmed).
-- Only that holder (another e-mail-less account, unconfirmed — the one the
-- resolver's unconfirmed case counts) is refused, so a refusal reveals
-- nothing about any other holder (coordinator ruling).
select pg_temp.expect('N16 setup: the mover, an e-mail-less lawyer on a free number (+966512345616)',
  pg_temp.signup('e1000000-0000-4000-8000-000000000016', 'e1000000-0000-4000-8000-000000000016@no-email.invalid',
                 pg_temp.lawyer('+966512345616')), 'ok');
select pg_temp.expect('N16 setup: the victim holds +966512345601 unconfirmed, e-mail-less',
  (select (phone_verified_at is null)::text || '|' || coalesce(email, '<null>') || '|' || phone
     from public.profiles where id = 'e1000000-0000-4000-8000-0000000000b1'), 'true|<null>|+966512345601');
-- (a) the service path (phone-otp «تغيير الرقم», the profile route's service writes)
select pg_temp.expect('N16a an e-mail-less account moving onto a number another e-mail-less account holds unconfirmed is refused (23505)',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345601' where id = 'e1000000-0000-4000-8000-000000000016'$q$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('N16a … the mover keeps its own number',
  (select phone from public.profiles where id = 'e1000000-0000-4000-8000-000000000016'), '+966512345616');
set role service_role;
select pg_temp.expect('N16a … and the resolver still answers the victim',
  (select public.phone_sign_in_target('+966512345601') ->> 'user_id'), 'e1000000-0000-4000-8000-0000000000b1');
reset role;
-- (b) the direct PostgREST PATCH: the mover's own session (authenticated holds
-- the column UPDATE grant on profiles.phone and the own-row policy —
-- prelude_l15_phone_otp; the stub auth.uid() reads test.uid, the JWT sub).
set role authenticated;
select set_config('test.uid', 'e1000000-0000-4000-8000-000000000016', false);
select pg_temp.expect('N16b the same move from the mover''s own session (PostgREST) is refused by the same guard (23505, not a grant refusal)',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345601' where id = 'e1000000-0000-4000-8000-000000000016'$q$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('N16b … the session spelling 05… is refused too',
  pg_temp.try_state($q$update public.profiles set phone = '0512345601' where id = 'e1000000-0000-4000-8000-000000000016'$q$),
  'refused:23505:confirmed_phone_taken');
-- (d) on the session path: a free number is allowed (proves the write reaches the row)
select pg_temp.expect('N16d the mover''s own session moving to a free number is allowed',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345617' where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
reset role;
select set_config('test.uid', '', false);
select pg_temp.expect('N16d … and the number is changed',
  (select phone from public.profiles where id = 'e1000000-0000-4000-8000-000000000016'), '+966512345617');
-- (d) on the service path: a mistyped number can still be fixed
select pg_temp.expect('N16d an e-mail-less account moving to a free number (service path) is allowed',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345618' where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
select pg_temp.expect('N16d … and the number is changed',
  (select phone from public.profiles where id = 'e1000000-0000-4000-8000-000000000016'), '+966512345618');
set role service_role;
select pg_temp.expect('N16d … and the mover signs in by its new number',
  (select public.phone_sign_in_target('+966512345618') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000016');
reset role;
-- (f) the other holders are not this guard's business (and are not revealed by
-- it): a number an e-mail account holds UNCONFIRMED is allowed — the resolver
-- ignores that holder, so it then answers the mover alone
select pg_temp.expect('N16f an e-mail-less account moving onto a number an e-mail account holds unconfirmed is allowed',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345605' where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
select pg_temp.expect('N16f … the number is changed, and the e-mail account keeps it too',
  (select string_agg(id::text || '=' || phone, ',' order by id) from public.profiles where phone = '+966512345605'),
  'e1000000-0000-4000-8000-000000000016=+966512345605,e1000000-0000-4000-8000-000000000051=+966512345605');
set role service_role;
select pg_temp.expect('N16f … and the resolver answers the mover (the only e-mail-less unconfirmed holder)',
  (select public.phone_sign_in_target('+966512345605') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000016');
reset role;
-- (g) a number CONFIRMED on another account: NO database guard refuses a plain
-- change of number onto it — trg_phone_verified_guard (20261205_10) clears the
-- mover's confirmation first, so trg_phone_verified_unique (20261208_50) and
-- its index never see a second confirmation (l18_confirmed_phone_unique C4).
-- The app refuses this move before it writes (confirmedPhoneTakenElsewhere in
-- phone-otp start and PATCH /profile, confirmedPhone.test.ts). A direct PATCH
-- lands harmlessly: the mover is unconfirmed, the resolver's confirmed search
-- still answers the confirmed holder, and no code can confirm it for the mover.
set role authenticated;
select set_config('test.uid', 'e1000000-0000-4000-8000-000000000016', false);
select pg_temp.expect('N16g from the mover''s own session, a number confirmed elsewhere is not refused by the database (as before)',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345606' where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
reset role;
select set_config('test.uid', '', false);
select pg_temp.expect('N16g … the mover holds it UNCONFIRMED',
  (select phone || '|' || coalesce(phone_verified_at::text, '<null>') from public.profiles
    where id = 'e1000000-0000-4000-8000-000000000016'), '+966512345606|<null>');
set role service_role;
select pg_temp.expect('N16g … and the resolver still answers the confirmed holder (nobody is locked out)',
  (select public.phone_sign_in_target('+966512345606') ->> 'user_id'), 'e1000000-0000-4000-8000-000000000052');
reset role;
-- back to a free number for the cases below
select pg_temp.expect('N16 the mover returns to a free number',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345618' where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
-- (c) an e-mail account moving onto the victim's number: unchanged, allowed
select pg_temp.expect('N16c an e-mail account moving onto the number an e-mail-less account holds is still allowed',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345601' where id = 'e1000000-0000-4000-8000-000000000061'$q$), 'ok');
select pg_temp.expect('N16c … and the number is changed',
  (select phone from public.profiles where id = 'e1000000-0000-4000-8000-000000000061'), '+966512345601');
set role service_role;
select pg_temp.expect('N16c … the resolver still answers the e-mail-less victim (an e-mail account''s unconfirmed number never counts)',
  (select public.phone_sign_in_target('+966512345601') ->> 'user_id'), 'e1000000-0000-4000-8000-0000000000b1');
reset role;
-- (e) an update that does not change the number is untouched
select pg_temp.expect('N16e an e-mail-less account re-saving the same number with another field is allowed',
  pg_temp.try_state($q$update public.profiles set display_name = 'محامٍ ١٦', phone = phone where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
select pg_temp.expect('N16e … a name-only update too (the victim)',
  pg_temp.try_state($q$update public.profiles set display_name = 'محامٍ ب١' where id = 'e1000000-0000-4000-8000-0000000000b1'$q$), 'ok');
select pg_temp.expect('N16e … both saved',
  (select string_agg(display_name, '|' order by id) from public.profiles
    where id in ('e1000000-0000-4000-8000-000000000016', 'e1000000-0000-4000-8000-0000000000b1')),
  'محامٍ ١٦|محامٍ ب١');
select pg_temp.expect('N16e clearing the number is not refused by this guard',
  pg_temp.try_state($q$update public.profiles set phone = null where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');
update public.profiles set phone = '+966512345618' where id = 'e1000000-0000-4000-8000-000000000016';

-- ── N13 the unconfirmed case answers only for exactly one live account ───────
select pg_temp.expect('N13 setup: a second e-mail-less lawyer (+966512345613)',
  pg_temp.signup('e1000000-0000-4000-8000-000000000013', 'e1000000-0000-4000-8000-000000000013@no-email.invalid',
                 pg_temp.lawyer('+966512345613')), 'ok');
-- N16: a change of number can no longer put two e-mail-less accounts on one
-- number. Such a pair is written past the triggers here (as a row from before
-- the guard would be), so the resolver's exactly-one rule stays pinned.
alter table public.profiles disable trigger user;
update public.profiles set phone = '+966512345601' where id = 'e1000000-0000-4000-8000-000000000013';
alter table public.profiles enable trigger user;
set role service_role;
select pg_temp.expect('N13 two e-mail-less accounts holding one unconfirmed number: nobody',
  (select public.phone_sign_in_target('+966512345601')::text), '{"ok": false, "reason": "shared"}');
reset role;
select pg_temp.expect('N13 setup: an e-mail-less lawyer (+966512345614) …',
  pg_temp.signup('e1000000-0000-4000-8000-000000000014', 'e1000000-0000-4000-8000-000000000014@no-email.invalid',
                 pg_temp.lawyer('+966512345614')), 'ok');
update auth.users set deleted_at = now() where id = 'e1000000-0000-4000-8000-000000000014';
set role service_role;
select pg_temp.expect('N13 … deleted: nobody',
  (select public.phone_sign_in_target('+966512345614') ->> 'reason'), 'no_account');
select pg_temp.expect('N13 the input checks are unchanged (bad_number)',
  (select public.phone_sign_in_target('0512345678') ->> 'reason'), 'bad_number');
reset role;

-- ── N12 the lock (run.sh cannot race two inserts: read it from the function) ─
select pg_temp.expect('N12 the guard takes the same advisory lock as signup_phone_guard',
  (position($k$pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmed_phone:' || pg_catalog.right(pg_catalog.btrim(new.phone), 9), 0))$k$
            in pg_get_functiondef('public.profiles_no_email_signup()'::regprocedure)) > 0
   and position($k$pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmed_phone:' || pg_catalog.right(pg_catalog.btrim(new.phone), 9), 0))$k$
            in pg_get_functiondef('public.signup_phone_guard()'::regprocedure)) > 0)::text, 'true');
select pg_temp.expect('N12 … before any of its checks',
  (pg_get_functiondef('public.profiles_no_email_signup()'::regprocedure) ~ 'pg_advisory_xact_lock'
   and position('pg_advisory_xact_lock' in pg_get_functiondef('public.profiles_no_email_signup()'::regprocedure))
     < position('no_email_signup_refused' in pg_get_functiondef('public.profiles_no_email_signup()'::regprocedure)))::text,
  'true');
select pg_temp.expect('N12 the guard fires before trg_signup_phone_guard (BEFORE INSERT row triggers, name order)',
  (select string_agg(tgname, ',' order by tgname) from pg_trigger
    where tgrelid = 'public.profiles'::regclass and not tgisinternal and (tgtype & 7) = 7
      and tgname in ('trg_profiles_no_email_signup', 'trg_signup_phone_guard')),
  'trg_profiles_no_email_signup,trg_signup_phone_guard');
select pg_temp.expect('N12 the phone-change guard takes the same advisory lock, before its refusal',
  (position($k$pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmed_phone:' || pg_catalog.right(pg_catalog.btrim(new.phone), 9), 0))$k$
            in pg_get_functiondef('public.profiles_no_email_phone_change()'::regprocedure)) > 0
   and position('pg_advisory_xact_lock' in pg_get_functiondef('public.profiles_no_email_phone_change()'::regprocedure))
     < position('raise exception' in pg_get_functiondef('public.profiles_no_email_phone_change()'::regprocedure)))::text,
  'true');
select pg_temp.expect('N12 trg_profiles_no_email_phone_change is a BEFORE UPDATE OF phone row trigger (not on insert)',
  (select ((tgtype & 19) = 19 and (tgtype & 4) = 0 and tgenabled <> 'D'
           and tgattr::text = (select attnum::text from pg_attribute
                                where attrelid = 'public.profiles'::regclass and attname = 'phone')
           and tgfoid = 'public.profiles_no_email_phone_change()'::regprocedure)::text
     from pg_trigger
    where tgrelid = 'public.profiles'::regclass and not tgisinternal and tgname = 'trg_profiles_no_email_phone_change'),
  'true');
select pg_temp.expect('N12 both guards stay VOLATILE (after the lock, a fresh snapshot sees the first racer)',
  (select string_agg(proname || '=' || provolatile::text, ',' order by proname) from pg_proc
    where oid in ('public.profiles_no_email_signup()'::regprocedure, 'public.profiles_no_email_phone_change()'::regprocedure)),
  'profiles_no_email_phone_change=v,profiles_no_email_signup=v');

-- ── N14 is_no_email: the rule of isNoEmailAddress (src/lib/auth/noEmail.ts) ──
select pg_temp.expect('N14 ' || t.label, public.is_no_email(t.addr)::text, t.want)
  from (values
    ('the placeholder',                                       'e1000000-0000-4000-8000-000000000001@no-email.invalid', 'true'),
    ('the domain after the LAST @',                           'a@b@no-email.invalid',                                  'true'),
    ('any case',                                              'A@No-Email.Invalid',                                    'true'),
    ('NBSP and spaces around it are trimmed',                 E'\u00A0 a@no-email.invalid \u00A0',                     'true'),
    ('the JS trim set (tab, U+2028, U+3000, BOM, newline)',   E'\t\u2028\u3000a@no-email.invalid\uFEFF\n',            'true'),
    ('an empty local part (as in JS)',                        '@no-email.invalid',                                     'true'),
    ('a longer domain',                                       'a@no-email.invalid.com',                                'false'),
    ('a domain that only ends the same',                      'a@x-no-email.invalid',                                  'false'),
    ('a space inside the domain',                             'a@ no-email.invalid',                                   'false'),
    ('a dotted capital I (JS lower-cases it to i + U+0307)',  E'a@no-ema\u0130l.invalid',                              'false'),
    ('no @',                                                  'no-email.invalid',                                      'false'),
    ('the phone sign-in sink',                                'a@phone-sign-in.invalid',                               'false'),
    ('a real address',                                        'a@example.test',                                        'false'),
    ('empty',                                                 '',                                                      'false')
  ) as t(label, addr, want);
select pg_temp.expect('N14 NULL is not the placeholder', public.is_no_email(null)::text, 'false');
select pg_temp.expect('N14 is_no_email is IMMUTABLE',
  (select provolatile::text from pg_proc where oid = 'public.is_no_email(text)'::regprocedure), 'i');

-- ── N15 privileges ──────────────────────────────────────────────────────────
select pg_temp.expect('N15 no session may call the new functions or the resolver',
  (has_function_privilege('anon', 'public.is_no_email(text)', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.is_no_email(text)', 'EXECUTE')
   or has_function_privilege('anon', 'public.profiles_no_email_signup()', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.profiles_no_email_signup()', 'EXECUTE')
   or has_function_privilege('anon', 'public.profiles_no_email_phone_change()', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.profiles_no_email_phone_change()', 'EXECUTE')
   or has_function_privilege('anon', 'public.phone_sign_in_target(text)', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.phone_sign_in_target(text)', 'EXECUTE'))::text, 'false');
select pg_temp.expect('N15 the service role keeps the resolver',
  has_function_privilege('service_role', 'public.phone_sign_in_target(text)', 'EXECUTE')::text, 'true');
select pg_temp.expect('N15 SECURITY DEFINER with an empty search_path',
  (select bool_and(prosecdef and proconfig @> array['search_path=""'])::text from pg_proc
    where oid in ('public.is_no_email(text)'::regprocedure, 'public.profiles_no_email_signup()'::regprocedure,
                  'public.profiles_no_email_phone_change()'::regprocedure,
                  'public.phone_sign_in_target(text)'::regprocedure)), 'true');

-- ── N5c the number held in a legacy spelling (05… / 9665…) also counts ───────
-- Rows from before the E.164 CHECK, written past it as such rows were (last: this drops the CHECK).
alter table public.profiles drop constraint if exists profiles_phone_e164_saudi_mobile;
alter table public.profiles disable trigger user;
alter table auth.users disable trigger user;
insert into auth.users (id, email) values
  ('e1000000-0000-4000-8000-000000000071', 'legacy.zero@example.test'),
  ('e1000000-0000-4000-8000-000000000072', 'legacy.nine@example.test'),
  ('e1000000-0000-4000-8000-000000000073', 'e1000000-0000-4000-8000-000000000073@no-email.invalid'),
  ('e1000000-0000-4000-8000-000000000074', 'e1000000-0000-4000-8000-000000000074@no-email.invalid');
insert into public.profiles (id, user_type, display_name, email, phone) values
  ('e1000000-0000-4000-8000-000000000071', 'individual', 'ل', 'legacy.zero@example.test', '0512345671'),
  ('e1000000-0000-4000-8000-000000000072', 'individual', 'ل', 'legacy.nine@example.test', '966512345672'),
  -- N16a: e-mail-less holders in the legacy spellings
  ('e1000000-0000-4000-8000-000000000073', 'lawyer', 'ل', null, '0512345673'),
  ('e1000000-0000-4000-8000-000000000074', 'lawyer', 'ل', null, '966512345674');
alter table auth.users enable trigger user;
alter table public.profiles enable trigger user;
select pg_temp.expect('N5c a number stored as 05… elsewhere: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000007', 'e1000000-0000-4000-8000-000000000007@no-email.invalid',
                 pg_temp.lawyer('+966512345671')), 'refused:no_email_signup_refused');
select pg_temp.expect('N5c a number stored as 9665… elsewhere: refused',
  pg_temp.signup('e1000000-0000-4000-8000-000000000007', 'e1000000-0000-4000-8000-000000000007@no-email.invalid',
                 pg_temp.lawyer('+966512345672')), 'refused:no_email_signup_refused');
select pg_temp.expect('N5c … and no account is created', pg_temp.account('e1000000-0000-4000-8000-000000000007'), 'absent');
select pg_temp.expect('N16a an e-mail-less account moving onto a number another e-mail-less account stores as 05…: refused',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345673' where id = 'e1000000-0000-4000-8000-000000000016'$q$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('N16a … stored as 9665…: refused',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345674' where id = 'e1000000-0000-4000-8000-000000000016'$q$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('N16f … but an e-mail account''s legacy spelling (05…) is not this guard''s business',
  pg_temp.try_state($q$update public.profiles set phone = '+966512345671' where id = 'e1000000-0000-4000-8000-000000000016'$q$), 'ok');

do $$ begin raise notice 'lawyer_no_email_signup: ALL PASS'; end $$;
