-- l20_signup_phone_guard.test.sql — proves 20261215_41 (batch l20-sec,
-- LIVE-29-01 part 1: no NEW account with a mobile confirmed on another
-- account or reserved by a live WhatsApp code).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). 20261215_41
-- runs TWICE. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $M/20261208_50_l18_confirmed_phone_unique.sql \
--     $M/20261215_41_l20_signup_phone_guard.sql $M/20261215_41_l20_signup_phone_guard.sql \
--     $R/l20_signup_phone_guard.test.sql
--   Expect from each run of 20261215_41: «l20_signup_phone_guard verify: OK …».
-- NEGATIVE CONTROL (must FAIL): drop the two 20261215_41 lines →
--   «G0 the guard trigger is on profiles FAIL: got false, want true».
-- Synthetic fixtures only (no real numbers or addresses). Every assertion RAISES on failure.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return 'refused:' || sqlstate;
end $$;
create or replace function pg_temp.h(t text) returns text language sql as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex')
$$;
-- A sign-up as handle_new_user does it: the auth row, then the profile WITH the phone.
create or replace function pg_temp.signup(p_id uuid, p_phone text) returns text language plpgsql as $$
begin
  insert into auth.users (id) values (p_id);
  insert into public.profiles (id, user_type, display_name, phone) values (p_id, 'individual', 'n', p_phone);
  return 'ok';
exception when others then
  return 'refused:' || sqlstate;
end $$;

select pg_temp.expect('G0 the guard trigger is on profiles',
  exists (select 1 from pg_catalog.pg_trigger
           where tgrelid = 'public.profiles'::regclass and tgname = 'trg_signup_phone_guard')::text, 'true');

-- ── fixtures ────────────────────────────────────────────────────────────────
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000041a1'),  -- confirmed +966500004101
  ('00000000-0000-0000-0000-0000000041a2'),  -- unconfirmed +966500004102, a live code out
  ('00000000-0000-0000-0000-0000000041a3'),  -- unconfirmed +966500004103, no code
  ('00000000-0000-0000-0000-0000000041a4'),  -- unconfirmed +966500004104, only a failed / expired / used code
  ('00000000-0000-0000-0000-0000000041a5');  -- unconfirmed, no phone (for the UPDATE check)
insert into public.profiles (id, user_type, display_name, phone, phone_verified_at) values
  ('00000000-0000-0000-0000-0000000041a1', 'individual', 'a1', '+966500004101', now()),
  ('00000000-0000-0000-0000-0000000041a2', 'individual', 'a2', '+966500004102', null),
  ('00000000-0000-0000-0000-0000000041a3', 'individual', 'a3', '+966500004103', null),
  ('00000000-0000-0000-0000-0000000041a4', 'individual', 'a4', '+966500004104', null),
  ('00000000-0000-0000-0000-0000000041a5', 'individual', 'a5', null, null);
insert into public.phone_otp_challenges (user_id, target_hash, code_hash, delivery, expires_at, consumed_at) values
  ('00000000-0000-0000-0000-0000000041a2', pg_temp.h('t2'), pg_temp.h('c2'), 'sent',   now() + interval '8 minutes', null),
  ('00000000-0000-0000-0000-0000000041a4', pg_temp.h('t4'), pg_temp.h('c4a'), 'failed', now() + interval '8 minutes', now()),
  ('00000000-0000-0000-0000-0000000041a4', pg_temp.h('t4'), pg_temp.h('c4b'), 'sent',   now() - interval '1 minute',  null),
  ('00000000-0000-0000-0000-0000000041a4', pg_temp.h('t4'), pg_temp.h('c4c'), 'sent',   now() + interval '8 minutes', now());

-- G1 a number confirmed on another account: no new account, in any spelling
select pg_temp.expect('G1 sign-up with a confirmed number (+9665…) refused',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b1', '+966500004101'), 'refused:23505');
select pg_temp.expect('G1 the refused sign-up left no auth row behind (one transaction)',
  (select count(*)::text from auth.users where id = '00000000-0000-0000-0000-0000000041b1'), '0');
select pg_temp.expect('G1 the same number as 05… refused',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b2', '0500004101'), 'refused:23505');
select pg_temp.expect('G1 the same number as 9665… refused',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b3', '966500004101'), 'refused:23505');
create or replace function pg_temp.refusal_text(p_id uuid, p_phone text) returns text language plpgsql as $$
begin
  insert into auth.users (id) values (p_id);
  insert into public.profiles (id, user_type, display_name, phone) values (p_id, 'individual', 'n', p_phone);
  return 'ok';
exception when others then
  return split_part(sqlerrm, ':', 1);
end $$;
select pg_temp.expect('G1 the refusal names the rule (the app and the logs can tell it apart)',
  pg_temp.refusal_text('00000000-0000-0000-0000-0000000041c1', '+966500004101'), 'signup_phone_unavailable');

-- G2 reserved: another account holds it unconfirmed with a live code out
select pg_temp.expect('G2 sign-up with a number under a live code on another account refused',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b4', '+966500004102'), 'refused:23505');

-- G3 unconfirmed, no code out: not reserved (typing someone's number locks nobody out)
select pg_temp.expect('G3 sign-up with a number another account holds unconfirmed, no code out: allowed',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b5', '+966500004103'), 'ok');

-- G4 only a failed, an expired and a used code: not reserved
select pg_temp.expect('G4 failed / expired / used codes do not reserve a number',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b6', '+966500004104'), 'ok');

-- G5 no phone / a fresh number
select pg_temp.expect('G5 a sign-up with no phone (Google) is never refused',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b7', null), 'ok');
select pg_temp.expect('G5 a fresh number: allowed',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b8', '+966500004199'), 'ok');

-- G6 once the live code is used, the number is free again
update public.phone_otp_challenges set consumed_at = now() where code_hash = pg_temp.h('c2');
select pg_temp.expect('G6 after the code is used, the unconfirmed number is no longer reserved',
  pg_temp.signup('00000000-0000-0000-0000-0000000041b9', '+966500004102'), 'ok');

-- G7 INSERT only: an existing row changing its number is not this trigger's business
select pg_temp.expect('G7 an UPDATE of an existing profile is not refused by this guard',
  pg_temp.try($q$update public.profiles set phone = '+966500004103' where id = '00000000-0000-0000-0000-0000000041a5'$q$), 'ok');

-- G8 the rule as the app's check reads it; no session may call it
set role service_role;
select pg_temp.expect('G8 service_role: a confirmed number is unavailable',
  (select public.signup_phone_unavailable(null, '+966500004101'))::text, 'true');
select pg_temp.expect('G8 service_role: a fresh number is available',
  (select public.signup_phone_unavailable(null, '+966500004198'))::text, 'false');
select pg_temp.expect('G8 a malformed number is not «unavailable» (the form refuses it itself)',
  (select public.signup_phone_unavailable(null, 'abc'))::text, 'false');
reset role;
set role authenticated;
select pg_temp.expect('G8 a session cannot ask the rule',
  pg_temp.try($q$select public.signup_phone_unavailable(null, '+966500004101')$q$), 'refused:42501');
reset role;
set role anon;
select pg_temp.expect('G8 a guest cannot ask the rule',
  pg_temp.try($q$select public.signup_phone_unavailable(null, '+966500004101')$q$), 'refused:42501');
reset role;

select 'l20_signup_phone_guard.test.sql: all assertions passed' as result;
