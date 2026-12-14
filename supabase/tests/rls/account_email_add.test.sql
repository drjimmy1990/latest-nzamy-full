-- account_email_add.test.sql — proves 20270113_20 (release 18, the «مؤجل»
-- half of the optional lawyer e-mail): an e-mail-less account (its GoTrue
-- e-mail is the no-email placeholder <uuid>@no-email.invalid) gets a
-- six-digit code for a new address — at most 3 sends an hour, 10 minutes,
-- 5 attempts, one use — and email_add_taken finds an address already on
-- another account whatever its case.
--
-- The functions read auth.users only (never profiles), so the fixtures are
-- auth.users rows: the e-mail-less ones hold the placeholder, exactly as
-- GoTrue stores them.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). 20270113_20
-- runs TWICE. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_l17_pwreset.sql $M/20261207_10_password_reset_whatsapp.sql \
--     $M/20261208_20_phone_sign_in_resolver.sql \
--     $M/20270113_10_lawyer_no_email_signup.sql \
--     $M/20270113_20_account_email_add.sql $M/20270113_20_account_email_add.sql \
--     $R/account_email_add.test.sql
--   Expect from each run of 20270113_20: «account_email_add verify: OK …»,
--   then every A* PASS and «account_email_add: ALL PASS».
--   Also once with $R/prelude_prod_search_path.sql as the FIRST file.
-- Why each link:
--   prelude_l15_phone_otp + 20261205_10 + prelude_l17_pwreset + 20261207_10
--     + 20261208_20   what 20270113_10's preconditions need (profiles.phone /
--     phone_verified_at, platform_settings, the resolver); prelude_l17_pwreset
--     also gives auth.users its email column.
--   20270113_10   public.is_no_email(text), the placeholder rule this file uses.
-- NEGATIVE CONTROL (must FAIL): drop the two 20270113_20 lines →
--   «A0 the table email_add_challenges exists FAIL: got false, want true».
-- Synthetic fixtures only (no real addresses). Every assertion RAISES on failure.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, coalesce(got, '<NULL>'), coalesce(want, '<NULL>');
  end if;
  raise notice '% PASS: %', label, got;
end $$;
-- 'ok', or 'refused:' + the SQLSTATE.
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return 'refused:' || sqlstate;
end $$;
-- A 64-hex code hash made of one repeated character.
create or replace function pg_temp.h(c text) returns text language sql immutable as $$
  select pg_catalog.repeat(c, 64)
$$;

select pg_temp.expect('A0 the table email_add_challenges exists',
  (to_regclass('public.email_add_challenges') is not null)::text, 'true');

-- ── fixtures ────────────────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000036a1', '3f2b1c4d-1111-4222-8333-4444555566a1@no-email.invalid'), -- e-mail-less A
  ('00000000-0000-0000-0000-0000000036a2', '3f2b1c4d-1111-4222-8333-4444555566a2@No-Email.Invalid'), -- e-mail-less B (any case)
  ('00000000-0000-0000-0000-0000000036b1', 'real.user@example.test'),                                -- has an e-mail
  ('00000000-0000-0000-0000-0000000036b2', 'Taken.Owner@Example.test');                              -- holds the taken address

-- ── A1 server-only: RLS on, no policies, no session privilege ───────────────
select pg_temp.expect('A1a RLS is on',
  (select relrowsecurity from pg_catalog.pg_class where oid = 'public.email_add_challenges'::regclass)::text, 'true');
select pg_temp.expect('A1b no policy',
  (select count(*) from pg_catalog.pg_policy where polrelid = 'public.email_add_challenges'::regclass)::text, '0');
select pg_temp.expect('A1c anon / authenticated hold nothing on the table',
  (select bool_or(has_table_privilege(r, 'public.email_add_challenges', p))
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) p)::text, 'false');
select pg_temp.expect('A1d service_role reads and writes it',
  (has_table_privilege('service_role', 'public.email_add_challenges', 'SELECT')
   and has_table_privilege('service_role', 'public.email_add_challenges', 'UPDATE'))::text, 'true');
select pg_temp.expect('A1e the three functions: service_role only, SECURITY DEFINER, empty search_path',
  (select bool_and(not has_function_privilege('anon', f, 'EXECUTE')
                   and not has_function_privilege('authenticated', f, 'EXECUTE')
                   and has_function_privilege('service_role', f, 'EXECUTE')
                   and exists (select 1 from pg_catalog.pg_proc p
                                where p.oid = f::regprocedure and p.prosecdef
                                  and p.proconfig @> array['search_path=""']))
     from unnest(array['public.email_add_issue(uuid, text, text)',
                       'public.email_add_verify(uuid, text)',
                       'public.email_add_taken(text)']) f)::text, 'true');

-- ── A2 only an e-mail-less account may ask ──────────────────────────────────
select pg_temp.expect('A2a an account with a real e-mail is refused',
  public.email_add_issue('00000000-0000-0000-0000-0000000036b1', 'other@example.test', pg_temp.h('a')) ->> 'reason',
  'not_email_less');
select pg_temp.expect('A2b an unknown account is refused',
  public.email_add_issue('00000000-0000-0000-0000-0000000036ff', 'other@example.test', pg_temp.h('a')) ->> 'reason',
  'not_email_less');
select pg_temp.expect('A2c … and nothing was stored',
  (select count(*) from public.email_add_challenges)::text, '0');

-- ── A3 the address and the arguments ────────────────────────────────────────
select pg_temp.expect('A3a the placeholder itself is not a new address',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'x@no-email.invalid', pg_temp.h('a')) ->> 'reason',
  'bad_email');
select pg_temp.expect('A3b an empty address is refused',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', '   ', pg_temp.h('a')) ->> 'reason',
  'bad_email');
select pg_temp.expect('A3c an address without @ is refused',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'not-an-address', pg_temp.h('a')) ->> 'reason',
  'bad_email');
select pg_temp.expect('A3d … and nothing was stored',
  (select count(*) from public.email_add_challenges)::text, '0');
select pg_temp.expect('A3e a hash that is not 64 hex characters raises',
  pg_temp.try($q$select public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'new.a@example.test', 'xyz')$q$),
  'refused:22023');
select pg_temp.expect('A3f a null argument raises (issue)',
  pg_temp.try($q$select public.email_add_issue(null, 'new.a@example.test', repeat('a', 64))$q$),
  'refused:22023');
select pg_temp.expect('A3g a null argument raises (verify)',
  pg_temp.try($q$select public.email_add_verify('00000000-0000-0000-0000-0000000036a1', null)$q$),
  'refused:22023');

-- ── A4 issue: 10 minutes, the address stored trimmed and lower-cased ───────
select pg_temp.expect('A4a an e-mail-less account gets a code',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', '  New.A@Example.TEST ', pg_temp.h('a')) ->> 'ok',
  'true');
select pg_temp.expect('A4b one row: the address, the hash, 0 attempts, 1 send',
  (select pg_catalog.concat_ws('|', email, code_hash = pg_temp.h('a'), attempts, sent_count)
     from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1'),
  'new.a@example.test|t|0|1');
select pg_temp.expect('A4c it expires in 10 minutes',
  (select expires_at > now() + interval '9 minutes 59 seconds' and expires_at <= now() + interval '10 minutes'
     from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1')::text,
  'true');

-- ── A5 another account cannot use A's code ──────────────────────────────────
select pg_temp.expect('A5a B (no code of its own) gets nothing for A''s hash',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a2', pg_temp.h('a'))::text,
  '{"ok": false, "reason": "no_code"}');
select pg_temp.expect('A5b … and A''s code is untouched',
  (select attempts::text || '|' || (code_hash is not null)::text
     from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1'),
  '0|true');

-- ── A6 a wrong code costs an attempt; the right one passes once ─────────────
select pg_temp.expect('A6a a wrong code: 4 attempts left',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('b'))::text,
  '{"ok": false, "reason": "wrong", "attempts_left": 4}');
select pg_temp.expect('A6b the right code answers the address',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('a'))::text,
  '{"ok": true, "email": "new.a@example.test"}');
select pg_temp.expect('A6c one use: the same code again is refused',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('a')) ->> 'reason',
  'no_code');
select pg_temp.expect('A6d the row stays (the hourly window survives a refused update)',
  (select sent_count::text || '|' || (code_hash is null)::text
     from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1'),
  '1|true');

-- ── A7 five wrong codes kill the code ───────────────────────────────────────
select pg_temp.expect('A7a a new code (send 2)',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'new.a@example.test', pg_temp.h('c')) ->> 'ok', 'true');
select pg_temp.expect('A7b a new code starts at 0 attempts',
  (select attempts from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1')::text, '0');
select public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('d'));
select public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('d'));
select public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('d'));
select public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('d'));
select pg_temp.expect('A7c the fifth wrong code: 0 attempts left',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('d'))::text,
  '{"ok": false, "reason": "wrong", "attempts_left": 0}');
select pg_temp.expect('A7d then even the right code is refused',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('c')) ->> 'reason',
  'too_many');
select pg_temp.expect('A7e … and attempts never pass 5',
  (select attempts from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1')::text, '5');

-- ── A8 at most 3 sends an hour ──────────────────────────────────────────────
select pg_temp.expect('A8a send 3 is allowed',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'new.a@example.test', pg_temp.h('e')) ->> 'ok', 'true');
select pg_temp.expect('A8b a 4th send within the hour is refused',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'other.a@example.test', pg_temp.h('f')) ->> 'reason',
  'rate_limited');
select pg_temp.expect('A8c … and the open code and address are unchanged',
  (select email || '|' || (code_hash = pg_temp.h('e'))::text || '|' || sent_count
     from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1'),
  'new.a@example.test|true|3');
select pg_temp.expect('A8d the refusal says when to come back',
  ((public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'new.a@example.test', pg_temp.h('f')) ->> 'retry_after_sec')::int
     between 1 and 3600)::text, 'true');
select pg_temp.expect('A8e the open code still works after a refused send',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('e')) ->> 'ok', 'true');
update public.email_add_challenges set window_start = now() - interval '61 minutes'
 where user_id = '00000000-0000-0000-0000-0000000036a1';
select pg_temp.expect('A8f an hour later a send is allowed again',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'new.a@example.test', pg_temp.h('f')) ->> 'ok', 'true');
select pg_temp.expect('A8g … in a fresh window (1 send)',
  (select sent_count from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1')::text, '1');

-- ── A9 expiry ───────────────────────────────────────────────────────────────
update public.email_add_challenges set expires_at = now() - interval '1 second'
 where user_id = '00000000-0000-0000-0000-0000000036a1';
select pg_temp.expect('A9a an expired code is refused',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('f')) ->> 'reason', 'expired');
select pg_temp.expect('A9b … and costs no attempt',
  (select attempts from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a1')::text, '0');

-- ── A10 an account that got its e-mail is no longer served ──────────────────
select pg_temp.expect('A10a a new code (send 2 of the fresh window)',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'new.a@example.test', pg_temp.h('1')) ->> 'ok', 'true');
-- what auth.admin.updateUserById(id, { email, email_confirm: true }) does
update auth.users set email = 'new.a@example.test' where id = '00000000-0000-0000-0000-0000000036a1';
select pg_temp.expect('A10b verify re-checks the account: refused once it has an e-mail',
  public.email_add_verify('00000000-0000-0000-0000-0000000036a1', pg_temp.h('1')) ->> 'reason', 'not_email_less');
select pg_temp.expect('A10c … and so is a new code',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a1', 'third@example.test', pg_temp.h('2')) ->> 'reason',
  'not_email_less');

-- ── A11 email_add_taken: any case, trimmed ──────────────────────────────────
select pg_temp.expect('A11a a stored mixed-case address matches lower case',
  public.email_add_taken('taken.owner@example.test')::text, 'true');
select pg_temp.expect('A11b … and upper case with spaces',
  public.email_add_taken('  TAKEN.OWNER@EXAMPLE.TEST ')::text, 'true');
select pg_temp.expect('A11c the address A just took is taken',
  public.email_add_taken('New.A@example.test')::text, 'true');
select pg_temp.expect('A11d a free address is not taken',
  public.email_add_taken('nobody@example.test')::text, 'false');
select pg_temp.expect('A11e NULL is not taken',
  coalesce(public.email_add_taken(null)::text, '<NULL>'), 'false');
select pg_temp.expect('A11f empty is not taken',
  public.email_add_taken('   ')::text, 'false');

-- ── A12 the code goes with the account ──────────────────────────────────────
select pg_temp.expect('A12a B gets a code (the placeholder in any case)',
  public.email_add_issue('00000000-0000-0000-0000-0000000036a2', 'new.b@example.test', pg_temp.h('3')) ->> 'ok', 'true');
delete from auth.users where id = '00000000-0000-0000-0000-0000000036a2';
select pg_temp.expect('A12b deleting the account deletes its code',
  (select count(*) from public.email_add_challenges where user_id = '00000000-0000-0000-0000-0000000036a2')::text, '0');

\echo 'account_email_add: ALL PASS'
