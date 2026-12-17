-- r29_delete_and_ban.test.sql — proves 20270117_50 (release 29, E5; owner v9,
-- decision 5): «حذف نهائي + حظر دائم» keeps the mobile / e-mail / licence number
-- of a deleted account banned, while the ordinary permanent delete frees them.
--   O  the ordinary permanent delete: no ban row, a new account takes all three;
--   R  who and what is refused: not a super_admin, a short reason, oneself, a
--      staff account, nothing to ban, no such account — and no ban is left;
--   C  a refused purge claim (an ordinary purge is running) leaves no ban;
--   B  the ban: one row, the audit row (last 4 digits only), the claim; the
--      banned account's own freeze / purge writes are not refused; a second
--      order goes on with the same ban;
--   S  sign-up through handle_new_user after the delete: the mobile in three
--      spellings, the e-mail in any case, the licence in Arabic digits — all
--      refused; a change of e-mail / mobile confirmation / licence onto them too;
--   N  signup_phone_unavailable / signup_identity_held answer the sign-up form;
--   L  lifting: super_admin + reason, one identifier, then the rest; audited;
--      the released identifiers are erased and usable again;
--   T  the linked team members (20270116_10 team_controls): a lawyer by type with
--      no platform_staff row is refused while linked, not once disabled; a
--      database without that table bans as usual;
--   G  privileges.
--
-- CHAIN (run.sh; stubs.sql loads first by itself). 20270117_50 runs TWICE.
-- From the repo root, in Git Bash (PG_IMAGE=postgres:15-alpine):
--   R=supabase/tests/rls; M=supabase/migrations; PG_IMAGE=postgres:15-alpine bash $R/run.sh \
--     $R/prelude_lawyer_profiles_live.sql $R/prelude_signup_metadata_live.sql \
--     $M/20261016_10_lawyer_profiles_select_column_lock.sql $M/20261019_20_lawyer_practice_kind.sql \
--     $R/prelude_case_tables_real.sql $M/20260903_phase1_case_tables.sql \
--     $M/20260903_phase2_clients_and_firm_membership.sql $M/20260904_phase5_deadline_radar.sql \
--     $M/20261019_21_consultant_court_write_guard.sql $M/20260905_phase3_consultations_and_contracts.sql \
--     $M/20260910_case_notes.sql $M/20261017_41_notes_visibility_case_team.sql \
--     $R/prelude_attachments_live.sql $M/20261025_51_soft_delete_case_notes_docs.sql \
--     $M/20261025_31_dashboard_notes.sql $M/20261025_32_case_tracking_links.sql \
--     $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $M/20260706_entitlement_requests.sql $R/prelude_storage_objects_stub.sql \
--     $M/20261026_70_account_deletion.sql \
--     $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql $M/20261208_50_l18_confirmed_phone_unique.sql \
--     $R/prelude_lawyer_registry_base.sql $M/20261122_40_lawyer_registry.sql \
--     $R/prelude_l11_sec_phone.sql $M/20261201_10_l11_sec_fees_scope_device_phone.sql \
--     $R/prelude_l27_frozen_before.sql $M/20270105_10_l27_frozen_identity_release.sql \
--     $M/20270107_40_l27_freeze_keeps_identity.sql $M/20261215_41_l20_signup_phone_guard.sql \
--     $R/prelude_l17_pwreset.sql $M/20261207_10_password_reset_whatsapp.sql \
--     $M/20261208_20_phone_sign_in_resolver.sql $M/20270113_10_lawyer_no_email_signup.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql $R/prelude_admin_audit_events_live.sql \
--     $M/20270116_10_team_controls.sql \
--     $M/20270117_50_delete_and_ban.sql $M/20270117_50_delete_and_ban.sql \
--     $R/r29_delete_and_ban.test.sql
--   Expect from each run of 20270117_50: «delete_and_ban verify: OK …».
--   Also once with $R/prelude_prod_search_path.sql before the 20270117_50 lines.
-- NEGATIVE CONTROL (must FAIL): drop the two 20270117_50 lines →
--   «G0 the table account_bans exists FAIL: got false, want true».
-- NEGATIVE CONTROL 2 (must FAIL): 20270117_50 of commit d32c0a0e (no
--   team_controls check) → «T1 a linked team lawyer is refused FAIL: got ok».
-- Synthetic fixtures only (05000296… numbers, example.test, invented licences).
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
  raise notice '% PASS: %', label, coalesce(got, '<NULL>');
end $$;
-- 'ok', or 'refused:' + sqlstate + the message's leading token.
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return 'refused:' || sqlstate || ':' || split_part(sqlerrm, ':', 1);
end $$;
create or replace function pg_temp.id(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-0000000296' || lpad(n::text, 2, '0'))::uuid
$$;

select pg_temp.expect('G0 the table account_bans exists', (to_regclass('public.account_bans') is not null)::text, 'true');

-- The real sign-up path: auth.users → handle_new_user → profiles + lawyer_profiles.
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
create or replace function pg_temp.signup(n int, p_email text, p_phone text, p_licence text default null)
returns text language plpgsql as $$
begin
  insert into auth.users (id, email, raw_user_meta_data)
  values (pg_temp.id(n), p_email, jsonb_strip_nulls(jsonb_build_object(
    'full_name', 'حساب ' || n, 'phone', p_phone, 'license_number', p_licence,
    'user_type', case when p_licence is null then 'individual' else 'lawyer' end)));
  return 'ok';
exception when others then
  return 'refused:' || sqlstate || ':' || split_part(sqlerrm, ':', 1);
end $$;
create or replace function pg_temp.ban(p_actor int, p_user int, p_reason text default 'انتحال صفة محامٍ مرخّص') returns text language sql as $$
  select pg_temp.try(format('select public.account_ban_and_claim(%L, %L, %L)', pg_temp.id(p_actor), pg_temp.id(p_user), p_reason))
$$;

-- 90 super admin, 91 operations admin, 92 another super admin
insert into auth.users (id, email) values
  (pg_temp.id(90), 'sa@example.test'), (pg_temp.id(91), 'ops@example.test'), (pg_temp.id(92), 'sa2@example.test');
update public.profiles set user_type = 'admin' where id in (pg_temp.id(90), pg_temp.id(91), pg_temp.id(92));
insert into public.platform_staff (user_id, staff_role) values
  (pg_temp.id(90), 'super_admin'), (pg_temp.id(91), 'operations'), (pg_temp.id(92), 'super_admin');

-- ── O: the ordinary permanent delete is untouched ───────────────────────────
select pg_temp.expect('O1 a lawyer signs up', pg_temp.signup(1, 'plain@example.test', '0500029601', '296001'), 'ok');
update public.profiles set phone_verified_at = now() where id = pg_temp.id(1);
update public.lawyer_profiles set verification_status = 'verified' where user_id = pg_temp.id(1);
select pg_temp.expect('O2 while the account exists its mobile is refused to others',
  pg_temp.signup(2, 'plain2@example.test', '0500029601'), 'refused:23505:signup_phone_unavailable');
select pg_temp.expect('O3 the ordinary purge claim works as before',
  (public.account_purge_claim_user(pg_temp.id(1), pg_temp.id(90)) is not null)::text, 'true');
delete from auth.users where id = pg_temp.id(1);
select public.account_purge_finish((select id from public.account_deletion_requests where user_id = pg_temp.id(1) and status = 'purging'), 'purged', '{}'::jsonb, null);
select pg_temp.expect('O4 it leaves no ban', (select count(*)::text from public.account_bans), '0');
select pg_temp.expect('O5 the same mobile, e-mail and licence open a new account',
  pg_temp.signup(3, 'plain@example.test', '0500029601', '296001'), 'ok');
select pg_temp.expect('O5 … verified on that mobile and licence',
  pg_temp.try(format($$update public.profiles set phone_verified_at = now() where id = %L$$, pg_temp.id(3))) || '/' ||
  pg_temp.try(format($$update public.lawyer_profiles set verification_status = 'verified' where user_id = %L$$, pg_temp.id(3))), 'ok/ok');

-- ── R: refusals ─────────────────────────────────────────────────────────────
select pg_temp.expect('R0 the account to ban signs up', pg_temp.signup(10, 'Banned@Example.test', '0500029610', '٢٩٦/٠١٠'), 'ok');
update public.profiles set phone_verified_at = now() where id = pg_temp.id(10);
update public.lawyer_profiles set verification_status = 'verified' where user_id = pg_temp.id(10);
select pg_temp.expect('R1 an operations admin is refused', pg_temp.ban(91, 10), 'refused:42501:ACCOUNT_BAN_FORBIDDEN');
select pg_temp.expect('R1 … and a user who is no staff', pg_temp.ban(3, 10), 'refused:42501:ACCOUNT_BAN_FORBIDDEN');
select pg_temp.expect('R2 a reason of nine characters', pg_temp.ban(90, 10, '  123456789  '), 'refused:22023:ACCOUNT_BAN_REASON');
select pg_temp.expect('R2 … and no reason', pg_temp.try(format('select public.account_ban_and_claim(%L, %L, null)', pg_temp.id(90), pg_temp.id(10))), 'refused:22023:ACCOUNT_BAN_REASON');
select pg_temp.expect('R3 oneself', pg_temp.ban(90, 90), 'refused:55000:ACCOUNT_BAN_SELF');
select pg_temp.expect('R4 a staff account', pg_temp.ban(90, 91), 'refused:55000:ACCOUNT_BAN_STAFF');
select pg_temp.expect('R5 no such account', pg_temp.ban(90, 77), 'refused:P0002:ACCOUNT_BAN_NO_USER');
insert into auth.users (id, email) values (pg_temp.id(11), null);
select pg_temp.expect('R6 an account with nothing to ban', pg_temp.ban(90, 11), 'refused:55000:ACCOUNT_BAN_NOTHING');
select pg_temp.expect('R7 none of these left a ban, a freeze or an audit row',
  (select count(*) from public.account_bans)::text || '/' ||
  (select count(*) from public.account_deletion_requests where user_id = pg_temp.id(10))::text || '/' ||
  (select count(*) from public.admin_audit_events where action = 'account_banned')::text, '0/0/0');

-- ── C: a refused claim rolls the ban back ───────────────────────────────────
select pg_temp.expect('C0 an account whose ordinary purge is running', pg_temp.signup(12, 'running@example.test', '0500029612') || '/' ||
  (public.account_purge_claim_user(pg_temp.id(12), pg_temp.id(92)) is not null)::text, 'ok/true');
select pg_temp.expect('C1 the claim refuses a second one, and the order with it', pg_temp.ban(90, 12), 'refused:55000:ACCOUNT_PURGE_IN_PROGRESS');
select pg_temp.expect('C2 … and leaves no ban and no audit row',
  (select count(*) from public.account_bans)::text || '/' ||
  (select count(*) from public.admin_audit_events where action = 'account_banned')::text, '0/0');

-- ── B: the ban ──────────────────────────────────────────────────────────────
select public.account_ban_and_claim(pg_temp.id(90), pg_temp.id(10), '  انتحال صفة محامٍ مرخّص  ') as b1 \gset
select pg_temp.expect('B1 it answers with the ban, what it holds and the purge request',
  ((:'b1'::jsonb ->> 'ban_id') is not null)::text || '/' || (:'b1'::jsonb ->> 'identifiers') || '/' ||
  (select status || '/' || requested_by from public.account_deletion_requests where id = (:'b1'::jsonb ->> 'request_id')::uuid),
  'true/["phone", "email", "licence"]/purging/admin');
select pg_temp.expect('B2 the row holds the three keys, the trimmed reason and who',
  (select phone_key || '|' || email_key || '|' || licence_key || '|' || reason || '|' || (banned_by = pg_temp.id(90))::text from public.account_bans),
  '966500029610|banned@example.test|296/010|انتحال صفة محامٍ مرخّص|true');
select pg_temp.expect('B3 the audit row: the reason and the last four digits, never the number or the address',
  (select metadata::text || '/' || (position('966500029610' in (to_jsonb(a)::text)) + position('example.test' in (to_jsonb(a)::text)))::text
     from public.admin_audit_events a where action = 'account_banned'),
  '{"reason": "انتحال صفة محامٍ مرخّص", "phone_last4": "9610"}/0');
select pg_temp.expect('B4 the banned account''s own rows are still written (the purge works on them)',
  pg_temp.try(format($$update public.profiles set phone = phone, phone_verified_at = now(), display_name = 'x' where id = %L$$, pg_temp.id(10))) || '/' ||
  pg_temp.try(format($$update auth.users set email = 'BANNED@example.test' where id = %L$$, pg_temp.id(10))) || '/' ||
  pg_temp.try(format($$update public.lawyer_profiles set license_number = '296-010' where user_id = %L$$, pg_temp.id(10))), 'ok/ok/ok');
select pg_temp.expect('B5 another purge order while it runs is refused, and changes nothing',
  pg_temp.ban(90, 10) || '/' || (select count(*) from public.account_bans)::text, 'refused:55000:ACCOUNT_PURGE_IN_PROGRESS/1');
select public.account_purge_finish((:'b1'::jsonb ->> 'request_id')::uuid, 'blocked', '{}'::jsonb, 'تعذر حذف ملف');
select public.account_ban_and_claim(pg_temp.id(92), pg_temp.id(10), 'متابعة الحذف بعد التعذر') as b2 \gset
select pg_temp.expect('B6 after a blocked purge the order goes on with the same ban, not a second one',
  (:'b2'::jsonb ->> 'ban_id' = :'b1'::jsonb ->> 'ban_id')::text || '/' || (select count(*) from public.account_bans)::text || '/' ||
  (select count(*) from public.admin_audit_events where action = 'account_banned')::text, 'true/1/1');
delete from auth.users where id = pg_temp.id(10);
select public.account_purge_finish((:'b2'::jsonb ->> 'request_id')::uuid, 'purged', '{}'::jsonb, null);
select pg_temp.expect('B7 the account is gone and the ban stays',
  (select count(*) from public.profiles where id = pg_temp.id(10))::text || '/' ||
  (select count(*) from public.account_bans where account_id = pg_temp.id(10) and lifted_at is null)::text, '0/1');

-- ── S: signing up again ─────────────────────────────────────────────────────
select pg_temp.expect('S1 the mobile as 05…',     pg_temp.signup(20, 'n1@example.test', '0500029610'),        'refused:23505:signup_phone_unavailable');
select pg_temp.expect('S1 the mobile as +966 5…', pg_temp.signup(20, 'n1@example.test', '+966 50 002 9610'),  'refused:23505:signup_phone_unavailable');
select pg_temp.expect('S1 the mobile as 009665…, Arabic digits', pg_temp.signup(20, 'n1@example.test', '٠٠٩٦٦٥٠٠٠٢٩٦١٠'), 'refused:23505:signup_phone_unavailable');
select pg_temp.expect('S2 the e-mail, another mobile', pg_temp.signup(20, 'BANNED@example.TEST', '0500029620'), 'refused:23505:account_banned_email');
select pg_temp.expect('S3 the licence, another mobile and e-mail', pg_temp.signup(20, 'n1@example.test', '0500029620', '٢٩٦ - ٠١٠'), 'refused:23505:account_banned_licence');
select pg_temp.expect('S4 no refused sign-up left an account', (select count(*)::text from auth.users where id = pg_temp.id(20)), '0');
select pg_temp.expect('S5 a person with none of the three signs up', pg_temp.signup(21, 'n2@example.test', '0500029621', '296021'), 'ok');
select pg_temp.expect('S6 that account cannot move onto the e-mail or the licence',
  pg_temp.try(format($$update auth.users set email = 'banned@example.test' where id = %L$$, pg_temp.id(21))) || '/' ||
  pg_temp.try(format($$update public.lawyer_profiles set license_number = '296/010' where user_id = %L$$, pg_temp.id(21))),
  'refused:23505:account_banned_email/refused:23505:account_banned_licence');
-- as for a number confirmed elsewhere: it may be typed (a change drops the confirmation), never confirmed
update public.profiles set phone = '+966500029610' where id = pg_temp.id(21);
select pg_temp.expect('S6 … nor confirm the mobile',
  pg_temp.try(format($$update public.profiles set phone_verified_at = now() where id = %L$$, pg_temp.id(21))), 'refused:23505:confirmed_phone_taken');
update public.profiles set phone = '+966500029621' where id = pg_temp.id(21);
select pg_temp.expect('S7 an unrelated write on that account is not refused',
  pg_temp.try(format($$update public.lawyer_profiles set verification_status = 'verified' where user_id = %L$$, pg_temp.id(21))) || '/' ||
  pg_temp.try(format($$update auth.users set email = 'n2b@example.test' where id = %L$$, pg_temp.id(21))), 'ok/ok');

-- ── N: what the sign-up form asks ───────────────────────────────────────────
set role service_role;
select pg_temp.expect('N1 the mobile check says taken', public.signup_phone_unavailable(null, '0500029610')::text, 'true');
select pg_temp.expect('N2 which of the two was it', coalesce(public.signup_identity_held(' Banned@example.test ', '1'), '-') || '/' ||
  coalesce(public.signup_identity_held('n9@example.test', '296010/'), '-') || '/' ||
  coalesce(public.signup_identity_held('n9@example.test', '296/010'), '-') || '/' ||
  coalesce(public.signup_identity_held(null, null), '-') || '/' || coalesce(public.signup_identity_held('', ''), '-'), 'email/-/licence/-/-');
select pg_temp.expect('N3 the app reads the list but cannot write it',
  (select count(*) from public.account_bans)::text || '/' || pg_temp.try('update public.account_bans set reason = reason'), '1/refused:42501:permission denied for table account_bans');
reset role;

-- ── L: lifting ──────────────────────────────────────────────────────────────
select id as ban from public.account_bans where account_id = pg_temp.id(10) \gset
create or replace function pg_temp.lift(p_actor int, p_ban uuid, p_reason text, p_kind text default null) returns text language sql as $$
  select pg_temp.try(format('select public.account_ban_lift(%L, %L, %L, %L)', pg_temp.id(p_actor), p_ban, p_reason, p_kind))
$$;
select pg_temp.expect('L1 an operations admin is refused', pg_temp.lift(91, :'ban', 'ترخيص يخص محامياً آخر'), 'refused:42501:ACCOUNT_BAN_FORBIDDEN');
select pg_temp.expect('L2 a short reason is refused', pg_temp.lift(90, :'ban', 'خطأ'), 'refused:22023:ACCOUNT_BAN_REASON');
select pg_temp.expect('L3 an unknown identifier is refused', pg_temp.lift(90, :'ban', 'ترخيص يخص محامياً آخر', 'name'), 'refused:P0002:ACCOUNT_BAN_NOT_FOUND');
select pg_temp.expect('L4 the licence alone is released',
  public.account_ban_lift(pg_temp.id(90), :'ban', 'ترخيص يخص محامياً آخر', 'licence')::text, '{"left": ["phone", "email"], "released": ["licence"]}');
select pg_temp.expect('L4 … its real owner signs up with it, the mobile and e-mail stay refused',
  pg_temp.signup(22, 'real@example.test', '0500029622', '296010') || '/' || pg_temp.signup(23, 'real2@example.test', '0500029623', '296/010') || '/' ||
  pg_temp.signup(24, 'n4@example.test', '0500029610') || '/' || pg_temp.signup(24, 'banned@example.test', '0500029624'),
  'ok/ok/refused:23505:signup_phone_unavailable/refused:23505:account_banned_email');
select pg_temp.expect('L5 the rest is lifted', public.account_ban_lift(pg_temp.id(92), :'ban', 'قُبل تظلم صاحب الحساب')::text, '{"left": [], "released": ["phone", "email"]}');
select pg_temp.expect('L5 … the person signs up again with the same mobile and e-mail', pg_temp.signup(25, 'banned@example.test', '0500029610'), 'ok');
select pg_temp.expect('L6 the lifted row keeps who and why, and no identifier',
  (select num_nonnulls(phone_key, email_key, licence_key)::text || '/' || (lifted_by = pg_temp.id(92))::text || '/' || lift_reason || '/' || reason from public.account_bans),
  '0/true/قُبل تظلم صاحب الحساب/انتحال صفة محامٍ مرخّص');
select pg_temp.expect('L7 both lifts are audited, with no full number or address',
  (select count(*)::text || '/' || max(metadata ->> 'phone_last4') || '/' ||
          sum(position('966500029610' in (to_jsonb(a)::text)) + position('example.test' in (to_jsonb(a)::text)))::text
     from public.admin_audit_events a where action = 'account_ban_lifted'), '2/9610/0');
select pg_temp.expect('L8 a lifted ban cannot be lifted twice', pg_temp.lift(90, :'ban', 'محاولة ثانية للرفع'), 'refused:P0002:ACCOUNT_BAN_NOT_FOUND');
select pg_temp.expect('L9 the account of L5 can be banned again', pg_temp.ban(90, 25, 'عاد إلى المخالفة نفسها'), 'ok');
select pg_temp.expect('L9 … a new row', (select count(*)::text from public.account_bans), '2');

-- ── E: an account without an e-mail: the placeholder is never banned ────────
insert into auth.users (id, email) values (pg_temp.id(30), '3f2b1c4d-1111-4222-8333-444455556630@old.example.test');
update auth.users set email = '3f2b1c4d-1111-4222-8333-444455556630@no-email.invalid' where id = pg_temp.id(30);
update public.profiles set phone = '+966500029630' where id = pg_temp.id(30);
select pg_temp.expect('E1 only its mobile is banned',
  public.account_ban_and_claim(pg_temp.id(90), pg_temp.id(30), 'رسائل احتيال متكررة') ->> 'identifiers', '["phone"]');

-- ── T: the linked team members ──────────────────────────────────────────────
select pg_temp.expect('T0 a team lawyer and two others sign up', pg_temp.signup(40, 'r29-team@nezamy.sa', '0500029640', '296040') || '/' ||
  pg_temp.signup(41, 'r29-team-off@nezamy.sa', '0500029641', '296041') || '/' || pg_temp.signup(42, 'n42@example.test', '0500029642', '296042'), 'ok/ok/ok');
insert into public.team_controls (user_id, member, address, enabled) values
  (pg_temp.id(40), 'majed', 'r29-team@nezamy.sa', true), (pg_temp.id(41), 'bassam', 'r29-team-off@nezamy.sa', false);
select pg_temp.expect('T1 a linked team lawyer is refused', pg_temp.ban(90, 40), 'refused:55000:ACCOUNT_BAN_STAFF');
select pg_temp.expect('T1 … nothing was banned, frozen or audited',
  (select count(*) from public.account_bans where account_id = pg_temp.id(40))::text || '/' ||
  (select count(*) from public.account_deletion_requests where user_id = pg_temp.id(40))::text || '/' ||
  (select count(*) from public.admin_audit_events where action = 'account_banned' and target_id = pg_temp.id(40)::text)::text, '0/0/0');
select pg_temp.expect('T2 a member whose access was disabled in the team tools may be banned', pg_temp.ban(90, 41), 'ok');
alter table public.team_controls rename to team_controls_away;
select pg_temp.expect('T3 without the team table the order works as usual', pg_temp.ban(90, 42), 'ok');
alter table public.team_controls_away rename to team_controls;

-- ── G: privileges ───────────────────────────────────────────────────────────
set role authenticated;
select pg_temp.expect('G1 a signed-in user reads no ban and runs no ban function',
  pg_temp.try('select count(*) from public.account_bans') || '/' || pg_temp.try($$select public.account_banned(null, 'phone', '05')$$) || '/' ||
  pg_temp.try(format('select public.account_ban_lift(%L, %L, %L)', pg_temp.id(90), gen_random_uuid(), 'سبب طويل بما يكفي')) || '/' ||
  pg_temp.try($$select public.signup_identity_held('a', 'b')$$),
  'refused:42501:permission denied for table account_bans/refused:42501:permission denied for function account_banned/refused:42501:permission denied for function account_ban_lift/refused:42501:permission denied for function signup_identity_held');
reset role;
select 'r29_delete_and_ban: ALL PASS';
