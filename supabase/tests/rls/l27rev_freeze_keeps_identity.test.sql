-- l27rev_freeze_keeps_identity.test.sql — proves 20270107_40 (owner package v3
-- 12-11, L-27 reversed): an admin freeze KEEPS the account's mobile (with its
-- confirmation) and licence number reserved again; only the permanent delete
-- frees them. The values 20270105_10 had released are given back, a collision
-- is skipped without aborting the file, the admin's restore of a row still
-- released reclaims it, and a purge drops what a row still holds.
--   B  the give-back: the backfill's row (E), a blocked row (G), a row whose
--      mobile a new sign-up holds unconfirmed (M; that account then cannot
--      confirm it), and a row with nothing held (L) — each keeps its freeze;
--   C  the skipped rows keep their json and stay as they were: H (a new account
--      confirmed the mobile), K (a new lawyer was verified on the licence — the
--      mobile is not put back either: one row, one transaction), P (the admin
--      refilled the mobile slot);
--   N  a NEW admin freeze releases nothing: the mobile, its confirmation and the
--      licence stay, and another account can neither confirm that mobile nor be
--      verified on that licence;
--   S  a self request the administration takes over releases nothing either;
--   U  «حذف نهائي الآن» keeps them until the account is deleted; once deleted
--      (deleteUser; the profile rows cascade) a new account takes both;
--   X  the admin's restore of a row still released: refused while the collision
--      lasts (23505 ACCOUNT_RESTORE_LICENCE_TAKEN — the app still maps it),
--      done once it is gone (the values come back, the json is dropped);
--   D  a purge drops the json of a row that still holds one;
--   G  the trigger function no longer releases and still reclaims; the three
--      functions are still service_role only.
--   F  «المجمَّدون»: admin_user_frozen is true while a request is open, false
--      once cancelled / purged / never; service_role only.
--
-- CHAIN (run.sh; stubs.sql loads first by itself). 20270107_40 runs TWICE.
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
--     $R/prelude_l27rev_released.sql \
--     $M/20270107_40_l27_freeze_keeps_identity.sql $M/20270107_40_l27_freeze_keeps_identity.sql \
--     $R/l27rev_freeze_keeps_identity.test.sql
--   Expect from EACH run of 20270107_40: three «request … NOT given back»
--   NOTICEs (H: ACCOUNT_RESTORE_PHONE_TAKEN, K: ACCOUNT_RESTORE_LICENCE_TAKEN,
--   P: SLOT_REFILLED), «4 … given back, 3 skipped» on the first run and
--   «0 … given back, 3 skipped» on the second, and «… verify: OK».
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270107_40
--   lines → «B1 … FAIL: got -/false/-/requested/…».
-- Synthetic fixtures only (05000271…/0500028… numbers, invented names and licences).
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
-- mobile / confirmed? / licence / request status / json, for one account's open request
create or replace function pg_temp.state(p_user uuid) returns text language sql as $$
  select coalesce(p.phone, '-') || '/' || (p.phone_verified_at is not null)::text || '/'
         || coalesce(lp.license_number, '-') || '/' || coalesce(r.status, 'none') || '/'
         || coalesce(r.released_identity::text, 'null')
    from public.profiles p
    left join public.lawyer_profiles lp on lp.user_id = p.id
    left join public.account_deletion_requests r on r.user_id = p.id and r.status in ('requested', 'purging', 'blocked')
   where p.id = p_user
$$;

-- ── B: the give-back ────────────────────────────────────────────────────────
select pg_temp.expect('B1 the backfill''s admin freeze (E) has its mobile, confirmation and licence back, still frozen',
  pg_temp.state('00000000-0000-0000-0000-0000000027e1'), '+966500027501/true/275010/requested/null');
select pg_temp.expect('B2 the BLOCKED admin freeze (G) has them back, still blocked',
  pg_temp.state('00000000-0000-0000-0000-0000000028a1'), '+966500028001/true/280010/blocked/null');
select pg_temp.expect('B2 … with the same confirmation stamp',
  (select phone_verified_at::text from public.profiles where id = '00000000-0000-0000-0000-0000000028a1'),
  ('2026-11-02 10:00:00+00'::timestamptz)::text);
select pg_temp.expect('B3 M has its mobile back although a new sign-up holds it unconfirmed',
  pg_temp.state('00000000-0000-0000-0000-0000000028e1'), '+966500028401/true/284010/requested/null');
select pg_temp.expect('B3 … and that new account can no longer confirm it (the freeze keeps it)',
  pg_temp.try($$update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028e2'$$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('B4 a row that held nothing (L) forgets its empty json',
  pg_temp.state('00000000-0000-0000-0000-0000000028d1'), '-/false/-/requested/null');
select pg_temp.expect('B5 the self freeze open before 20270105_10 was never touched',
  pg_temp.state('00000000-0000-0000-0000-0000000027f1'), '+966500027601/true/276010/requested/null');

-- ── C: the skipped rows ─────────────────────────────────────────────────────
select pg_temp.expect('C1 H (its mobile confirmed by another account) is skipped: nothing written back, json kept',
  (select coalesce(p.phone, '-') || '/' || coalesce(lp.license_number, '-') || '/' || r.status || '/' || (r.released_identity->>'phone')
     from public.profiles p join public.lawyer_profiles lp on lp.user_id = p.id
     join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000028b1'), '-/-/requested/+966500028101');
select pg_temp.expect('C2 K (its licence verified on another account) is skipped — the mobile is not put back either',
  (select coalesce(p.phone, '-') || '/' || coalesce(lp.license_number, '-') || '/' || (r.released_identity->>'license_number')
     from public.profiles p join public.lawyer_profiles lp on lp.user_id = p.id
     join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000028c1'), '-/-/٢٨٢٠١٠');
select pg_temp.expect('C3 P (mobile slot refilled by the admin) is skipped — the licence is not put back either',
  (select coalesce(p.phone, '-') || '/' || coalesce(lp.license_number, '-') || '/' || (r.released_identity->>'phone')
     from public.profiles p join public.lawyer_profiles lp on lp.user_id = p.id
     join public.account_deletion_requests r on r.user_id = p.id and r.status = 'requested'
    where p.id = '00000000-0000-0000-0000-0000000028f1'), '+966500028599/-/+966500028501');
select pg_temp.expect('C4 exactly the three skipped rows still hold a released identity',
  (select count(*)::text from public.account_deletion_requests
    where status in ('requested', 'purging', 'blocked') and released_identity is not null), '3');

-- ── N: a new admin freeze keeps everything ──────────────────────────────────
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000028a7'), ('00000000-0000-0000-0000-0000000028a8'),
  ('00000000-0000-0000-0000-0000000028a9');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000028a7', 'lawyer',     'ق',        '+966500028601'),
  ('00000000-0000-0000-0000-0000000028a8', 'individual', 'ق جديد',   '+966500028601'),
  ('00000000-0000-0000-0000-0000000028a9', 'lawyer',     'ق محامٍ',  '+966500028699');
update public.profiles set phone_verified_at = '2026-11-03 10:00:00+00' where id = '00000000-0000-0000-0000-0000000028a7';
insert into public.lawyer_profiles (user_id, license_number, verification_status) values
  ('00000000-0000-0000-0000-0000000028a7', '286010', 'verified'),
  ('00000000-0000-0000-0000-0000000028a9', '286010', 'pending');
select public.account_deletion_request_for('00000000-0000-0000-0000-0000000028a7', '00000000-0000-0000-0000-0000000028ad', 'تجميد إداري جديد');
select pg_temp.expect('N1 a new admin freeze keeps the mobile, its confirmation and the licence (nothing released)',
  pg_temp.state('00000000-0000-0000-0000-0000000028a7'), '+966500028601/true/286010/requested/null');
select pg_temp.expect('N2 … so another account cannot confirm that mobile',
  pg_temp.try($$update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028a8'$$),
  'refused:23505:confirmed_phone_taken');
select pg_temp.expect('N3 … nor be verified on that licence',
  pg_temp.try($$update public.lawyer_profiles set verification_status = 'verified' where user_id = '00000000-0000-0000-0000-0000000028a9'$$),
  'refused:23505:duplicate key value violates unique constraint "lawyer_profiles_verified_licence_uniq"');

-- ── S: a self request the administration takes over ─────────────────────────
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000028a5');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000028a5', 'lawyer', 'ص', '+966500028701');
update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028a5';
insert into public.lawyer_profiles (user_id, license_number, verification_status) values
  ('00000000-0000-0000-0000-0000000028a5', '287010', 'verified');
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000028a5', false);
select public.request_account_deletion('أريد حذف حسابي');
reset role;
select set_config('test.uid', '', false);
select public.account_deletion_request_for('00000000-0000-0000-0000-0000000028a5', '00000000-0000-0000-0000-0000000028ad', 'الإدارة تتولى');
select pg_temp.expect('S1 a self request the admin takes over releases nothing',
  (select pg_temp.state('00000000-0000-0000-0000-0000000028a5') || '/' || requested_by
     from public.account_deletion_requests where user_id = '00000000-0000-0000-0000-0000000028a5' and status = 'requested'),
  '+966500028701/true/287010/requested/null/admin');

-- ── U: «حذف نهائي الآن» keeps them until the account is deleted ─────────────
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000028a3'), ('00000000-0000-0000-0000-0000000028a4');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000028a3', 'lawyer', 'ر',      '+966500028801'),
  ('00000000-0000-0000-0000-0000000028a4', 'lawyer', 'ر جديد', '+966500028801');
update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028a3';
insert into public.lawyer_profiles (user_id, license_number, verification_status) values
  ('00000000-0000-0000-0000-0000000028a3', '288010', 'verified'),
  ('00000000-0000-0000-0000-0000000028a4', '288010', 'pending');
select public.account_purge_claim_user('00000000-0000-0000-0000-0000000028a3', '00000000-0000-0000-0000-0000000028ad');
select pg_temp.expect('U1 the purge claim releases nothing: the account keeps them while it exists',
  pg_temp.state('00000000-0000-0000-0000-0000000028a3'), '+966500028801/true/288010/purging/null');
select pg_temp.expect('U1 … the new account still cannot confirm that mobile',
  pg_temp.try($$update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028a4'$$),
  'refused:23505:confirmed_phone_taken');
-- the purge's deleteUser (the profile rows cascade), then its finish
delete from auth.users where id = '00000000-0000-0000-0000-0000000028a3';
select public.account_purge_finish((select id from public.account_deletion_requests
                                     where user_id = '00000000-0000-0000-0000-0000000028a3' and status = 'purging'),
                                   'purged', '{}'::jsonb, null);
select pg_temp.expect('U2 after the permanent delete the new account confirms the same mobile',
  pg_temp.try($$update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028a4'$$), 'ok');
select pg_temp.expect('U2 … and is verified on the same licence',
  pg_temp.try($$update public.lawyer_profiles set verification_status = 'verified' where user_id = '00000000-0000-0000-0000-0000000028a4'$$), 'ok');

-- ── X: the admin's restore of a row still released ──────────────────────────
select pg_temp.expect('X1 restoring K while the new lawyer holds its licence: refused (the app still maps this token)',
  pg_temp.try($$select public.account_deletion_cancel_for('00000000-0000-0000-0000-0000000028c1', '00000000-0000-0000-0000-0000000028ad')$$),
  'refused:23505:ACCOUNT_RESTORE_LICENCE_TAKEN');
select pg_temp.expect('X1 … K stays frozen and keeps its json',
  (select r.status || '/' || (r.released_identity ? 'license_number')::text from public.account_deletion_requests r
    where r.user_id = '00000000-0000-0000-0000-0000000028c1' and r.status in ('requested', 'purging', 'blocked')), 'requested/true');
update public.profiles set phone = null where id = '00000000-0000-0000-0000-0000000028b2';
set role service_role;  -- as the app calls it (cancelAccountFreezeWith)
select pg_temp.expect('X2 restoring H once the other account left the mobile: done',
  pg_temp.try($$select public.account_deletion_cancel_for('00000000-0000-0000-0000-0000000028b1', '00000000-0000-0000-0000-0000000028ad')$$), 'ok');
reset role;
select pg_temp.expect('X2 … the same mobile, the same confirmation stamp, the same licence',
  (select p.phone || '/' || p.phone_verified_at::text || '/' || lp.license_number
     from public.profiles p join public.lawyer_profiles lp on lp.user_id = p.id
    where p.id = '00000000-0000-0000-0000-0000000028b1'),
  '+966500028101/' || ('2026-11-02 10:00:00+00'::timestamptz)::text || '/281010');
select pg_temp.expect('X2 … the request is cancelled and forgets them',
  (select status || '/' || coalesce(released_identity::text, 'null') from public.account_deletion_requests
    where user_id = '00000000-0000-0000-0000-0000000028b1'), 'cancelled/null');

-- ── D: a purge drops what a row still holds ─────────────────────────────────
select public.account_purge_claim_user('00000000-0000-0000-0000-0000000028c1', '00000000-0000-0000-0000-0000000028ad');
select pg_temp.expect('D1 the purge claim of a row still released neither drops nor re-releases',
  (select status || '/' || (released_identity->>'license_number') from public.account_deletion_requests
    where user_id = '00000000-0000-0000-0000-0000000028c1' and status = 'purging'), 'purging/٢٨٢٠١٠');
select public.account_purge_finish((select id from public.account_deletion_requests
                                     where user_id = '00000000-0000-0000-0000-0000000028c1' and status = 'purging'),
                                   'purged', '{}'::jsonb, null);
select pg_temp.expect('D2 a purged request keeps no mobile or licence',
  (select status || '/' || coalesce(released_identity::text, 'null') from public.account_deletion_requests
    where user_id = '00000000-0000-0000-0000-0000000028c1'), 'purged/null');

-- ── G: the trigger and the grants ───────────────────────────────────────────
select pg_temp.expect('G1 the trigger function no longer releases, still reclaims, and is bound and enabled',
  (select (position('account_identity_release' in p.prosrc) = 0)::text || '/'
          || (position('account_identity_reclaim' in p.prosrc) > 0)::text || '/'
          || exists (select 1 from pg_trigger t
                      where t.tgrelid = 'public.account_deletion_requests'::regclass
                        and t.tgname = 'trg_account_deletion_requests_identity'
                        and t.tgenabled <> 'D' and t.tgfoid = p.oid)::text
     from pg_proc p where p.oid = 'public.account_deletion_identity_hold()'::regprocedure),
  'true/true/true');
select pg_temp.expect('G2 only the service role runs the three functions',
  (select string_agg(f || ':' || has_function_privilege('authenticated', f, 'EXECUTE')::text
                         || ':' || has_function_privilege('anon', f, 'EXECUTE')::text
                         || ':' || has_function_privilege('service_role', f, 'EXECUTE')::text, ',' order by f)
     from unnest(array['public.account_identity_release(uuid)', 'public.account_identity_reclaim(uuid, jsonb)',
                       'public.account_deletion_identity_hold()']) f),
  'public.account_deletion_identity_hold():false:false:true,public.account_identity_reclaim(uuid, jsonb):false:false:true,public.account_identity_release(uuid):false:false:true');

-- ── F: «المجمَّدون» — admin_user_frozen(profiles) ───────────────────────────
select pg_temp.expect('F1 frozen while a request is open (blocked G, requested M, purging none left), not once cancelled / purged / never',
  (select string_agg(x.k || ':' || public.admin_user_frozen(p)::text, ',' order by x.k)
     from (values ('1G', '00000000-0000-0000-0000-0000000028a1'), ('2M', '00000000-0000-0000-0000-0000000028e1'),
                  ('3H-cancelled', '00000000-0000-0000-0000-0000000028b1'), ('4K-purged', '00000000-0000-0000-0000-0000000028c1'),
                  ('5never', '00000000-0000-0000-0000-0000000028b2')) x(k, id)
     join public.profiles p on p.id = x.id::uuid),
  '1G:true,2M:true,3H-cancelled:false,4K-purged:false,5never:false');
select pg_temp.expect('F2 only the service role runs admin_user_frozen',
  (select has_function_privilege('authenticated', 'public.admin_user_frozen(public.profiles)', 'EXECUTE')::text || ':'
       || has_function_privilege('anon', 'public.admin_user_frozen(public.profiles)', 'EXECUTE')::text || ':'
       || has_function_privilege('service_role', 'public.admin_user_frozen(public.profiles)', 'EXECUTE')::text),
  'false:false:true');
