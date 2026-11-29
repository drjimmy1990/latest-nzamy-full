-- live29_delete_keep_rules.test.sql (batch l20, LIVE-29-04) — the delete on
-- the REAL account-deletion trigger of 20261026_70 (ENTITY_OWNER,
-- FIRM_ASSETS_LEFT, keep rules). RUN (twice), from the repo root — the chain
-- of account_deletion.test.sql, then this fixture, the script (a dry run),
-- this file:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_lawyer_profiles_live.sql $T/prelude_signup_metadata_live.sql \
--     $M/20261016_10_lawyer_profiles_select_column_lock.sql $M/20261019_20_lawyer_practice_kind.sql \
--     $T/prelude_case_tables_real.sql $M/20260903_phase1_case_tables.sql \
--     $M/20260903_phase2_clients_and_firm_membership.sql $M/20260904_phase5_deadline_radar.sql \
--     $M/20261019_21_consultant_court_write_guard.sql $M/20260905_phase3_consultations_and_contracts.sql \
--     $M/20260910_case_notes.sql $M/20261017_41_notes_visibility_case_team.sql \
--     $T/prelude_attachments_live.sql $M/20261025_51_soft_delete_case_notes_docs.sql \
--     $M/20261025_31_dashboard_notes.sql $M/20261025_32_case_tracking_links.sql \
--     $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $M/20260706_entitlement_requests.sql $T/prelude_storage_objects_stub.sql \
--     $M/20261026_70_account_deletion.sql \
--     $T/live29_delete_keep_rules.fixture.sql \
--     $M/20261215_70_live29_delete_test_accounts.sql \
--     $T/live29_delete_keep_rules.test.sql
-- Negative controls: deleting firm-owner@ alone, before his member →
-- ACCOUNT_DELETE_ENTITY_OWNER (checked below, K0); the script without its
-- step 2b (the six's own firm deleted first) → the rehearsal says «WOULD FAIL
-- — insert or update on table "service_requests" violates foreign key
-- constraint "service_requests_firm_id_fkey"» and the apply errors (recorded
-- 2026-11-29: the keep rules move lawyer1's case to the owner inside the
-- transaction, then the owner's delete re-checks its firm reference).
\set ON_ERROR_STOP on

-- K0: the trigger is really there — firm-owner alone is refused
do $$ begin
  begin
    delete from auth.users where id = '00000000-0000-4000-8000-0000000000f1';
    raise exception 'FAIL K0: firm-owner was deleted while his firm still had a member';
  exception when insufficient_privilege then
    if sqlerrm not like 'ACCOUNT_DELETE_ENTITY_OWNER%' then raise; end if;
    raise notice 'PASS K0: the 20261026_70 trigger refuses the owner alone (ENTITY_OWNER)';
  end;
end $$;

\set confirm DELETE-6-TEST-ACCOUNTS-LIVE29
\set expected 6
\i /tmp/mig25.sql
do $$ begin
  if exists (select 1 from auth.users where email in ('lawyer1@nezamy.sa','lawyer3@nezamy.sa','lawyer5@nezamy.sa','lawyer6@nezamy.sa','lawyer-solo@nezamy.sa','firm-owner@nezamy.sa')) then
    raise exception 'FAIL K1: one of the six is still there';
  end if;
  if (select count(*) from auth.users where email in ('admin@nezamy.sa', 'kept-one@example.com')) <> 2 then
    raise exception 'FAIL K2: a kept account was touched';
  end if;
  -- K3: the kept client's case stays, only its firm and lawyer references cleared
  if not exists (select 1 from public.service_requests where id = 'l29-case-1'
                  and requester_user_id = '00000000-0000-4000-8000-0000000000c1' and firm_id is null and assigned_to is null) then
    raise exception 'FAIL K3: the kept client''s case';
  end if;
  raise notice 'PASS K1-K3: with the real keep-rules trigger, members before the owner — the six deleted, admin@ and the kept client untouched';
end $$;
