-- SUPERSEDED (owner v3 12-11): 20270107_40 reverses L-27 — a freeze keeps the
-- mobile and the licence. This file proves 20270105_10 ALONE; with 20270107_40
-- in its chain it fails at P1 by design. The current behaviour is proved by
-- l27rev_freeze_keeps_identity.test.sql.
--
-- l27_frozen_identity_release.test.sql — proves 20270105_10 (owner package
-- 12-10, L-27): an account the ADMIN froze no longer holds its mobile or its
-- licence number, so the same person signs up again; the admin's restore puts
-- them back, or is refused (and changes nothing) when a new account took them.
--   N  negative control, no freeze: the new account B cannot confirm A's
--      mobile (23505) nor be verified on A's mobile / licence (23505);
--   P1 the admin's freeze (account_deletion_request_for) releases A's mobile,
--      its confirmation and its licence onto the request row;
--   P2 then B confirms the same mobile and is verified with the same licence;
--      no other VERIFIED account counts on that licence for B;
--   R1 the admin's restore while B holds the mobile: refused, 23505
--      ACCOUNT_RESTORE_PHONE_TAKEN; A stays frozen, released, unchanged;
--   R2 … while B holds only the licence: refused, ACCOUNT_RESTORE_LICENCE_TAKEN;
--   R3 … once B holds neither: restored — the same number, the same
--      confirmation stamp, the same licence; the row forgets them;
--   S  a SELF freeze releases nothing and the user's own restore (as the
--      authenticated session) still works; when the admin takes a self request
--      over, it is released;
--   U  «حذف نهائي الآن» (account_purge_claim_user) releases; the purge
--      (account_purge_finish 'purged') drops the held values from the row;
--   B  the backfill released the admin freeze that was already open before the
--      migration (prelude_l27_frozen_before.sql) and left the self freeze;
--   G  the three functions are service_role only.
--
-- CHAIN (run.sh; stubs.sql loads first by itself). 20270105_10 runs TWICE.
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
--     $R/prelude_l27_frozen_before.sql \
--     $M/20270105_10_l27_frozen_identity_release.sql $M/20270105_10_l27_frozen_identity_release.sql \
--     $R/l27_frozen_identity_release.test.sql
--   Expect: «l27_frozen_identity_release: 1 admin freeze(s) released now», then
--   «… 0 …» on the second run, and «… verify: OK» from each run.
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270105_10
--   lines → «P1 the admin's freeze releases A's mobile FAIL: got +966500027001, want <NULL>».
-- Synthetic fixtures only (0500027… numbers, invented names and licences).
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

-- A: the old account (verified lawyer, confirmed mobile). B: the same person's
-- new sign-up (pending, same mobile not yet confirmed, same licence).
-- C: a self freeze. D: «حذف نهائي الآن».
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000027a1'), ('00000000-0000-0000-0000-0000000027b1'),
  ('00000000-0000-0000-0000-0000000027c1'), ('00000000-0000-0000-0000-0000000027d1'),
  ('00000000-0000-0000-0000-0000000027ad');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000027a1', 'lawyer', 'أ قديم',  '+966500027001'),
  ('00000000-0000-0000-0000-0000000027b1', 'lawyer', 'أ جديد', '+966500027001'),
  ('00000000-0000-0000-0000-0000000027c1', 'lawyer', 'ج',      '+966500027301'),
  ('00000000-0000-0000-0000-0000000027d1', 'lawyer', 'د',      '+966500027401'),
  ('00000000-0000-0000-0000-0000000027ad', 'admin',  'مشرف',   null);
update public.profiles set phone_verified_at = '2026-11-01 10:00:00+00'
 where id in ('00000000-0000-0000-0000-0000000027a1', '00000000-0000-0000-0000-0000000027c1', '00000000-0000-0000-0000-0000000027d1');
insert into public.lawyer_profiles (user_id, license_number, verification_status) values
  ('00000000-0000-0000-0000-0000000027a1', '٢٧٠٠١٠', 'verified'),
  ('00000000-0000-0000-0000-0000000027b1', '270010',  'pending'),
  ('00000000-0000-0000-0000-0000000027c1', '273010',  'verified'),
  ('00000000-0000-0000-0000-0000000027d1', '274010',  'verified');

-- ── N: negative control (nothing frozen) ───────────────────────────────────
select pg_temp.expect('N1 without a freeze B cannot confirm A''s mobile',
  pg_temp.try($$update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000027b1'$$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('N2 without a freeze B cannot be verified on A''s mobile (R6)',
  pg_temp.try($$update public.lawyer_profiles set verification_status = 'verified' where user_id = '00000000-0000-0000-0000-0000000027b1'$$),
  'refused:23505:verified_phone_taken');
update public.profiles set phone = '+966500027999' where id = '00000000-0000-0000-0000-0000000027b1';
select pg_temp.expect('N3 without a freeze B cannot be verified on A''s licence (R6 licence index)',
  pg_temp.try($$update public.lawyer_profiles set verification_status = 'verified' where user_id = '00000000-0000-0000-0000-0000000027b1'$$),
  'refused:23505:duplicate key value violates unique constraint "lawyer_profiles_verified_licence_uniq"');
update public.profiles set phone = '+966500027001' where id = '00000000-0000-0000-0000-0000000027b1';

-- ── P: the admin's freeze releases, the new account takes them ──────────────
select public.account_deletion_request_for('00000000-0000-0000-0000-0000000027a1', '00000000-0000-0000-0000-0000000027ad', 'حذف من الإدارة');
select pg_temp.expect('P1 the admin''s freeze releases A''s mobile',
  (select phone from public.profiles where id = '00000000-0000-0000-0000-0000000027a1'), null);
select pg_temp.expect('P1 … and its confirmation',
  (select phone_verified_at::text from public.profiles where id = '00000000-0000-0000-0000-0000000027a1'), null);
select pg_temp.expect('P1 … and its licence number',
  (select license_number from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000027a1'), null);
select pg_temp.expect('P1 … kept on the request row',
  (select released_identity::text from public.account_deletion_requests
    where user_id = '00000000-0000-0000-0000-0000000027a1' and status = 'requested'),
  (select jsonb_build_object('phone', '+966500027001', 'phone_verified_at', '2026-11-01 10:00:00+00'::timestamptz, 'license_number', '٢٧٠٠١٠')::text));
select pg_temp.expect('P1 … A is still verified and frozen (only the identifiers moved)',
  (select lp.verification_status || '/' || r.status from public.lawyer_profiles lp
     join public.account_deletion_requests r on r.user_id = lp.user_id and r.status = 'requested'
    where lp.user_id = '00000000-0000-0000-0000-0000000027a1'), 'verified/requested');

select pg_temp.expect('P2 B confirms the same mobile',
  pg_temp.try($$update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000027b1'$$), 'ok');
select pg_temp.expect('P2 … the same mobile is confirmed on one account only (the phone sign-in finds B)',
  (select string_agg(id::text, ',') from public.profiles where phone = '+966500027001' and phone_verified_at is not null),
  '00000000-0000-0000-0000-0000000027b1');
select pg_temp.expect('P2 … no other VERIFIED account counts on B''s licence (the registry check''s other_verified_claims)',
  (select count(*)::text from public.lawyer_profiles o
    where o.user_id <> '00000000-0000-0000-0000-0000000027b1' and o.verification_status = 'verified'
      and public.lawyer_registry_norm_licence(o.license_number) = public.lawyer_registry_norm_licence('270010')), '0');
select pg_temp.expect('P2 … B is verified on the same mobile and licence',
  pg_temp.try($$update public.lawyer_profiles set verification_status = 'verified' where user_id = '00000000-0000-0000-0000-0000000027b1'$$), 'ok');

-- ── R: the admin's restore ──────────────────────────────────────────────────
select pg_temp.expect('R1 restore while B holds the mobile: refused',
  pg_temp.try($$select public.account_deletion_cancel_for('00000000-0000-0000-0000-0000000027a1', '00000000-0000-0000-0000-0000000027ad')$$),
  'refused:23505:ACCOUNT_RESTORE_PHONE_TAKEN');
select pg_temp.expect('R1 … A stays frozen, released, untouched',
  (select r.status || '/' || coalesce(p.phone, '-') || '/' || coalesce(lp.license_number, '-') || '/' || (r.released_identity ? 'phone')::text
     from public.account_deletion_requests r
     join public.profiles p on p.id = r.user_id
     join public.lawyer_profiles lp on lp.user_id = r.user_id
    where r.user_id = '00000000-0000-0000-0000-0000000027a1' and r.status = 'requested'), 'requested/-/-/true');

update public.profiles set phone = '+966500027888' where id = '00000000-0000-0000-0000-0000000027b1';
select pg_temp.expect('R2 restore while B holds only the licence: refused',
  pg_temp.try($$select public.account_deletion_cancel_for('00000000-0000-0000-0000-0000000027a1', '00000000-0000-0000-0000-0000000027ad')$$),
  'refused:23505:ACCOUNT_RESTORE_LICENCE_TAKEN');
select pg_temp.expect('R2 … and the mobile was not put back either (one transaction)',
  (select coalesce(phone, '-') from public.profiles where id = '00000000-0000-0000-0000-0000000027a1'), '-');

update public.lawyer_profiles set verification_status = 'rejected' where user_id = '00000000-0000-0000-0000-0000000027b1';
set role service_role;  -- as the app calls it (cancelAccountFreezeWith)
select pg_temp.expect('R3 restore once B holds neither: done',
  pg_temp.try($$select public.account_deletion_cancel_for('00000000-0000-0000-0000-0000000027a1', '00000000-0000-0000-0000-0000000027ad')$$), 'ok');
reset role;
select pg_temp.expect('R3 … the same number, the same confirmation stamp, the same licence',
  (select p.phone || '/' || p.phone_verified_at::text || '/' || lp.license_number || '/' || lp.verification_status
     from public.profiles p join public.lawyer_profiles lp on lp.user_id = p.id
    where p.id = '00000000-0000-0000-0000-0000000027a1'),
  '+966500027001/' || ('2026-11-01 10:00:00+00'::timestamptz)::text || '/٢٧٠٠١٠/verified');
select pg_temp.expect('R3 … the request is cancelled and forgets them',
  (select status || '/' || coalesce(released_identity::text, 'null') from public.account_deletion_requests
    where user_id = '00000000-0000-0000-0000-0000000027a1'), 'cancelled/null');

-- ── S: a self freeze ────────────────────────────────────────────────────────
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000027c1', false);
select public.request_account_deletion('أريد حذف حسابي');
reset role;
select pg_temp.expect('S1 a self freeze releases nothing',
  (select coalesce(p.phone, '-') || '/' || coalesce(r.released_identity::text, 'null')
     from public.profiles p join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000027c1'), '+966500027301/null');
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000027c1', false);
select pg_temp.expect('S2 the user''s own restore (his session) still works',
  (select public.cancel_account_deletion()::text), 'true');
select public.request_account_deletion('مرة أخرى');
reset role;
select set_config('test.uid', '', false);
select public.account_deletion_request_for('00000000-0000-0000-0000-0000000027c1', '00000000-0000-0000-0000-0000000027ad', 'الإدارة تتولى');
select pg_temp.expect('S3 a self request the admin takes over is released',
  (select coalesce(p.phone, '-') || '/' || (r.released_identity->>'phone') || '/' || r.requested_by
     from public.profiles p join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000027c1'), '-/+966500027301/admin');

-- ── U: «حذف نهائي الآن» ─────────────────────────────────────────────────────
select public.account_purge_claim_user('00000000-0000-0000-0000-0000000027d1', '00000000-0000-0000-0000-0000000027ad');
select pg_temp.expect('U1 the purge claim releases',
  (select coalesce(p.phone, '-') || '/' || coalesce(lp.license_number, '-') || '/' || r.status
     from public.account_deletion_requests r
     join public.profiles p on p.id = r.user_id
     join public.lawyer_profiles lp on lp.user_id = r.user_id
    where r.user_id = '00000000-0000-0000-0000-0000000027d1'), '-/-/purging');
select public.account_purge_finish((select id from public.account_deletion_requests
                                     where user_id = '00000000-0000-0000-0000-0000000027d1' and status = 'purging'),
                                   'purged', '{}'::jsonb, null);
select pg_temp.expect('U2 a purged request keeps no mobile or licence',
  (select status || '/' || coalesce(released_identity::text, 'null') from public.account_deletion_requests
    where user_id = '00000000-0000-0000-0000-0000000027d1'), 'purged/null');

-- ── B: the backfill ─────────────────────────────────────────────────────────
select pg_temp.expect('B1 the admin freeze open before the migration was released',
  (select coalesce(p.phone, '-') || '/' || coalesce(lp.license_number, '-') || '/' || (r.released_identity->>'license_number')
     from public.profiles p join public.lawyer_profiles lp on lp.user_id = p.id
     join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000027e1'), '-/-/275010');
select pg_temp.expect('B2 the self freeze open before the migration was left alone',
  (select p.phone || '/' || coalesce(r.released_identity::text, 'null')
     from public.profiles p join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000027f1'), '+966500027601/null');

-- ── G: grants ───────────────────────────────────────────────────────────────
select pg_temp.expect('G1 only the service role runs the three functions',
  (select string_agg(f || ':' || has_function_privilege('authenticated', f, 'EXECUTE')::text
                         || ':' || has_function_privilege('anon', f, 'EXECUTE')::text
                         || ':' || has_function_privilege('service_role', f, 'EXECUTE')::text, ',' order by f)
     from unnest(array['public.account_identity_release(uuid)', 'public.account_identity_reclaim(uuid, jsonb)',
                       'public.account_deletion_identity_hold()']) f),
  'public.account_deletion_identity_hold():false:false:true,public.account_identity_reclaim(uuid, jsonb):false:false:true,public.account_identity_release(uuid):false:false:true');
