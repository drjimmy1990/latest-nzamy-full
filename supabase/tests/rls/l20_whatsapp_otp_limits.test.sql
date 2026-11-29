-- l20_whatsapp_otp_limits.test.sql — proves 20261215_40 (batch l20-sec, L20-01:
-- WhatsApp code limits shared by the sign-up and the reset codes).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). 20261215_40
-- runs TWICE. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_l17_pwreset.sql $M/20261207_10_password_reset_whatsapp.sql \
--     $M/20261215_40_l20_whatsapp_otp_limits.sql $M/20261215_40_l20_whatsapp_otp_limits.sql \
--     $R/l20_whatsapp_otp_limits.test.sql
--   Expect from each run of 20261215_40: «l20_whatsapp_otp_limits verify: OK …».
-- NEGATIVE CONTROL (must FAIL): drop the two 20261215_40 lines →
--   «W0 the 5-argument sign-up issue exists FAIL: got false, want true».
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

select pg_temp.expect('W0 the 5-argument sign-up issue exists',
  (to_regprocedure('public.phone_otp_issue(uuid,text,text,text,text)') is not null)::text, 'true');
select pg_temp.expect('W0 the 5-argument reset issue exists',
  (to_regprocedure('public.pw_reset_issue(uuid,text,text,text,text)') is not null)::text, 'true');

-- ── fixtures ────────────────────────────────────────────────────────────────
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000020a1'), ('00000000-0000-0000-0000-0000000020a2'),
  ('00000000-0000-0000-0000-0000000020a3'), ('00000000-0000-0000-0000-0000000020a4'),
  ('00000000-0000-0000-0000-0000000020a5'), ('00000000-0000-0000-0000-0000000020a6'),
  ('00000000-0000-0000-0000-0000000020a7'), ('00000000-0000-0000-0000-0000000020a8');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000020a1', 'individual', 'a1'), ('00000000-0000-0000-0000-0000000020a2', 'individual', 'a2'),
  ('00000000-0000-0000-0000-0000000020a3', 'individual', 'a3'), ('00000000-0000-0000-0000-0000000020a4', 'individual', 'a4'),
  ('00000000-0000-0000-0000-0000000020a5', 'individual', 'a5'), ('00000000-0000-0000-0000-0000000020a6', 'individual', 'a6'),
  ('00000000-0000-0000-0000-0000000020a7', 'individual', 'a7'), ('00000000-0000-0000-0000-0000000020a8', 'individual', 'a8');

-- W1 no session role may call any of them
set role authenticated;
select pg_temp.expect('W1 a session cannot issue a sign-up code (5 args)',
  pg_temp.try($q$select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a1', repeat('a', 64), 'x', repeat('b', 64), null)$q$), 'refused:42501');
select pg_temp.expect('W1 a session cannot issue a reset code (5 args)',
  pg_temp.try($q$select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a1', repeat('a', 64), 'x', repeat('b', 64), null)$q$), 'refused:42501');
select pg_temp.expect('W1 a session cannot read the shared limits',
  pg_temp.try($q$select public.whatsapp_otp_shared_limits(repeat('a', 64), null)$q$), 'refused:42501');
reset role;
set role anon;
select pg_temp.expect('W1 a guest cannot issue a code (4 args)',
  pg_temp.try($q$select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a1', repeat('a', 64), 'x', repeat('b', 64))$q$), 'refused:42501');
reset role;

set role service_role;

-- W2 per number, across accounts AND across the two paths: 60 s
select pg_temp.expect('W2 a first sign-up code to number N',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a1', pg_temp.h('N1'), '…01', pg_temp.h('c1'), pg_temp.h('ip-1')) ->> 'ok'), 'true');
select pg_temp.expect('W2 another account, same number, within 60 s → cooldown',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a2', pg_temp.h('N1'), '…01', pg_temp.h('c2'), pg_temp.h('ip-2')) ->> 'reason'), 'cooldown');
select pg_temp.expect('W2 a RESET code to the same number within 60 s → cooldown (shared with sign-up)',
  (select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a3', pg_temp.h('N1'), '…01', pg_temp.h('c3'), pg_temp.h('ip-3')) ->> 'reason'), 'cooldown');
select pg_temp.expect('W2 the refusal says how long to wait',
  ((select (public.phone_otp_issue('00000000-0000-0000-0000-0000000020a2', pg_temp.h('N1'), '…01', pg_temp.h('c2'), null) ->> 'retry_after')::int) between 1 and 60)::text, 'true');

-- W3 a failed delivery does not start the per-number cooldown
reset role;
update public.phone_otp_challenges set delivery = 'failed', consumed_at = now() where code_hash = pg_temp.h('c1');
set role service_role;
select pg_temp.expect('W3 after a failed delivery, another code to that number is allowed at once',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a2', pg_temp.h('N1'), '…01', pg_temp.h('c4'), pg_temp.h('ip-2')) ->> 'ok'), 'true');
select pg_temp.expect('W3 the code row carries the visitor hash',
  (select ip_hash from public.phone_otp_challenges where code_hash = pg_temp.h('c4')), pg_temp.h('ip-2'));

-- W4 per number: 5 codes that went out per 24 h, sign-up and reset counted together
reset role;
insert into public.phone_otp_challenges (user_id, target_hash, code_hash, delivery, created_at)
select '00000000-0000-0000-0000-0000000020a4', pg_temp.h('N2'), pg_temp.h('w4s' || g), 'sent', now() - interval '3 hours' from generate_series(1, 3) g;
insert into public.password_reset_challenges (user_id, target_hash, code_hash, delivery, created_at)
select '00000000-0000-0000-0000-0000000020a5', pg_temp.h('N2'), pg_temp.h('w4r' || g), 'sent', now() - interval '3 hours' from generate_series(1, 1) g;
set role service_role;
select pg_temp.expect('W4 the 5th code of the day to one number (3 sign-up + 1 reset before) is allowed',
  (select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a5', pg_temp.h('N2'), '…02', pg_temp.h('w4-ok'), null) ->> 'ok'), 'true');
reset role;
update public.password_reset_challenges set created_at = now() - interval '2 hours' where code_hash = pg_temp.h('w4-ok');
set role service_role;
select pg_temp.expect('W4 a 6th code that day to the same number → target_limit (any account, any path)',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a6', pg_temp.h('N2'), '…02', pg_temp.h('w4-no'), null) ->> 'reason'), 'target_limit');

-- W5 per number: 10 attempts per 24 h, failed deliveries included
reset role;
insert into public.phone_otp_challenges (user_id, target_hash, code_hash, delivery, consumed_at, created_at)
select '00000000-0000-0000-0000-0000000020a7', pg_temp.h('N3'), pg_temp.h('w5f' || g), 'failed', now(), now() - interval '5 hours' from generate_series(1, 9) g;
set role service_role;
select pg_temp.expect('W5 9 failed attempts to one number: a 10th is still allowed',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a8', pg_temp.h('N3'), '…03', pg_temp.h('w5-ok'), null) ->> 'ok'), 'true');
reset role;
update public.phone_otp_challenges set delivery = 'failed', consumed_at = now(), created_at = now() - interval '4 hours' where code_hash = pg_temp.h('w5-ok');
set role service_role;
select pg_temp.expect('W5 10 attempts (all failed) to one number in 24 h → target_limit',
  (select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a8', pg_temp.h('N3'), '…03', pg_temp.h('w5-no'), null) ->> 'reason'), 'target_limit');

-- W6 per account: failed deliveries skip the cooldown and the hourly count, but count toward the 10 a day
reset role;
insert into public.phone_otp_challenges (user_id, target_hash, code_hash, delivery, consumed_at, created_at)
select '00000000-0000-0000-0000-0000000020a3', pg_temp.h('w6n' || g), pg_temp.h('w6c' || g), 'failed', now(), now() - interval '10 seconds' from generate_series(1, 9) g;
set role service_role;
select pg_temp.expect('W6 nine failed codes in the last seconds do not start the account cooldown',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a3', pg_temp.h('w6-new'), '…06', pg_temp.h('w6-ok'), null) ->> 'ok'), 'true');
reset role;
update public.phone_otp_challenges set delivery = 'failed', consumed_at = now() where code_hash = pg_temp.h('w6-ok');
set role service_role;
select pg_temp.expect('W6 the 11th attempt of the day on one account (10 failed) → daily_limit',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a3', pg_temp.h('w6-new2'), '…06', pg_temp.h('w6-no'), null) ->> 'reason'), 'daily_limit');
select pg_temp.expect('W6 the 4-argument form (code before l20) applies the same daily cap',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a3', pg_temp.h('w6-new3'), '…06', pg_temp.h('w6-no4')) ->> 'reason'), 'daily_limit');
select pg_temp.expect('W6 the reset table has its own per-account count (the same account may still get a reset code)',
  (select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a3', pg_temp.h('w6-new4'), '…06', pg_temp.h('w6-r'), null) ->> 'ok'), 'true');

-- W7 per visitor: 10 per hour across both paths, failed included; no hash → not counted
reset role;
insert into public.phone_otp_challenges (user_id, target_hash, code_hash, delivery, consumed_at, created_at, ip_hash)
select '00000000-0000-0000-0000-0000000020a4', pg_temp.h('w7n' || g), pg_temp.h('w7c' || g), 'failed', now(), now() - interval '20 minutes', pg_temp.h('ip-x')
  from generate_series(1, 6) g;
insert into public.password_reset_challenges (user_id, target_hash, code_hash, delivery, created_at, ip_hash)
select '00000000-0000-0000-0000-0000000020a6', pg_temp.h('w7m' || g), pg_temp.h('w7r' || g), 'sent', now() - interval '20 minutes', pg_temp.h('ip-x')
  from generate_series(1, 3) g;
set role service_role;
select pg_temp.expect('W7 the 10th code of the hour from one visitor is allowed',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a7', pg_temp.h('w7-a'), '…07', pg_temp.h('w7-ok'), pg_temp.h('ip-x')) ->> 'ok'), 'true');
select pg_temp.expect('W7 the 11th code of the hour from that visitor → ip_limit (other account, other number, other path)',
  (select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a1', pg_temp.h('w7-b'), '…07', pg_temp.h('w7-no'), pg_temp.h('ip-x')) ->> 'reason'), 'ip_limit');
select pg_temp.expect('W7 another visitor is not affected',
  (select public.pw_reset_issue('00000000-0000-0000-0000-0000000020a1', pg_temp.h('w7-b'), '…07', pg_temp.h('w7-y'), pg_temp.h('ip-y')) ->> 'ok'), 'true');

-- W8 per visitor: 20 per 24 h
reset role;
insert into public.phone_otp_challenges (user_id, target_hash, code_hash, delivery, created_at, ip_hash)
select '00000000-0000-0000-0000-0000000020a5', pg_temp.h('w8n' || g), pg_temp.h('w8c' || g), 'sent', now() - interval '5 hours', pg_temp.h('ip-z')
  from generate_series(1, 20) g;
set role service_role;
select pg_temp.expect('W8 a 21st code in 24 h from one visitor → ip_limit',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a8', pg_temp.h('w8-a'), '…08', pg_temp.h('w8-no'), pg_temp.h('ip-z')) ->> 'reason'), 'ip_limit');

-- W9 retention: a visitor hash older than 48 h is forgotten on the next issue
reset role;
insert into public.password_reset_challenges (user_id, target_hash, code_hash, delivery, created_at, ip_hash)
values ('00000000-0000-0000-0000-0000000020a2', pg_temp.h('w9n'), pg_temp.h('w9-old'), 'sent', now() - interval '3 days', pg_temp.h('ip-old'));
set role service_role;
select pg_temp.expect('W9 an issue with a visitor hash',
  (select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a6', pg_temp.h('w9-new'), '…09', pg_temp.h('w9-c'), pg_temp.h('ip-w9')) ->> 'ok'), 'true');
reset role;
select pg_temp.expect('W9 the 3-day-old visitor hash is cleared',
  (select coalesce(ip_hash, 'cleared') from public.password_reset_challenges where code_hash = pg_temp.h('w9-old')), 'cleared');
set role service_role;

-- W10 a malformed visitor hash is refused
select pg_temp.expect('W10 a malformed ip hash → 22023',
  pg_temp.try($q$select public.phone_otp_issue('00000000-0000-0000-0000-0000000020a6', repeat('a', 64), 'x', repeat('b', 64), '1.2.3.4')$q$), 'refused:22023');
reset role;

select 'l20_whatsapp_otp_limits.test.sql: all assertions passed' as result;
