-- _verify.sql — READ-ONLY schema/RLS assertions run BY HAND after each SQL batch (deploy.sh stopped running it in 6223b221).
-- This is NOT a migration (leading underscore keeps it out of `supabase db push`).
-- Confirms the prerequisite migrations 20260616 + 20260630 actually landed in
-- the live DB. Every statement is a SELECT, or a DO block whose only effect is
-- RAISE; nothing is written. A RAISE stops the manual run — that is the point
-- of the 2026-09-21 section at the bottom, which covers the objects a bulk
-- apply can silently skip (and the one step that is not a migration at all).

-- Pin the search path so pg_get_expr prints auth.uid() / storage.foldername()
-- schema-qualified whoever runs this file: as supabase_admin (whose path
-- includes auth) the storage-policy gates below read "uid()" and count 0
-- (2026-10-26). Same path as the SQL editor role.
SET search_path = public, extensions;

SELECT 'lawyer_profiles.is_accepting_clients' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                 AND column_name = 'is_accepting_clients') AS present;

SELECT 'lawyer_profiles.city' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                 AND column_name = 'city') AS present;

SELECT 'profiles.city' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'profiles'
                 AND column_name = 'city') AS present;

SELECT 'handle_new_user fn' AS check,
       EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'handle_new_user') AS present;

SELECT 'on_auth_user_created trigger' AS check,
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'on_auth_user_created') AS present;

SELECT 'service_requests RLS enabled' AS check,
       (SELECT relrowsecurity FROM pg_class
        WHERE oid = 'public.service_requests'::regclass) AS present;

SELECT 'platform_settings.payments_gateway seeded' AS check,
       EXISTS (SELECT 1 FROM public.platform_settings WHERE key = 'payments_gateway') AS present;


-- =============================================================================
-- 2026-09-21 — WP-1 additions (plan §3, UAT-SEC-001 · UAT-SUB-001 ·
-- UAT-STORAGE-001 · UAT-TEAM-001 · UAT-BIZ-001 · UAT-COST-001)
-- Same contract as above: reads only. The DO blocks RAISE so the manual run stops
-- when a file in the apply order was skipped.
-- =============================================================================

-- ── 20260906_court_costs_and_firm_profile_fields.sql (UAT-COST-001) ────────
SELECT 'court_cost_notices table' AS check,
       to_regclass('public.court_cost_notices') IS NOT NULL AS present;

SELECT 'case_disbursements table' AS check,
       to_regclass('public.case_disbursements') IS NOT NULL AS present;

SELECT 'firm_profiles.cr_number' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'firm_profiles'
                 AND column_name = 'cr_number') AS present;

-- ── 20260914_entity_memberships_and_business_requests.sql (UAT-BIZ-001) ────
SELECT 'service_requests.business_id' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'service_requests'
                 AND column_name = 'business_id') AS present;

SELECT 'business members read business service requests policy' AS check,
       EXISTS (SELECT 1 FROM pg_policy
               WHERE polrelid = 'public.service_requests'::regclass
                 AND polname = 'business members read business service requests') AS present;

-- ── 20260921_03_entity_rls_recursion_fix.sql (UAT-TEAM-001) ───────────────
SELECT 'entity RLS helper functions (expect 8)' AS check,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.prosecdef AND p.pronargs = 1
           AND p.proname IN ('is_active_firm_member', 'is_active_business_member',
                             'is_active_government_member', 'is_active_ngo_member',
                             'is_firm_owner', 'is_business_owner',
                             'is_government_owner', 'is_ngo_owner')) AS present;

SELECT 'policies on the 8 entity tables that read an entity table inline (expect 0)' AS check,
       (SELECT count(*) FROM pg_policy pol
          JOIN pg_class c ON c.oid = pol.polrelid
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public'
           AND c.relname IN ('firm_profiles', 'firm_members',
                             'business_profiles', 'business_members',
                             'government_profiles', 'government_members',
                             'ngo_profiles', 'ngo_members')
           AND (coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
                coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''))
               ~* '(from|join)[[:space:]]+(public\.)?(firm|business|government|ngo)_(members|profiles)') AS present;

-- ── 20260921_01_profiles_rls_lockdown.sql (UAT-SEC-001) ───────────────────
SELECT 'public.profiles policy count (expect 3)' AS check,
       (SELECT count(*) FROM pg_policy
         WHERE polrelid = 'public.profiles'::regclass) AS present;

-- Writes are gated here unconditionally. anon's SELECT is gated by the
-- 20261016_09 section at the end of this file (plan item N21): until that
-- migration re-created the sixteen inline admin policies TO authenticated,
-- anon had to keep SELECT (20261016_08), and that section passes with a
-- NOTICE while 20261016_09 is not applied yet.
SELECT 'anon write grants on public.profiles (expect 0)' AS check,
       (SELECT count(*) FROM information_schema.role_table_grants
         WHERE table_schema = 'public' AND table_name = 'profiles'
           AND grantee = 'anon'
           AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')) AS present;

SELECT 'public.profiles policies that reach anon / PUBLIC (expect 0)' AS check,
       (SELECT count(*) FROM pg_policy
         WHERE polrelid = 'public.profiles'::regclass
           AND (polroles = '{0}'::oid[] OR 'anon'::regrole::oid = ANY (polroles))) AS present;

-- ── 20260921_02_subscriptions_write_revoke.sql (UAT-SUB-001) ──────────────
SELECT 'subscriptions INSERT/UPDATE policies (expect 0)' AS check,
       (SELECT count(*) FROM pg_policy
         WHERE polrelid = 'public.subscriptions'::regclass
           AND polcmd IN ('a', 'w')) AS present;

SELECT 'authenticated/anon write grants on subscriptions+credit_transactions (expect 0)' AS check,
       (SELECT count(*) FROM information_schema.role_table_grants
         WHERE table_schema = 'public'
           AND table_name IN ('subscriptions', 'credit_transactions')
           AND grantee IN ('authenticated', 'anon')
           AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')) AS present;

-- ── hard gates: the manual run stops here when something above is missing ───────
DO $$
DECLARE
  n       int;
  missing text[] := '{}';
BEGIN
  IF to_regclass('public.court_cost_notices') IS NULL THEN
    missing := array_append(missing, 'public.court_cost_notices (20260906_court_costs_and_firm_profile_fields.sql)');
  END IF;
  IF to_regclass('public.case_disbursements') IS NULL THEN
    missing := array_append(missing, 'public.case_disbursements (20260906_court_costs_and_firm_profile_fields.sql)');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'service_requests'
                    AND column_name = 'business_id') THEN
    missing := array_append(missing, 'public.service_requests.business_id (20260914_entity_memberships_and_business_requests.sql)');
  END IF;

  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.prosecdef AND p.pronargs = 1
     AND p.proname IN ('is_active_firm_member', 'is_active_business_member',
                       'is_active_government_member', 'is_active_ngo_member',
                       'is_firm_owner', 'is_business_owner',
                       'is_government_owner', 'is_ngo_owner');
  IF n <> 8 THEN
    missing := array_append(missing, format('%s of 8 entity RLS helper functions (20260903_phase2… + 20260921_03)', n));
  END IF;

  IF array_length(missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION '_verify: missing deployed objects: %', array_to_string(missing, ' · ');
  END IF;
END $$;

DO $$
DECLARE
  n int;
BEGIN
  -- UAT-TEAM-001: not one policy on the eight entity tables may read any of
  -- them inline — that shape is the 42P17 bug.
  SELECT count(*) INTO n FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public'
     AND c.relname IN ('firm_profiles', 'firm_members',
                       'business_profiles', 'business_members',
                       'government_profiles', 'government_members',
                       'ngo_profiles', 'ngo_members')
     AND (coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
          coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''))
         ~* '(from|join)[[:space:]]+(public\.)?(firm|business|government|ngo)_(members|profiles)';
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: % entity policy/policies still read an entity table inline — 20260921_03 was not applied (42P17 will return)', n;
  END IF;

  -- UAT-SEC-001
  SELECT count(*) INTO n FROM pg_policy WHERE polrelid = 'public.profiles'::regclass;
  IF n <> 3 THEN
    RAISE EXCEPTION '_verify: public.profiles carries % policies, expected exactly 3 — 20260921_01 was not applied', n;
  END IF;
  -- SELECT is not counted here: it is gated by the 20261016_09 section at the
  -- end of this file, keyed on that migration (before it, anon had to keep
  -- SELECT — 20261016_08). What this block guarantees on any database is that a
  -- guest can neither write a profile nor read one row of it.
  SELECT count(*) INTO n FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND table_name = 'profiles' AND grantee = 'anon'
     AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE');
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: anon still holds % write grant(s) on public.profiles — run 20261016_02 (or 20261016_08)', n;
  END IF;
  SELECT count(*) INTO n FROM pg_policy
   WHERE polrelid = 'public.profiles'::regclass
     AND (polroles = '{0}'::oid[] OR 'anon'::regrole::oid = ANY (polroles));
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: % policy/policies on public.profiles reach anon or PUBLIC — a guest can read profile rows (20260921_01 scoped all three to authenticated)', n;
  END IF;

  -- UAT-SUB-001
  SELECT count(*) INTO n FROM pg_policy
   WHERE polrelid = 'public.subscriptions'::regclass AND polcmd IN ('a', 'w');
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: public.subscriptions still has % INSERT/UPDATE policy/policies — a user can mint or upgrade a subscription', n;
  END IF;
  SELECT count(*) INTO n FROM information_schema.role_table_grants
   WHERE table_schema = 'public'
     AND table_name IN ('subscriptions', 'credit_transactions')
     AND grantee IN ('authenticated', 'anon')
     AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE');
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: % write grant(s) for authenticated/anon survive on subscriptions/credit_transactions — run 20261016_08 (the self-host restore re-granted what 20260921_02 revoked)', n;
  END IF;
END $$;

-- ── 20260921_04_profiles_phone_e164_check.sql (UAT-REG-002) ───────────────
SELECT 'profiles phone E.164 constraint (validated)' AS check,
       EXISTS (SELECT 1 FROM pg_constraint
                WHERE conrelid = 'public.profiles'::regclass
                  AND conname  = 'profiles_phone_e164_saudi_mobile'
                  AND convalidated) AS present;

DO $$
DECLARE
  v_validated boolean;
  n           bigint;
BEGIN
  -- (a) the CHECK itself, and VALIDATED — a NOT VALID constraint guards new
  -- writes but says nothing about the rows that were already there.
  SELECT convalidated INTO v_validated
    FROM pg_constraint
   WHERE conrelid = 'public.profiles'::regclass
     AND conname  = 'profiles_phone_e164_saudi_mobile';

  IF v_validated IS NULL THEN
    RAISE EXCEPTION '_verify: public.profiles carries no constraint profiles_phone_e164_saudi_mobile — 20260921_04_profiles_phone_e164_check.sql was not applied';
  END IF;
  IF NOT v_validated THEN
    RAISE EXCEPTION '_verify: constraint profiles_phone_e164_saudi_mobile exists but is NOT VALID — the rows that predate it were never checked';
  END IF;

  -- (b) the clamp in handle_new_user(). Without it the constraint above turns
  -- a badly typed number at signup into a 23514 inside the AFTER INSERT
  -- trigger on auth.users, i.e. it aborts the account creation itself.
  IF to_regprocedure('public.handle_new_user()') IS NULL THEN
    RAISE EXCEPTION '_verify: public.handle_new_user() does not exist — the signup trigger function is missing entirely';
  END IF;
  IF position('v_phone' IN pg_get_functiondef('public.handle_new_user()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION '_verify: public.handle_new_user() has no v_phone clamp — 20260921_04 section 6 did not take effect, and the next signup with a bad number will abort the auth.users insert';
  END IF;

  -- (c) no row survived the backfill in a shape the constraint forbids.
  SELECT count(*) INTO n FROM public.profiles
   WHERE phone IS NOT NULL AND phone !~ '^\+9665[0-9]{8}$';
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: % profiles row(s) still hold a phone that is not Saudi E.164 — 20260921_04 sections 2-4 did not run', n;
  END IF;
END $$;

-- =============================================================================
-- supabase/storage_policies_documents.sql (UAT-STORAGE-001) — the one step that
-- is not a migration. storage.objects is owned by supabase_storage_admin, so
-- the four owner-only policies are applied by hand (Dashboard / psql as that
-- role). Everything below is what stops a deploy that skipped it.
-- =============================================================================

-- The policies may have been created by hand in the Dashboard's Storage UI, which
-- appends its own suffix to every name ("documents select own kx3f9a_0"), so the
-- gates below classify by CONTENT, never by name: a policy counts as owner-only
-- when it is permissive, granted to authenticated only, and its expression
-- restricts BOTH the bucket (bucket_id = 'documents') AND the owner folder
-- (auth.uid() = (storage.foldername(name))[1]) — USING for SELECT/UPDATE/DELETE,
-- WITH CHECK for INSERT (and for UPDATE when present).
CREATE TEMP VIEW _verify_documents_policies AS
WITH pol AS (
  SELECT p.polname, p.polcmd, p.polpermissive,
         coalesce(pg_get_expr(p.polqual, p.polrelid), '')      AS q,
         coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') AS wc,
         coalesce((SELECT array_agg(r.rolname::text ORDER BY r.rolname) FROM pg_roles r WHERE r.oid = ANY (p.polroles)),
                  ARRAY[]::text[]) AS roles
    FROM pg_policy p
   WHERE p.polrelid = 'storage.objects'::regclass
), classified AS (
  SELECT *,
         (polpermissive
          AND roles = ARRAY['authenticated']::text[]
          AND CASE polcmd
                WHEN 'r' THEN q  LIKE '%bucket_id = ''documents''%' AND q  LIKE '%auth.uid()%' AND q  LIKE '%storage.foldername(name))[1]%'
                WHEN 'd' THEN q  LIKE '%bucket_id = ''documents''%' AND q  LIKE '%auth.uid()%' AND q  LIKE '%storage.foldername(name))[1]%'
                WHEN 'a' THEN wc LIKE '%bucket_id = ''documents''%' AND wc LIKE '%auth.uid()%' AND wc LIKE '%storage.foldername(name))[1]%'
                WHEN 'w' THEN q  LIKE '%bucket_id = ''documents''%' AND q  LIKE '%auth.uid()%' AND q  LIKE '%storage.foldername(name))[1]%'
                          AND (wc = '' OR (wc LIKE '%bucket_id = ''documents''%' AND wc LIKE '%auth.uid()%' AND wc LIKE '%storage.foldername(name))[1]%'))
                ELSE false
              END) AS owner_only,
         (position('documents' in q || ' ' || wc) > 0 OR position('bucket_id' in q || ' ' || wc) = 0) AS can_match_documents
    FROM pol
)
SELECT * FROM classified;

SELECT 'documents owner-only storage policies (expect 4 = one each of SELECT/INSERT/UPDATE/DELETE)' AS check,
       (SELECT count(DISTINCT polcmd) FROM _verify_documents_policies WHERE owner_only) AS present;

SELECT 'other storage.objects policies that can match bucket documents (expect 0)' AS check,
       (SELECT count(*) FROM _verify_documents_policies WHERE NOT owner_only AND can_match_documents) AS present;

SELECT 'storage.objects policies (for the record)' AS check,
       string_agg(format('%s [%s%s]', polname, polcmd, CASE WHEN owner_only THEN ' owner-only' ELSE ' OTHER' END), '; ' ORDER BY polname) AS present
  FROM _verify_documents_policies;

DO $$
DECLARE
  n_cmds  int;
  n_other int;
  rls_on  boolean;
BEGIN
  -- UAT-STORAGE-001. The four policies are applied by hand (Dashboard Storage UI
  -- or psql as supabase_storage_admin — supabase/storage_policies_documents.sql);
  -- this block is what makes a skipped manual step fail the deploy.
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE EXCEPTION '_verify: storage.objects is not visible — cannot verify the documents bucket policies';
  END IF;

  SELECT relrowsecurity INTO rls_on FROM pg_class WHERE oid = 'storage.objects'::regclass;
  IF NOT rls_on THEN
    RAISE EXCEPTION '_verify: row level security is OFF on storage.objects';
  END IF;

  SELECT count(DISTINCT polcmd) INTO n_cmds FROM _verify_documents_policies WHERE owner_only;
  IF n_cmds <> 4 THEN
    RAISE EXCEPTION '_verify: owner-only documents policies cover % of the 4 commands (SELECT/INSERT/UPDATE/DELETE) — apply supabase/storage_policies_documents.sql (Dashboard Storage UI or psql as supabase_storage_admin)', n_cmds;
  END IF;

  SELECT count(*) INTO n_other FROM _verify_documents_policies WHERE NOT owner_only AND can_match_documents;
  IF n_other <> 0 THEN
    RAISE EXCEPTION '_verify: % other policy on storage.objects can still match bucket documents — delete it (the "for the record" row above names it)', n_other;
  END IF;
END $$;

DROP VIEW IF EXISTS _verify_documents_policies;

-- =============================================================================
-- plan §3b — the three files that must NEVER be applied
-- (_staging_only_20260916_enable_test_payment_gateway.sql,
--  _superseded_20260916_fix_all_entities_rls_infinite_recursion.sql,
--  _superseded_20260916_fix_firm_profiles_and_members_rls_recursion.sql)
--
-- The leading underscore keeps them out of `supabase db push`, but nothing
-- stops a hand-run or a `psql -f migrations/*.sql`. Both leave a fingerprint,
-- and both fingerprints are cheap to read, so the deploy reads them.
-- =============================================================================

SELECT 'platform_settings.payments_gateway status/provider (expect disabled, or test/live with moyasar; never the stub on production)' AS check,
       coalesce((SELECT (value->>'status') || '/' || coalesce(value->>'provider', 'null')
                   FROM public.platform_settings
                  WHERE key = 'payments_gateway'), '(row missing)') AS present;

SELECT 'is_active_firm_member overloads taking p_firm_id (expect 0)' AS check,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.proname = 'is_active_firm_member'
           AND pg_get_function_arguments(p.oid) ILIKE '%p_firm_id%') AS present;

-- >>> verify:payments_gateway — supabase/tests/rls/verify_payments_gateway.test.sql
-- extracts the lines between these two markers; keep them.
DO $$
DECLARE
  v_status   text;
  v_provider text;
BEGIN
  -- _staging_only_20260916_enable_test_payment_gateway.sql flips the LIVE
  -- gateway to a stub with ON CONFLICT DO UPDATE, i.e. it overwrites whatever
  -- is there. Live value verified 2026-09-20: {"status":"disabled",
  -- "provider":null}. Since Moyasar B1 (20261022) the legitimate production
  -- values are disabled, {"status":"test","provider":"moyasar"} (the owner's
  -- run with Moyasar TEST keys: no real money moves) and
  -- {"status":"live","provider":"moyasar"}.
  SELECT value->>'status', value->>'provider' INTO v_status, v_provider
    FROM public.platform_settings WHERE key = 'payments_gateway';

  -- The STUB is what must never reach production: provider 'stub', the old
  -- status 'stub', or status 'test' with no provider (the pre-B1 stub shape).
  -- It is LEGITIMATE on staging (20260628 documents `test`), so this is a
  -- hard stop only when the deploy declares itself production:
  --   PGOPTIONS="-c nzamy.env=production" psql … -f supabase/migrations/_verify.sql
  -- Everywhere else it is a loud WARNING in the deploy log, never a silent pass.
  IF coalesce(v_status, 'disabled') <> 'disabled'
     AND (v_provider = 'stub'
          OR v_status = 'stub'
          OR (v_status = 'test' AND coalesce(v_provider, '') = '')) THEN
    IF current_setting('nzamy.env', true) = 'production' THEN
      RAISE EXCEPTION '_verify: platform_settings.payments_gateway is status=% provider=% on PRODUCTION — _staging_only_20260916_enable_test_payment_gateway.sql was applied here, and every payment flow is now running against a stub',
        v_status, coalesce(v_provider, 'null');
    ELSE
      RAISE WARNING '_verify: platform_settings.payments_gateway is status=% provider=% — acceptable on staging only; it must read disabled or moyasar before a production deploy (set nzamy.env=production to make this fatal)',
        v_status, coalesce(v_provider, 'null');
    END IF;
  END IF;
END $$;
-- <<< verify:payments_gateway

DO $$
DECLARE
  n int;
BEGIN
  -- The two _superseded_20260916_* files redeclare the 20260903 helpers with
  -- renamed parameters (p_firm_id / p_firm instead of 20260903's p_firm), which
  -- is what makes them die with 42P13 — CREATE OR REPLACE cannot rename a
  -- parameter. A p_firm_id overload existing at all means one of them was run
  -- against a database where the rename could take (or was forced through), so
  -- the policy matrix 20260921_03 installs is no longer the one in the repo.
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public'
     AND p.proname = 'is_active_firm_member'
     AND pg_get_function_arguments(p.oid) ILIKE '%p_firm_id%';
  IF n <> 0 THEN
    RAISE EXCEPTION '_verify: public.is_active_firm_member takes p_firm_id, not 20260903/20260921_03''s p_firm — a _superseded_20260916_* file was applied to this database';
  END IF;
END $$;


-- ====================================================================
-- 2026-09-22 — 20260922_01_library_grants.sql (review A4 / F01 + F13)
-- ====================================================================
-- ── 20260922_01_library_grants.sql (A4 / F01 — every law page served 0 articles) ──
-- The route reads library.articles with article_amendments and
-- article_regulations EMBEDDED, and PostgREST fails the whole query with 42501
-- when any one of them is unreadable. A missing grant here is not a degraded
-- page, it is an empty corpus answered with HTTP 200.
-- 20260929_01 (T28-21) later locks the three article tables to the server:
-- once its marker is on library.articles, this row reports the LOCK instead
-- (true = anon cannot read article_regulations), and the DO block below skips
-- the anon-readable assertions — see the 20260929_01 section at the end.
SELECT CASE WHEN coalesce(obj_description('library.articles'::regclass, 'pg_class'), '') ILIKE '%server-only since 20260929_01%'
            THEN 'library.article_regulations server-only (20260929_01 applied)'
            ELSE 'library.article_regulations readable by anon' END AS check,
       CASE WHEN coalesce(obj_description('library.articles'::regclass, 'pg_class'), '') ILIKE '%server-only since 20260929_01%'
            THEN NOT has_any_column_privilege('anon', 'library.article_regulations', 'SELECT')
            ELSE has_table_privilege('anon', 'library.article_regulations', 'SELECT') END AS present;

SELECT 'library.article_regulations writable by service_role' AS check,
       has_table_privilege('service_role', 'library.article_regulations', 'INSERT') AS present;

SELECT 'schema library default privileges set' AS check,
       EXISTS (SELECT 1
                 FROM pg_default_acl d
                 JOIN pg_namespace ns ON ns.oid = d.defaclnamespace
                WHERE ns.nspname = 'library' AND d.defaclobjtype = 'r') AS present;

DO $$
DECLARE
  n integer;
  -- 20260929_01 (T28-21) revokes anon/authenticated on the article tables and
  -- drops their read policies ON PURPOSE; the routes read them with the
  -- service role since that commit. Keyed on the marker comment it leaves.
  text_locked boolean := coalesce(obj_description('library.articles'::regclass, 'pg_class'), '')
                         ILIKE '%server-only since 20260929_01%';
BEGIN
  IF to_regclass('library.article_regulations') IS NULL THEN
    RAISE EXCEPTION '_verify: library.article_regulations is missing — 20260730_article_regulations.sql was never applied to this database';
  END IF;

  IF NOT text_locked
     AND (NOT has_table_privilege('anon', 'library.article_regulations', 'SELECT')
          OR NOT has_table_privilege('authenticated', 'library.article_regulations', 'SELECT')) THEN
    RAISE EXCEPTION '_verify: library.article_regulations is not readable by anon/authenticated — 20260922_01_library_grants.sql was not applied, and EVERY law page is serving 0 articles with HTTP 200';
  END IF;

  IF NOT has_table_privilege('service_role', 'library.article_regulations', 'INSERT') THEN
    RAISE EXCEPTION '_verify: service_role cannot write library.article_regulations — scripts/seed-library.ts cannot seed regulations (20260922_01 not applied)';
  END IF;

  -- 20260922_01 also turns RLS ON for this table (schema convention: all 17
  -- sibling content tables have it). With RLS on, the SELECT grant above is
  -- necessary but NOT sufficient: no policy means anon reads ZERO ROWS with no
  -- error at all — byte-for-byte the outage this gate exists to catch.
  -- (Skipped once 20260929_01 is applied: no public-read policy is then the
  -- intended state, asserted in the 20260929_01 section below.)
  IF NOT text_locked
     AND (SELECT relrowsecurity FROM pg_class WHERE oid = 'library.article_regulations'::regclass)
     AND NOT EXISTS (SELECT 1
                       FROM pg_policies
                      WHERE schemaname = 'library'
                        AND tablename  = 'article_regulations'
                        AND cmd IN ('SELECT', 'ALL')
                        AND (roles @> ARRAY['anon']::name[] OR roles @> ARRAY['public']::name[])) THEN
    RAISE EXCEPTION '_verify: RLS is enabled on library.article_regulations with no public-read policy — anon holds SELECT but reads zero rows, so every law page still serves 0 articles with HTTP 200';
  END IF;

  -- 20260922_04 takes anon/authenticated back OFF this matview (unpopulated,
  -- no reader), so the 01 gate asserts only the service_role half of the grant.
  IF to_regclass('library.cross_section_search') IS NOT NULL
     AND NOT has_table_privilege('service_role', 'library.cross_section_search', 'SELECT') THEN
    RAISE EXCEPTION '_verify: the matview library.cross_section_search is ungranted to service_role — 20260922_01 not applied';
  END IF;

  -- 20261004_01 closes this view to the API roles ON PURPOSE (it projects the
  -- column-locked official metadata); asserted in its own section at the end.
  IF to_regclass('library.v_laws_enactment_status') IS NOT NULL
     AND coalesce(obj_description('library.laws'::regclass, 'pg_class'), '') NOT ILIKE '%column-locked since 20261004_01%'
     AND NOT has_table_privilege('anon', 'library.v_laws_enactment_status', 'SELECT') THEN
    RAISE EXCEPTION '_verify: library.v_laws_enactment_status is ungranted — 20260922_01 not applied';
  END IF;

  -- count(DISTINCT rolname) with `< 2`, NEVER count(*) with `<> 2`.
  -- pg_default_acl holds one row per GRANTOR role, so a database where a second
  -- role has ALSO set default SELECT on this schema yields 4 grantee rows for
  -- the same 2 roles. An equality test would abort the deploy (psql exit 3)
  -- against a database that is MORE correctly granted, not less.
  SELECT count(DISTINCT r.rolname) INTO n
    FROM pg_default_acl d
    JOIN pg_namespace ns ON ns.oid = d.defaclnamespace
    CROSS JOIN LATERAL aclexplode(d.defaclacl) a
    JOIN pg_roles r ON r.oid = a.grantee
   WHERE ns.nspname = 'library'
     AND d.defaclobjtype = 'r'
     AND a.privilege_type = 'SELECT'
     AND r.rolname IN ('anon', 'authenticated');
  IF n < 2 THEN
    RAISE EXCEPTION '_verify: schema library carries default SELECT for only % of the 2 request roles (anon, authenticated) — the next table added to the schema will blank the law pages exactly as article_regulations did', n;
  END IF;
END $$;

-- MIGRATION VALIDATION (Docker, postgres:16-alpine, throwaway container
-- `nz_a4_fix`, removed afterwards; docker server 28.1.1). The stub reproduces
-- the real 20260626-before-20260730 ordering: roles anon/authenticated/
-- service_role (service_role WITH BYPASSRLS, as Supabase's is), schema library,
-- laws/chapters/articles/article_amendments with RLS + public-read policies,
-- THEN the 20260626 §7 one-shot grants, THEN article_regulations + the
-- cross_section_search matview + the v_laws_enactment_status view, plus one
-- law/article/amendment/regulation row.
--   0. stub                                                     exit 0 ("stub OK")
--   A. THIS GATE, before the migration            RAISES, psql exit 3 (deploy stops)
--   B. defect reproduced: anon has SELECT on library.articles and NOT on
--      article_regulations                                                exit 0
--   C. PRE-FIX file (count(*) + "<> 2"), run 1 as postgres               exit 0
--   D. PRE-FIX file, run as a SECOND granting role r2 -> ERROR "...reaches only
--      4 of the 2 request roles", whole transaction ROLLS BACK,  psql exit 3
--      (the wording is the fixed file's: the sed swapped only the comparison)
--   E. anon_can_read was still t afterwards ONLY because run C had already
--      committed the grants; on a database whose FIRST apply is by that second
--      role, the rollback leaves NOTHING granted — that is the production
--      hazard the must-fix removes
--   F. FIXED file, run 1 as postgres                                     exit 0
--   G. FIXED file, run 2 as postgres (idempotent)                        exit 0
--   H. FIXED file, run 3 as r2, two grantors present                     exit 0
--   I. pg_default_acl then shows 4 rows: postgres{r,S} and r2{r,S}
--   J. behaviour: PASS 1 named grants are read-for-request-roles /
--      full-for-service_role (anon got NO insert/update/delete); PASS 2 RLS on
--      with exactly one anon/authenticated read policy; PASS 3 anon runs the
--      law-detail embed (articles=1, amendments=1, regulations=1) — this is F01
--      itself; PASS 4 service_role inserts and deletes through RLS (the
--      seeder); PASS 5 a table, a sequence and a matview created AFTER the
--      migration all inherit the grants                                   exit 0
--   K. THIS GATE again, after the migration, WITH TWO GRANTORS            exit 0
-- Nothing was applied to production; the developer applies the migration by
-- hand in the SQL Editor.


-- ====================================================================
-- 2026-09-22 — 20260922_02_members_accept_own_invitation.sql (review A5 / F03)
-- ====================================================================
-- ── 20260922_02_members_accept_own_invitation.sql (review 2026-09-21 A5 / F03) ──
-- Consent on the company/firm roster, both halves of it.
-- POST /api/v1/{business,firm}/members now writes `status = 'invited'`, and
-- this migration is what makes that mean anything: without it NOTHING can
-- answer the row (20260921_03's matrix lets only owner/admin UPDATE a
-- *_members row), so every invitation on the platform is permanently
-- unanswerable — and the owner can still flip it to `active` themselves, which
-- is the bypass the whole finding is about.
DO $$
DECLARE
  t    text;
  n    int;
  bad  text;
  body text;
  -- 20261016_02 (owner decision ٣٠) drops the four "<t>: owner or admin can
  -- delete" policies on purpose: a member is ended, never hard-deleted. Once its
  -- marker is on public.profiles.email, each table carries 4 policies, not 5.
  delete_dropped boolean := coalesce(col_description('public.profiles'::regclass,
       (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass AND attname = 'email')), '')
       ILIKE '%server-write-only since 20261016_02%';
  expected int := CASE WHEN delete_dropped THEN 4 ELSE 5 END;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_members', 'business_members', 'government_members', 'ngo_members']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      CONTINUE;
    END IF;

    SELECT count(*) INTO n
      FROM pg_policy
     WHERE polrelid = ('public.' || t)::regclass
       AND polname = t || ': invitee can answer own invitation'
       AND polcmd = 'w';
    IF n <> 1 THEN
      RAISE EXCEPTION '_verify: public.% has no "invitee can answer own invitation" UPDATE policy — 20260922_02 was not applied, so every roster invitation is unanswerable (A5/F03)', t;
    END IF;

    SELECT count(*) INTO n FROM pg_policy WHERE polrelid = ('public.' || t)::regclass;
    -- l16 (20261206_70, D-53): firm_members also carries the two team-manager arms;
    -- they are counted only when both are there, so a missing or extra policy still fails.
    IF t = 'firm_members' THEN
      n := n - (SELECT CASE WHEN count(*) = 2 THEN 2 ELSE 0 END FROM pg_policy
                 WHERE polrelid = 'public.firm_members'::regclass
                   AND polname IN ('firm_members: team manager can insert', 'firm_members: team manager can update'));
    END IF;
    IF n <> expected THEN
      RAISE EXCEPTION '_verify: public.% carries % policies, expected exactly % (20260921_03''s four + 20260922_02''s invitee arm%)',
        t, n, expected, CASE WHEN delete_dropped THEN ', minus the DELETE policy 20261016_02 drops' ELSE '' END;
    END IF;
    IF delete_dropped AND EXISTS (SELECT 1 FROM pg_policy
                                   WHERE polrelid = ('public.' || t)::regclass AND polcmd = 'd') THEN
      RAISE EXCEPTION '_verify: public.% has a DELETE policy again — 20261016_02 removed it (members are ended, never hard-deleted)', t;
    END IF;

    -- RLS filters ROWS, not COLUMNS, and `authenticated` holds the table-level
    -- UPDATE grant. Without this trigger an invitee can accept as a role they
    -- were never offered, or move their own invitation row onto an entity that
    -- never invited them — and the company owner can answer the invitation on
    -- the invitee's behalf, which re-opens A5 in full.
    SELECT count(*) INTO n
      FROM pg_trigger
     WHERE tgrelid = ('public.' || t)::regclass
       AND tgname = 'trg_' || t || '_invitation_answer'
       AND NOT tgisinternal;
    IF n <> 1 THEN
      RAISE EXCEPTION '_verify: public.% is missing trg_%_invitation_answer — an invitee could accept as any role, and the owner could accept for them (A5/F03)', t, t;
    END IF;
  END LOOP;

  SELECT count(*) INTO n
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public'
     AND p.proname = 'entity_member_invitation_answer_guard'
     AND p.prosecdef;
  IF n <> 1 THEN
    RAISE EXCEPTION '_verify: public.entity_member_invitation_answer_guard() is missing or is not SECURITY DEFINER — the invitee UPDATE arm has no column guard behind it';
  END IF;

  -- The guard EXISTING is not enough: an earlier draft of 20260922_02 guarded
  -- only the invitee and left `PATCH /api/v1/business/members/{id}
  -- {"status":"active"}` working for the owner, which is the finding itself.
  -- These two assertions are what distinguish the two versions.
  SELECT pg_get_functiondef(p.oid) INTO body
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public' AND p.proname = 'entity_member_invitation_answer_guard';
  IF body !~ 'a membership cannot be active while accepted_at is null' THEN
    RAISE EXCEPTION '_verify: the invitation-answer guard does not carry the consent invariant — a company owner can still flip an invitation to active without asking (A5/F03)';
  END IF;
  IF body !~ 'jsonb_build_object\(''accepted_at''' THEN
    RAISE EXCEPTION '_verify: the invitation-answer guard does not pin accepted_at against a third party — the consent invariant is one PostgREST field away from being bypassed (A5/F03)';
  END IF;

  -- The inline-read gate elsewhere in this file catches `from <entity>`; this
  -- catches a subquery of any kind, which is 20260921_03's own 4c check and the
  -- property 20260922_02's new arm had to preserve.
  SELECT string_agg(format('%s.%s', c.relname, pol.polname), ', ') INTO bad
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public'
     AND c.relname IN ('firm_profiles', 'firm_members',
                       'business_profiles', 'business_members',
                       'government_profiles', 'government_members',
                       'ngo_profiles', 'ngo_members')
     AND (coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ' ' ||
          coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''))
         ~* '\([[:space:]]*select';
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION '_verify: an entity policy contains a subquery (the 42P17 shape 20260921_03 removed): %', bad;
  END IF;

  RAISE NOTICE '_verify: 20260922_02 OK — invitee UPDATE arm, column guard and the consent invariant present on every membership table';
END $$;


-- ====================================================================
-- 2026-09-22 — 20260922_03_lawyer_provider_column_grants.sql (review A6 / F04)
-- ====================================================================
-- ====================================================================
-- 2026-09-22 — 20260922_03_lawyer_provider_column_grants.sql (review A6 / F04)
-- ====================================================================
-- ── 20260922_03_lawyer_provider_column_grants.sql (review 2026-09-21 A6 / F04) ──
-- "Any lawyer can self-verify and self-credit", and the same shape on every
-- other profile table. Each of the seven carries a row-scoped "owner can
-- update" policy with NO column list, and `authenticated` holds Supabase's
-- default table-level UPDATE, so before this migration the row check was the
-- ONLY check: a raw `PATCH /rest/v1/lawyer_profiles?user_id=eq.<me>
-- {"verification_status":"verified","credit_balance":999999}` succeeded, and so
-- did the firm/business/government/ngo equivalents on `verification_status`,
-- `plan_id`, `role` and `restricted_from`.
--
-- A column-level REVOKE alone is a NO-OP while the table-level grant stands, so
-- "the grants look right" is not the question this block asks.
-- has_column_privilege() is: it answers for the role as it actually resolves,
-- including privileges reaching it through role membership or PUBLIC, which is
-- exactly the class of bug ("the REVOKE looked applied and was a no-op") the
-- migration exists to close.
--
-- DUPLICATED ON PURPOSE: section 8 of
-- supabase/migrations/20260922_03_lawyer_provider_column_grants.sql carries the
-- same allowed/forbidden arrays. Widen a grant there and you must widen it HERE
-- TOO - otherwise this block stops the next deploy on "authenticated can UPDATE
-- <table> columns outside the 20260922_03 allowlist". That drift is fail-closed,
-- but it surfaces on someone else's change, so touch both copies in one edit.
--
-- KNOWN WEAKNESS, deliberately left as-is so this block stays a mirror of
-- section 8: the two "leak" checks below enumerate information_schema.columns,
-- which is privilege-filtered - it shows only the columns the CURRENT user owns
-- or holds some privilege on. Run as the table owner (the migration path, and
-- deploy.sh today) it is exact; run by a lesser role it would return no rows and
-- those two assertions would pass vacuously. The catalog-level form that is
-- immune is the one in the re-check comment at the foot of 20260922_03. Swap
-- BOTH copies together or not at all.
DO $$
DECLARE
  spec   record;
  c      text;
  leaked text;
  n      int;
  tables int := 0;
BEGIN
  -- The prerequisite, named specifically. 20260826_corporate_identity_persisted
  -- .sql says of itself that it does not apply itself, and 20260922_03 grants
  -- its two columns BY NAME — so on a database without 20260826 the migration
  -- dies on 42703 and rolls back whole. Without this check the symptom below
  -- would be the confusing "authenticated LOST UPDATE on legal_rep_name".
  IF to_regclass('public.business_profiles') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                      WHERE table_schema = 'public' AND table_name = 'business_profiles'
                        AND column_name = 'legal_rep_name') THEN
    RAISE EXCEPTION '_verify: business_profiles.legal_rep_name is missing — 20260826_corporate_identity_persisted.sql was never applied, so 20260922_03 cannot have been applied either (it grants that column by name and would die on 42703)';
  END IF;

  FOR spec IN
    SELECT * FROM (VALUES
      ('lawyer_profiles',
       ARRAY['bio_ar','bio_en','specialties','years_experience','hourly_rate',
             'license_number','bar_association','city','marketplace_visible',
             'is_accepting_clients','show_contact','slug','education','courts',
             'languages','headline_ar','license_issued_on','office_address',
             'display_mode','updated_at',
             -- 20261016_05 (owner decision ١٦٨); checked in (b) only once the column exists
             'show_hourly_rate',
             -- 20261025_50 (N3.8, profile section switches); same rule
             'show_services','show_education','show_courts']::text[],
       ARRAY['verification_status','credit_balance','credit_package','credit_expiry',
             'free_briefs_remaining','active_roles','metadata','user_id']::text[],
       'lawyers update own profile'),
      ('provider_profiles',
       ARRAY['metadata','updated_at']::text[],
       ARRAY['verification_status','sub_role','license_number','license_expiry',
             'hourly_rate','service_areas','availability','marketplace_visible',
             'user_id']::text[],
       'providers update own profile'),
      ('firm_profiles',
       ARRAY['display_mode','metadata','updated_at']::text[],
       ARRAY['verification_status','plan_id','annual_points_budget','points_spent',
             'max_seats','license_number','license_expiry','name_ar','branding',
             'owner_user_id']::text[],
       'firm_profiles: owner can update'),
      ('business_profiles',
       ARRAY['company_name_ar','cr_number','legal_rep_name','legal_rep_capacity',
             'service_model','has_legal_dept','metadata','updated_at']::text[],
       ARRAY['verification_status','plan_id','size','legal_structure',
             'company_name_en','owner_user_id']::text[],
       'business_profiles: owner can update'),
      ('government_profiles',
       ARRAY['metadata','updated_at']::text[],
       ARRAY['verification_status','role','restricted_from','integrations',
             'entity_type','plan_id','owner_user_id']::text[],
       'government_profiles: owner can update'),
      ('ngo_profiles',
       ARRAY['metadata','updated_at']::text[],
       ARRAY['verification_status','compliance_status','plan_id','org_type',
             'board_seats','owner_user_id']::text[],
       'ngo_profiles: owner can update'),
      ('micro_profiles',
       ARRAY['metadata','updated_at']::text[],
       ARRAY['litigation_boundary','requirements_score','license_count',
             'employee_count','user_id']::text[],
       'micro owners update own profile')
    ) AS t(tbl, allowed, forbidden, policy_name)
  LOOP
    -- Not CONTINUE: all seven are 20260603 tables and exist on every
    -- environment this file is ever pointed at. An absent one is a deploy
    -- failure or a typo in this list, and both must be loud.
    IF to_regclass('public.' || spec.tbl) IS NULL THEN
      RAISE EXCEPTION '_verify: public.% does not exist — the profile schema is not the one 20260922_03 was written against', spec.tbl;
    END IF;
    tables := tables + 1;

    -- (a) the trust/money columns are unwritable, for BOTH request roles.
    --     `anon` is checked on every table, not just the first: a REVOKE that
    --     names `authenticated` and forgets `anon` leaves the key that ships to
    --     every browser holding the whole surface.
    FOREACH c IN ARRAY spec.forbidden LOOP
      IF has_column_privilege('authenticated', 'public.' || spec.tbl, c, 'UPDATE') THEN
        RAISE EXCEPTION '_verify: authenticated can UPDATE public.%.% — 20260922_03 was not applied, and an account can write its own % (A6/F04)', spec.tbl, c, c;
      END IF;
      IF has_column_privilege('anon', 'public.' || spec.tbl, c, 'UPDATE') THEN
        RAISE EXCEPTION '_verify: anon can UPDATE public.%.% — the revoke reached authenticated only (A6/F04)', spec.tbl, c;
      END IF;
    END LOOP;

    -- (b) every column the RLS-scoped routes DO write is still writable. A
    --     missing grant here is not a security hole but a dead settings screen:
    --     PATCH /api/v1/profile and PATCH /api/v1/settings/preferences would
    --     start answering an Arabic 500 on a 42501.
    FOREACH c IN ARRAY spec.allowed LOOP
      CONTINUE WHEN c IN ('show_hourly_rate', 'show_services', 'show_education', 'show_courts')
                AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                                 WHERE table_schema = 'public' AND table_name = spec.tbl
                                   AND column_name = c);
      IF NOT has_column_privilege('authenticated', 'public.' || spec.tbl, c, 'UPDATE') THEN
        RAISE EXCEPTION '_verify: authenticated LOST UPDATE on public.%.% — its write path would 500 (over-revoked, or a column renamed under 20260922_03)', spec.tbl, c;
      END IF;
    END LOOP;

    -- (c) nothing OUTSIDE the allowlist is writable by authenticated. This is
    --     the assertion that survives the future: a column added by a later
    --     migration inherits the table default and shows up here, instead of
    --     quietly becoming self-writable.
    SELECT string_agg(column_name, ', ' ORDER BY column_name) INTO leaked
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = spec.tbl
       AND NOT (column_name = ANY (spec.allowed))
       AND has_column_privilege('authenticated', 'public.' || spec.tbl, column_name, 'UPDATE');
    IF leaked IS NOT NULL THEN
      RAISE EXCEPTION '_verify: authenticated can UPDATE % columns outside the 20260922_03 allowlist: %', spec.tbl, leaked;
    END IF;

    --     … and NOTHING AT ALL is writable by anon. anon has no legitimate
    --     write on any of these tables, so its allowlist is empty and this is
    --     the symmetric form of the check above.
    SELECT string_agg(column_name, ', ' ORDER BY column_name) INTO leaked
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = spec.tbl
       AND has_column_privilege('anon', 'public.' || spec.tbl, column_name, 'UPDATE');
    IF leaked IS NOT NULL THEN
      RAISE EXCEPTION '_verify: anon can UPDATE % columns: %', spec.tbl, leaked;
    END IF;

    -- (d) INSERT is gone for both roles. Every one of these rows is born in
    --     handle_new_user() or through the service client at
    --     /api/v1/onboarding/account-type; nothing self-service creates one.
    IF has_table_privilege('authenticated', 'public.' || spec.tbl, 'INSERT') THEN
      RAISE EXCEPTION '_verify: authenticated can INSERT into public.% — 20260922_03 was not applied', spec.tbl;
    END IF;
    IF has_table_privilege('anon', 'public.' || spec.tbl, 'INSERT') THEN
      RAISE EXCEPTION '_verify: anon can INSERT into public.% — 20260922_03 was not applied', spec.tbl;
    END IF;
    --     … and SELECT survived: the profile screens, the lawyer directory and
    --     every membership lookup read these tables under RLS.
    --     lawyer_profiles is column-locked for reads since 20261016_10: the API
    --     roles keep SELECT on its 13 public columns only (gated exactly in the
    --     20261016_10 section below), so a column grant on user_id counts here.
    IF NOT has_table_privilege('authenticated', 'public.' || spec.tbl, 'SELECT')
       AND NOT (spec.tbl = 'lawyer_profiles'
                AND has_column_privilege('authenticated', 'public.lawyer_profiles', 'user_id', 'SELECT')) THEN
      RAISE EXCEPTION '_verify: authenticated LOST SELECT on public.% — the profile and directory reads would 401', spec.tbl;
    END IF;

    -- (e) the row-scoping policy is still there. The column layer replaces
    --     nothing; it is added beneath it, and a run that lost the policy would
    --     let any account write any other account's row on an allowed column.
    --     polcmd 'w' = FOR UPDATE.
    SELECT count(*) INTO n
      FROM pg_policy
     WHERE polrelid = ('public.' || spec.tbl)::regclass
       AND polname  = spec.policy_name
       AND polcmd   = 'w';
    IF n <> 1 THEN
      RAISE EXCEPTION '_verify: the row-scoped UPDATE policy "%" on public.% is missing — the column grants alone would let any owner write any row', spec.policy_name, spec.tbl;
    END IF;
  END LOOP;

  IF tables <> 7 THEN
    RAISE EXCEPTION '_verify: checked % profile tables, expected 7', tables;
  END IF;

  RAISE NOTICE '_verify: 20260922_03 OK — UPDATE column-scoped and INSERT revoked on all 7 profile tables (lawyer 20 columns, business 8, firm 3, provider/government/ngo/micro 2 each); anon may write nothing on any of them';
END $$;


-- ====================================================================
-- 2026-09-22 — 20260922_04_library_view_security_invoker.sql (Supabase advisor: security_definer_view)
-- ====================================================================
SELECT 'library.v_laws_enactment_status runs as the caller (security_invoker)' AS check,
       EXISTS (SELECT 1 FROM pg_class c
                CROSS JOIN LATERAL pg_options_to_table(c.reloptions) o
               WHERE c.oid = 'library.v_laws_enactment_status'::regclass
                 AND o.option_name = 'security_invoker'
                 AND lower(o.option_value) IN ('true','on','1','yes')) AS present;

SELECT 'library.cross_section_search hidden from anon/authenticated' AS check,
       NOT has_table_privilege('anon', 'library.cross_section_search', 'SELECT')
       AND NOT has_table_privilege('authenticated', 'library.cross_section_search', 'SELECT') AS present;

DO $$
DECLARE ok boolean;
BEGIN
  IF to_regclass('library.v_laws_enactment_status') IS NOT NULL THEN
    SELECT EXISTS (SELECT 1 FROM pg_class c
                    CROSS JOIN LATERAL pg_options_to_table(c.reloptions) o
                   WHERE c.oid = 'library.v_laws_enactment_status'::regclass
                     AND o.option_name = 'security_invoker'
                     AND lower(o.option_value) IN ('true','on','1','yes')) INTO ok;
    IF NOT ok THEN
      RAISE EXCEPTION '_verify: library.v_laws_enactment_status is still a SECURITY DEFINER view — 20260922_04 was not applied';
    END IF;
  END IF;
  IF to_regclass('library.cross_section_search') IS NOT NULL
     AND (has_table_privilege('anon', 'library.cross_section_search', 'SELECT')
          OR has_table_privilege('authenticated', 'library.cross_section_search', 'SELECT')) THEN
    RAISE EXCEPTION '_verify: an API role can SELECT the unpopulated matview library.cross_section_search — 20260922_04 was not applied';
  END IF;
  RAISE NOTICE '_verify: 20260922_04 OK — exposed views run as the caller; cross_section_search is out of the API surface';
END $$;


-- ====================================================================
-- 2026-09-29 — 20260929_01_library_text_server_only.sql (owner decision T28-21)
-- ====================================================================
-- The article text is server-only: anon/authenticated hold no privilege and
-- no read policy on library.articles / article_regulations /
-- article_amendments; the Next routes read them with the service role. Keyed
-- on the marker comment the migration leaves on library.articles, so a deploy
-- that runs this file BEFORE the migration is applied still passes (the code
-- works either way — deploy order is code first, then the migration).
SELECT '20260929_01 marker on library.articles (article text server-only)' AS check,
       coalesce(obj_description('library.articles'::regclass, 'pg_class'), '')
         ILIKE '%server-only since 20260929_01%' AS present;

DO $$
DECLARE
  t       text;
  r       text;
  missing text := '';
BEGIN
  IF coalesce(obj_description('library.articles'::regclass, 'pg_class'), '')
       NOT ILIKE '%server-only since 20260929_01%' THEN
    RAISE NOTICE '_verify: 20260929_01 is not applied yet — the article tables are still anon-readable (the pre-lock posture; apply it after the code deploy)';
    RETURN;
  END IF;

  FOREACH t IN ARRAY ARRAY['library.articles', 'library.article_regulations', 'library.article_amendments']
  LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF has_any_column_privilege(r, t, 'SELECT') THEN
        missing := missing || format(' %s can SELECT %s;', r, t);
      END IF;
    END LOOP;
    IF NOT has_table_privilege('service_role', t, 'SELECT') THEN
      missing := missing || format(' service_role cannot SELECT %s (every law page would 500);', t);
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = t::regclass) THEN
      missing := missing || format(' RLS is off on %s;', t);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1
               FROM pg_policies
              WHERE schemaname = 'library'
                AND tablename IN ('articles', 'article_regulations', 'article_amendments')
                AND cmd IN ('SELECT', 'ALL')
                AND roles && ARRAY['anon', 'authenticated', 'public']::name[]) THEN
    missing := missing || ' a public read policy is back on an article table (was 20260922_01 or the self-host schema re-applied?);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the article text is readable outside the server again —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20260929_01 OK — articles / article_regulations / article_amendments are server-only; service_role reads them';
END $$;


-- ====================================================================
-- 2026-10-04 — 20261004_01_library_column_lock.sql (owner question ١٦٢)
-- ====================================================================
-- library.laws / judicial_collections / principles are column-locked: the
-- API roles read an explicit allow-list only (no official metadata, no
-- `metadata`; `fts` stays readable — public searches filter on it), and
-- v_laws_enactment_status is closed to them. Keyed
-- on the marker comment on library.laws, so a deploy that runs this file
-- BEFORE the migration is applied still passes (code first, then migration).
-- The allow-lists here MUST match the migration's grant lists.
SELECT '20261004_01 marker on library.laws (library column lock)' AS check,
       coalesce(obj_description('library.laws'::regclass, 'pg_class'), '')
         ILIKE '%column-locked since 20261004_01%' AS present;

DO $$
DECLARE
  spec    record;
  r       text;
  col     text;
  missing text := '';
BEGIN
  IF coalesce(obj_description('library.laws'::regclass, 'pg_class'), '')
       NOT ILIKE '%column-locked since 20261004_01%' THEN
    RAISE NOTICE '_verify: 20261004_01 is not applied yet — library.laws / judicial_collections / principles are still readable column-for-column by anon (the pre-lock posture; apply it after the code deploy)';
    RETURN;
  END IF;

  FOR spec IN
    SELECT * FROM (VALUES
      ('library.laws', ARRAY[
        'slug', 'title', 'title_en', 'type', 'description', 'section_code', 'section_name',
        'status', 'total_articles', 'has_merged_regulation',
        'effective_date_hijri', 'effective_date_gregorian',
        'supersedes_law_slug', 'instrument_id', 'parent_law_id', 'parent_law', 'enabling_article',
        'fts', 'created_at', 'updated_at']),
      -- library.principles below is 20261004_01's list; once 20261016_01's
      -- marker is on library.principles the narrower list in the 20261016_01
      -- section at the end applies instead, and this row is skipped.
      ('library.judicial_collections', ARRAY[
        'id', 'title', 'court', 'year_hijri', 'part', 'source_id', 'series_id', 'track', 'description',
        'ruling_count', 'free', 'progress', 'created_at', 'updated_at']),
      ('library.principles', ARRAY[
        'id', 'collection_id', 'principle_number', 'issuing_body', 'session_date',
        'decision_number', 'reference', 'text', 'ruling_basis', 'facts', 'reasons', 'ruling',
        'year_hijri', 'order_index', 'classification_keywords', 'hashtags', 'is_redacted',
        'fts', 'created_at', 'updated_at'])
    ) AS v(tbl, allowed)
  LOOP
    CONTINUE WHEN spec.tbl = 'library.principles'
              AND coalesce(obj_description('library.principles'::regclass, 'pg_class'), '')
                    ILIKE '%text server-only since 20261016_01%';
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF has_table_privilege(r, spec.tbl, 'SELECT') THEN
        missing := missing || format(' %s holds table-level SELECT on %s (was 20260922_01 §3 or the self-host schema re-applied?);', r, spec.tbl);
      END IF;
      FOREACH col IN ARRAY spec.allowed
      LOOP
        IF NOT has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s cannot read allowed column %s.%s (the page that shows it now fails);', r, spec.tbl, col);
        END IF;
      END LOOP;
      FOR col IN
        SELECT att.attname::text
          FROM pg_attribute att
         WHERE att.attrelid = spec.tbl::regclass
           AND att.attnum > 0
           AND NOT att.attisdropped
      LOOP
        IF NOT (col = ANY (spec.allowed)) AND has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s can read locked column %s.%s;', r, spec.tbl, col);
        END IF;
      END LOOP;
    END LOOP;
    IF NOT has_table_privilege('service_role', spec.tbl, 'SELECT') THEN
      missing := missing || format(' service_role cannot SELECT %s (the law page, catalogue and search would fail);', spec.tbl);
    END IF;
    IF NOT EXISTS (SELECT 1
                     FROM pg_policies pol
                    WHERE pol.schemaname || '.' || pol.tablename = spec.tbl
                      AND pol.cmd IN ('SELECT', 'ALL')
                      AND pol.roles && ARRAY['anon', 'public']::name[]) THEN
      missing := missing || format(' no read policy for anon on %s (every guest read returns 0 rows);', spec.tbl);
    END IF;
  END LOOP;

  IF to_regclass('library.v_laws_enactment_status') IS NOT NULL
     AND (has_any_column_privilege('anon', 'library.v_laws_enactment_status', 'SELECT')
          OR has_any_column_privilege('authenticated', 'library.v_laws_enactment_status', 'SELECT')) THEN
    missing := missing || ' an API role can SELECT library.v_laws_enactment_status again;';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the library column lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261004_01 OK — laws / judicial_collections / principles column-locked for anon/authenticated (allow-list only); v_laws_enactment_status closed; service_role reads all three';
END $$;

-- 20261004_02 (two-level chapters) — checked only once the column exists.
DO $$
DECLARE
  missing text := '';
  r text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'library' AND table_name = 'chapters' AND column_name = 'level') THEN
    RAISE NOTICE '_verify: 20261004_02 not applied yet (library.chapters has no level column) — skipped';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'library' AND table_name = 'chapters' AND column_name = 'parent_chapter_id') THEN
    missing := missing || ' library.chapters.parent_chapter_id is missing;';
  END IF;
  IF EXISTS (SELECT 1 FROM library.chapters WHERE level NOT IN (1, 2)) THEN
    missing := missing || ' a chapter has a level outside 1..2;';
  END IF;
  IF EXISTS (SELECT 1 FROM library.chapters c
               JOIN library.chapters p ON p.id = c.parent_chapter_id
              WHERE c.law_slug IS DISTINCT FROM p.law_slug OR p.level <> 1 OR c.level <> 2) THEN
    missing := missing || ' a parent link crosses laws or does not go level 2 → level 1;';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF NOT has_column_privilege(r, 'library.chapters', 'level', 'SELECT')
       OR NOT has_column_privilege(r, 'library.chapters', 'parent_chapter_id', 'SELECT') THEN
      missing := missing || format(' %s cannot read the chapter level columns;', r);
    END IF;
  END LOOP;
  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: two-level chapters (20261004_02) —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261004_02 OK — chapter levels valid, parents stay inside their law';
END $$;


-- ====================================================================
-- 2026-10-16 — 20261016_01_library_principles_text_lock.sql (owner decision ١٧١)
-- ====================================================================
-- A principle's text, ruling basis, facts, reasons, ruling and `fts`, and every
-- principle_paragraphs row, are server-only: the API roles read the catalogue
-- columns below and nothing else. Keyed on the marker comment on
-- library.principles, so a deploy that runs this file BEFORE the migration is
-- applied still passes (code first, then migration).
-- The allow-list here MUST match the migration's grant list.
SELECT '20261016_01 marker on library.principles (principle text server-only)' AS check,
       coalesce(obj_description('library.principles'::regclass, 'pg_class'), '')
         ILIKE '%text server-only since 20261016_01%' AS present;

DO $$
DECLARE
  spec    record;
  r       text;
  col     text;
  missing text := '';
BEGIN
  IF coalesce(obj_description('library.principles'::regclass, 'pg_class'), '')
       NOT ILIKE '%text server-only since 20261016_01%' THEN
    RAISE NOTICE '_verify: 20261016_01 is not applied yet — principle text and paragraphs are still anon-readable (the pre-lock posture; apply it after the code deploy)';
    RETURN;
  END IF;

  FOR spec IN
    SELECT * FROM (VALUES
      ('library.principles', ARRAY[
        'id', 'collection_id', 'principle_number', 'issuing_body', 'session_date',
        'decision_number', 'reference', 'year_hijri', 'order_index',
        'classification_keywords', 'hashtags', 'is_redacted', 'created_at', 'updated_at'])
    ) AS v(tbl, allowed)
  LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF has_table_privilege(r, spec.tbl, 'SELECT') THEN
        missing := missing || format(' %s holds table-level SELECT on %s (was 20261004_01, 20260922_01 §3 or the self-host schema re-applied?);', r, spec.tbl);
      END IF;
      FOREACH col IN ARRAY spec.allowed
      LOOP
        IF NOT has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s cannot read public column %s.%s;', r, spec.tbl, col);
        END IF;
      END LOOP;
      FOR col IN
        SELECT att.attname::text
          FROM pg_attribute att
         WHERE att.attrelid = spec.tbl::regclass
           AND att.attnum > 0
           AND NOT att.attisdropped
      LOOP
        IF NOT (col = ANY (spec.allowed)) AND has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s can read locked column %s.%s (20261004_01 re-run? re-run 20261016_01);', r, spec.tbl, col);
        END IF;
      END LOOP;
      IF has_any_column_privilege(r, 'library.principle_paragraphs', 'SELECT') THEN
        missing := missing || format(' %s can SELECT library.principle_paragraphs;', r);
      END IF;
    END LOOP;
  END LOOP;

  IF NOT has_table_privilege('service_role', 'library.principles', 'SELECT')
     OR NOT has_table_privilege('service_role', 'library.principle_paragraphs', 'SELECT') THEN
    missing := missing || ' service_role cannot read principles / principle_paragraphs (every precedent page would 500);';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies
              WHERE schemaname = 'library' AND tablename = 'principle_paragraphs'
                AND cmd IN ('SELECT', 'ALL')
                AND roles && ARRAY['anon', 'authenticated', 'public']::name[]) THEN
    missing := missing || ' a public read policy is back on library.principle_paragraphs;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies
                  WHERE schemaname = 'library' AND tablename = 'principles'
                    AND cmd IN ('SELECT', 'ALL')
                    AND roles && ARRAY['anon', 'public']::name[]) THEN
    missing := missing || ' no read policy for anon on library.principles (every guest catalogue read returns 0 rows);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the principle text lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261016_01 OK — principle text, judgment, fts and paragraphs are server-only; the catalogue columns stay public';
END $$;


-- ====================================================================
-- 2026-10-16 — 20261016_02_profiles_members_write_lock.sql (owner decisions ٢٩ + ٣٠)
-- ====================================================================
-- authenticated may UPDATE only the 11 settings columns of public.profiles
-- (never email / verified_at / nafath_verified / metadata / user_type) — plus
-- national_address once 20261017_10 has added it (owner ٥٦/٥٧; checked in its
-- own section at the end of this file) — and the
-- API roles cannot hard-DELETE a row of the four entity membership tables.
-- Keyed on the marker comment on public.profiles.email, so a deploy that runs
-- this file BEFORE the migration is applied still passes.
SELECT '20261016_02 marker on public.profiles.email (profiles / members write lock)' AS check,
       coalesce(col_description('public.profiles'::regclass,
         (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass AND attname = 'email')), '')
         ILIKE '%server-write-only since 20261016_02%' AS present;

DO $$
DECLARE
  editable text[] := ARRAY[
    'display_name', 'display_name_en', 'phone', 'avatar_url', 'language',
    'calendar_type', 'theme', 'country_code', 'city', 'onboarding_completed', 'nationality'];
  -- Columns a later migration made self-editable: allowed when present, not
  -- required (20261017_10 may not have run yet).
  later_editable text[] := ARRAY['national_address'];
  col     text;
  t       text;
  missing text := '';
BEGIN
  IF coalesce(col_description('public.profiles'::regclass,
       (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.profiles'::regclass AND attname = 'email')), '')
       NOT ILIKE '%server-write-only since 20261016_02%' THEN
    RAISE NOTICE '_verify: 20261016_02 is not applied yet — users can still edit their own email / verification flags, and entity owners can hard-delete members';
    RETURN;
  END IF;

  IF has_table_privilege('authenticated', 'public.profiles', 'UPDATE') THEN
    missing := missing || ' authenticated holds table-level UPDATE on public.profiles again;';
  END IF;
  FOR col IN
    SELECT att.attname::text FROM pg_attribute att
     WHERE att.attrelid = 'public.profiles'::regclass AND att.attnum > 0 AND NOT att.attisdropped
  LOOP
    IF has_column_privilege('authenticated', 'public.profiles', col, 'UPDATE')
       AND NOT (col = ANY (editable) OR col = ANY (later_editable)) THEN
      missing := missing || format(' authenticated can UPDATE public.profiles.%s;', col);
    END IF;
    IF has_column_privilege('anon', 'public.profiles', col, 'UPDATE') THEN
      missing := missing || format(' anon can UPDATE public.profiles.%s;', col);
    END IF;
  END LOOP;
  FOREACH col IN ARRAY editable LOOP
    IF NOT has_column_privilege('authenticated', 'public.profiles', col, 'UPDATE') THEN
      missing := missing || format(' authenticated cannot UPDATE public.profiles.%s (the settings page would fail);', col);
    END IF;
  END LOOP;

  FOREACH t IN ARRAY ARRAY['firm_members', 'business_members', 'government_members', 'ngo_members'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    IF has_table_privilege('authenticated', 'public.' || t, 'DELETE') OR has_table_privilege('anon', 'public.' || t, 'DELETE') THEN
      missing := missing || format(' an API role can DELETE public.%s again;', t);
    END IF;
  END LOOP;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the profiles / members write lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261016_02 OK — profiles: the 11 settings columns (+ national_address after 20261017_10) are the only self-editable ones; no API-role hard delete on the membership tables';
END $$;


-- ====================================================================
-- 2026-10-16 — 20261016_09_admin_policies_is_admin.sql (plan item N21)
-- ====================================================================
-- anon holds no privilege of any kind on public.profiles, and no policy whose
-- expression reads public.profiles (pg_depend) applies to anon or PUBLIC — the
-- second is what makes the first safe: such a policy turns every guest read of
-- its table into 42501 "permission denied for table profiles".
-- Applied = the marker comment on public.profiles OR anon already lacks SELECT
-- (a re-run of 20260921_01 overwrites the comment and makes the same revoke).
-- Before that, the section passes with a NOTICE (anon still holds SELECT and
-- reads zero rows — the 20261016_08 posture).
SELECT '20261016_09 applied (anon holds no SELECT on public.profiles)' AS check,
       NOT has_table_privilege('anon', 'public.profiles', 'SELECT') AS present;

SELECT 'policies reading public.profiles that reach anon / PUBLIC (expect 0)' AS check,
       (SELECT count(*) FROM pg_policy p
         WHERE (p.polroles = '{0}'::oid[] OR 'anon'::regrole::oid = ANY (p.polroles))
           AND EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_policy'::regclass AND d.objid = p.oid
                          AND d.refclassid = 'pg_class'::regclass
                          AND d.refobjid = 'public.profiles'::regclass)) AS present;

DO $$
DECLARE
  offenders text;
  missing   text := '';
BEGIN
  IF coalesce(obj_description('public.profiles'::regclass, 'pg_class'), '')
       NOT ILIKE '%anon holds no privilege since 20261016_09%'
     AND has_table_privilege('anon', 'public.profiles', 'SELECT') THEN
    RAISE NOTICE '_verify: 20261016_09 is not applied yet — anon still holds SELECT on public.profiles (reads zero rows; the inline admin policies need it)';
    RETURN;
  END IF;

  SELECT string_agg(format('%s on %s', p.polname, p.polrelid::regclass), '; ')
    INTO offenders
    FROM pg_policy p
   WHERE (p.polroles = '{0}'::oid[] OR 'anon'::regrole::oid = ANY (p.polroles))
     AND EXISTS (SELECT 1 FROM pg_depend d
                  WHERE d.classid = 'pg_policy'::regclass AND d.objid = p.oid
                    AND d.refclassid = 'pg_class'::regclass
                    AND d.refobjid = 'public.profiles'::regclass);
  IF offenders IS NOT NULL THEN
    missing := missing || format(' these policies read public.profiles and apply to guests, so every guest read of their tables fails with 42501 — re-create them TO authenticated USING (public.is_admin()) (see 20261016_09): %s;', offenders);
  END IF;

  IF has_table_privilege('anon', 'public.profiles', 'SELECT')
     OR has_any_column_privilege('anon', 'public.profiles', 'SELECT')
     OR has_table_privilege('anon', 'public.profiles', 'INSERT')
     OR has_table_privilege('anon', 'public.profiles', 'UPDATE')
     OR has_table_privilege('anon', 'public.profiles', 'DELETE')
     OR has_any_column_privilege('anon', 'public.profiles', 'UPDATE') THEN
    missing := missing || ' anon holds a privilege on public.profiles again (the self-host schema or a GRANT ALL re-applied? re-run 20261016_09);';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.profiles', 'SELECT') THEN
    missing := missing || ' authenticated lost SELECT on public.profiles;';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.is_admin()', 'EXECUTE') THEN
    missing := missing || ' authenticated cannot EXECUTE public.is_admin() (every admin policy fails for signed-in users);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the profiles guest lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261016_09 OK — anon holds no privilege on public.profiles; no policy that reads profiles reaches a guest';
END $$;


-- ====================================================================
-- 2026-10-16 — 20261016_10_lawyer_profiles_select_column_lock.sql (plan item N2)
-- ====================================================================
-- anon and authenticated read only the 13 public columns of lawyer_profiles —
-- never the licence, rate (Q168), credit, contact or metadata columns — and no
-- policy that applies to them reads a locked column (that would turn every
-- query of its table into 42501). Keyed on the marker comment on
-- lawyer_profiles.license_number OR anon's missing table-level SELECT, so a run
-- BEFORE the migration passes with a NOTICE (code first, then migration).
-- The column list here MUST match the migration's grant list. Columns granted
-- by LATER migrations are listed in later_cols: allowed to be readable here,
-- and required to be readable by their own section (20261019_20 —
-- practice_kind; 20261021_50 — founder_badge), which may run before that
-- migration exists.
SELECT '20261016_10 applied (lawyer_profiles column-locked for the API roles)' AS check,
       NOT has_table_privilege('anon', 'public.lawyer_profiles', 'SELECT') AS present;

DO $$
DECLARE
  public_cols text[] := ARRAY[
    'user_id', 'slug', 'specialties', 'years_experience', 'bio_ar', 'bio_en',
    'headline_ar', 'education', 'courts', 'languages', 'verification_status',
    'marketplace_visible', 'is_accepting_clients'];
  later_cols  text[] := ARRAY['practice_kind',    -- 20261019_20 (owner ١٧٣ / ٢١٩)
                               'founder_badge'];  -- 20261021_50 (owner ٢١٨ / ٢٢٥)
  r       text;
  col     text;
  leaks   text;
  missing text := '';
BEGIN
  IF coalesce(col_description('public.lawyer_profiles'::regclass,
       (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.lawyer_profiles'::regclass AND attname = 'license_number')), '')
       NOT ILIKE '%private since 20261016_10%'
     AND has_table_privilege('anon', 'public.lawyer_profiles', 'SELECT') THEN
    RAISE NOTICE '_verify: 20261016_10 is not applied yet — anon can read every lawyer_profiles column of a listed lawyer through REST (apply it after the code deploy)';
    RETURN;
  END IF;

  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_table_privilege(r, 'public.lawyer_profiles', 'SELECT') THEN
      missing := missing || format(' %s holds table-level SELECT on lawyer_profiles again (self-host schema or a GRANT ALL re-applied? re-run 20261016_10);', r);
    END IF;
    FOREACH col IN ARRAY public_cols LOOP
      -- 20261025_50 (N3.8) takes education / courts back from the API roles
      -- (the profile switches); its own section below checks they stay locked.
      CONTINUE WHEN col IN ('education', 'courts')
                AND EXISTS (SELECT 1 FROM information_schema.columns
                             WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                               AND column_name = 'show_education');
      IF NOT has_column_privilege(r, 'public.lawyer_profiles', col, 'SELECT') THEN
        missing := missing || format(' %s cannot read public column lawyer_profiles.%s;', r, col);
      END IF;
    END LOOP;
    FOR col IN
      SELECT att.attname::text FROM pg_attribute att
       WHERE att.attrelid = 'public.lawyer_profiles'::regclass AND att.attnum > 0 AND NOT att.attisdropped
    LOOP
      IF NOT (col = ANY (public_cols || later_cols)) AND has_column_privilege(r, 'public.lawyer_profiles', col, 'SELECT') THEN
        missing := missing || format(' %s can read locked column lawyer_profiles.%s;', r, col);
      END IF;
    END LOOP;
  END LOOP;

  SELECT string_agg(DISTINCT format('%s on %s (lawyer_profiles.%s)', p.polname, p.polrelid::regclass, att.attname), '; ')
    INTO leaks
    FROM pg_policy p
    JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid
                    AND d.refclassid = 'pg_class'::regclass
                    AND d.refobjid = 'public.lawyer_profiles'::regclass AND d.refobjsubid > 0
    JOIN pg_attribute att ON att.attrelid = d.refobjid AND att.attnum = d.refobjsubid
   WHERE (p.polroles = '{0}'::oid[]
          OR 'anon'::regrole::oid = ANY (p.polroles)
          OR 'authenticated'::regrole::oid = ANY (p.polroles))
     AND NOT (att.attname::text = ANY (public_cols || later_cols));
  IF leaks IS NOT NULL THEN
    missing := missing || format(' policies read a locked lawyer_profiles column, so every API-role query of their table fails with 42501: %s;', leaks);
  END IF;

  IF NOT has_table_privilege('service_role', 'public.lawyer_profiles', 'SELECT') THEN
    missing := missing || ' service_role cannot read lawyer_profiles (the directory and GET /api/v1/profile would fail);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the lawyer_profiles column lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261016_10 OK — anon/authenticated read the 13 public lawyer_profiles columns (plus practice_kind from 20261019_20 and founder_badge from 20261021_50) only; no policy reads a locked column';
END $$;

-- ====================================================================
-- 2026-10-16 — 20261016_11_provider_profiles_guest_read_revoke.sql (N2 follow-up)
-- ====================================================================
-- No guest read of provider_profiles: "public read verified providers" is
-- gone, anon holds no privilege, and the only SELECT policies that reach the
-- API roles are the own-row and admin ones (a schema restore re-creates the
-- dropped policy and the GRANT ALL — this section names both). authenticated
-- keeps table-level SELECT (own-row reads) and UPDATE on exactly
-- (metadata, updated_at). Keyed on the marker comment on
-- provider_profiles.license_number OR anon's missing table-level SELECT, so a
-- run BEFORE the migration passes with a NOTICE.
SELECT '20261016_11 applied (no guest read of provider_profiles)' AS check,
       NOT has_table_privilege('anon', 'public.provider_profiles', 'SELECT') AS present;

DO $$
DECLARE
  update_cols text[] := ARRAY['metadata', 'updated_at'];
  select_pols text[] := ARRAY['providers read own profile', 'admins read all provider profiles'];
  priv        text;
  col         text;
  offenders   text;
  missing     text := '';
BEGIN
  IF coalesce(col_description('public.provider_profiles'::regclass,
       (SELECT attnum FROM pg_attribute WHERE attrelid = 'public.provider_profiles'::regclass AND attname = 'license_number')), '')
       NOT ILIKE '%private since 20261016_11%'
     AND has_table_privilege('anon', 'public.provider_profiles', 'SELECT') THEN
    RAISE NOTICE '_verify: 20261016_11 is not applied yet — anon (and every signed-in account) can read every provider_profiles column of a listed provider through REST (it can run any time)';
    RETURN;
  END IF;

  SELECT string_agg(format('%s (%s)', p.polname, pg_get_expr(p.polqual, p.polrelid)), '; ')
    INTO offenders
    FROM pg_policy p
   WHERE p.polrelid = 'public.provider_profiles'::regclass
     AND p.polcmd IN ('r', '*')
     AND (p.polroles = '{0}'::oid[]
          OR 'anon'::regrole::oid = ANY (p.polroles)
          OR 'authenticated'::regrole::oid = ANY (p.polroles))
     AND NOT (p.polname = ANY (select_pols));
  IF offenders IS NOT NULL THEN
    missing := missing || format(' SELECT policies on provider_profiles hand rows to the API roles again (a schema restore? re-run 20261016_11): %s;', offenders);
  END IF;

  FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
    IF has_table_privilege('anon', 'public.provider_profiles', priv) THEN
      missing := missing || format(' anon holds %s on provider_profiles again (self-host schema or a GRANT ALL re-applied? re-run 20261016_11);', priv);
    END IF;
  END LOOP;
  FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] LOOP
    IF has_any_column_privilege('anon', 'public.provider_profiles', priv) THEN
      missing := missing || format(' anon holds column-level %s on provider_profiles;', priv);
    END IF;
  END LOOP;

  IF NOT has_table_privilege('authenticated', 'public.provider_profiles', 'SELECT') THEN
    missing := missing || ' authenticated cannot read provider_profiles (GET /api/v1/profile reads the provider''s own row with the session);';
  END IF;
  FOR col IN
    SELECT att.attname::text FROM pg_attribute att
     WHERE att.attrelid = 'public.provider_profiles'::regclass AND att.attnum > 0 AND NOT att.attisdropped
  LOOP
    IF (col = ANY (update_cols)) <> has_column_privilege('authenticated', 'public.provider_profiles', col, 'UPDATE') THEN
      missing := missing || format(' authenticated UPDATE on provider_profiles.%s is %s, expected %s (the 20260922_03 list);', col,
        has_column_privilege('authenticated', 'public.provider_profiles', col, 'UPDATE'), col = ANY (update_cols));
    END IF;
  END LOOP;

  SELECT string_agg(DISTINCT format('policy %s on %s', p.polname, p.polrelid::regclass), '; ')
    INTO offenders
    FROM pg_policy p
    JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid
                    AND d.refclassid = 'pg_class'::regclass
                    AND d.refobjid = 'public.provider_profiles'::regclass
   WHERE p.polrelid <> 'public.provider_profiles'::regclass;
  IF offenders IS NOT NULL THEN
    missing := missing || format(' policies on other tables read provider_profiles inline (guests get 42501 there): %s;', offenders);
  END IF;

  IF NOT has_table_privilege('service_role', 'public.provider_profiles', 'SELECT') THEN
    missing := missing || ' service_role cannot read provider_profiles (the admin verification queue would fail);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the provider_profiles guest-read revoke is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261016_11 OK — no guest read of provider_profiles; a provider reads the own row, an admin reads all; authenticated UPDATE is (metadata, updated_at)';
END $$;


-- ====================================================================
-- 2026-10-17 — 20261017_10_profiles_national_address.sql (owner decisions ٥٦ / ٥٧)
-- ====================================================================
-- An optional national address for invoices: public.profiles.national_address,
-- NULL or 1–300 characters, self-editable through a COLUMN grant to
-- authenticated (the 20261016_02 lock is otherwise unchanged — its own section
-- above checks that), never writable by anon, and readable only where profiles
-- rows are (the owner and admins). Before the migration the section passes with
-- a NOTICE. After it, a missing column grant means 20261016_02 was re-run after
-- 20261017_10 (a table-level REVOKE takes column grants with it): re-run
-- 20261017_10.
SELECT '20261017_10 applied (public.profiles.national_address exists)' AS check,
       EXISTS (SELECT 1 FROM pg_attribute
                WHERE attrelid = 'public.profiles'::regclass AND attname = 'national_address'
                  AND NOT attisdropped) AS present;

DO $$
DECLARE
  missing text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute
                  WHERE attrelid = 'public.profiles'::regclass AND attname = 'national_address'
                    AND NOT attisdropped) THEN
    RAISE NOTICE '_verify: 20261017_10 is not applied yet — no national address can be saved (the settings field would fail with 42703)';
    RETURN;
  END IF;

  IF NOT has_column_privilege('authenticated', 'public.profiles', 'national_address', 'UPDATE') THEN
    missing := missing || ' authenticated cannot UPDATE public.profiles.national_address — was 20261016_02 re-run after 20261017_10? Re-run 20261017_10;';
  END IF;
  IF has_column_privilege('anon', 'public.profiles', 'national_address', 'UPDATE')
     OR has_column_privilege('anon', 'public.profiles', 'national_address', 'SELECT') THEN
    missing := missing || ' anon can read or write public.profiles.national_address;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.profiles'::regclass
                    AND conname = 'profiles_national_address_length' AND convalidated) THEN
    missing := missing || ' constraint profiles_national_address_length is missing or not validated;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy
              WHERE polrelid = 'public.profiles'::regclass
                AND polcmd IN ('r', '*')
                AND (polroles = '{0}'::oid[] OR 'anon'::regrole::oid = ANY (polroles))) THEN
    missing := missing || ' a SELECT policy on public.profiles reaches anon or PUBLIC;';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the profiles national address is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261017_10 OK — profiles.national_address is optional (≤300), self-editable, owner- and admin-readable only';
END $$;

-- ====================================================================
-- 2026-10-17 — 20261017_20_library_search_principles_page.sql (fix plan N18)
-- ====================================================================
-- The precedents search window with its own 4s statement_timeout (PostgREST
-- applies it before the call). service_role only: the function returns the
-- server-only principle text, so a GRANT to anon/authenticated (a schema
-- restore replays the default EXECUTE grants) is a leak. A run BEFORE the
-- migration passes with a NOTICE: the route falls back to its inline query.
SELECT '20261017_20 applied (time-limited precedents search)' AS check,
       to_regprocedure('library.search_principles_page(text, integer, integer, text, text, integer, text)') IS NOT NULL AS present;

DO $$
DECLARE
  fn      CONSTANT text := 'library.search_principles_page(text, integer, integer, text, text, integer, text)';
  cfg     text[];
  definer boolean;
  r       text;
  missing text := '';
BEGIN
  IF to_regprocedure(fn) IS NULL THEN
    RAISE NOTICE '_verify: 20261017_20 is not applied yet — guest precedent searches run as the service role with no statement_timeout (the route uses its inline query until then)';
    RETURN;
  END IF;

  SELECT p.proconfig, p.prosecdef INTO cfg, definer FROM pg_proc p WHERE p.oid = to_regprocedure(fn);
  IF definer THEN
    missing := missing || ' it is SECURITY DEFINER (expected INVOKER — re-run 20261017_20);';
  END IF;
  IF cfg IS NULL OR NOT ('statement_timeout=4s' = ANY (cfg)) THEN
    missing := missing || format(' proconfig %s lacks statement_timeout=4s (the time limit is gone — re-run 20261017_20);', coalesce(cfg::text, 'NULL'));
  END IF;
  IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || format(' proconfig %s lacks search_path='''';', coalesce(cfg::text, 'NULL'));
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_function_privilege(r, fn, 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE it — it returns the server-only principle text (a GRANT re-applied? re-run 20261017_20);', r);
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
    missing := missing || ' service_role cannot EXECUTE it (every precedent search would fail);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the time-limited precedents search is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261017_20 OK — library.search_principles_page: INVOKER, statement_timeout 4s, service_role only';
END $$;

-- ====================================================================
-- 2026-10-17 — 20261017_21_library_fts_statistics.sql (OPTIONAL search tuning)
-- ====================================================================
-- Reports, never raises: the file is optional. It says whether each library
-- fts column carries statistics target 1000 (-1 / NULL = the default 100) —
-- a migration that drops and re-creates an fts column resets it.
DO $$
DECLARE
  t      text;
  target integer;
  report text := '';
BEGIN
  FOREACH t IN ARRAY ARRAY['library.articles', 'library.feqh_blocks', 'library.principles'] LOOP
    CONTINUE WHEN to_regclass(t) IS NULL;
    SELECT coalesce(a.attstattarget::integer, -1) INTO target
      FROM pg_attribute a
     WHERE a.attrelid = to_regclass(t) AND a.attname = 'fts' AND NOT a.attisdropped;
    CONTINUE WHEN NOT FOUND;
    report := report || format(' %s.fts=%s', t, CASE WHEN target < 0 THEN 'default' ELSE target::text END);
  END LOOP;
  RAISE NOTICE '_verify: 20261017_21 (optional) — fts statistics targets:% (1000 = applied; default = not applied or reset)', report;
END $$;

-- 2026-10-17 — 20261017_30_business_delegations.sql (owner decisions ٣٦ + ٥)
-- ====================================================================
-- «سجل التفويضات»: the company data is edited by the owner or a delegate
-- registered in public.business_delegations. Checked: the register exists with
-- RLS on; anon holds nothing on it; authenticated reads, inserts five columns,
-- updates revoked_at only and never deletes; the owner's UPDATE policy on
-- business_profiles is untouched and the delegate's is beside it; the two
-- helpers are SECURITY DEFINER and not executable by anon; the admin-flags
-- trigger is on business_profiles. A run BEFORE the migration passes with a
-- NOTICE (the table is absent).
-- Re-running 20260921_03 drops the delegate policy with every other
-- business_profiles policy: this section then RAISES — re-run 20261017_30.
SELECT '20261017_30 applied (business_delegations exists)' AS check,
       to_regclass('public.business_delegations') IS NOT NULL AS present;

DO $$
DECLARE
  col     text;
  fn      text;
  missing text := '';
BEGIN
  IF to_regclass('public.business_delegations') IS NULL THEN
    RAISE NOTICE '_verify: 20261017_30 is not applied yet — company data stays owner-only and «التفويض» answers «سجل التفويضات غير مفعّل بعد»';
    RETURN;
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.business_delegations'::regclass) THEN
    missing := missing || ' RLS is off on business_delegations;';
  END IF;
  IF has_table_privilege('anon', 'public.business_delegations', 'SELECT')
     OR has_any_column_privilege('anon', 'public.business_delegations', 'SELECT')
     OR has_any_column_privilege('anon', 'public.business_delegations', 'INSERT')
     OR has_any_column_privilege('anon', 'public.business_delegations', 'UPDATE')
     OR has_table_privilege('anon', 'public.business_delegations', 'DELETE') THEN
    missing := missing || ' anon holds a privilege on business_delegations (a GRANT ALL re-applied? re-run 20261017_30);';
  END IF;
  IF has_table_privilege('authenticated', 'public.business_delegations', 'DELETE')
     OR has_table_privilege('authenticated', 'public.business_delegations', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.business_delegations', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.business_delegations', 'INSERT') THEN
    missing := missing || ' authenticated holds a table-level write or DELETE on business_delegations;';
  END IF;
  FOR col IN
    SELECT att.attname::text FROM pg_attribute att
     WHERE att.attrelid = 'public.business_delegations'::regclass AND att.attnum > 0 AND NOT att.attisdropped
  LOOP
    IF (col = 'revoked_at') <> has_column_privilege('authenticated', 'public.business_delegations', col, 'UPDATE') THEN
      missing := missing || format(' authenticated UPDATE on business_delegations.%s is wrong (only revoked_at);', col);
    END IF;
    IF (col = ANY (ARRAY['business_id', 'delegate_user_id', 'scope', 'note', 'expires_on']))
       <> has_column_privilege('authenticated', 'public.business_delegations', col, 'INSERT') THEN
      missing := missing || format(' authenticated INSERT on business_delegations.%s is wrong;', col);
    END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated', 'public.business_delegations', 'SELECT') THEN
    missing := missing || ' authenticated cannot read business_delegations (the register would 401);';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.business_delegations'::regclass AND polcmd IN ('d', '*')) THEN
    missing := missing || ' a DELETE/ALL policy exists on business_delegations;';
  END IF;

  IF (SELECT count(*) FROM pg_policy
       WHERE polrelid = 'public.business_profiles'::regclass AND polcmd = 'w'
         AND polname IN ('business_profiles: owner can update',
                         'business_profiles: registered delegate can update')) <> 2 THEN
    missing := missing || ' the owner or the delegate UPDATE policy on business_profiles is missing (a re-run of 20260921_03 drops the delegate one — re-run 20261017_30);';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.business_profiles'::regclass AND NOT tgisinternal
                    AND tgname = 'trg_business_profiles_keep_admin_flags') THEN
    missing := missing || ' trg_business_profiles_keep_admin_flags is missing (a company could overwrite the admin console''s metadata.features);';
  END IF;

  FOREACH fn IN ARRAY ARRAY['public.is_business_profile_delegate(uuid)', 'public.is_business_profile_editor(uuid)'] LOOP
    IF to_regprocedure(fn) IS NULL OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(fn)) THEN
      missing := missing || format(' %s is missing or not SECURITY DEFINER;', fn);
    ELSIF has_function_privilege('anon', fn, 'EXECUTE') THEN
      missing := missing || format(' anon can EXECUTE %s;', fn);
    ELSIF NOT has_function_privilege('authenticated', fn, 'EXECUTE') THEN
      missing := missing || format(' authenticated cannot EXECUTE %s (the profile routes would treat every delegate as a member);', fn);
    END IF;
  END LOOP;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the company delegation register is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261017_30 OK — business_delegations (owner grants/revokes, members read, no delete); owner + registered-delegate UPDATE on business_profiles; metadata.features pinned';
END $$;


-- ====================================================================
-- 2026-10-17 — 20261017_31_firm_reviews_opt_in.sql (owner decision ٢٠)
-- ====================================================================
-- A firm's reviews are public only when its manager opts in: the
-- firm_profiles.public_reviews flag (NOT NULL DEFAULT false, no column grant —
-- the 20260922_03 firm allowlist above stays display_mode/metadata/updated_at),
-- its only API writer set_firm_public_reviews (not executable by anon), and the
-- RESTRICTIVE SELECT policy on reviews beside the untouched permissive
-- "anyone reads active reviews" (lawyer reviews unchanged). The policy's helper
-- must stay executable by anon, or every guest review read fails 42501.
-- A run BEFORE the migration passes with a NOTICE.
SELECT '20261017_31 applied (firm_profiles.public_reviews exists)' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'firm_profiles'
                  AND column_name = 'public_reviews') AS present;

DO $$
DECLARE
  missing text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'firm_profiles'
                    AND column_name = 'public_reviews') THEN
    RAISE NOTICE '_verify: 20261017_31 is not applied yet — every active firm review is readable by guests through REST (it can run any time; run it before the deploy)';
    RETURN;
  END IF;

  IF has_column_privilege('authenticated', 'public.firm_profiles', 'public_reviews', 'UPDATE')
     OR has_column_privilege('anon', 'public.firm_profiles', 'public_reviews', 'UPDATE') THEN
    missing := missing || ' an API role can UPDATE firm_profiles.public_reviews directly (table-level UPDATE re-granted? re-run 20260922_03);';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy
                  WHERE polrelid = 'public.reviews'::regclass AND polcmd = 'r' AND NOT polpermissive
                    AND polname = 'reviews: a firm''s reviews are public only by its opt-in') THEN
    missing := missing || ' the restrictive firm-opt-in SELECT policy on reviews is missing (firm reviews are public again);';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy
                  WHERE polrelid = 'public.reviews'::regclass AND polcmd = 'r' AND polpermissive
                    AND polname = 'anyone reads active reviews') THEN
    missing := missing || ' "anyone reads active reviews" is missing (lawyer reviews would vanish);';
  END IF;
  IF to_regprocedure('public.review_row_readable(uuid,uuid)') IS NULL
     OR NOT has_function_privilege('anon', 'public.review_row_readable(uuid,uuid)', 'EXECUTE') THEN
    missing := missing || ' anon cannot EXECUTE review_row_readable (every guest review read fails 42501);';
  END IF;
  IF to_regprocedure('public.set_firm_public_reviews(boolean)') IS NULL THEN
    missing := missing || ' set_firm_public_reviews is missing (the firm manager cannot switch the opt-in);';
  ELSIF has_function_privilege('anon', 'public.set_firm_public_reviews(boolean)', 'EXECUTE') THEN
    missing := missing || ' anon can EXECUTE set_firm_public_reviews;';
  END IF;
  IF to_regprocedure('public.firm_reviews_published(uuid)') IS NULL THEN
    missing := missing || ' firm_reviews_published is missing (GET /api/v1/reviews?firm= answers empty for every firm);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the firm review opt-in is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261017_31 OK — firm reviews public only by firm_profiles.public_reviews (default off, set through set_firm_public_reviews); lawyer reviews unchanged';
END $$;

-- ====================================================================
-- 2026-10-17 — 20261017_41_notes_visibility_case_team.sql (owner decision ١٦٩)
-- ====================================================================
-- Notes are private by default and can be shared with the case team or the
-- whole firm. This section re-checks what the migration's own verify block
-- proves: the case_team scope on case_notes; case_team_members with exactly
-- three policies and no UPDATE privilege; the scope rule on every note write
-- policy; no platform-admin arm on a note SELECT policy; no guest privilege
-- on the four tables; and EXECUTE on the seven helpers kept from PUBLIC/anon.
-- Keyed on public.case_team_members, so a run BEFORE the migration passes
-- with a NOTICE.
SELECT '20261017_41 applied (case-team note scope)' AS check,
       to_regclass('public.case_team_members') IS NOT NULL AS present;

DO $$
DECLARE
  n       int;
  bad     text;
  f       text;
  t       text;
  priv    text;
  missing text := '';
BEGIN
  IF to_regclass('public.case_team_members') IS NULL THEN
    RAISE NOTICE '_verify: 20261017_41 is not applied yet — notes have two scopes (private / firm), the platform admin reads private notes, and a raw REST insert can file a note under any firm';
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.case_team_members'::regclass AND relrowsecurity) THEN
    missing := missing || ' RLS is off on case_team_members;';
  END IF;
  -- PERMISSIVE only: 20261125_40 adds a RESTRICTIVE «restricted case rows» SELECT policy.
  SELECT count(*) INTO n FROM pg_policy WHERE polrelid = 'public.case_team_members'::regclass AND polpermissive;
  IF n <> 3 THEN
    missing := missing || format(' case_team_members carries %s policies, expected 3;', n);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.case_notes'::regclass AND contype = 'c'
                    AND pg_get_constraintdef(oid) ILIKE '%case_team%') THEN
    missing := missing || ' the case_notes visibility CHECK does not admit case_team;';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policy
                  WHERE polrelid = 'public.case_notes'::regclass AND polcmd = 'r'
                    AND pg_get_expr(polqual, polrelid) ILIKE '%is_case_team_member%') THEN
    missing := missing || ' the case_notes SELECT policy has no case_team arm;';
  END IF;

  SELECT string_agg(format('%s.%s', c.relname, p.polname), ', ') INTO bad
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relnamespace = 'public'::regnamespace
     AND c.relname IN ('case_notes', 'lawyer_client_notes', 'consultation_notes')
     AND coalesce(pg_get_expr(p.polqual, p.polrelid), '') ILIKE '%is_admin%';
  IF bad IS NOT NULL THEN
    missing := missing || format(' a note SELECT policy lets the platform admin read private notes again (a schema restore?): %s;', bad);
  END IF;
  SELECT string_agg(format('%s.%s', c.relname, p.polname), ', ') INTO bad
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
   WHERE c.relnamespace = 'public'::regnamespace
     AND c.relname IN ('case_notes', 'lawyer_client_notes', 'consultation_notes')
     AND p.polcmd IN ('a', 'w')
     AND coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') !~ '(case|client|consultation)_note_scope_ok';
  IF bad IS NOT NULL THEN
    missing := missing || format(' note write policies without the scope rule: %s;', bad);
  END IF;

  FOREACH t IN ARRAY ARRAY['case_notes', 'lawyer_client_notes', 'consultation_notes', 'case_team_members'] LOOP
    FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
      IF has_table_privilege('anon', 'public.' || t, priv) THEN
        missing := missing || format(' anon holds %s on %s (a GRANT ALL re-applied? re-run 20261017_41);', priv, t);
      END IF;
    END LOOP;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.case_team_members', 'UPDATE') THEN
    missing := missing || ' authenticated can UPDATE case_team_members (rows are added or removed, never edited);';
  END IF;

  FOREACH f IN ARRAY ARRAY[
    'public.case_team_user_ids(text)', 'public.is_case_team_member(text)',
    'public.can_manage_case_team(text)', 'public.case_team_insert_ok(text, uuid, uuid)',
    'public.case_note_scope_ok(text, text, uuid)', 'public.client_note_scope_ok(uuid, text, uuid)',
    'public.consultation_note_scope_ok(text, text)'
  ] LOOP
    IF to_regprocedure(f) IS NULL THEN
      missing := missing || format(' %s is missing;', f);
    ELSIF has_function_privilege('public', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE') THEN
      missing := missing || format(' %s is executable by PUBLIC/anon;', f);
    ELSIF NOT has_function_privilege('authenticated', f, 'EXECUTE') THEN
      missing := missing || format(' authenticated cannot execute %s (every note read would fail);', f);
    END IF;
  END LOOP;

  -- The N21 trap: anon holds no privilege on these tables now, so a policy on
  -- ANOTHER table that read one of them inline would turn every guest read of
  -- that table into 42501. None does today; this keeps it that way.
  SELECT string_agg(DISTINCT format('policy %s on %s reads %s', p.polname, p.polrelid::regclass, d.refobjid::regclass), '; ')
    INTO bad
    FROM pg_policy p
    JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid
                    AND d.refclassid = 'pg_class'::regclass
   WHERE d.refobjid IN ('public.case_notes'::regclass, 'public.lawyer_client_notes'::regclass,
                        'public.consultation_notes'::regclass, 'public.case_team_members'::regclass)
     AND p.polrelid <> d.refobjid;
  IF bad IS NOT NULL THEN
    missing := missing || format(' policies on other tables read a note table inline (guests would get 42501 there): %s;', bad);
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261017_41 note scopes are broken —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261017_41 OK — private / case_team / firm notes, scopes pinned in RLS, no admin read of private notes, no guest privilege';
END $$;

-- ====================================================================
-- 2026-10-17 — 20261017_44_test_accounts_never_listed.sql (owner decision ١١٥)
-- ====================================================================
-- Test accounts stay on the live database for testing but never reach a public
-- list: public.test_accounts is service-role only (RLS on, no policy, no API
-- privilege), and a trigger on lawyer_profiles / provider_profiles keeps a
-- registered account's marketplace_visible false. Keyed on the registry, so a
-- run BEFORE the migration passes with a NOTICE.
SELECT '20261017_44 applied (test accounts never listed)' AS check,
       to_regclass('public.test_accounts') IS NOT NULL AS present;

DO $$
DECLARE
  t       text;
  n       int;
  priv    text;
  missing text := '';
BEGIN
  IF to_regclass('public.test_accounts') IS NULL THEN
    RAISE NOTICE '_verify: 20261017_44 is not applied yet — seeded test lawyers (verified + marketplace_visible) reach the public directory API, lawyer pages and the community contributors list';
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.test_accounts'::regclass AND relrowsecurity) THEN
    missing := missing || ' RLS is off on test_accounts;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.test_accounts'::regclass) THEN
    missing := missing || ' test_accounts has a policy (it must be service-role only);';
  END IF;
  FOREACH priv IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] LOOP
    IF has_table_privilege('anon', 'public.test_accounts', priv)
       OR has_table_privilege('authenticated', 'public.test_accounts', priv) THEN
      missing := missing || format(' an API role holds %s on test_accounts (a GRANT ALL re-applied? re-run 20261017_44);', priv);
    END IF;
  END LOOP;

  FOREACH t IN ARRAY ARRAY['lawyer_profiles', 'provider_profiles'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL
              OR NOT EXISTS (SELECT 1 FROM information_schema.columns
                              WHERE table_schema = 'public' AND table_name = t AND column_name = 'marketplace_visible');
    IF NOT EXISTS (SELECT 1 FROM pg_trigger
                    WHERE tgrelid = ('public.' || t)::regclass
                      AND tgname = 'trg_' || t || '_test_account_never_listed' AND NOT tgisinternal AND tgenabled <> 'D') THEN
      missing := missing || format(' %s has no enabled test-account trigger;', t);
    END IF;
    EXECUTE format('SELECT count(*) FROM public.%I p WHERE p.marketplace_visible IS TRUE
                      AND EXISTS (SELECT 1 FROM public.test_accounts ta WHERE ta.user_id = p.user_id)', t) INTO n;
    IF n <> 0 THEN
      missing := missing || format(' %s registered test account(s) listed on %s;', n, t);
    END IF;
  END LOOP;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261017_44 test-account separation is broken —%', missing;
  END IF;
  SELECT count(*) INTO n FROM public.test_accounts;
  RAISE NOTICE '_verify: 20261017_44 OK — % registered test account(s), none marketplace-visible', n;
END $$;

-- ====================================================================
-- 2026-10-18 — 20261018_02_library_feqh_decree_text_lock.sql (owner answer ١٨٣)
-- ====================================================================
-- The fiqh text (feqh_blocks.matn, sharh, hashiyah, fts) and the decree page
-- text (decree_pages.content) are server-only; anon / authenticated read the
-- place columns below and nothing else; library.search_feqh_page is INVOKER,
-- 4s, service_role only. Keyed on the marker comment on library.feqh_blocks,
-- so a run BEFORE the migration passes with a NOTICE (code first, then
-- migration). The allow-lists here MUST match the migration's grant lists.
SELECT '20261018_02 marker on library.feqh_blocks (fiqh / decree text server-only)' AS check,
       coalesce(obj_description('library.feqh_blocks'::regclass, 'pg_class'), '')
         ILIKE '%text server-only since 20261018_02%' AS present;

DO $$
DECLARE
  spec    record;
  r       text;
  col     text;
  fn      constant text := 'library.search_feqh_page(text, integer, integer)';
  cfg     text[];
  missing text := '';
BEGIN
  IF coalesce(obj_description('library.feqh_blocks'::regclass, 'pg_class'), '')
       NOT ILIKE '%text server-only since 20261018_02%' THEN
    RAISE NOTICE '_verify: 20261018_02 is not applied yet — fiqh text and decree pages are still anon-readable (the pre-lock posture; apply it after the code deploy)';
    RETURN;
  END IF;

  FOR spec IN
    SELECT * FROM (VALUES
      ('library.feqh_blocks', ARRAY['id', 'section_id', 'topic', 'volume_number', 'page_number', 'order_index', 'created_at', 'updated_at', 'page_label', 'volume_label', 'book_id']),
      ('library.decree_pages', ARRAY['id', 'decree_id', 'page_number', 'created_at', 'updated_at', 'number_text', 'order_index'])
    ) AS v(tbl, allowed)
  LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF has_table_privilege(r, spec.tbl, 'SELECT') THEN
        missing := missing || format(' %s holds table-level SELECT on %s (was 20260922_01 §3 or the self-host schema re-applied? re-run 20261018_02);', r, spec.tbl);
      END IF;
      FOREACH col IN ARRAY spec.allowed
      LOOP
        IF NOT has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s cannot read public column %s.%s;', r, spec.tbl, col);
        END IF;
      END LOOP;
      FOR col IN
        SELECT att.attname::text
          FROM pg_attribute att
         WHERE att.attrelid = spec.tbl::regclass
           AND att.attnum > 0
           AND NOT att.attisdropped
      LOOP
        IF NOT (col = ANY (spec.allowed)) AND has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s can read locked column %s.%s (re-run 20261018_02);', r, spec.tbl, col);
        END IF;
      END LOOP;
    END LOOP;
    IF NOT has_table_privilege('service_role', spec.tbl, 'SELECT') THEN
      missing := missing || format(' service_role cannot read %s (every book / decree page would 500);', spec.tbl);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                    WHERE schemaname || '.' || tablename = spec.tbl
                      AND cmd IN ('SELECT', 'ALL')
                      AND roles && ARRAY['anon', 'public']::name[]) THEN
      missing := missing || format(' no read policy for anon on %s (every guest read of the page places returns 0 rows);', spec.tbl);
    END IF;
  END LOOP;

  SELECT p.proconfig INTO cfg FROM pg_proc p WHERE p.oid = to_regprocedure(fn);
  IF NOT FOUND THEN
    missing := missing || ' library.search_feqh_page is missing (the fiqh search would fail — re-run 20261018_02);';
  ELSE
    IF cfg IS NULL OR NOT ('statement_timeout=4s' = ANY (cfg)) THEN
      missing := missing || ' search_feqh_page lost its statement_timeout=4s;';
    END IF;
    IF has_function_privilege('anon', fn, 'EXECUTE') OR has_function_privilege('authenticated', fn, 'EXECUTE') THEN
      missing := missing || ' an API role can EXECUTE search_feqh_page (it returns the server-only text; a GRANT re-applied? re-run 20261018_02);';
    END IF;
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the fiqh / decree text lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261018_02 OK — fiqh text, its fts and decree page content are server-only; their place columns stay public; search_feqh_page is 4s and service_role only';
END $$;

-- ====================================================================
-- 2026-10-18 — 20261018_04_service_requests_session_write_guard.sql (fix plan N16)
-- ====================================================================
-- A session may insert a request only unassigned or assigned to itself, and
-- may update only its status (plus lawyer_client_id by the assignee). A run
-- before the migration passes with a NOTICE.
SELECT '20261018_04 applied (service_requests session-write guard)' AS check,
       EXISTS (SELECT 1 FROM pg_trigger
                WHERE tgrelid = 'public.service_requests'::regclass
                  AND tgname = 'trg_00_service_requests_session_guard') AS present;

DO $$
DECLARE
  first_before text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = 'public.service_requests'::regclass
                    AND tgname = 'trg_00_service_requests_session_guard') THEN
    RAISE NOTICE '_verify: 20261018_04 is not applied yet — a client can still assign any lawyer to a request (and so open a chat with them) and rewrite description / metadata / payment through REST';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger
              WHERE tgrelid = 'public.service_requests'::regclass
                AND tgname = 'trg_00_service_requests_session_guard' AND tgenabled = 'D') THEN
    RAISE EXCEPTION '_verify: the service_requests session-write guard is DISABLED — re-run 20261018_04';
  END IF;
  SELECT t.tgname INTO first_before
    FROM pg_trigger t
   WHERE t.tgrelid = 'public.service_requests'::regclass AND NOT t.tgisinternal AND (t.tgtype & 2) = 2
   ORDER BY t.tgname LIMIT 1;
  IF first_before <> 'trg_00_service_requests_session_guard' THEN
    RAISE EXCEPTION '_verify: % fires before the service_requests guard — rename it or re-run 20261018_04', first_before;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.guard_service_request_session_writes()'::regprocedure AND prosecdef) THEN
    RAISE EXCEPTION '_verify: guard_service_request_session_writes is SECURITY DEFINER — it must run as the caller (re-run 20261018_04)';
  END IF;
  RAISE NOTICE '_verify: 20261018_04 OK — service_requests: session inserts unassigned or self-assigned; session updates status only (+ lawyer_client_id by the assignee)';
END $$;

-- ====================================================================
-- 2026-10-19 — 20261019_10_library_access_grants.sql (owner answers ١٩٩ / ٢٠١–٢٠٣)
-- ====================================================================
-- The library subscription as its own grant: a signed-in user reads only their
-- own rows (one SELECT policy), a guest holds nothing, only the server writes.
-- Keyed on the table's existence (to_regclass, never ::regclass), so a run
-- before the migration passes with a NOTICE.
SELECT '20261019_10 applied (public.library_access_grants)' AS check,
       to_regclass('public.library_access_grants') IS NOT NULL AS present;

DO $$
DECLARE
  tbl     constant text := 'public.library_access_grants';
  r       text;
  p       text;
  col     text;
  missing text := '';
BEGIN
  IF to_regclass(tbl) IS NULL THEN
    RAISE NOTICE '_verify: 20261019_10 is not applied yet — library access still comes only from the subscription tier (no library-only grants table)';
    RETURN;
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(tbl)) THEN
    missing := missing || ' RLS is off (every signed-in user would read every grant — re-run 20261019_10);';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'library_access_grants') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policies
                     WHERE schemaname = 'public' AND tablename = 'library_access_grants'
                       AND policyname = 'own library grants' AND cmd = 'SELECT') THEN
    missing := missing || ' expected exactly one policy, "own library grants" FOR SELECT (re-run 20261019_10);';
  END IF;

  FOREACH r IN ARRAY ARRAY['anon', 'public']
  LOOP
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']
    LOOP
      IF has_table_privilege(r, tbl, p) THEN
        missing := missing || format(' %s holds %s (a schema restore re-applied GRANT ALL? re-run 20261019_10);', r, p);
      END IF;
    END LOOP;
    FOR col IN
      SELECT att.attname::text FROM pg_attribute att
       WHERE att.attrelid = to_regclass(tbl) AND att.attnum > 0 AND NOT att.attisdropped
    LOOP
      IF has_column_privilege(r, tbl, col, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
        missing := missing || format(' %s holds a column privilege on %s;', r, col);
      END IF;
    END LOOP;
  END LOOP;
  IF has_table_privilege('authenticated', tbl, 'INSERT, UPDATE, DELETE, TRUNCATE') THEN
    missing := missing || ' authenticated can write grants (a user could give themselves the library — re-run 20261019_10);';
  END IF;
  IF NOT has_table_privilege('service_role', tbl, 'SELECT')
     OR NOT has_table_privilege('service_role', tbl, 'INSERT') THEN
    missing := missing || ' service_role cannot read or insert grants (library approvals would fail);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: library_access_grants is not locked —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261019_10 OK — library_access_grants: RLS on, one own-row SELECT policy, no guest privilege, no session writes';
END $$;

-- ====================================================================
-- 2026-10-19 — 20261019_20_lawyer_practice_kind.sql (owner answers ١٧٣ / ٢١٩)
-- ====================================================================
-- The independent consultant: lawyer_profiles.practice_kind ('advocate' |
-- 'consultant', default 'advocate') readable by anon and authenticated,
-- licence_image_path for the service role only, neither writable by a
-- session, and the BEFORE INSERT trigger that fills practice_kind and
-- license_number from the signup metadata. Keyed on the practice_kind column
-- (information_schema, never has_column_privilege on a missing column), so a
-- run before the migration passes with a NOTICE.
SELECT '20261019_20 applied (lawyer_profiles.practice_kind + signup fill)' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                  AND column_name = 'practice_kind') AS present;

DO $$
DECLARE
  tbl     CONSTANT text := 'public.lawyer_profiles';
  fn      CONSTANT text := 'public.lawyer_profile_from_signup()';
  r       text;
  dfl     text;
  cfg     text[];
  definer boolean;
  owner   text;
  missing text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                    AND column_name = 'practice_kind') THEN
    RAISE NOTICE '_verify: 20261019_20 is not applied yet — every lawyer reads as an advocate, a consultant cannot be told apart, and the licence number typed at signup is not saved';
    RETURN;
  END IF;

  -- the columns
  SELECT pg_get_expr(d.adbin, d.adrelid) INTO dfl
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
   WHERE a.attrelid = tbl::regclass AND a.attname = 'practice_kind' AND NOT a.attisdropped;
  IF dfl IS DISTINCT FROM '''advocate''::text'
     OR NOT (SELECT attnotnull FROM pg_attribute WHERE attrelid = tbl::regclass AND attname = 'practice_kind') THEN
    missing := missing || format(' practice_kind is not NOT NULL DEFAULT ''advocate'' (default %s);', coalesce(dfl, 'none'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = tbl::regclass AND conname = 'lawyer_profiles_practice_kind_check'
                    AND contype = 'c' AND convalidated) THEN
    missing := missing || ' the CHECK lawyer_profiles_practice_kind_check is missing (re-run 20261019_20);';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                    AND column_name = 'licence_image_path') THEN
    missing := missing || ' licence_image_path is missing (re-run 20261019_20);';
  ELSE
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
      IF has_column_privilege(r, tbl, 'licence_image_path', 'SELECT, INSERT, UPDATE, REFERENCES') THEN
        missing := missing || format(' %s holds a privilege on licence_image_path — the licence image path is service-role only (a GRANT re-applied? re-run 20261016_10, then 20261019_20);', r);
      END IF;
    END LOOP;
  END IF;

  -- the privileges on practice_kind
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF NOT has_column_privilege(r, tbl, 'practice_kind', 'SELECT') THEN
      missing := missing || format(' %s cannot SELECT practice_kind — a public profile cannot show «مستشار قانوني» (a re-run of 20261016_10 revokes this grant: re-run 20261019_20 after it);', r);
    END IF;
    IF has_column_privilege(r, tbl, 'practice_kind', 'INSERT, UPDATE') THEN
      missing := missing || format(' %s can write practice_kind (a lawyer could switch kind himself);', r);
    END IF;
  END LOOP;

  -- the trigger
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                  WHERE t.tgrelid = tbl::regclass
                    AND t.tgname = 'trg_lawyer_profiles_from_signup'
                    AND NOT t.tgisinternal
                    AND (t.tgtype & 7) = 7          -- FOR EACH ROW | BEFORE | INSERT
                    AND t.tgfoid = to_regprocedure(fn)) THEN
    missing := missing || ' trg_lawyer_profiles_from_signup is missing or not BEFORE INSERT on lawyer_profile_from_signup() (re-run 20261019_20);';
  ELSIF EXISTS (SELECT 1 FROM pg_trigger
                 WHERE tgrelid = tbl::regclass AND tgname = 'trg_lawyer_profiles_from_signup' AND tgenabled = 'D') THEN
    missing := missing || ' trg_lawyer_profiles_from_signup is DISABLED — consultants sign up as advocates (re-run 20261019_20);';
  END IF;

  -- the function
  SELECT p.proconfig, p.prosecdef, pg_get_userbyid(p.proowner)
    INTO cfg, definer, owner
    FROM pg_proc p WHERE p.oid = to_regprocedure(fn);
  IF NOT coalesce(definer, false) THEN
    missing := missing || ' lawyer_profile_from_signup is missing or not SECURITY DEFINER;';
  END IF;
  IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || format(' lawyer_profile_from_signup proconfig %s lacks search_path='''';', coalesce(cfg::text, 'NULL'));
  END IF;
  IF to_regprocedure(fn) IS NOT NULL THEN
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
      IF has_function_privilege(r, fn, 'EXECUTE') THEN
        missing := missing || format(' %s can EXECUTE lawyer_profile_from_signup;', r);
      END IF;
    END LOOP;
  END IF;
  IF owner IS NOT NULL
     AND NOT (has_schema_privilege(owner, 'auth', 'USAGE')
              AND has_column_privilege(owner, 'auth.users', 'raw_user_meta_data', 'SELECT')) THEN
    missing := missing || format(' the function owner %s cannot read auth.users.raw_user_meta_data — the signup fill silently does nothing;', owner);
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261019_20 consultant columns are broken —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261019_20 OK — practice_kind readable by anon/authenticated, licence_image_path service role only, neither writable by a session; trg_lawyer_profiles_from_signup enabled (definer %)', owner;
END $$;

-- ====================================================================
-- 2026-10-19 — 20261019_21_consultant_court_write_guard.sql (Art. 18; owner ١٧٣ / ٢١٩)
-- ====================================================================
-- hearings, case_stages and deadlines refuse a consultant's session writes:
-- one BEFORE INSERT OR UPDATE trigger per table, enabled for normal sessions
-- (O / A, not D or replica-only R), first in line, on a SECURITY DEFINER
-- function no API role may EXECUTE, its SET NULL pointer arguments equal to
-- each table's ON DELETE SET NULL foreign keys. Keyed on the function's existence
-- (to_regprocedure, never ::regprocedure), so a run before the migration
-- passes with a NOTICE.
SELECT '20261019_21 applied (consultant court-write guard)' AS check,
       to_regprocedure('public.refuse_consultant_court_rows()') IS NOT NULL AS present;

DO $$
DECLARE
  fn      CONSTANT text := 'public.refuse_consultant_court_rows()';
  tbl     text;
  r       text;
  cfg     text[];
  definer boolean;
  first_before text;
  args    text[];
  fks     text[];
  missing text := '';
BEGIN
  IF to_regprocedure(fn) IS NULL THEN
    RAISE NOTICE '_verify: 20261019_21 is not applied yet — a consultant can still write hearings, case stages and court deadlines straight through REST (only the API routes refuse him)';
    RETURN;
  END IF;

  -- the function
  SELECT p.proconfig, p.prosecdef INTO cfg, definer FROM pg_proc p WHERE p.oid = to_regprocedure(fn);
  IF NOT coalesce(definer, false) THEN
    missing := missing || ' refuse_consultant_court_rows is not SECURITY DEFINER — it cannot read practice_kind past RLS (re-run 20261019_21);';
  END IF;
  IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || format(' refuse_consultant_court_rows proconfig %s lacks search_path='''' (re-run 20261019_21);', coalesce(cfg::text, 'NULL'));
  END IF;
  FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
    IF has_function_privilege(r, fn, 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE refuse_consultant_court_rows (a GRANT re-applied? re-run 20261019_21);', r);
    END IF;
  END LOOP;

  -- the triggers
  FOREACH tbl IN ARRAY ARRAY['public.hearings', 'public.case_stages', 'public.deadlines'] LOOP
    IF to_regclass(tbl) IS NULL THEN
      missing := missing || format(' %s is missing;', tbl);
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = to_regclass(tbl)
                      AND t.tgname = 'trg_00_refuse_consultant_court_rows'
                      AND NOT t.tgisinternal
                      AND (t.tgtype & 23) = 23              -- ROW | BEFORE | INSERT | UPDATE
                      AND t.tgfoid = to_regprocedure(fn)) THEN
      missing := missing || format(' %s has no trg_00_refuse_consultant_court_rows BEFORE INSERT OR UPDATE FOR EACH ROW — a consultant writes it through REST (re-run 20261019_21);', tbl);
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_trigger
                WHERE tgrelid = to_regclass(tbl) AND tgname = 'trg_00_refuse_consultant_court_rows'
                  AND tgenabled NOT IN ('O', 'A')) THEN   -- D = disabled, R = replica only: never fires for a session
      missing := missing || format(' the Art. 18 guard on %s is DISABLED or replica-only (re-run 20261019_21);', tbl);
    END IF;
    SELECT t.tgname INTO first_before
      FROM pg_trigger t
     WHERE t.tgrelid = to_regclass(tbl) AND NOT t.tgisinternal AND (t.tgtype & 2) = 2
     ORDER BY t.tgname LIMIT 1;
    IF first_before IS DISTINCT FROM 'trg_00_refuse_consultant_court_rows' THEN
      missing := missing || format(' %s fires before the Art. 18 guard on %s — rename it;', first_before, tbl);
    END IF;
    -- the cascade exemption's pointers (the trigger arguments) = the table's
    -- ON DELETE SET NULL foreign-key columns
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO args
      FROM pg_trigger t,
           unnest(array_remove(string_to_array(encode(t.tgargs, 'escape'), '\000'), '')) x
     WHERE t.tgrelid = to_regclass(tbl) AND t.tgname = 'trg_00_refuse_consultant_court_rows';
    SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname), '{}') INTO fks
      FROM pg_constraint c
      CROSS JOIN LATERAL unnest(CASE WHEN coalesce(cardinality(c.confdelsetcols), 0) = 0
                                     THEN c.conkey ELSE c.confdelsetcols END) k(attnum)
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
     WHERE c.conrelid = to_regclass(tbl) AND c.contype = 'f' AND c.confdeltype = 'n';
    IF args IS DISTINCT FROM fks THEN
      missing := missing || format(' %s: the guard''s SET NULL pointers %s differ from the table''s ON DELETE SET NULL foreign keys %s — a delete cascading onto a consultant-owned row would be refused (add the pointer to the trigger arguments in 20261019_21 and re-run it);', tbl, args, fks);
    END IF;
  END LOOP;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261019_21 consultant court-write guard is broken —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261019_21 OK — hearings / case_stages / deadlines: a consultant''s session writes get 42501 (contract deadlines, admins and foreign-key cascade nulls pass; the pointer lists match the SET NULL foreign keys; postgres / service_role / supabase_admin / supabase_auth_admin trusted)';
END $$;

-- ====================================================================
-- 2026-10-19 — 20261019_30_platform_staff_roles.sql (owner ٢١٠)
-- ====================================================================
-- platform_staff (super_admin / operations / auditor): RLS on, one SELECT
-- policy TO authenticated via is_admin(), no session writes; staff_role() /
-- is_super_admin() SECURITY DEFINER with search_path '', no guest EXECUTE, and
-- staff_role() reads profiles.user_type (a staff role holds only while the
-- account is an admin); admin_audit_events append-only — an INVOKER function on one BEFORE UPDATE OR
-- DELETE row trigger and one BEFORE TRUNCATE statement trigger, both enabled
-- for normal sessions (O / A) — with no API write privilege (table, column,
-- sequence) and SELECT kept. Keyed on the table's existence (to_regclass,
-- never ::regclass), so a run before the migration passes with a NOTICE.
-- An admin with no staff row (made since the first apply) is a NOTICE, not a
-- stop: requireStaff (T3.3) treats that admin as an auditor (fail-closed).
-- Every "re-run 20261019_30" hint below is safe to follow: a re-run
-- re-asserts grants, functions and triggers and PROMOTES NOBODY (the
-- super_admin backfill runs only on the first apply, while platform_staff is
-- empty).
SELECT '20261019_30 applied (public.platform_staff + append-only audit log)' AS check,
       to_regclass('public.platform_staff') IS NOT NULL AS present;

DO $$
DECLARE
  staff   CONSTANT text := 'public.platform_staff';
  audit   CONSTANT text := 'public.admin_audit_events';
  trg     CONSTANT text := 'public.admin_audit_append_only()';
  seq     text;
  tbl     text;
  fn      text;
  r       text;
  p       text;
  col     text;
  cfg     text[];
  ids     text;
  missing text := '';
BEGIN
  IF to_regclass(staff) IS NULL THEN
    RAISE NOTICE '_verify: 20261019_30 is not applied yet — every admin can do everything, and the service role can still rewrite or delete admin_audit_events rows';
    RETURN;
  END IF;

  -- platform_staff: RLS + its one policy
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(staff)) THEN
    missing := missing || ' RLS is off on platform_staff (every signed-in user would read the staff list — re-run 20261019_30, which promotes nobody);';
  END IF;
  IF (SELECT count(*) FROM pg_policy WHERE polrelid = to_regclass(staff)) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policy pol
                     WHERE pol.polrelid = to_regclass(staff) AND pol.polname = 'admins read platform staff'
                       AND pol.polcmd = 'r' AND pol.polroles = ARRAY['authenticated'::regrole::oid]
                       AND position('is_admin()' IN pg_get_expr(pol.polqual, pol.polrelid)) > 0) THEN
    missing := missing || ' platform_staff must carry exactly one policy, "admins read platform staff" FOR SELECT TO authenticated USING is_admin() (re-run 20261019_30, which promotes nobody);';
  END IF;

  -- effective privileges on both tables (a schema restore re-applies GRANT ALL)
  FOREACH tbl IN ARRAY ARRAY[staff, audit] LOOP
    IF to_regclass(tbl) IS NULL THEN
      missing := missing || format(' %s is missing;', tbl);
      CONTINUE;
    END IF;
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
        IF has_table_privilege(r, tbl, p) THEN
          missing := missing || format(' %s holds %s on %s (a GRANT re-applied? re-run 20261019_30, which promotes nobody);', r, p, tbl);
        END IF;
      END LOOP;
      CONTINUE WHEN has_table_privilege(r, tbl, 'INSERT, UPDATE, REFERENCES');   -- reported above
      FOR col IN SELECT a.attname::text FROM pg_attribute a
                  WHERE a.attrelid = to_regclass(tbl) AND a.attnum > 0 AND NOT a.attisdropped LOOP
        IF has_column_privilege(r, tbl, col, 'INSERT, UPDATE, REFERENCES') THEN
          missing := missing || format(' %s holds a column write privilege on %s.%s;', r, tbl, col);
        END IF;
      END LOOP;
    END LOOP;
    IF NOT has_table_privilege('service_role', tbl, 'SELECT')
       OR NOT has_table_privilege('service_role', tbl, 'INSERT') THEN
      missing := missing || format(' service_role cannot read or insert %s (role changes / audit writes would fail);', tbl);
    END IF;
  END LOOP;
  FOREACH r IN ARRAY ARRAY['public', 'anon'] LOOP
    IF has_table_privilege(r, staff, 'SELECT') OR has_any_column_privilege(r, staff, 'SELECT') THEN
      missing := missing || format(' %s can read platform_staff (re-run 20261019_30, which promotes nobody);', r);
    END IF;
  END LOOP;
  IF NOT has_table_privilege('authenticated', staff, 'SELECT')
     OR (to_regclass(audit) IS NOT NULL AND NOT has_table_privilege('authenticated', audit, 'SELECT')) THEN
    missing := missing || ' authenticated lost SELECT on platform_staff or admin_audit_events (the admin console / the activity feed read nothing);';
  END IF;
  seq := CASE WHEN to_regclass(audit) IS NOT NULL THEN pg_get_serial_sequence(audit, 'id') END;
  IF seq IS NOT NULL THEN
    FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
      IF has_sequence_privilege(r, seq, 'USAGE, SELECT, UPDATE') THEN
        missing := missing || format(' %s holds a privilege on %s (re-run 20261019_30, which promotes nobody);', r, seq);
      END IF;
    END LOOP;
    IF NOT has_sequence_privilege('service_role', seq, 'USAGE') THEN
      missing := missing || format(' service_role lacks USAGE on %s — every audit insert fails (silently: logAdminAction never throws);', seq);
    END IF;
  END IF;

  -- the role functions
  FOREACH fn IN ARRAY ARRAY['public.staff_role()', 'public.is_super_admin()'] LOOP
    IF to_regprocedure(fn) IS NULL THEN
      missing := missing || format(' %s is missing (re-run 20261019_30, which promotes nobody);', fn);
      CONTINUE;
    END IF;
    SELECT p2.proconfig INTO cfg FROM pg_proc p2 WHERE p2.oid = to_regprocedure(fn);
    IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(fn))
       OR cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
      missing := missing || format(' %s is not SECURITY DEFINER with search_path '''' (proconfig %s — re-run 20261019_30, which promotes nobody);', fn, coalesce(cfg::text, 'NULL'));
    END IF;
    FOREACH r IN ARRAY ARRAY['public', 'anon'] LOOP
      IF has_function_privilege(r, fn, 'EXECUTE') THEN
        missing := missing || format(' %s can EXECUTE %s (a GRANT re-applied? re-run 20261019_30, which promotes nobody);', r, fn);
      END IF;
    END LOOP;
    IF NOT has_function_privilege('authenticated', fn, 'EXECUTE') THEN
      missing := missing || format(' authenticated cannot EXECUTE %s;', fn);
    END IF;
  END LOOP;
  IF to_regprocedure('public.staff_role()') IS NOT NULL
     AND (SELECT position('public.profiles' IN prosrc) = 0 OR position('user_type' IN prosrc) = 0
            FROM pg_proc WHERE oid = to_regprocedure('public.staff_role()')) THEN
    missing := missing || ' staff_role() does not read profiles.user_type — a demoted admin''s leftover staff row keeps its role (re-run 20261019_30, which promotes nobody);';
  END IF;

  -- admin_audit_events: append-only
  IF to_regclass(audit) IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass(audit)
                    AND attname = 'actor_email' AND NOT attisdropped) THEN
      missing := missing || ' admin_audit_events.actor_email is missing (re-run 20261019_30, which promotes nobody);';
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass(audit)) THEN
      missing := missing || ' RLS is off on admin_audit_events (anon / authenticated keep SELECT — every row would be readable);';
    END IF;
    IF to_regprocedure(trg) IS NULL THEN
      missing := missing || ' admin_audit_append_only() is missing (re-run 20261019_30, which promotes nobody);';
    ELSE
      SELECT p2.proconfig INTO cfg FROM pg_proc p2 WHERE p2.oid = to_regprocedure(trg);
      IF (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(trg)) THEN
        missing := missing || ' admin_audit_append_only is SECURITY DEFINER — every writer reads as its owner and nothing is refused (re-run 20261019_30, which promotes nobody);';
      END IF;
      IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
        missing := missing || format(' admin_audit_append_only proconfig %s lacks search_path='''';', coalesce(cfg::text, 'NULL'));
      END IF;
      IF (SELECT count(*) FROM pg_trigger t
           WHERE t.tgrelid = to_regclass(audit) AND t.tgname = 'trg_admin_audit_append_only'
             AND NOT t.tgisinternal
             AND (t.tgtype & 27) = 27                -- ROW | BEFORE | DELETE | UPDATE
             AND (t.tgtype & (4 | 32 | 64)) = 0      -- no INSERT / TRUNCATE / INSTEAD
             AND t.tgqual IS NULL                    -- no WHEN
             AND t.tgattr = ''::int2vector           -- not UPDATE OF <columns>
             AND t.tgfoid = to_regprocedure(trg)) <> 1 THEN
        missing := missing || ' admin_audit_events has no trg_admin_audit_append_only BEFORE UPDATE OR DELETE FOR EACH ROW — audit rows can be rewritten (re-run 20261019_30, which promotes nobody);';
      END IF;
      IF (SELECT count(*) FROM pg_trigger t
           WHERE t.tgrelid = to_regclass(audit) AND t.tgname = 'trg_admin_audit_no_truncate'
             AND NOT t.tgisinternal
             AND t.tgtype = (2 | 32)                 -- STATEMENT | BEFORE | TRUNCATE
             AND t.tgfoid = to_regprocedure(trg)) <> 1 THEN
        missing := missing || ' admin_audit_events has no trg_admin_audit_no_truncate BEFORE TRUNCATE — the log can be wiped (re-run 20261019_30, which promotes nobody);';
      END IF;
      IF EXISTS (SELECT 1 FROM pg_trigger
                  WHERE tgrelid = to_regclass(audit)
                    AND tgname IN ('trg_admin_audit_append_only', 'trg_admin_audit_no_truncate')
                    AND tgenabled NOT IN ('O', 'A')) THEN   -- D = disabled, R = replica only
        missing := missing || ' an append-only trigger on admin_audit_events is DISABLED or replica-only (re-run 20261019_30, which promotes nobody);';
      END IF;
    END IF;
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261019_30 staff roles / append-only audit log are broken —%', missing;
  END IF;

  -- data, not drift: reported, never a stop
  SELECT string_agg(pr.id::text, ', ') INTO ids
    FROM public.profiles pr
   WHERE pr.user_type = 'admin'
     AND NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = pr.id);
  IF ids IS NOT NULL THEN
    RAISE NOTICE '_verify: 20261019_30 — admins with no platform_staff row (they act as auditors until a super_admin gives them a role in the admin console; re-running 20261019_30 promotes nobody): %', ids;
  END IF;
  SELECT string_agg(s.user_id::text, ', ') INTO ids
    FROM public.platform_staff s
   WHERE NOT EXISTS (SELECT 1 FROM public.profiles pr WHERE pr.id = s.user_id AND pr.user_type = 'admin');
  IF ids IS NOT NULL THEN
    RAISE NOTICE '_verify: 20261019_30 — platform_staff rows whose user is no longer an admin (staff_role() ignores them; remove them, or they return if the account is made an admin again): %', ids;
  END IF;
  RAISE NOTICE '_verify: 20261019_30 OK — platform_staff: RLS on, admins read, service role writes; staff_role() / is_super_admin() definer, admins only, no guest EXECUTE; admin_audit_events append-only (UPDATE / DELETE / TRUNCATE triggers, invoker), no API writes, SELECT kept';
END $$;

-- ====================================================================
-- 2026-10-19 — 20261019_40_library_decree_preamble_lock.sql (owner answer ٢٢١)
-- ====================================================================
-- The decree preamble (decrees_circulars.preamble) is server-only; anon /
-- authenticated read the catalogue columns below and nothing else (fts
-- included: it is built from title, summary and summary_brief, never the
-- preamble). Keyed on the marker comment on library.decrees_circulars, so a
-- run BEFORE the migration passes with a NOTICE (code first, then migration).
-- The allow-list here MUST match the migration's grant list.
SELECT '20261019_40 marker on library.decrees_circulars (decree preamble server-only)' AS check,
       coalesce(obj_description('library.decrees_circulars'::regclass, 'pg_class'), '')
         ILIKE '%preamble server-only since 20261019_40%' AS present;

DO $$
DECLARE
  spec    record;
  r       text;
  col     text;
  missing text := '';
BEGIN
  IF coalesce(obj_description('library.decrees_circulars'::regclass, 'pg_class'), '')
       NOT ILIKE '%preamble server-only since 20261019_40%' THEN
    RAISE NOTICE '_verify: 20261019_40 is not applied yet — the decree preamble is still anon-readable (the pre-lock posture; apply it after the code deploy)';
    RETURN;
  END IF;
  IF coalesce(obj_description('library.decrees_circulars'::regclass, 'pg_class'), '')
       ILIKE '%tier columns server-only since 20261108_10%' THEN
    RAISE NOTICE '_verify: 20261019_40 — superseded by 20261108_10 (narrower decree allow-list); checked in verify:library_tier_columns_1108';
    RETURN;
  END IF;

  FOR spec IN
    SELECT * FROM (VALUES
      ('library.decrees_circulars', ARRAY['id', 'title', 'type', 'issuer', 'ref', 'date', 'summary', 'summary_brief', 'category', 'hashtags', 'official_url', 'fts', 'created_at', 'updated_at', 'instrument_ar'])
    ) AS v(tbl, allowed)
  LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated']
    LOOP
      IF has_table_privilege(r, spec.tbl, 'SELECT') THEN
        missing := missing || format(' %s holds table-level SELECT on %s (was 20260922_01 §3 or the self-host schema re-applied? re-run 20261019_40);', r, spec.tbl);
      END IF;
      IF has_table_privilege(r, spec.tbl, 'INSERT') OR has_table_privilege(r, spec.tbl, 'UPDATE')
         OR has_table_privilege(r, spec.tbl, 'DELETE') OR has_any_column_privilege(r, spec.tbl, 'UPDATE') THEN
        missing := missing || format(' %s can write %s (re-run 20261019_40);', r, spec.tbl);
      END IF;
      FOREACH col IN ARRAY spec.allowed
      LOOP
        IF NOT has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s cannot read public column %s.%s (the /laws index and search would fail);', r, spec.tbl, col);
        END IF;
      END LOOP;
      FOR col IN
        SELECT att.attname::text
          FROM pg_attribute att
         WHERE att.attrelid = spec.tbl::regclass
           AND att.attnum > 0
           AND NOT att.attisdropped
      LOOP
        IF NOT (col = ANY (spec.allowed)) AND has_column_privilege(r, spec.tbl, col, 'SELECT') THEN
          missing := missing || format(' %s can read locked column %s.%s (re-run 20261019_40);', r, spec.tbl, col);
        END IF;
      END LOOP;
    END LOOP;
    IF NOT has_table_privilege('service_role', spec.tbl, 'SELECT') THEN
      missing := missing || format(' service_role cannot read %s (every decree page would 500);', spec.tbl);
    END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = spec.tbl::regclass) THEN
      missing := missing || format(' RLS is off on %s (re-run 20261019_40);', spec.tbl);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies
                    WHERE schemaname || '.' || tablename = spec.tbl
                      AND cmd IN ('SELECT', 'ALL')
                      AND roles && ARRAY['anon', 'public']::name[]) THEN
      missing := missing || format(' no read policy for anon on %s (every guest read of the decree catalogue returns 0 rows);', spec.tbl);
    END IF;
  END LOOP;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the decree preamble lock is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261019_40 OK — decrees_circulars.preamble is server-only; its 15 catalogue columns (fts included) stay public';
END $$;

-- ====================================================================
-- 2026-10-19 — 20261019_41_library_search_law_articles_page.sql (laws search time limit)
-- ====================================================================
-- The laws search window with its own 4s statement_timeout (PostgREST
-- applies it before the call). service_role only: the function returns the
-- server-only article text, so a GRANT to anon/authenticated (a schema
-- restore replays the default EXECUTE grants) is a leak. A run BEFORE the
-- migration passes with a NOTICE: the route falls back to its inline query.
SELECT '20261019_41 applied (time-limited laws search)' AS check,
       to_regprocedure('library.search_law_articles_page(text, integer, integer, text, text, text)') IS NOT NULL AS present;

DO $$
DECLARE
  fn      CONSTANT text := 'library.search_law_articles_page(text, integer, integer, text, text, text)';
  cfg     text[];
  definer boolean;
  r       text;
  missing text := '';
BEGIN
  IF to_regprocedure(fn) IS NULL THEN
    RAISE NOTICE '_verify: 20261019_41 is not applied yet — law searches run as the service role with no statement_timeout (the route uses its inline query until then)';
    RETURN;
  END IF;

  SELECT p.proconfig, p.prosecdef INTO cfg, definer FROM pg_proc p WHERE p.oid = to_regprocedure(fn);
  IF definer THEN
    missing := missing || ' it is SECURITY DEFINER (expected INVOKER — re-run 20261019_41);';
  END IF;
  IF cfg IS NULL OR NOT ('statement_timeout=4s' = ANY (cfg)) THEN
    missing := missing || format(' proconfig %s lacks statement_timeout=4s (the time limit is gone — re-run 20261019_41);', coalesce(cfg::text, 'NULL'));
  END IF;
  IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || format(' proconfig %s lacks search_path='''';', coalesce(cfg::text, 'NULL'));
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_function_privilege(r, fn, 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE it — it returns the server-only article text (a GRANT re-applied? re-run 20261019_41);', r);
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
    missing := missing || ' service_role cannot EXECUTE it (every law search would fail);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the time-limited laws search is broken —%', missing;
  END IF;

  RAISE NOTICE '_verify: 20261019_41 OK — library.search_law_articles_page: INVOKER, statement_timeout 4s, service_role only';
END $$;

-- >>> verify:founder_campaign — supabase/tests/rls/founder_campaign.test.sql, founder_no_signup_grant.test.sql
-- ====================================================================
-- 2026-10-21 — 20261021_50_founder_campaign.sql (owner ٢١٨ / dates ٢٢٥)
-- ====================================================================
-- The founder-lawyer campaign: platform_settings founder_campaign
-- {starts_on, ends_on, library_days}, founder_campaign_active(), the
-- lawyer_profiles.founder_badge column (readable by anon / authenticated,
-- written by nobody but the trigger and the service role) and the BEFORE
-- INSERT trigger trg_lawyer_profiles_founder that gives a new lawyer the badge
-- and one lib-founder library grant during the campaign. Keyed on the
-- founder_badge column (information_schema, never has_column_privilege on a
-- missing column), so a run before the migration passes with a NOTICE.
-- 20261026_01 (owner, 25 Oct: no badge or library days on a free signup)
-- drops the trigger and its function. Once its marker ("20261026_01" in the
-- founder_badge column comment or in the founder_campaign setting
-- description) is there, this section checks only what stays
-- (the setting, the column and its grants, founder_campaign_active()); the
-- 20261026_01 section below raises whenever the trigger or the function
-- exists.
-- RE-RUN HAZARD: a re-run of 20261016_10 revokes founder_badge's SELECT
-- grant; re-run 20261019_20 and 20261026_01 after it (before 20261026_01:
-- 20261021_50). A re-run of 20261021_50 re-creates the signup grant: re-run
-- 20261026_01 after it.
SELECT '20261021_50 applied (founder campaign: setting + badge + signup grant)' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                  AND column_name = 'founder_badge') AS present;

DO $$
DECLARE
  tbl     CONSTANT text := 'public.lawyer_profiles';
  fn_act  CONSTANT text := 'public.founder_campaign_active(timestamptz)';
  fn_trg  CONSTANT text := 'public.lawyer_profile_founder_campaign()';
  r       text;
  dfl     text;
  cfg     text[];
  definer boolean;
  owner   text;
  v       jsonb;
  retired boolean;
  rerun   text;
  missing text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = 'public' AND table_name = 'lawyer_profiles'
                    AND column_name = 'founder_badge') THEN
    RAISE NOTICE '_verify: 20261021_50 is not applied yet — no founder_badge column and no founder_campaign setting (since 20261026_01 nothing is granted on signup anyway)';
    RETURN;
  END IF;

  -- 20261026_01 ran: the signup trigger is retired on purpose. Its two
  -- markers: the founder_badge column comment (a 20261021_50 re-run resets
  -- it) and the founder_campaign setting description (a re-run keeps it —
  -- the seed is `on conflict do nothing` — so the re-run is still caught).
  retired := coalesce(col_description(tbl::regclass,
               (SELECT attnum FROM pg_attribute
                 WHERE attrelid = tbl::regclass AND attname = 'founder_badge' AND NOT attisdropped)), '')
             LIKE '%20261026_01%'
          OR coalesce((SELECT description FROM public.platform_settings WHERE key = 'founder_campaign'), '')
             LIKE '%20261026_01%';
  rerun := CASE WHEN retired THEN 're-run 20261026_01' ELSE 're-run 20261021_50' END;

  -- the setting
  SELECT value INTO v FROM public.platform_settings WHERE key = 'founder_campaign';
  IF v IS NULL OR jsonb_typeof(v) <> 'object'
     OR NOT (v ? 'starts_on') OR NOT (v ? 'ends_on') OR NOT (v ? 'library_days') THEN
    missing := missing || format(' platform_settings founder_campaign is missing or not {starts_on, ends_on, library_days}: %s (re-run 20261021_50 to re-seed the owner''s dates%s);', coalesce(v::text, 'no row'),
      CASE WHEN retired THEN ', then 20261026_01' ELSE '' END);
  END IF;

  -- the column
  SELECT pg_get_expr(d.adbin, d.adrelid) INTO dfl
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
   WHERE a.attrelid = tbl::regclass AND a.attname = 'founder_badge' AND NOT a.attisdropped;
  IF dfl IS DISTINCT FROM 'false'
     OR NOT (SELECT attnotnull FROM pg_attribute WHERE attrelid = tbl::regclass AND attname = 'founder_badge')
     OR (SELECT atttypid FROM pg_attribute WHERE attrelid = tbl::regclass AND attname = 'founder_badge') <> 'boolean'::regtype THEN
    missing := missing || format(' founder_badge is not boolean NOT NULL DEFAULT false (default %s);', coalesce(dfl, 'none'));
  END IF;

  -- the privileges on founder_badge
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF NOT has_column_privilege(r, tbl, 'founder_badge', 'SELECT') THEN
      missing := missing || format(' %s cannot SELECT founder_badge — a public profile cannot show the founder badge (a re-run of 20261016_10 revokes this grant: %s after it);', r, rerun);
    END IF;
    IF has_column_privilege(r, tbl, 'founder_badge', 'INSERT, UPDATE, REFERENCES') THEN
      missing := missing || format(' %s can write founder_badge (a lawyer could give himself the badge — a GRANT re-applied? re-run 20261016_10, 20261019_20, then %s);', r,
        CASE WHEN retired THEN '20261026_01' ELSE '20261021_50' END);
    END IF;
  END LOOP;

  -- founder_campaign_active (kept by 20261026_01 for P3)
  SELECT p.proconfig, p.prosecdef INTO cfg, definer FROM pg_proc p WHERE p.oid = to_regprocedure(fn_act);
  IF NOT coalesce(definer, false) THEN
    missing := missing || ' founder_campaign_active is missing or not SECURITY DEFINER (re-run 20261021_50);';
  END IF;
  IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || format(' founder_campaign_active proconfig %s lacks search_path='''' (re-run 20261021_50);', coalesce(cfg::text, 'NULL'));
  END IF;
  IF to_regprocedure(fn_act) IS NOT NULL THEN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF NOT has_function_privilege(r, fn_act, 'EXECUTE') THEN
        missing := missing || format(' %s cannot EXECUTE founder_campaign_active (re-run 20261021_50);', r);
      END IF;
    END LOOP;
  END IF;
  IF retired AND missing <> '' THEN
    missing := missing || ' (after any re-run of 20261021_50, re-run 20261026_01 — it re-creates the signup grant);';
  END IF;

  -- the trigger function and the trigger — only until 20261026_01 retires them
  IF NOT retired THEN
    SELECT p.proconfig, p.prosecdef, pg_get_userbyid(p.proowner)
      INTO cfg, definer, owner
      FROM pg_proc p WHERE p.oid = to_regprocedure(fn_trg);
    IF NOT coalesce(definer, false) THEN
      missing := missing || ' lawyer_profile_founder_campaign is missing or not SECURITY DEFINER (re-run 20261021_50, or run 20261026_01 if it was dropped on purpose);';
    END IF;
    IF cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
      missing := missing || format(' lawyer_profile_founder_campaign proconfig %s lacks search_path='''' (re-run 20261021_50);', coalesce(cfg::text, 'NULL'));
    END IF;
    IF to_regprocedure(fn_trg) IS NOT NULL THEN
      FOREACH r IN ARRAY ARRAY['public', 'anon', 'authenticated'] LOOP
        IF has_function_privilege(r, fn_trg, 'EXECUTE') THEN
          missing := missing || format(' %s can EXECUTE lawyer_profile_founder_campaign (re-run 20261021_50);', r);
        END IF;
      END LOOP;
    END IF;
    IF owner IS NOT NULL
       AND NOT (has_table_privilege(owner, 'public.platform_settings', 'SELECT')
                AND has_table_privilege(owner, 'public.library_access_grants', 'SELECT')
                AND has_table_privilege(owner, 'public.library_access_grants', 'INSERT')
                AND has_table_privilege(owner, 'public.lawyer_profiles', 'SELECT')) THEN
      missing := missing || format(' the function owner %s cannot read platform_settings / lawyer_profiles or read and insert library_access_grants — the founder grant silently does nothing;', owner);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_trigger t
                    WHERE t.tgrelid = tbl::regclass
                      AND t.tgname = 'trg_lawyer_profiles_founder'
                      AND NOT t.tgisinternal
                      AND (t.tgtype & 7) = 7          -- FOR EACH ROW | BEFORE | INSERT
                      AND (t.tgtype & 16) = 0         -- not on UPDATE
                      AND t.tgfoid = to_regprocedure(fn_trg)) THEN
      missing := missing || ' trg_lawyer_profiles_founder is missing or not BEFORE INSERT FOR EACH ROW on lawyer_profile_founder_campaign() (re-run 20261021_50, or run 20261026_01 if it was dropped on purpose);';
    ELSIF EXISTS (SELECT 1 FROM pg_trigger
                   WHERE tgrelid = tbl::regclass AND tgname = 'trg_lawyer_profiles_founder' AND tgenabled = 'D') THEN
      missing := missing || ' trg_lawyer_profiles_founder is DISABLED — new lawyers get neither the badge nor the library grant (re-run 20261021_50, or run 20261026_01 to retire it);';
    END IF;
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261021_50 founder campaign is broken —%', missing;
  END IF;
  IF retired THEN
    RAISE NOTICE '_verify: 20261021_50 OK — founder_campaign = %; campaign active now (Riyadh): %; founder_badge readable by anon/authenticated, not writable by a session; the signup trigger is retired by 20261026_01 (checked in its own section)',
      v, public.founder_campaign_active();
  ELSE
    RAISE NOTICE '_verify: 20261021_50 OK — founder_campaign = %; campaign active now (Riyadh): %; founder_badge readable by anon/authenticated, not writable by a session; trg_lawyer_profiles_founder enabled (definer %) — run 20261026_01 NOW, the owner no longer gives the badge on signup',
      v, public.founder_campaign_active(), owner;
  END IF;
END $$;
-- <<< verify:founder_campaign

-- ====================================================================
-- 2026-10-22 — 20261022_10_payments_core.sql (Moyasar payments B1)
-- ====================================================================
-- Orders, saved cards and handled webhook events: a signed-in user reads only
-- their own orders (never metadata) and cards (never the token), webhook
-- events are service role only, no session writes any of them; receipt
-- numbers come from a SECURITY DEFINER function only the service role runs;
-- both tier CHECKs allow shield and enterprise; a library grant can carry the
-- order that bought it (one grant per order). Keyed on the table's existence
-- (to_regclass, never ::regclass), so a run before the migration passes with
-- a NOTICE. Plan prices and an empty billing_company only NOTICE: an admin may
-- edit a price, and live mode itself refuses an incomplete company.
SELECT '20261022_10 applied (public.payment_orders)' AS check,
       to_regclass('public.payment_orders') IS NOT NULL AS present;

DO $$
DECLARE
  r        text;
  p        text;
  col      text;
  v        text;
  def      text;
  tbl      text;
  att      int2;
  cfg      text[];
  definer  boolean;
  company  jsonb;
  drift    text;
  missing  text := '';
  -- the columns authenticated may SELECT (24 and 9): everything but metadata / token
  orders_sel  CONSTANT text[] := array['id','user_id','merchant','kind','item_id','billing','net_halalas','vat_halalas','total_halalas','vat_mode','currency','status','moyasar_intent_id','moyasar_payment_id','live','source','receipt_number','paid_at','fulfilled_at','refunded_at','refunded_halalas','failure_message','created_at','updated_at'];
  methods_sel CONSTANT text[] := array['id','user_id','merchant','brand','last_four','exp_month','exp_year','status','created_at'];
BEGIN
  IF to_regclass('public.payment_orders') IS NULL THEN
    RAISE NOTICE '_verify: 20261022_10 is not applied yet — no online payment (no orders, saved cards or receipt numbers)';
    RETURN;
  END IF;

  IF to_regclass('public.payment_methods') IS NULL OR to_regclass('public.payment_webhook_events') IS NULL
     OR to_regclass('public.payment_receipt_seq') IS NULL
     OR to_regprocedure('public.next_receipt_number()') IS NULL THEN
    RAISE EXCEPTION '_verify: 20261022_10 is half applied — payment_methods, payment_webhook_events, payment_receipt_seq or next_receipt_number() is missing (re-run 20261022_10)';
  END IF;

  FOREACH tbl IN ARRAY ARRAY['payment_orders', 'payment_methods', 'payment_webhook_events'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.' || tbl)) THEN
      missing := missing || format(' RLS is off on %s (re-run 20261022_10);', tbl);
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payment_orders') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payment_orders'
                     AND policyname = 'own payment orders' AND cmd = 'SELECT') THEN
    missing := missing || ' payment_orders: expected exactly one policy, "own payment orders" FOR SELECT;';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payment_methods') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payment_methods'
                     AND policyname = 'own payment methods' AND cmd = 'SELECT') THEN
    missing := missing || ' payment_methods: expected exactly one policy, "own payment methods" FOR SELECT;';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'payment_webhook_events') THEN
    missing := missing || ' payment_webhook_events has a policy (it is service role only);';
  END IF;

  -- effective privileges (pg_attribute sweep): no table-level privilege for
  -- the API roles; authenticated SELECTs every column but metadata / token
  FOREACH tbl IN ARRAY ARRAY['payment_orders', 'payment_methods', 'payment_webhook_events'] LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
        IF has_table_privilege(r, 'public.' || tbl, p) THEN
          missing := missing || format(' %s holds table %s on %s (a schema restore re-applied GRANT ALL? re-run 20261022_10);', r, p, tbl);
        END IF;
      END LOOP;
      FOR col IN
        SELECT a.attname::text FROM pg_attribute a
         WHERE a.attrelid = to_regclass('public.' || tbl) AND a.attnum > 0 AND NOT a.attisdropped
      LOOP
        IF has_column_privilege(r, 'public.' || tbl, col, 'INSERT, UPDATE, REFERENCES') THEN
          missing := missing || format(' %s can write %s.%s;', r, tbl, col);
        END IF;
        IF has_column_privilege(r, 'public.' || tbl, col, 'SELECT')
           <> (r = 'authenticated'
               AND ((tbl = 'payment_orders' AND col = ANY (orders_sel))
                    OR (tbl = 'payment_methods' AND col = ANY (methods_sel)))) THEN
          missing := missing || format(' %s %s SELECT on %s.%s (re-run 20261022_10);', r,
                       CASE WHEN has_column_privilege(r, 'public.' || tbl, col, 'SELECT') THEN 'holds' ELSE 'lacks' END,
                       tbl, col);
        END IF;
      END LOOP;
    END LOOP;
    IF NOT has_table_privilege('service_role', 'public.' || tbl, 'SELECT')
       OR NOT has_table_privilege('service_role', 'public.' || tbl, 'INSERT')
       OR NOT has_table_privilege('service_role', 'public.' || tbl, 'UPDATE') THEN
      missing := missing || format(' service_role cannot read or write %s (checkout and fulfilment would fail);', tbl);
    END IF;
  END LOOP;

  -- receipt numbers
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
    IF has_sequence_privilege(r, 'public.payment_receipt_seq', 'USAGE, SELECT, UPDATE') THEN
      missing := missing || format(' %s holds a privilege on payment_receipt_seq;', r);
    END IF;
    IF has_function_privilege(r, 'public.next_receipt_number()', 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE next_receipt_number() (re-run 20261022_10);', r);
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', 'public.next_receipt_number()', 'EXECUTE') THEN
    missing := missing || ' service_role cannot EXECUTE next_receipt_number() (a paid order would get no receipt number);';
  END IF;
  SELECT proconfig, prosecdef INTO cfg, definer FROM pg_proc
   WHERE oid = to_regprocedure('public.next_receipt_number()');
  IF NOT coalesce(definer, false) OR cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || ' next_receipt_number() is not SECURITY DEFINER with search_path '''' (re-run 20261022_10);';
  END IF;

  -- the tier CHECKs: exactly one CHECK on each tier column, and it allows all 7
  FOREACH tbl IN ARRAY ARRAY['subscription_plans', 'subscriptions'] LOOP
    SELECT a.attnum INTO att FROM pg_attribute a
     WHERE a.attrelid = to_regclass('public.' || tbl) AND a.attname = 'tier' AND NOT a.attisdropped;
    IF (SELECT count(*) FROM pg_constraint WHERE conrelid = to_regclass('public.' || tbl)
         AND contype = 'c' AND conkey = ARRAY[att]) <> 1 THEN
      missing := missing || format(' %s: expected exactly one CHECK on tier (a narrower CHECK left behind would still refuse shield / enterprise — re-run 20261022_10);', tbl);
    END IF;
    SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
     WHERE conrelid = to_regclass('public.' || tbl) AND conname = tbl || '_tier_check';
    FOREACH v IN ARRAY ARRAY['free', 'shield', 'ai', 'pro', 'max', 'corp', 'enterprise'] LOOP
      IF def IS NULL OR position(quote_literal(v) IN def) = 0 THEN
        missing := missing || format(' %s.tier CHECK does not allow %s (re-run 20261022_10);', tbl, v);
      END IF;
    END LOOP;
  END LOOP;

  -- library grants bought by an order
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conrelid = to_regclass('public.library_access_grants') AND conname = 'library_access_grants_source_check';
  IF def IS NULL OR position('''purchase''' IN def) = 0 THEN
    missing := missing || ' library_access_grants source CHECK does not allow purchase (re-run 20261022_10);';
  END IF;
  SELECT attnum INTO att FROM pg_attribute
   WHERE attrelid = to_regclass('public.library_access_grants') AND attname = 'order_id' AND NOT attisdropped;
  IF att IS NULL THEN
    missing := missing || ' library_access_grants.order_id is missing (re-run 20261022_10);';
  ELSIF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.library_access_grants')
                     AND contype = 'f' AND conkey = ARRAY[att] AND confrelid = to_regclass('public.payment_orders'))
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.library_access_grants')
                     AND contype = 'u' AND conkey = ARRAY[att]) THEN
    missing := missing || ' library_access_grants.order_id lacks its FK to payment_orders or its UNIQUE (one grant per order);';
  END IF;

  -- the 7 plans sold online exist (a paid plan writes subscriptions.plan_id = item id)
  SELECT string_agg(x.id, ', ') INTO drift
    FROM unnest(ARRAY['ind-ai', 'ind-preventive', 'ind-litigation', 'lawyer-pro', 'consultant-independent',
                      'firm-basic', 'firm-enterprise']) AS x(id)
   WHERE NOT EXISTS (SELECT 1 FROM public.subscription_plans sp WHERE sp.id = x.id);
  IF drift IS NOT NULL THEN
    missing := missing || format(' subscription_plans lacks %s (a paid plan could not be granted — re-run 20261022_10);', drift);
  END IF;

  -- billing_company
  SELECT value INTO company FROM public.platform_settings WHERE key = 'billing_company';
  IF company IS NULL OR jsonb_typeof(company) <> 'object' THEN
    missing := missing || format(' platform_settings billing_company is missing or not an object: %s (re-run 20261022_10);', coalesce(company::text, 'no row'));
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261022_10 payments schema is broken —%', missing;
  END IF;

  SELECT string_agg(x.id || ' ' || sp.price_monthly || '/' || sp.price_yearly, ', ') INTO drift
    FROM (VALUES ('ind-ai', 39, 390), ('ind-preventive', 149, 1490), ('ind-litigation', 399, 3990),
                 ('lawyer-pro', 399, 3990), ('consultant-independent', 399, 3990),
                 ('firm-basic', 990, 9900), ('firm-enterprise', 1490, 14900)) AS x(id, pm, py)
    JOIN public.subscription_plans sp ON sp.id = x.id
   WHERE sp.price_monthly <> x.pm OR sp.price_yearly <> x.py;
  IF drift IS NOT NULL THEN
    RAISE NOTICE '_verify: 20261022_10 — plan prices differ from the B1 catalog (an admin edit? checkout charges the code catalog, not this table): %', drift;
  END IF;
  IF NOT (company ?& ARRAY['legal_name_ar', 'cr_number', 'vat_number', 'address_ar'])
     OR coalesce(company ->> 'legal_name_ar', '') = '' OR coalesce(company ->> 'cr_number', '') = ''
     OR coalesce(company ->> 'vat_number', '') = '' OR coalesce(company ->> 'address_ar', '') = '' THEN
    RAISE NOTICE '_verify: 20261022_10 — billing_company is not complete yet (legal name, CR, VAT number, address): live payments stay off until an admin fills it';
  END IF;
  RAISE NOTICE '_verify: 20261022_10 OK — payment_orders / payment_methods own-row SELECT without metadata / token, webhook events service role only, no session writes; next_receipt_number() service role only; tiers allow shield + enterprise; library grants take purchase + order_id; 7 sold plans present';
END $$;

-- ====================================================================
-- 2026-10-22 — 20261022_20_points_lots.sql (Moyasar payments B1, Task 2)
-- ====================================================================
-- Points in expiring lots (owner ٢٢٤ / ٢٤٤ / ٢٤٩): a signed-in user reads
-- only their own lots and ledger rows, no session writes either table or the
-- ledger sequence; credit_points / debit_points / revoke_lot are service role
-- only; points_balance is authenticated (own balance) + service role; all four
-- SECURITY DEFINER with search_path ''; debit_points locks the unexpired lots
-- FOR UPDATE nearest-expiry first; points_enforcement is a JSON boolean.
-- Keyed on the table's existence (to_regclass), so a run before the migration
-- passes with a NOTICE. The balance backfill is one-shot (marker
-- points_lots_migrated_at, which must exist); a positive credit_balance
-- without a migrated lot only NOTICEs: admin/credits still writes
-- credit_balance until the B1 points wiring lands.
-- >>> verify:points_lots — supabase/tests/rls/points_lots.test.sql extracts
-- the lines between these two markers; keep them.
SELECT '20261022_20 applied (public.points_lots)' AS check,
       to_regclass('public.points_lots') IS NOT NULL AS present;

DO $$
DECLARE
  r        text;
  p        text;
  col      text;
  tbl      text;
  fn       text;
  cfg      text[];
  definer  boolean;
  v        jsonb;
  n        int;
  missing  text := '';
  lots_cols   CONSTANT text[] := array['id','user_id','source','points_total','points_left','expires_at','order_id','created_at','wallet_scope'];
  ledger_cols CONSTANT text[] := array['id','user_id','lot_id','delta','reason','tool','ref','created_at'];
  fns         CONSTANT text[] := array['public.points_balance(uuid)',
                                       'public.credit_points(uuid,integer,text,timestamp with time zone,uuid,text)',
                                       'public.debit_points(uuid,integer,text,text)',
                                       'public.revoke_lot(uuid,text)'];
BEGIN
  IF to_regclass('public.points_lots') IS NULL THEN
    RAISE NOTICE '_verify: 20261022_20 is not applied yet — no points lots (top-ups cannot be credited; balances still live in lawyer_profiles.credit_balance)';
    RETURN;
  END IF;

  IF to_regclass('public.points_ledger') IS NULL OR to_regclass('public.points_ledger_id_seq') IS NULL THEN
    RAISE EXCEPTION '_verify: 20261022_20 is half applied — points_ledger or its id sequence is missing (re-run 20261022_20)';
  END IF;

  -- columns and the lot invariant
  FOREACH col IN ARRAY lots_cols LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.points_lots')
                    AND attname = col AND NOT attisdropped) THEN
      missing := missing || format(' points_lots.%s is missing;', col);
    END IF;
  END LOOP;
  FOREACH col IN ARRAY ledger_cols LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.points_ledger')
                    AND attname = col AND NOT attisdropped) THEN
      missing := missing || format(' points_ledger.%s is missing;', col);
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.points_lots')
                  AND conname = 'points_lots_points_left_check') THEN
    missing := missing || ' points_lots_points_left_check is missing (a lot could go negative — re-run 20261022_20);';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.points_lots')
                  AND conname = 'points_lots_order_source_key' AND contype = 'u') THEN
    missing := missing || ' points_lots_order_source_key (UNIQUE order_id, source) is missing (fulfilment could credit an order twice);';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'points_lots'
                  AND indexname = 'points_lots_user_expires_idx') THEN
    missing := missing || ' points_lots_user_expires_idx is missing (re-run 20261022_20);';
  END IF;

  -- RLS and policies
  FOREACH tbl IN ARRAY ARRAY['points_lots', 'points_ledger'] LOOP
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.' || tbl)) THEN
      missing := missing || format(' RLS is off on %s (re-run 20261022_20);', tbl);
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'points_lots') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'points_lots'
                     AND policyname = 'own points lots' AND cmd = 'SELECT') THEN
    missing := missing || ' points_lots: expected exactly one policy, "own points lots" FOR SELECT;';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'points_ledger') <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'points_ledger'
                     AND policyname = 'own points ledger' AND cmd = 'SELECT') THEN
    missing := missing || ' points_ledger: expected exactly one policy, "own points ledger" FOR SELECT;';
  END IF;

  -- effective privileges (pg_attribute sweep): no table-level privilege for
  -- the API roles; authenticated SELECTs exactly the allow-list; no column write
  FOREACH tbl IN ARRAY ARRAY['points_lots', 'points_ledger'] LOOP
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
        IF has_table_privilege(r, 'public.' || tbl, p) THEN
          missing := missing || format(' %s holds table %s on %s (a schema restore re-applied GRANT ALL? re-run 20261022_20);', r, p, tbl);
        END IF;
      END LOOP;
      FOR col IN
        SELECT a.attname::text FROM pg_attribute a
         WHERE a.attrelid = to_regclass('public.' || tbl) AND a.attnum > 0 AND NOT a.attisdropped
      LOOP
        IF has_column_privilege(r, 'public.' || tbl, col, 'INSERT, UPDATE, REFERENCES') THEN
          missing := missing || format(' %s can write %s.%s (a user could mint points — re-run 20261022_20);', r, tbl, col);
        END IF;
        IF has_column_privilege(r, 'public.' || tbl, col, 'SELECT')
           <> (r = 'authenticated'
               AND ((tbl = 'points_lots' AND col = ANY (lots_cols))
                    OR (tbl = 'points_ledger' AND col = ANY (ledger_cols)))) THEN
          missing := missing || format(' %s %s SELECT on %s.%s (re-run 20261022_20);', r,
                       CASE WHEN has_column_privilege(r, 'public.' || tbl, col, 'SELECT') THEN 'holds' ELSE 'lacks' END,
                       tbl, col);
        END IF;
      END LOOP;
    END LOOP;
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      IF NOT has_table_privilege('service_role', 'public.' || tbl, p) THEN
        missing := missing || format(' service_role lacks %s on %s (re-run 20261022_20);', p, tbl);
      END IF;
    END LOOP;
  END LOOP;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
    IF has_sequence_privilege(r, 'public.points_ledger_id_seq', 'USAGE, SELECT, UPDATE') THEN
      missing := missing || format(' %s holds a privilege on points_ledger_id_seq (re-run 20261022_20);', r);
    END IF;
  END LOOP;

  -- the functions
  FOREACH fn IN ARRAY fns LOOP
    IF to_regprocedure(fn) IS NULL THEN
      missing := missing || format(' %s is missing (re-run 20261022_20);', fn);
      CONTINUE;
    END IF;
    SELECT proconfig, prosecdef INTO cfg, definer FROM pg_proc WHERE oid = to_regprocedure(fn);
    IF NOT coalesce(definer, false) OR cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
      missing := missing || format(' %s is not SECURITY DEFINER with search_path '''' (re-run 20261022_20);', fn);
    END IF;
    IF has_function_privilege('anon', fn, 'EXECUTE') OR has_function_privilege('public', fn, 'EXECUTE') THEN
      missing := missing || format(' anon or PUBLIC can EXECUTE %s (re-run 20261022_20);', fn);
    END IF;
    IF has_function_privilege('authenticated', fn, 'EXECUTE') <> (fn = 'public.points_balance(uuid)') THEN
      missing := missing || format(' authenticated %s EXECUTE %s (re-run 20261022_20);',
                   CASE WHEN has_function_privilege('authenticated', fn, 'EXECUTE') THEN 'can' ELSE 'cannot' END, fn);
    END IF;
    IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
      missing := missing || format(' service_role cannot EXECUTE %s;', fn);
    END IF;
  END LOOP;
  IF to_regprocedure('public.debit_points(uuid,integer,text,text)') IS NOT NULL
     AND pg_get_functiondef(to_regprocedure('public.debit_points(uuid,integer,text,text)'))
         !~* 'order\s+by\s+pl\.expires_at\s*,\s*pl\.created_at\s*,\s*pl\.id\s+for\s+update' THEN
    missing := missing || ' debit_points no longer locks the lots FOR UPDATE nearest-expiry first (re-run 20261022_20);';
  END IF;

  -- points_enforcement
  SELECT value INTO v FROM public.platform_settings WHERE key = 'points_enforcement';
  IF v IS NULL OR jsonb_typeof(v) <> 'boolean' THEN
    missing := missing || format(' platform_settings points_enforcement is missing or not a JSON boolean: %s (re-run 20261022_20);', coalesce(v::text, 'no row'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.platform_settings WHERE key = 'points_lots_migrated_at') THEN
    missing := missing || ' platform_settings points_lots_migrated_at is missing — the one-shot balance backfill is unrecorded, so a re-run of 20261022_20 would migrate balances again;';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261022_20 points lots are broken —%', missing;
  END IF;

  SELECT count(*) INTO n FROM public.lawyer_profiles lp
   WHERE lp.credit_balance > 0
     AND NOT EXISTS (SELECT 1 FROM public.points_lots pl WHERE pl.user_id = lp.user_id AND pl.source = 'migrated');
  IF n > 0 THEN
    RAISE NOTICE '_verify: 20261022_20 — % lawyer(s) hold a positive credit_balance but no migrated lot (credited after the migration ran? admin/credits still writes credit_balance)', n;
  END IF;
  RAISE NOTICE '_verify: 20261022_20 OK — points_lots / points_ledger own-row SELECT, no session writes; points_balance own-or-service, credit / debit / revoke service role only; debit locks nearest-expiry first; points_enforcement = %; % migrated lot(s)',
    v, (SELECT count(*) FROM public.points_lots WHERE source = 'migrated');
END $$;
-- <<< verify:points_lots

-- ====================================================================
-- 2026-10-22 — 20261022_30_claim_payment_order.sql (Moyasar payments B1, Task 5)
-- ====================================================================
-- The claim that turns an order paid exactly once: one conditional UPDATE
-- (created / initiated → paid, the receipt number taken inside it), the
-- metadata merge for traces, both SECURITY DEFINER with search_path '' and
-- EXECUTE for service_role only; the partial UNIQUE index
-- subscriptions_order_id_key (one subscription per paid order). Keyed on the
-- function's existence, so a run before the migration passes with a NOTICE.
-- >>> verify:payments_fulfill_once — supabase/tests/rls/payments_fulfill_once.test.sql
-- extracts the lines between these two markers; keep them.
SELECT '20261022_30 applied (public.claim_payment_order)' AS check,
       to_regprocedure('public.claim_payment_order(uuid, text, boolean)') IS NOT NULL AS present;

DO $$
DECLARE
  fn      CONSTANT text := 'public.claim_payment_order(uuid, text, boolean)';
  mfn     CONSTANT text := 'public.merge_payment_order_metadata(uuid, jsonb)';
  r       text;
  cfg     text[];
  definer boolean;
  ret     text;
  def     text;
  missing text := '';
BEGIN
  IF to_regprocedure(fn) IS NULL THEN
    RAISE NOTICE '_verify: 20261022_30 is not applied yet — no paid order can be claimed (fulfilment answers pending until it runs)';
    RETURN;
  END IF;
  SELECT proconfig, prosecdef, pg_get_function_result(oid) INTO cfg, definer, ret
    FROM pg_proc WHERE oid = to_regprocedure(fn);
  IF NOT coalesce(definer, false) OR cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || ' the claim is not SECURITY DEFINER with search_path '''' (re-run 20261022_30);';
  END IF;
  IF ret IS DISTINCT FROM 'SETOF payment_orders' THEN
    missing := missing || format(' the claim returns %s, expected SETOF payment_orders (re-run 20261022_30);', ret);
  END IF;
  def := pg_get_functiondef(to_regprocedure(fn));
  IF def !~* 'status\s+in\s*\(\s*''created''\s*,\s*''initiated''\s*\)'
     OR def !~* 'receipt_number\s*=\s*public\.next_receipt_number\(\)' THEN
    missing := missing || ' the claim no longer re-checks the open statuses or takes the receipt number inside the UPDATE — an order could be paid twice (re-run 20261022_30);';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
    IF has_function_privilege(r, fn, 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE the claim — a user could mark an order paid (a schema restore re-granted it? re-run 20261022_30);', r);
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
    missing := missing || ' service_role cannot EXECUTE the claim (no payment would complete);';
  END IF;

  -- the metadata merge (paid_unmatched / sweep_attempts traces)
  IF to_regprocedure(mfn) IS NULL THEN
    missing := missing || ' merge_payment_order_metadata(uuid, jsonb) is missing — paid payments that bought nothing leave no trace (re-run 20261022_30);';
  ELSE
    SELECT proconfig, prosecdef INTO cfg, definer FROM pg_proc WHERE oid = to_regprocedure(mfn);
    IF NOT coalesce(definer, false) OR cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
      missing := missing || ' merge_payment_order_metadata is not SECURITY DEFINER with search_path '''' (re-run 20261022_30);';
    END IF;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
      IF has_function_privilege(r, mfn, 'EXECUTE') THEN
        missing := missing || format(' %s can EXECUTE merge_payment_order_metadata — a user could rewrite order metadata (re-run 20261022_30);', r);
      END IF;
    END LOOP;
    IF NOT has_function_privilege('service_role', mfn, 'EXECUTE') THEN
      missing := missing || ' service_role cannot EXECUTE merge_payment_order_metadata;';
    END IF;
  END IF;

  -- one subscription per paid order
  IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                  WHERE i.indrelid = to_regclass('public.subscriptions') AND c.relname = 'subscriptions_order_id_key'
                    AND i.indisunique AND i.indpred IS NOT NULL
                    AND pg_get_indexdef(i.indexrelid) ~* '\(\(metadata ->> ''order_id''::text\)\)') THEN
    missing := missing || ' subscriptions_order_id_key (partial UNIQUE on metadata->>''order_id'') is missing — a paid plan could be inserted twice (re-run 20261022_30);';
  END IF;

  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261022_30 claim is broken —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261022_30 OK — claim_payment_order: one conditional UPDATE, receipt number inside; merge_payment_order_metadata; both SECURITY DEFINER, service role only; subscriptions_order_id_key present; % paid order(s) not fulfilled yet, % order(s) with a paid payment that bought nothing (metadata.paid_unmatched)',
    (SELECT count(*) FROM public.payment_orders WHERE status = 'paid' AND fulfilled_at IS NULL),
    (SELECT count(*) FROM public.payment_orders WHERE metadata ? 'paid_unmatched');
END $$;
-- <<< verify:payments_fulfill_once

-- >>> verify:payments_billing_refunds_admin_points
-- Final B1 additions: raising verification, read-only, safe to repeat.
do $$ declare fn text; role_name text; col text; privilege_name text; begin
  if to_regclass('public.payment_orders') is null then
    raise notice 'payments B1 not applied yet'; return;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.payment_methods'::regclass
                  and attname = 'live' and not attisdropped and atttypid = 'boolean'::regtype) then
    raise exception 'B1 verify: apply 20261022_31 before deploying billing';
  end if;
  foreach col in array array['token','live'] loop
    foreach role_name in array array['anon','authenticated'] loop
      foreach privilege_name in array array['SELECT','INSERT','UPDATE','REFERENCES'] loop
        if has_column_privilege(role_name,'public.payment_methods',col,privilege_name) then
          raise exception 'B1 verify: % can % hidden card column %',role_name,privilege_name,col;
        end if;
      end loop;
    end loop;
  end loop;
  foreach fn in array array['public.claim_payment_refund(uuid,uuid,text)',
    'public.finish_payment_refund(uuid,text,text)','public.release_payment_refund(uuid,text)',
    'public.adjust_admin_points(uuid,int,timestamptz,text)','public.admin_points_balances(uuid[])'] loop
    if to_regprocedure(fn) is null then raise exception 'B1 verify: missing % (apply _32 and _33)',fn; end if;
    foreach role_name in array array['anon','authenticated'] loop
      if has_function_privilege(role_name,fn,'EXECUTE') then raise exception 'B1 verify: session executes %',fn; end if;
    end loop;
    if not has_function_privilege('service_role',fn,'EXECUTE') or not exists
      (select 1 from pg_proc where oid = fn::regprocedure and prosecdef and proconfig @> array['search_path=""']) then
      raise exception 'B1 verify: unsafe definer or missing service privilege on %',fn;
    end if;
  end loop;
  raise notice 'B1 additions OK: hidden card mode; service-only refund and admin points RPCs';
end $$;

-- <<< verify:payments_billing_refunds_admin_points

-- >>> verify:points_admin_adjustment_reason
-- 2026-10-22 — 20261022_34_points_admin_adjustment_reason.sql (B1 Tasks 8+9 fix round 1).
-- Read-only, safe to repeat. Before _34 runs it only reports; after, it raises
-- when admin deductions could still be recorded (or remain) as usage.
do $$
declare role_name text; body text; mislabelled bigint; fn_owner text;
begin
  if to_regclass('public.points_ledger') is null then
    raise notice '_verify: 20261022_34 — points ledger not applied yet'; return;
  end if;
  select count(*) into mislabelled from public.points_ledger where reason = 'usage' and tool = 'admin_adjustment';
  if to_regprocedure('public.admin_debit_points(uuid,int,text)') is null then
    raise notice '_verify: 20261022_34 is not applied yet — admin deductions are recorded as usage (% row(s) to relabel); run 08_AFTER_RUN_20261022_34', mislabelled;
    return;
  end if;
  foreach role_name in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(role_name,'public.admin_debit_points(uuid,int,text)','EXECUTE') then
      raise exception '_verify: % can EXECUTE the internal admin_debit_points (re-run 20261022_34)', role_name;
    end if;
  end loop;
  if not exists (select 1 from pg_proc where oid = 'public.admin_debit_points(uuid,int,text)'::regprocedure
                  and prosecdef and proconfig @> array['search_path=""']) then
    raise exception '_verify: admin_debit_points is not SECURITY DEFINER with search_path '''' (re-run 20261022_34)';
  end if;
  -- adjust_admin_points (SECURITY DEFINER) runs as its owner, who must be able to run the helper.
  select pg_get_userbyid(proowner) into fn_owner from pg_proc
   where oid = 'public.adjust_admin_points(uuid,int,timestamptz,text)'::regprocedure;
  if fn_owner is null or not has_function_privilege(fn_owner,'public.admin_debit_points(uuid,int,text)','EXECUTE') then
    raise exception '_verify: %, the owner of adjust_admin_points, cannot EXECUTE admin_debit_points — admin deductions fail; give both functions the same owner', coalesce(fn_owner, '(adjust_admin_points missing)');
  end if;
  select prosrc into body from pg_proc where oid = 'public.adjust_admin_points(uuid,int,timestamptz,text)'::regprocedure;
  if body is null or body not like '%public.admin_debit_points(%' then
    raise exception '_verify: adjust_admin_points does not debit through admin_debit_points — deductions read as usage (re-run 20261022_34)';
  end if;
  if mislabelled > 0 then
    raise exception '_verify: % admin deduction row(s) still labelled usage (re-run 20261022_34)', mislabelled;
  end if;
  raise notice '_verify: 20261022_34 OK — admin deductions are recorded as admin_adjustment; the helper is internal';
end $$;
-- <<< verify:points_admin_adjustment_reason

-- ====================================================================
-- 2026-10-25 — 20261025_10_grant_plan_atomic.sql (owner-free P2, N4.1)
-- ====================================================================
-- A paid plan is granted in ONE transaction: grant_plan_subscription takes a
-- per-user lock, re-checks the running rows, cancels the active rows and
-- inserts the order's row — SECURITY DEFINER, search_path = '',
-- EXECUTE for service_role only. Keyed on the function's existence, so a run
-- before the migration passes with a NOTICE. Read-only, safe to repeat.
-- >>> verify:grant_plan_atomic — supabase/tests/rls/grant_plan_atomic.test.sql
-- extracts the lines between these two markers; keep them.
SELECT '20261025_10 applied (public.grant_plan_subscription)' AS check,
       to_regprocedure('public.grant_plan_subscription(uuid, uuid, text, text, text, timestamptz, timestamptz, text, timestamptz, jsonb)') IS NOT NULL AS present;

DO $$
DECLARE
  fn      CONSTANT text := 'public.grant_plan_subscription(uuid, uuid, text, text, text, timestamptz, timestamptz, text, timestamptz, jsonb)';
  r       text;
  cfg     text[];
  definer boolean;
  ret     text;
  src     text;
  missing text := '';
BEGIN
  IF to_regprocedure(fn) IS NULL THEN
    RAISE NOTICE '_verify: 20261025_10 is not applied yet — the new code cannot grant a paid plan (orders stay paid but unfulfilled; run 01_ANY_TIME_20261025_10 BEFORE deploying)';
    RETURN;
  END IF;
  SELECT proconfig, prosecdef, pg_get_function_result(oid), prosrc INTO cfg, definer, ret, src
    FROM pg_proc WHERE oid = to_regprocedure(fn);
  IF NOT coalesce(definer, false) OR cfg IS NULL OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || ' the grant is not SECURITY DEFINER with search_path = '''' (re-run 20261025_10);';
  END IF;
  IF ret IS DISTINCT FROM 'jsonb' THEN
    missing := missing || format(' the grant returns %s, expected jsonb (re-run 20261025_10);', ret);
  END IF;
  IF src !~* 'pg_advisory_xact_lock' OR src !~* 'cancelled_at\s*=\s*p_now' OR src !~* '''replaced_ids''' THEN
    missing := missing || ' the grant lost its per-user lock, cancelled_at = p_now or replaced_ids — refunds could not restore the previous plan (re-run 20261025_10);';
  END IF;
  IF src ~* 'exception\s+when' THEN
    missing := missing || ' the grant catches an exception — a failed insert could keep the cancel (re-run 20261025_10);';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'public'] LOOP
    IF has_function_privilege(r, fn, 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE the grant — a user could give themselves a plan (a schema restore re-granted it? re-run 20261025_10);', r);
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
    missing := missing || ' service_role cannot EXECUTE the grant (no plan purchase would complete);';
  END IF;
  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: the 20261025_10 grant is broken —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261025_10 OK — grant_plan_subscription: per-user lock, stale check, cancel + insert in one transaction; SECURITY DEFINER, search_path = '''', service role only';
END $$;
-- <<< verify:grant_plan_atomic

-- ====================================================================
-- 2026-10-25 — 20261025_20_law_summary_brief.sql (owner-free P3, N2.2)
-- ====================================================================
-- library.laws.summary_brief is the موجز of the preamble, a STORED GENERATED
-- column (library.law_summary_brief(preamble)); the /laws cards read it
-- through the service role, for subscribers (owner ٢٦٠ open). Locked like the
-- preamble: no API role reads it or runs the function. Keyed on the column's
-- existence, so a run before the migration passes with a NOTICE. Read-only.
-- >>> verify:law_summary_brief — supabase/tests/rls/law_summary_brief.test.sql
-- extracts the lines between these two markers; keep them.
SELECT '20261025_20 applied (library.laws.summary_brief)' AS check,
       EXISTS (SELECT 1 FROM pg_attribute
                WHERE attrelid = 'library.laws'::regclass AND attname = 'summary_brief' AND NOT attisdropped) AS present;

DO $$
DECLARE
  r        text;
  gen      text;
  missing  text := '';
  briefs   bigint;
  marked   bigint;
BEGIN
  SELECT attgenerated::text INTO gen FROM pg_attribute
   WHERE attrelid = 'library.laws'::regclass AND attname = 'summary_brief' AND NOT attisdropped;
  IF gen IS NULL THEN
    RAISE NOTICE '_verify: 20261025_20 is not applied yet — the /laws cards show no موجز (the code reads the list without it); run SQL_batch_2026-10-25_owner_free/20_BEFORE_DEPLOY_20261025_20_law_summary_brief.sql';
    RETURN;
  END IF;
  IF gen <> 's' THEN
    missing := missing || ' summary_brief is not a generated column (re-create it with 20261025_20);';
  END IF;
  IF to_regprocedure('library.law_summary_brief(text)') IS NULL THEN
    missing := missing || ' library.law_summary_brief(text) is missing (re-run 20261025_20);';
  ELSE
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF has_function_privilege(r, 'library.law_summary_brief(text)', 'EXECUTE') THEN
        missing := missing || format(' %s can EXECUTE law_summary_brief (re-run 20261025_20);', r);
      END IF;
    END LOOP;
    IF NOT has_function_privilege('service_role', 'library.law_summary_brief(text)', 'EXECUTE') THEN
      missing := missing || ' service_role cannot EXECUTE law_summary_brief — every law write by the loader fails (re-run 20261025_20);';
    END IF;
    IF NOT has_function_privilege('postgres', 'library.law_summary_brief(text)', 'EXECUTE') THEN
      missing := missing || ' postgres cannot EXECUTE law_summary_brief — every law write from the SQL editor / psql fails (re-run 20261025_20);';
    END IF;
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_column_privilege(r, 'library.laws', 'summary_brief', 'SELECT') THEN
      missing := missing || format(' %s can read library.laws.summary_brief — the موجز is for subscribers (owner ٢٦٠); revoke it, the code never needs it;', r);
    END IF;
  END LOOP;
  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: 20261025_20 is broken —%', missing;
  END IF;
  SELECT count(*) FILTER (WHERE summary_brief IS NOT NULL),
         count(*) FILTER (WHERE preamble ~ '<summary>[^<]*📝[^<]*موجز')
    INTO briefs, marked FROM library.laws;
  RAISE NOTICE '_verify: 20261025_20 OK — summary_brief generated and locked; % law(s) carry a موجز, % preamble(s) have a 📝 موجز summary (the difference is empty or unclosed blocks)', briefs, marked;
END $$;
-- <<< verify:law_summary_brief

-- ====================================================================
-- 2026-10-25 — 20261025_40_law_sort_key.sql (owner-free P5, N2.5)
-- ====================================================================
-- library.laws.latest_amendment_key / issue_date_key are the latest
-- amendment date and the issue date as sortable Hijri YYYYMMDD integers,
-- STORED GENERATED from library.hijri_date_sort_key(text). /api/library/init
-- orders the catalogue by them (service role) and never selects them. Locked
-- like the dates they come from: no API role reads them or runs the parser.
-- Keyed on the columns' existence, so a run before the migration passes with
-- a NOTICE. Read-only.
-- >>> verify:law_sort_key — supabase/tests/rls/law_sort_key.test.sql
-- extracts the lines between these two markers; keep them.
SELECT '20261025_40 applied (library.laws catalogue recency key)' AS check,
       EXISTS (SELECT 1 FROM pg_attribute
                WHERE attrelid = 'library.laws'::regclass AND attname = 'catalogue_recency_key' AND NOT attisdropped) AS present;

DO $$
DECLARE
  r        text;
  gen      text;
  expr     text;
  def      text;
  missing  text := '';
  merged   bigint;
  keyed    bigint;
  amended  bigint;
  dated    bigint;
BEGIN
  SELECT a.attgenerated::text, pg_get_expr(d.adbin, d.adrelid) INTO gen, expr
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
   WHERE a.attrelid = 'library.laws'::regclass AND a.attname = 'catalogue_recency_key' AND NOT a.attisdropped;
  IF NOT FOUND THEN
    RAISE NOTICE '_verify: 20261025_40 is not applied yet — /laws keeps the old order (section, title); run SQL_batch_2026-10-25_owner_free/21_BEFORE_DEPLOY_20261025_40_law_sort_key.sql';
    RETURN;
  END IF;
  IF gen IS DISTINCT FROM 's'
     OR expr !~* '^GREATEST\(library\.hijri_date_sort_key\(.*latest_update.*\), library\.hijri_date_sort_key\(.*issue_date_hijri.*\)\)$' THEN
    missing := missing || format(' catalogue_recency_key is not generated as greatest(amendment, issue) (generated=%s, expr=%s) — drop it and re-run 20261025_40;', coalesce(gen, 'NULL'), coalesce(expr, 'NULL'));
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'library.laws'::regclass AND NOT attisdropped
               AND attname IN ('latest_amendment_key', 'issue_date_key')) THEN
    missing := missing || ' a draft key column (latest_amendment_key / issue_date_key) is still on library.laws (re-run 20261025_40);';
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_column_privilege(r, 'library.laws', 'catalogue_recency_key', 'SELECT') THEN
      missing := missing || format(' %s can read library.laws.catalogue_recency_key — it is the locked dates as a number; revoke it, the code never selects it;', r);
    END IF;
  END LOOP;
  IF to_regprocedure('library.hijri_date_sort_key(text)') IS NULL THEN
    missing := missing || ' library.hijri_date_sort_key(text) is missing (re-run 20261025_40);';
  ELSE
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF has_function_privilege(r, 'library.hijri_date_sort_key(text)', 'EXECUTE') THEN
        missing := missing || format(' %s can EXECUTE hijri_date_sort_key (re-run 20261025_40);', r);
      END IF;
    END LOOP;
    IF NOT has_function_privilege('service_role', 'library.hijri_date_sort_key(text)', 'EXECUTE') THEN
      missing := missing || ' service_role cannot EXECUTE hijri_date_sort_key — every law write by the loader fails (re-run 20261025_40);';
    END IF;
    IF NOT has_function_privilege('postgres', 'library.hijri_date_sort_key(text)', 'EXECUTE') THEN
      missing := missing || ' postgres cannot EXECUTE hijri_date_sort_key — every law write from the SQL editor / psql fails (re-run 20261025_40);';
    END IF;
  END IF;
  IF to_regclass('library.idx_laws_catalogue_recency') IS NULL THEN
    missing := missing || ' index library.idx_laws_catalogue_recency is missing (re-run 20261025_40);';
  ELSE
    def := pg_get_indexdef('library.idx_laws_catalogue_recency'::regclass);
    IF def !~ '\(has_merged_regulation DESC NULLS LAST, catalogue_recency_key DESC NULLS LAST, title, slug\)$' THEN
      missing := missing || format(' index library.idx_laws_catalogue_recency is %s, not the route''s order (drop it, re-run 20261025_40);', def);
    END IF;
  END IF;
  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: 20261025_40 is broken —%', missing;
  END IF;
  SELECT count(*) FILTER (WHERE has_merged_regulation),
         count(*) FILTER (WHERE catalogue_recency_key IS NOT NULL),
         count(*) FILTER (WHERE library.hijri_date_sort_key(latest_update ->> 'date_hijri') IS NOT NULL),
         count(*) FILTER (WHERE nullif(btrim(coalesce(issue_date_hijri, '')), '') IS NOT NULL
                             OR nullif(btrim(coalesce(latest_update ->> 'date_hijri', '')), '') IS NOT NULL)
    INTO merged, keyed, amended, dated FROM library.laws;
  RAISE NOTICE '_verify: 20261025_40 OK — recency key generated and locked; % merged law(s) lead the catalogue; % law(s) carry a key (% of them with a readable amendment date), of % with any date text — the rest are not a readable Hijri date and sort last', merged, keyed, amended, dated;
END $$;
-- <<< verify:law_sort_key

-- ====================================================================
-- 2026-10-25 — 20261025_41_library_search_scoped_page.sql (owner-free P5, N2.6)
-- ====================================================================
-- library.search_scoped_page is the window of POST /api/library/scoped-search
-- (the search inside one law / judicial collection series / fiqh book
-- series): SECURITY INVOKER, statement_timeout 4s, search_path '', EXECUTE
-- for service_role only (it returns the server-only text; the route applies
-- the paywall). Keyed on the function's existence, so a run before the
-- migration passes with a NOTICE. Read-only.
-- >>> verify:search_scoped_page — supabase/tests/rls/library_search_scoped_page.test.sql
-- extracts the lines between these two markers; keep them.
SELECT '20261025_41 applied (library.search_scoped_page)' AS check,
       to_regprocedure('library.search_scoped_page(text, text[], text, integer, integer)') IS NOT NULL AS present;

DO $$
DECLARE
  fn      constant text := 'library.search_scoped_page(text, text[], text, integer, integer)';
  cfg     text[];
  definer boolean;
  r       text;
  missing text := '';
BEGIN
  IF to_regprocedure(fn) IS NULL THEN
    RAISE NOTICE '_verify: 20261025_41 is not applied yet — the in-document search runs its window inline (no 4s database limit); run SQL_batch_2026-10-25_owner_free/22_ANY_TIME_20261025_41_library_search_scoped_page.sql';
    RETURN;
  END IF;
  SELECT p.proconfig, p.prosecdef INTO cfg, definer FROM pg_proc p WHERE p.oid = to_regprocedure(fn);
  IF definer THEN
    missing := missing || ' it is SECURITY DEFINER (re-run 20261025_41);';
  END IF;
  IF cfg IS NULL OR NOT ('statement_timeout=4s' = ANY (cfg)) OR NOT ('search_path=""' = ANY (cfg)) THEN
    missing := missing || format(' proconfig %s lacks statement_timeout=4s / search_path='''' (re-run 20261025_41);', coalesce(cfg::text, 'NULL'));
  END IF;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF has_function_privilege(r, fn, 'EXECUTE') THEN
      missing := missing || format(' %s can EXECUTE it — it returns the server-only text (re-run 20261025_41);', r);
    END IF;
  END LOOP;
  IF NOT has_function_privilege('service_role', fn, 'EXECUTE') THEN
    missing := missing || ' service_role cannot EXECUTE it — the in-document search falls back to its inline query (re-run 20261025_41);';
  END IF;
  IF missing <> '' THEN
    RAISE EXCEPTION '_verify: 20261025_41 is broken —%', missing;
  END IF;
  RAISE NOTICE '_verify: 20261025_41 OK — search_scoped_page: INVOKER, statement_timeout 4s, search_path empty, service_role only';
END $$;
-- <<< verify:search_scoped_page

-- >>> verify:hearing_reminders
-- 2026-10-25 — 20261025_30_hearing_reminders.sql (P4 N3.2). Read-only, safe to
-- repeat. Before _30 runs it only reports; after, it raises when the hearing
-- once-only key, the one-source CHECK, the cascade, the outbox UPDATE policy's
-- WITH CHECK or the service-only recipient function is missing or open to sessions.
do $$
declare r text; fn regprocedure;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'notification_outbox' and column_name = 'hearing_id') then
    raise notice '_verify: 20261025_30 is not applied yet — no hearing reminders are queued; run 10_BEFORE_DEPLOY_20261025_30_hearing_reminders.sql';
    return;
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.notification_outbox'::regclass and contype = 'u'
                    and conname = 'uq_notification_outbox_hearing_once'
                    and pg_get_constraintdef(oid) = 'UNIQUE (hearing_id, recipient_user_id, channel, kind)') then
    raise exception '_verify: uq_notification_outbox_hearing_once is missing or not (hearing_id, recipient_user_id, channel, kind) — the scheduler''s upsert fails (re-run 20261025_30)';
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.notification_outbox'::regclass and contype = 'u'
                    and conname = 'uq_notification_outbox_once'
                    and pg_get_constraintdef(oid) = 'UNIQUE (deadline_id, recipient_user_id, channel, kind)') then
    raise exception '_verify: the deadline once-only key uq_notification_outbox_once changed — deadline reminders would double';
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.notification_outbox'::regclass and contype = 'c'
                    and conname = 'notification_outbox_one_source') then
    raise exception '_verify: notification_outbox_one_source CHECK is missing (re-run 20261025_30)';
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.notification_outbox'::regclass and contype = 'f'
                    and confrelid = 'public.hearings'::regclass and confdeltype = 'c') then
    raise exception '_verify: notification_outbox.hearing_id does not cascade from public.hearings (re-run 20261025_30)';
  end if;
  fn := to_regprocedure('public.hearing_reminder_targets(date,date)');
  if fn is null then
    raise exception '_verify: public.hearing_reminder_targets(date, date) is missing (re-run 20261025_30)';
  end if;
  foreach r in array array['anon','authenticated'] loop
    if has_function_privilege(r, fn, 'EXECUTE') then
      raise exception '_verify: % can EXECUTE hearing_reminder_targets — sessions could list other lawyers'' hearings (re-run 20261025_30)', r;
    end if;
  end loop;
  if not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '_verify: service_role cannot EXECUTE hearing_reminder_targets — no hearing reminder is queued (re-run 20261025_30)';
  end if;
  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'notification_outbox'
                    and policyname = 'outbox cancellable by deadline owner' and cmd = 'UPDATE'
                    and with_check like '%hearing_id IS NULL%'
                    and with_check like '%can_access_case_row%') then
    raise exception '_verify: the outbox UPDATE policy does not re-test the new row (no hearing_id, an accessible deadline) — a deadline owner could rewrite his row into someone''s hearing reminder (re-run 20261025_30)';
  end if;
  if not exists (select 1 from pg_proc where oid = fn and not prosecdef and proconfig @> array['search_path=""']) then
    raise exception '_verify: hearing_reminder_targets is not SECURITY INVOKER with search_path '''' (re-run 20261025_30)';
  end if;
  raise notice '_verify: 20261025_30 OK — hearing reminders keyed once per (hearing, recipient, channel, kind), one source per row, cascade from hearings, recipients listed by the service role only';
end $$;
-- <<< verify:hearing_reminders

-- >>> verify:dashboard_notes
-- 2026-10-25 — 20261025_31_dashboard_notes.sql (P4 N3.4). Read-only, safe to
-- repeat. Before _31 runs it only reports; after, it raises when the notes
-- table, its RLS, the case-worker rule on its write policies or the
-- service-only case_worker_ok is missing or open to sessions.
do $$
declare bad text; n int;
begin
  if to_regclass('public.dashboard_notes') is null then
    raise notice '_verify: 20261025_31 is not applied yet — the sticky notes wall cannot save; run 12_BEFORE_DEPLOY_20261025_31_dashboard_notes.sql';
    return;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.dashboard_notes'::regclass) then
    raise exception '_verify: RLS is off on public.dashboard_notes (re-run 20261025_31)';
  end if;
  -- PERMISSIVE only: 20261125_40 adds a RESTRICTIVE «restricted case rows» SELECT policy.
  select count(*) into n from pg_policy where polrelid = 'public.dashboard_notes'::regclass and polpermissive;
  if n <> 4 then
    raise exception '_verify: public.dashboard_notes carries % policies, expected 4 (re-run 20261025_31)', n;
  end if;
  select string_agg(policyname, ', ') into bad
    from pg_policies
   where schemaname = 'public' and tablename = 'dashboard_notes' and cmd in ('INSERT', 'UPDATE')
     and (coalesce(with_check, '') not like '%is_case_worker%' or coalesce(with_check, '') not like '%case_note_scope_ok%');
  if bad is not null then
    raise exception '_verify: dashboard_notes write policies without the case-worker and scope rule: % — a note could be planted into another case or firm (re-run 20261025_31)', bad;
  end if;
  if to_regprocedure('public.case_worker_ok(text,uuid)') is null
     or to_regprocedure('public.is_case_worker(text)') is null
     or to_regprocedure('public.case_row_scope_ok(text,uuid)') is null then
    raise exception '_verify: a case-worker helper of 20261025_31 is missing (re-run 20261025_31)';
  end if;
  if has_function_privilege('authenticated', 'public.case_worker_ok(text,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.case_worker_ok(text,uuid)', 'EXECUTE') then
    raise exception '_verify: sessions can EXECUTE case_worker_ok — they could probe other accounts'' access to a case (re-run 20261025_31)';
  end if;
  if has_table_privilege('anon', 'public.dashboard_notes', 'SELECT')
     or has_column_privilege('authenticated', 'public.dashboard_notes', 'author_user_id', 'UPDATE') then
    raise exception '_verify: dashboard_notes privileges are open (anon SELECT or author_user_id UPDATE) (re-run 20261025_31)';
  end if;
  raise notice '_verify: 20261025_31 OK — dashboard_notes RLS with the case-worker and scope rule on every write; case_worker_ok service-only';
end $$;
-- <<< verify:dashboard_notes

-- >>> verify:legal_ledger
-- 2026-10-25 — 20261025_33_legal_ledger.sql (P4 N3.7). Read-only, safe to
-- repeat. Before _33 runs it only reports; after, it raises when the register
-- lost its RLS, its case/firm scope rule, its column locks, or gained a
-- session DELETE.
do $$
declare bad text; n int; col text;
begin
  if to_regclass('public.legal_ledger_entries') is null then
    raise notice '_verify: 20261025_33 is not applied yet — the outgoing/incoming register cannot save; run 14_BEFORE_DEPLOY_20261025_33_legal_ledger.sql';
    return;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.legal_ledger_entries'::regclass) then
    raise exception '_verify: RLS is off on public.legal_ledger_entries (re-run 20261025_33)';
  end if;
  -- PERMISSIVE only: 20261125_40 adds a RESTRICTIVE «restricted case rows» SELECT policy.
  select count(*) into n from pg_policy where polrelid = 'public.legal_ledger_entries'::regclass and polpermissive;
  if n <> 3 then
    raise exception '_verify: public.legal_ledger_entries carries % policies, expected 3 (re-run 20261025_33)', n;
  end if;
  select string_agg(policyname, ', ') into bad
    from pg_policies
   where schemaname = 'public' and tablename = 'legal_ledger_entries' and cmd in ('INSERT', 'UPDATE')
     and coalesce(with_check, '') not like '%case_row_scope_ok%';
  if bad is not null then
    raise exception '_verify: ledger write policies without case_row_scope_ok: % — an entry could be planted into another firm or case (re-run 20261025_33)', bad;
  end if;
  if has_table_privilege('authenticated', 'public.legal_ledger_entries', 'DELETE')
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'legal_ledger_entries' and cmd in ('DELETE', 'ALL')) then
    raise exception '_verify: sessions can DELETE ledger entries — owner directive 5 says archive only (re-run 20261025_33)';
  end if;
  foreach col in array array['case_request_id', 'firm_id', 'created_by'] loop
    if has_column_privilege('authenticated', 'public.legal_ledger_entries', col, 'UPDATE') then
      raise exception '_verify: authenticated can UPDATE legal_ledger_entries.% — an entry could be moved (re-run 20261025_33)', col;
    end if;
  end loop;
  if has_table_privilege('anon', 'public.legal_ledger_entries', 'SELECT') then
    raise exception '_verify: anon can read the ledger (re-run 20261025_33)';
  end if;
  raise notice '_verify: 20261025_33 OK — legal_ledger_entries: RLS with case_row_scope_ok on every write, case/firm/writer locked, archive only, no guest read';
end $$;
-- <<< verify:legal_ledger

-- >>> verify:case_tracking_links
-- 2026-10-25 — 20261025_32_case_tracking_links.sql (P4 N3.6). Read-only,
-- safe to repeat. Before _32 runs it only reports; after, it raises when the
-- links table lost its RLS or its scope rule, exposes the token hash or lets
-- sessions un-revoke / delete, or when the public snapshot is open to sessions.
do $$
declare n int; r text;
begin
  if to_regclass('public.case_tracking_links') is null then
    raise notice '_verify: 20261025_32 is not applied yet — the client tracking link cannot be created; run 13_BEFORE_DEPLOY_20261025_32_case_tracking_links.sql';
    return;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.case_tracking_links'::regclass) then
    raise exception '_verify: RLS is off on public.case_tracking_links (re-run 20261025_32)';
  end if;
  -- PERMISSIVE only: 20261125_40 adds a RESTRICTIVE «restricted case rows» SELECT policy.
  select count(*) into n from pg_policy where polrelid = 'public.case_tracking_links'::regclass and polpermissive;
  if n <> 3 then
    raise exception '_verify: public.case_tracking_links carries % policies, expected 3 (re-run 20261025_32)', n;
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'case_tracking_links'
                   and cmd = 'INSERT' and with_check like '%case_row_scope_ok%') then
    raise exception '_verify: the tracking-link INSERT policy lacks case_row_scope_ok — a link could be made on someone else''s case (re-run 20261025_32)';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'case_tracking_links'
                   and cmd = 'INSERT' and with_check like '%can_issue_tracking_link%')
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'case_tracking_links'
                      and cmd = 'UPDATE' and qual like '%can_issue_tracking_link%') then
    raise exception '_verify: tracking links are not limited to the case lead, team and case roles — any firm member could hand a case to a guest (re-run 20261025_32)';
  end if;
  if to_regprocedure('public.tracking_link_maker_ok(text, uuid)') is null
     or has_function_privilege('authenticated', 'public.tracking_link_maker_ok(text, uuid)', 'EXECUTE') then
    raise exception '_verify: public.tracking_link_maker_ok is missing or open to sessions (re-run 20261025_32)';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'case_tracking_links'
                   and cmd = 'UPDATE' and with_check ilike '%revoked_at IS NOT NULL%') then
    raise exception '_verify: a revoked tracking link could be brought back (re-run 20261025_32)';
  end if;
  if has_column_privilege('authenticated', 'public.case_tracking_links', 'token_hash', 'SELECT')
     or has_column_privilege('authenticated', 'public.case_tracking_links', 'last_viewed_at', 'UPDATE')
     or has_table_privilege('authenticated', 'public.case_tracking_links', 'DELETE')
     or has_table_privilege('anon', 'public.case_tracking_links', 'SELECT') then
    raise exception '_verify: case_tracking_links privileges are open (hash read, view stamp, delete or guest read) (re-run 20261025_32)';
  end if;
  if to_regprocedure('public.case_tracking_snapshot(text)') is null then
    raise exception '_verify: public.case_tracking_snapshot(text) is missing — /track pages answer 404 (re-run 20261025_32)';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.case_tracking_snapshot(text)', 'EXECUTE') then
      raise exception '_verify: % can EXECUTE case_tracking_snapshot (re-run 20261025_32)', r;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.case_tracking_snapshot(text)', 'EXECUTE') then
    raise exception '_verify: service_role cannot EXECUTE case_tracking_snapshot — every /track page answers 404 (re-run 20261025_32)';
  end if;
  raise notice '_verify: 20261025_32 OK — case_tracking_links: hashed, scoped, issued by lead/team/case roles only, revoke-only; case_tracking_snapshot service-only';
end $$;
-- <<< verify:case_tracking_links

-- >>> verify:profile_visibility
-- 2026-10-25 — 20261025_50_profile_visibility.sql (P6 N3.8). Read-only, safe
-- to repeat. Before _50 runs it only reports; after, it raises when a switch
-- lost its default, its UPDATE grant, or became readable/writable by a guest.
do $$
declare c text; r text;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'lawyer_profiles' and column_name = 'show_services') then
    raise notice '_verify: 20261025_50 is not applied yet — the profile switches «الخدمات / المؤهلات / المحاكم» are not saved (every section shows); run 15_BEFORE_DEPLOY_20261025_50_profile_visibility.sql';
    return;
  end if;
  foreach c in array array['show_services', 'show_education', 'show_courts'] loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'lawyer_profiles' and column_name = c
                      and is_nullable = 'NO' and column_default = 'true') then
      raise exception '_verify: lawyer_profiles.% is missing or not NOT NULL DEFAULT true (re-run 20261025_50)', c;
    end if;
    if not has_column_privilege('authenticated', 'public.lawyer_profiles', c, 'UPDATE') then
      raise exception '_verify: authenticated cannot UPDATE lawyer_profiles.% — the switch answers «تعذّر حفظ» (20260922_03 re-run after 20261025_50? re-run 20261025_50)', c;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_column_privilege(r, 'public.lawyer_profiles', c, 'SELECT') then
        raise exception '_verify: % can read lawyer_profiles.% through REST (re-run 20261016_10, then 20261025_50)', r, c;
      end if;
    end loop;
    if has_column_privilege('anon', 'public.lawyer_profiles', c, 'UPDATE') then
      raise exception '_verify: anon can UPDATE lawyer_profiles.% (re-run 20261025_50)', c;
    end if;
  end loop;
  -- The raw sections behind the switches (education, courts, the services list).
  foreach c in array array['education', 'courts'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_column_privilege(r, 'public.lawyer_profiles', c, 'SELECT') then
        raise exception '_verify: % can read lawyer_profiles.% through REST — a switched-off section is still public (20261016_10 re-run after 20261025_50? re-run 20261025_50)', r, c;
      end if;
    end loop;
  end loop;
  if to_regclass('public.lawyer_services') is not null and not exists (
       select 1 from pg_policy where polrelid = 'public.lawyer_services'::regclass
          and polname = 'lawyer services public read'
          and pg_get_expr(polqual, polrelid) ~ 'lawyer_shows_services') then
    raise exception '_verify: "lawyer services public read" ignores show_services — guests read a hidden price list (20260907 re-run after 20261025_50? re-run 20261025_50)';
  end if;
  raise notice '_verify: 20261025_50 OK — show_services / show_education / show_courts default true, lawyer-writable, not readable by the API roles; education / courts locked, the guest services list follows show_services';
end $$;
-- <<< verify:profile_visibility

-- >>> verify:soft_delete_case_records
-- 2026-10-25 — 20261025_51_soft_delete_case_notes_docs.sql (P6 N3.9, owner
-- directive ٥). Read-only, safe to repeat. Before _51 runs it only reports;
-- after, it raises when a session could hard-delete a case note or a case
-- document again, write the archive columns directly, edit the trail, or when
-- the archive split of the case_notes SELECT policy is gone (a 20261017_41
-- re-run puts the old policies back).
do $$
declare n int; r text; f text;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'case_notes' and column_name = 'deleted_at') then
    raise notice '_verify: 20261025_51 is not applied yet — a session can still hard-delete a case note through REST, and the new code''s «أرشفة» answers 503; run 16_BEFORE_DEPLOY_20261025_51_soft_delete_case_notes_docs.sql';
    return;
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.case_notes'::regclass and polcmd in ('d', '*')) then
    raise exception '_verify: a DELETE policy is back on case_notes (20261017_41 re-run after 20261025_51? re-run 20261025_51)';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'public.case_notes'::regclass and polcmd = 'r'
                   and pg_get_expr(polqual, polrelid) ilike '%can_supervise_case_records%'
                   and pg_get_expr(polqual, polrelid) ilike '%deleted_at IS NULL%') then
    raise exception '_verify: the case_notes SELECT policy lost its archive split — colleagues read archived notes (re-run 20261025_51)';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'public.case_notes', 'DELETE') or has_table_privilege(r, 'public.attachments', 'DELETE') then
      raise exception '_verify: % can DELETE case_notes or attachments — owner directive ٥ says archive only (re-run 20261025_51)', r;
    end if;
    if has_column_privilege(r, 'public.case_notes', 'deleted_at', 'UPDATE')
       or has_column_privilege(r, 'public.case_notes', 'deleted_by', 'UPDATE') then
      raise exception '_verify: % can write case_notes.deleted_at/deleted_by directly (re-run 20261025_51)', r;
    end if;
  end loop;
  foreach f in array array['INSERT', 'UPDATE', 'DELETE'] loop
    foreach r in array array['anon', 'authenticated', 'service_role'] loop
      if has_table_privilege(r, 'public.case_record_history', f) then
        raise exception '_verify: % holds % on case_record_history — the trail must be append-only (re-run 20261025_51)', r, f;
      end if;
    end loop;
  end loop;
  select count(*) into n from pg_trigger
   where not tgisinternal and tgname in ('trg_case_notes_archive_stamp', 'trg_case_notes_archive_trail',
                                         'trg_attachments_archive_stamp', 'trg_attachments_archive_trail');
  if n <> 4 then
    raise exception '_verify: % of the 4 archive triggers exist — no trail / no owner notification (re-run 20261025_51)', n;
  end if;
  if coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.case_record_archive_stamp()')), '')
     not ilike '%cannot leave its case%' then
    raise exception '_verify: case_record_archive_stamp lacks the case-document freeze — a participant can detach a case document and purge it as a vault document (re-run 20261025_51)';
  end if;
  foreach f in array array['public.archive_case_note(uuid)', 'public.restore_case_note(uuid)',
                           'public.restore_case_document(bigint)', 'public.can_supervise_case_records(text)'] loop
    if to_regprocedure(f) is null or not has_function_privilege('authenticated', f, 'EXECUTE')
       or has_function_privilege('anon', f, 'EXECUTE') then
      raise exception '_verify: % is missing, not callable by sessions, or open to guests (re-run 20261025_51)', f;
    end if;
  end loop;
  -- The file bytes: the hand-applied storage policies (supabase/
  -- storage_policies_documents.sql) must refuse a case document's object. A
  -- WARNING, not an exception — it is a manual step outside the migrations.
  if to_regclass('storage.objects') is not null and exists (
       select 1 from pg_policy p
        where p.polrelid = 'storage.objects'::regclass
          and p.polname in ('documents delete own', 'documents update own')
          and coalesce(pg_get_expr(p.polqual, p.polrelid), '') !~ 'storage_object_is_case_document') then
    raise warning '_verify: 20261025_51 — the storage policies "documents delete own" / "documents update own" still let the uploader delete or overwrite a CASE document''s file through the Storage API (the row stays, the bytes go). Re-apply supabase/storage_policies_documents.sql as supabase_storage_admin.';
  end if;
  raise notice '_verify: 20261025_51 OK — case notes and documents archive instead of delete, supervisors restore, append-only trail, owner notified';
end $$;
-- <<< verify:soft_delete_case_records

-- >>> verify:founder_no_signup_grant — supabase/tests/rls/founder_no_signup_grant.test.sql
-- 2026-10-26 — 20261026_01_founder_no_signup_grant.sql (owner answers of
-- 25 Oct, P0: no founder badge, seat or library days on a free signup).
-- Read-only, safe to repeat. Unlike most sections this one RAISES before its
-- file has run: after the owner's 25-Oct answer no state with the signup
-- trigger is acceptable, so the manual run raises until 01_NOW_20261026_01 has
-- run (it needs no code deploy — run it first). It also raises when the
-- trigger or its function comes back, e.g. after a re-run of 20261021_50
-- (re-run 20261026_01 after it). Only a database without 20261021_50 at all
-- (no founder_badge column) passes with a NOTICE. The badges and lib-founder
-- grants already given are counted, never changed (owner question ٢٧٨).
do $$
declare
  badges bigint;
  grants bigint;
  fix    constant text := 'run SQL_batch_2026-10-26_owner_answers/01_NOW_20261026_01_founder_no_signup_grant.sql (20261021_50 re-run? re-run 20261026_01 after it)';
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'lawyer_profiles'
                    and column_name = 'founder_badge') then
    raise notice '_verify: 20261026_01 is not applied yet — and 20261021_50 is not either, so no signup grant exists to stop';
    return;
  end if;
  if exists (select 1 from pg_trigger
              where tgrelid = 'public.lawyer_profiles'::regclass and tgname = 'trg_lawyer_profiles_founder') then
    raise exception '_verify: trg_lawyer_profiles_founder is on lawyer_profiles — every lawyer who signs up during the founder campaign gets the founder badge and library days, which the owner stopped on 25 Oct; %', fix;
  end if;
  if to_regprocedure('public.lawyer_profile_founder_campaign()') is not null then
    raise exception '_verify: public.lawyer_profile_founder_campaign() exists — the founder signup grant is half removed; %', fix;
  end if;
  if exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
              where t.tgrelid = 'public.lawyer_profiles'::regclass and not t.tgisinternal
                and p.proname ilike '%founder%') then
    raise exception '_verify: a trigger on lawyer_profiles runs a *founder* function — the founder badge must not come from a signup (20261026_01)';
  end if;
  if to_regprocedure('public.founder_campaign_active(timestamptz)') is null then
    raise exception '_verify: founder_campaign_active(timestamptz) is gone — 20261026_01 keeps it for the paid founder membership (P3); re-run 20261021_50, then 20261026_01';
  end if;
  select count(*) into badges from public.lawyer_profiles where founder_badge;
  select count(*) into grants from public.library_access_grants where plan_ref = 'lib-founder';
  raise notice '_verify: 20261026_01 OK — no signup trigger gives the founder badge or library days; held now: % badge(s) (20261026_02 removes the unpaid ones, owner ٢٧٨ (أ)), % lib-founder grant(s) (kept until they run out)',
    badges, grants;
end $$;
-- <<< verify:founder_no_signup_grant

-- >>> verify:founder_badges_unpaid_removed — supabase/tests/rls/founder_badges_unpaid_removed.test.sql
-- 2026-10-26 — 20261026_02_founder_badges_unpaid_removed.sql (owner ٢٧٨ (أ),
-- 26-Oct answers: the unpaid founder badges given on a free signup are taken
-- away; the 90 library days already given stay until they run out).
-- Read-only, safe to repeat. NOTICEs while the file has not run, and NOTICEs
-- (never raises) the number of founder badges still held: whether one is paid
-- is P3's to say, and P3's table does not exist yet. RAISES only when the file
-- ran (its marker is on the founder_badge column comment) but its audit table
-- founder_badge_removals is gone, or when that table is open to sessions. A
-- re-run of 20261026_01 rewrites the comment without the marker: this section
-- then reads "not applied" — re-run 20261026_02 after it.
do $$
declare
  fix      constant text := 'run SQL_batch_2026-10-26_owner_answers/02_NOW_AFTER_01_20261026_02_founder_badges_unpaid_removed.sql again';
  marker   boolean;
  badges   bigint;
  removals bigint;
  grants   bigint;
  running  bigint;
  r        text;
  p        text;
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'lawyer_profiles'
                    and column_name = 'founder_badge') then
    raise notice '_verify: 20261026_02 skipped — no founder_badge column (20261021_50 never applied), so no founder badge was ever given';
    return;
  end if;
  select count(*) into badges from public.lawyer_profiles where founder_badge;
  select coalesce(col_description('public.lawyer_profiles'::regclass,
           (select attnum from pg_attribute
             where attrelid = 'public.lawyer_profiles'::regclass and attname = 'founder_badge')), '')
         like '%20261026_02%'
    into marker;
  if to_regclass('public.founder_badge_removals') is null then
    if marker then
      raise exception '_verify: 20261026_02 ran (the founder_badge comment carries its marker) but public.founder_badge_removals is missing — the record of whose unpaid badge was removed is lost; %', fix;
    end if;
    raise notice '_verify: 20261026_02 is not applied yet — % founder badge(s) are still held, all unpaid until P3 (owner ٢٧٨ (أ) takes them away). Run 02_NOW_AFTER_01_20261026_02_founder_badges_unpaid_removed.sql after 01', badges;
    return;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.founder_badge_removals'::regclass)
     or exists (select 1 from pg_policy where polrelid = 'public.founder_badge_removals'::regclass) then
    raise exception '_verify: 20261026_02 — founder_badge_removals must have RLS on and no policies; %', fix;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege(r, 'public.founder_badge_removals', p) then
        raise exception '_verify: 20261026_02 — % holds % on founder_badge_removals (service role only); %', r, p, fix;
      end if;
    end loop;
  end loop;
  select count(*) into removals from public.founder_badge_removals;
  select count(*), count(*) filter (where ends_at > now()) into grants, running
    from public.library_access_grants
   where plan_ref = 'lib-founder' and source = 'founder_campaign';
  if badges <> 0 then
    raise notice '_verify: 20261026_02 — % founder badge(s) are held. Before P3 sells the paid founder membership none should be; re-run 20261026_02 (it clears only badges without a paid founder order)', badges;
  end if;
  raise notice '_verify: 20261026_02 OK — % unpaid founder badge removal(s) recorded; % badge(s) held now; library days kept: % lib-founder grant(s), % still running',
    removals, badges, grants, running;
end $$;
-- <<< verify:founder_badges_unpaid_removed

-- >>> verify:billing_cycles — supabase/tests/rls/billing_cycles.test.sql
-- 2026-10-26 — 20261026_10_billing_cycles.sql (owner answers of 25 Oct, P1:
-- quarterly and half-yearly billing). Read-only, safe to repeat. NOTICEs
-- while the file has not run: the P1 code sells nothing quarterly or
-- half-yearly yet, so the old checks refuse nothing it sends. RAISES when the
-- file ran only partly, or when a check was narrowed or doubled again (a
-- schema restore — re-run 20261026_10). A MANUAL check: deploy.sh does not
-- run this file, so it gates nothing. P2, the first quarterly price, must
-- refuse those cycles in code until a runtime probe shows the database
-- accepts them (docs/plans/2026-10-26-P1-price-book-design.md §6).
do $$
declare
  fix     constant text := 'run SQL_batch_2026-10-26_owner_answers/10_BEFORE_DEPLOY_20261026_10_billing_cycles.sql again';
  marker  boolean;
  missing text := '';
  spec    record;
  att     smallint;
  defs    text;
  n       int;
  v       text;
begin
  if to_regclass('public.payment_orders') is null or to_regclass('public.subscriptions') is null
     or to_regclass('public.subscription_plans') is null then
    raise notice '_verify: 20261026_10 skipped — payment_orders / subscriptions / subscription_plans not all present';
    return;
  end if;
  select coalesce(obj_description(c.oid, 'pg_constraint'), '') like '%20261026_10%' into marker
    from pg_constraint c
   where c.conrelid = 'public.payment_orders'::regclass and c.conname = 'payment_orders_billing_check';
  if not coalesce(marker, false)
     and not exists (select 1 from information_schema.columns
                      where table_schema = 'public' and table_name = 'subscription_plans'
                        and column_name in ('price_quarterly', 'price_semiannual')) then
    raise notice '_verify: 20261026_10 is not applied yet — quarterly / half-yearly orders would be refused; nothing sells them before P2. Run 10_BEFORE_DEPLOY_20261026_10_billing_cycles.sql before P2 deploys';
    return;
  end if;

  for spec in
    select * from (values
      ('payment_orders', 'billing',       'payment_orders_billing_check',
       array['monthly', 'quarterly', 'semiannual', 'yearly', 'once'],   array['weekly', 'custom']),
      ('subscriptions',  'billing_cycle', 'subscriptions_billing_cycle_check',
       array['monthly', 'quarterly', 'semiannual', 'yearly', 'custom'], array['weekly', 'once'])
    ) as t(tbl, col, con, yes, no)
  loop
    select attnum into att from pg_attribute
     where attrelid = ('public.' || spec.tbl)::regclass and attname = spec.col and not attisdropped;
    select count(*), string_agg(pg_get_constraintdef(oid), ' | ') into n, defs
      from pg_constraint
     where conrelid = ('public.' || spec.tbl)::regclass and contype = 'c' and conkey = array[att];
    if n <> 1 then
      missing := missing || format(' %s.%s has %s CHECK constraints (expected exactly %s);', spec.tbl, spec.col, n, spec.con);
      continue;
    end if;
    foreach v in array spec.yes loop
      if position(quote_literal(v) in defs) = 0 then
        missing := missing || format(' %s.%s refuses %s;', spec.tbl, spec.col, v);
      end if;
    end loop;
    foreach v in array spec.no loop
      if position(quote_literal(v) in defs) > 0 then
        missing := missing || format(' %s.%s accepts %s;', spec.tbl, spec.col, v);
      end if;
    end loop;
  end loop;
  foreach v in array array['price_quarterly', 'price_semiannual'] loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'subscription_plans'
                      and column_name = v and data_type = 'numeric' and is_nullable = 'YES') then
      missing := missing || format(' subscription_plans.%s is missing or not a nullable numeric;', v);
    end if;
  end loop;
  -- A CHECK over several columns that includes a billing column is not
  -- replaced by 20261026_10 (its own verify probes them with rolled-back
  -- rows; this read-only section can only name them for a look).
  for defs in
    select format('%s.%s: %s', c.conrelid::regclass, c.conname, pg_get_constraintdef(c.oid))
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
     where c.contype = 'c' and cardinality(c.conkey) > 1
       and ((c.conrelid = 'public.payment_orders'::regclass and a.attname = 'billing')
         or (c.conrelid = 'public.subscriptions'::regclass and a.attname = 'billing_cycle'))
  loop
    raise notice '_verify: 20261026_10 — a multi-column CHECK touches a billing column; make sure it accepts quarterly / semiannual: %', defs;
  end loop;
  if missing <> '' then
    raise exception '_verify: 20261026_10 —% %', missing, fix;
  end if;
  raise notice '_verify: 20261026_10 OK — payment_orders and subscriptions accept quarterly and semiannual; subscription_plans has price_quarterly / price_semiannual';
end $$;
-- <<< verify:billing_cycles

-- >>> verify:coupons_server_only — supabase/tests/rls/coupons_server_only.test.sql
-- 2026-10-26 — 20261026_20_coupons_server_only.sql (owner answers of 25 Oct,
-- P7: coupons checked on the server only; pricing doc §13أ). Read-only, safe
-- to repeat. NOTICEs while the file has not run (no max_discount_pct column):
-- the code then hides the coupon field and refuses a coupon at checkout, but
-- the old policy still lets anyone read the codes. RAISES when the file ran
-- (the column exists) but a policy or a session privilege came back on
-- coupons / coupon_usage, a unique guard is gone (coupon_usage's two, or
-- payment_orders_coupon_once_key), the used_count trigger no longer fires on
-- insert and delete, a coupon exceeds the 25 % cap / applies to top-ups, or
-- NZAMY50 / NEWCLIENT is missing or never received the owner's rules (the
-- metadata.owner_rules stamp). NOTICEs (never raises) an owner code whose
-- values were changed on the admin coupons page since, and every other live
-- code. A MANUAL check: deploy.sh does not run this file.
do $$
declare
  fix     constant text := 'run SQL_batch_2026-10-26_owner_answers/20_BEFORE_DEPLOY_20261026_20_coupons_server_only.sql again';
  missing text := '';
  t       text;
  r       text;
  p       text;
begin
  if to_regclass('public.coupons') is null or to_regclass('public.coupon_usage') is null then
    raise notice '_verify: 20261026_20 skipped — public.coupons / public.coupon_usage not present';
    return;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'coupons' and column_name = 'max_discount_pct') then
    raise notice '_verify: 20261026_20 is not applied yet — coupons are still readable by anyone through the REST API (policy «anyone can read active coupons»), and the checkout coupon field stays hidden. Run 20_BEFORE_DEPLOY_20261026_20_coupons_server_only.sql';
    return;
  end if;
  foreach t in array array['public.coupons', 'public.coupon_usage'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      missing := missing || format(' %s has RLS off;', t);
    end if;
    if exists (select 1 from pg_policy where polrelid = t::regclass) then
      missing := missing || format(' %s has a policy again;', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
        if has_table_privilege(r, t, p) then
          missing := missing || format(' %s holds %s on %s;', r, p, t);
        end if;
      end loop;
    end loop;
  end loop;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'coupons' and column_name = 'excluded_kinds') then
    missing := missing || ' coupons.excluded_kinds is missing;';
  -- 20261204_60 (batch l14): the ceiling is 100 % (a cap above 25 needs a
  -- purpose — its own verify block checks that); a top-up is never discounted
  elsif exists (select 1 from public.coupons where max_discount_pct > 100 or not ('topup' = any (excluded_kinds))) then
    missing := missing || ' a coupon exceeds the 100 % ceiling or applies to top-ups;';
  end if;
  if to_regclass('public.coupon_usage_coupon_user_key') is null then
    missing := missing || ' the unique (coupon_id, user_id) guard is missing;';
  end if;
  if to_regclass('public.coupon_usage_order_key') is null then
    missing := missing || ' the unique order_id guard is missing;';
  end if;
  if to_regclass('public.payment_orders_coupon_once_key') is null then
    missing := missing || ' the one-order-per-(buyer, coupon) guard on payment_orders is missing;';
  end if;
  -- used_count follows coupon_usage both ways (tgtype: 1 row, 4 insert, 8 delete)
  if not exists (select 1 from pg_trigger
                  where tgrelid = 'public.coupon_usage'::regclass and tgname = 'trg_coupon_usage_count' and not tgisinternal
                    and tgenabled <> 'D' and (tgtype & 1) = 1 and (tgtype & 2) = 0 and (tgtype & 4) = 4 and (tgtype & 8) = 8) then
    missing := missing || ' trg_coupon_usage_count (after insert or delete) is missing or disabled — used_count no longer follows coupon_usage;';
  end if;
  -- the owner's two codes received his rules (the stamp); a later admin edit
  -- of their values is named below, never an error
  foreach t in array array['NZAMY50', 'NEWCLIENT'] loop
    if not exists (select 1 from public.coupons
                    where code = t and coalesce(metadata->>'owner_rules', '') like '%20261026_20%') then
      missing := missing || format(' %s is missing or never received the owner''s rules;', t);
    end if;
  end loop;
  if missing <> '' then
    raise exception '_verify: 20261026_20 —% %', missing, fix;
  end if;
  select string_agg(format('%s (%s %s, min %s, cap %s, excluded %s)', code, discount_type, discount_value,
                           min_order_amount, max_discount_pct, excluded_kinds), '; ' order by code) into p
    from public.coupons
   where (code = 'NZAMY50' and not (discount_type = 'fixed' and discount_value = 50 and min_order_amount = 200
                                    and max_uses_per_user = 1 and max_discount_pct = 25
                                    -- owner ٤٣٦ (20261107_50): single services only
                                    and excluded_kinds @> '{plan,library,topup}' and '{plan,library,topup}' @> excluded_kinds))
      or (code = 'NEWCLIENT' and not (discount_type = 'fixed' and discount_value = 75 and min_order_amount = 300
                                      and max_uses_per_user = 1 and max_discount_pct = 25
                                      and excluded_kinds @> '{plan,library,topup}' and '{plan,library,topup}' @> excluded_kinds));
  if p is not null then
    raise notice '_verify: 20261026_20 — owner code(s) changed on the admin coupons page since his rules were written (NZAMY50: fixed 50, min 200, single services since 20261107_50; NEWCLIENT: fixed 75, min 300, single services): % — confirm with the owner', p;
  end if;
  -- Live codes other than the owner's two (switched back on by an admin, or
  -- created on the coupons page): named for a look, never an error.
  select string_agg(code, ', ' order by code) into p
    from public.coupons where active and code not in ('NZAMY50', 'NEWCLIENT');
  if p is not null then
    raise notice '_verify: 20261026_20 — active codes besides NZAMY50 / NEWCLIENT (checkout honours them): %', p;
  end if;
  raise notice '_verify: 20261026_20 OK — coupons and coupon_usage are server only; the cap ceiling (100 %% since 20261204_60) and top-up exclusion hold; once per user / once per order / one open order per (buyer, coupon) guarded; used_count follows coupon_usage; the owner''s two codes received his rules';
end $$;
-- <<< verify:coupons_server_only

-- >>> verify:smart_folders_grants — supabase/tests/rls/smart_folders_grants.test.sql
-- 2026-10-26 — 20261026_50_smart_folders_grants.sql (L-A, the owner's «حفظ في
-- مجلداتي» fix of 2026-10-25). Read-only, safe to repeat. Keyed on the UPDATE
-- policy the migration adds: before it runs this only reports (the folder
-- routes already write through the service role); after, it raises when a
-- guest holds any privilege on the two tables, a signed-in user can write them
-- straight through PostgREST, the routes' writer lost a privilege, or a limit
-- is gone.
do $$
declare
  t text;
  p text;
  n int;
begin
  if not exists (select 1 from pg_policy
                  where polrelid = 'library.smart_folder_items'::regclass
                    and polname = 'Users can update own folder items') then
    raise notice '_verify: 20261026_50 is not applied yet — «مجلداتي» works (the routes use the service role), but anon may still hold SELECT on the folder tables and authenticated any write a restore granted; run SQL_batch_2026-10-26_owner_answers/50_ANY_TIME_20261026_50_smart_folders_grants.sql';
    return;
  end if;
  foreach t in array array['library.smart_folders', 'library.smart_folder_items'] loop
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      raise exception '_verify: RLS is off on % (re-run 20261026_50)', t;
    end if;
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege('anon', t, p) then
        raise exception '_verify: anon holds % on % — guests keep folders in the browser only (20260922_01 re-run after 20261026_50? re-run 20261026_50)', p, t;
      end if;
      if p <> 'SELECT' and has_table_privilege('authenticated', t, p) then
        raise exception '_verify: authenticated holds % on % — a signed-in user can write it through PostgREST around the folder routes'' limits (re-run 20261026_50)', p, t;
      end if;
      if p in ('SELECT', 'INSERT', 'UPDATE', 'DELETE') and not has_table_privilege('service_role', t, p) then
        raise exception '_verify: service_role lacks % on % — «حفظ في مجلداتي» fails (re-run 20261026_50)', p, t;
      end if;
    end loop;
    if has_any_column_privilege('anon', t, 'SELECT, INSERT, UPDATE, REFERENCES') then
      raise exception '_verify: anon holds a column privilege on % (re-run 20261026_50)', t;
    end if;
    if has_any_column_privilege('authenticated', t, 'INSERT, UPDATE, REFERENCES') then
      raise exception '_verify: authenticated holds a column-level write on % (re-run 20261026_50)', t;
    end if;
  end loop;
  select count(*) into n from pg_constraint
   where conname in ('smart_folders_name_length', 'smart_folders_color_hex', 'smart_folders_icon_length',
                     'smart_folder_items_entity_type', 'smart_folder_items_entity_id_length',
                     'smart_folder_items_title_length', 'smart_folder_items_title_en_length')
     and conrelid in ('library.smart_folders'::regclass, 'library.smart_folder_items'::regclass);
  if n <> 7 then
    raise exception '_verify: % of the 7 smart-folder limits exist (re-run 20261026_50)', n;
  end if;
  select count(*) into n from pg_constraint
   where conname like 'smart\_folder%' and contype = 'c' and not convalidated
     and conrelid in ('library.smart_folders'::regclass, 'library.smart_folder_items'::regclass);
  raise notice '_verify: 20261026_50 OK — smart folders: anon none, authenticated SELECT only, service_role writes, 7 limits (% still NOT VALID: old rows unchecked)', n;
end $$;
-- <<< verify:smart_folders_grants

-- >>> verify:feqh_books_series — supabase/tests/rls/feqh_books_series.test.sql
-- 2026-10-26 — 20261026_51_feqh_books_series.sql (L-B, owner ٢٦٢: a fiqh
-- book's series and volume number). Read-only, safe to repeat. Before the
-- file runs this only reports (the code falls back to the title rule); after,
-- it raises when a column, a limit or the catalogue's read of them is gone.
do $$
declare
  n int;
begin
  select count(*) into n from information_schema.columns
   where table_schema = 'library' and table_name = 'feqh_books'
     and column_name in ('series_id', 'volume_number');
  if n = 0 then
    raise notice '_verify: 20261026_51 is not applied yet — fiqh series still come from the titles, and a library load drops series_id / volume_number; run SQL_batch_2026-10-26_owner_answers/51_ANY_TIME_20261026_51_feqh_books_series.sql';
    return;
  end if;
  if n <> 2 then
    raise exception '_verify: only % of feqh_books.series_id / volume_number exist (re-run 20261026_51)', n;
  end if;
  select count(*) into n from pg_constraint
   where conrelid = 'library.feqh_books'::regclass
     and conname in ('feqh_books_volume_number_range', 'feqh_books_series_id_not_blank');
  if n <> 2 then
    raise exception '_verify: % of the 2 feqh_books series limits exist (re-run 20261026_51)', n;
  end if;
  if not has_column_privilege('anon', 'library.feqh_books', 'series_id', 'SELECT')
     or not has_column_privilege('anon', 'library.feqh_books', 'volume_number', 'SELECT') then
    raise exception '_verify: anon cannot read feqh_books.series_id / volume_number — the catalogue and the reader read them with the request client';
  end if;
  select count(*) into n from library.feqh_books where series_id is not null;
  raise notice '_verify: 20261026_51 OK — feqh_books.series_id / volume_number in place (% book rows carry a series)', n;
end $$;
-- <<< verify:feqh_books_series

-- >>> verify:search_relevance — supabase/tests/rls/library_search_relevance.test.sql
-- 2026-10-26 — 20261026_52_library_search_relevance.sql (owner ٢٧٧ (أ): search
-- results by relevance in every section, on every page). Read-only, safe to
-- repeat; it calls none of the functions. Before the file runs this only
-- reports (the search route lists by id, as before); after, it raises when one
-- of the four windows is missing, lost its 4s limit or its relevance order, or
-- an API role can call it (three return server-only text).
do $$
declare
  fns constant text[] := array[
    'library.search_law_articles_relevance(text, integer, integer, text, text, text)',
    'library.search_principles_relevance(text, integer, integer, text, text, integer, text)',
    'library.search_feqh_relevance(text, integer, integer)',
    'library.search_decrees_relevance(text, integer, integer, text, text, text[])'];
  fn      text;
  cfg     text[];
  definer boolean;
  body    text;
  r       text;
  n       int := 0;
  missing text := '';
begin
  foreach fn in array fns loop
    if to_regprocedure(fn) is not null then n := n + 1; end if;
  end loop;
  if n = 0 then
    raise notice '_verify: 20261026_52 is not applied yet — search lists every section by id, as before; run SQL_batch_2026-10-26_owner_answers/52_BEFORE_DEPLOY_20261026_52_library_search_relevance.sql';
    return;
  end if;
  foreach fn in array fns loop
    if to_regprocedure(fn) is null then
      missing := missing || format(' %s is missing (that section lists by id);', fn);
      continue;
    end if;
    select p.proconfig, p.prosecdef, p.prosrc into cfg, definer, body from pg_proc p where p.oid = to_regprocedure(fn);
    if definer then
      missing := missing || format(' %s is SECURITY DEFINER;', fn);
    end if;
    if cfg is null or not ('statement_timeout=4s' = any (cfg)) or not ('search_path=""' = any (cfg)) then
      missing := missing || format(' %s: proconfig %s lacks statement_timeout=4s / search_path='''';', fn, coalesce(cfg::text, 'NULL'));
    end if;
    if body !~ 'ts_rank_cd' or body !~ 'order by o\.rank desc nulls last, o\.id' then
      missing := missing || format(' %s no longer orders by relevance;', fn);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, fn, 'EXECUTE') then
        missing := missing || format(' %s can EXECUTE %s;', r, fn);
      end if;
    end loop;
    if not has_function_privilege('service_role', fn, 'EXECUTE') then
      missing := missing || format(' service_role cannot EXECUTE %s (the search route calls it with the service role);', fn);
    end if;
  end loop;
  if missing <> '' then
    raise exception '_verify: 20261026_52 is broken (re-run 20261026_52) —%', missing;
  end if;
  raise notice '_verify: 20261026_52 OK — four relevance windows (laws, precedents, fiqh, orders): INVOKER, statement_timeout 4s, ts_rank_cd order, service_role only';
end $$;
-- <<< verify:search_relevance

-- >>> verify:tracking_links_v2 — supabase/tests/rls/tracking_links_v2.test.sql
-- 2026-10-26 — 20261026_62_tracking_links_v2.sql (D2, owner ٢٧٦). Read-only,
-- safe to repeat. Before _62 runs it only reports; after, it raises when the
-- lifetime / pause / wrong-count / epoch columns or the born, epoch, stage or
-- phone triggers are missing, the 'locked' pause is not allowed, the gate or
-- the unlock does not answer jsonb (state + unlock epoch), sessions can write
-- a state column directly, the phone digits or the unlock are callable by a
-- session, or the snapshot lost its state gate (20261025_32 re-run after
-- 20261026_62 puts the v1 snapshot back).
do $$
declare r text; c text;
begin
  if to_regclass('public.case_tracking_links') is null then
    raise notice '_verify: 20261026_62 waits for 20261025_32 (no case_tracking_links yet)';
    return;
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.case_tracking_links'::regclass
                  and attname = 'paused_reason' and not attisdropped) then
    raise notice '_verify: 20261026_62 is not applied yet — tracking links have no lifetime, no pause and no 4-digit check, and the new code shows every /track link as unavailable until it runs; run 62_BEFORE_DEPLOY_20261026_62_tracking_links_v2.sql';
    return;
  end if;
  foreach c in array array['lifetime', 'expires_at', 'stage_id', 'paused_at', 'failed_attempts', 'locked_until',
                           'wrong_total', 'unlock_epoch', 'paused_by'] loop
    if not exists (select 1 from pg_attribute where attrelid = 'public.case_tracking_links'::regclass and attname = c and not attisdropped) then
      raise exception '_verify: case_tracking_links.% is missing (re-run 20261026_62)', c;
    end if;
  end loop;
  foreach c in array array['trg_case_tracking_links_born:public.case_tracking_links',
                           'trg_case_tracking_links_epoch:public.case_tracking_links',
                           'trg_case_stages_end_tracking_links:public.case_stages',
                           'trg_lawyer_clients_tracking_phone:public.lawyer_clients',
                           'trg_profiles_tracking_phone:public.profiles',
                           'trg_service_requests_tracking_phone:public.service_requests'] loop
    if not exists (select 1 from pg_trigger where tgname = split_part(c, ':', 1)
                     and tgrelid = to_regclass(split_part(c, ':', 2)) and not tgisinternal) then
      raise exception '_verify: trigger % is missing — links could be born paused, keep old unlocks, or outlive their stage (re-run 20261026_62)', c;
    end if;
  end loop;
  if coalesce((select pg_get_constraintdef(oid) from pg_constraint
                where conrelid = 'public.case_tracking_links'::regclass and conname = 'case_tracking_links_paused_shape'), '')
       not like '%''locked''%' then
    raise exception '_verify: case_tracking_links_paused_shape does not allow the ''locked'' pause — 20 wrong tries would fail instead of pausing (re-run 20261026_62)';
  end if;
  foreach r in array array['public.case_tracking_gate(text)', 'public.case_tracking_unlock(text, text)'] loop
    if to_regprocedure(r) is null or pg_get_function_result(to_regprocedure(r)) is distinct from 'jsonb' then
      raise exception '_verify: % is missing or does not answer jsonb — the /track page shows every link as unavailable (re-run 20261026_62)', r;
    end if;
  end loop;
  foreach c in array array['lifetime', 'expires_at', 'stage_id', 'paused_at', 'paused_reason', 'failed_attempts', 'locked_until', 'token_hash',
                           'wrong_total', 'unlock_epoch', 'paused_by'] loop
    if has_column_privilege('authenticated', 'public.case_tracking_links', c, 'UPDATE') then
      raise exception '_verify: sessions can UPDATE case_tracking_links.% directly (re-run 20261026_62)', c;
    end if;
  end loop;
  foreach c in array array['wrong_total', 'unlock_epoch'] loop
    if has_column_privilege('authenticated', 'public.case_tracking_links', c, 'SELECT') then
      raise exception '_verify: sessions can read case_tracking_links.% (re-run 20261026_62)', c;
    end if;
  end loop;
  foreach r in array array['public.case_client_phone_last4(text)', 'public.case_tracking_gate(text)',
                           'public.case_tracking_unlock(text, text)', 'public.tracking_link_state(uuid)',
                           'public.tracking_link_may_resume(uuid, uuid)'] loop
    if to_regprocedure(r) is null or has_function_privilege('authenticated', r, 'EXECUTE') or has_function_privilege('anon', r, 'EXECUTE') then
      raise exception '_verify: % is missing or callable by sessions (re-run 20261026_62)', r;
    end if;
  end loop;
  if has_function_privilege('service_role', 'public.case_client_phone_last4(text)', 'EXECUTE') then
    raise exception '_verify: the service role can read the client''s phone digits (re-run 20261026_62)';
  end if;
  foreach r in array array['public.case_tracking_gate(text)', 'public.case_tracking_unlock(text, text)'] loop
    if not has_function_privilege('service_role', r, 'EXECUTE') then
      raise exception '_verify: service_role cannot EXECUTE % — every /track page fails (re-run 20261026_62)', r;
    end if;
  end loop;
  foreach r in array array['public.tracking_link_pause(uuid)', 'public.tracking_link_resume(uuid, text)',
                           'public.case_tracking_link_states(text)', 'public.case_tracking_has_phone(text)'] loop
    if to_regprocedure(r) is null or not has_function_privilege('authenticated', r, 'EXECUTE') or has_function_privilege('anon', r, 'EXECUTE') then
      raise exception '_verify: % is missing, not callable by sessions, or open to guests (re-run 20261026_62)', r;
    end if;
  end loop;
  if coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.case_tracking_snapshot(text)')), '')
       not like '%tracking_link_state(v_link.id)%' then
    raise exception '_verify: case_tracking_snapshot lost the pause / expiry gate — 20261025_32 was re-run after 20261026_62; re-run 20261026_62';
  end if;
  raise notice '_verify: 20261026_62 OK — tracking links: lifetimes (a stage link pauses with its stage), pause not delete, resume by maker or issuer (a manual pause: maker, pauser or lead), 4-digit unlock service-only with a pause at 20 wrong, unlock epoch on pause / resume / phone change, phone digits readable by no role, snapshot shows active links only';
end $$;
-- <<< verify:tracking_links_v2

-- >>> verify:branding_vault — supabase/tests/rls/branding_vault.test.sql
-- 2026-10-26 — 20261026_63_branding_vault.sql (D4, owner ٢٥٦) and the
-- hand-applied supabase/storage_policies_branding.sql. Read-only, safe to
-- repeat. Before 63 runs it only reports; after, it raises when RLS is off,
-- the policy set changed (a DELETE / ALL policy, or not exactly 3), guests
-- hold anything, sessions can write logo_path or the owner columns or delete
-- a vault, the two helpers are not definer / not callable by sessions /
-- callable by guests, or the bucket is public or accepts more than
-- png/jpeg/webp up to 1 MB. The four Storage policies are a manual step
-- (supabase_admin), so their absence is a WARNING.
do $$
declare r text; c text;
begin
  if to_regclass('public.branding_vaults') is null then
    raise notice '_verify: 20261026_63 is not applied yet — the letterhead pages show «يتطلب تحديث قاعدة البيانات» and save nothing; run 63_BEFORE_DEPLOY_20261026_63_branding_vault.sql, then 64_AFTER_63_storage_policies_branding.sql as supabase_admin';
    return;
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.branding_vaults'::regclass) then
    raise exception '_verify: RLS is off on branding_vaults (re-run 20261026_63)';
  end if;
  if (select count(*) from pg_policy where polrelid = 'public.branding_vaults'::regclass) <> 3
     or exists (select 1 from pg_policy where polrelid = 'public.branding_vaults'::regclass and polcmd in ('d', '*')) then
    raise exception '_verify: branding_vaults does not carry exactly the 3 policies of 20261026_63 (re-run 20261026_63)';
  end if;
  foreach c in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'public.branding_vaults', c) then
      raise exception '_verify: guests hold % on branding_vaults (re-run 20261026_63)', c;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.branding_vaults', 'DELETE') then
    raise exception '_verify: sessions can DELETE a branding vault (re-run 20261026_63)';
  end if;
  foreach c in array array['logo_path', 'lawyer_user_id', 'firm_id'] loop
    if has_column_privilege('authenticated', 'public.branding_vaults', c, 'UPDATE') then
      raise exception '_verify: sessions can UPDATE branding_vaults.% — a vault could point at another owner''s logo (re-run 20261026_63)', c;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.branding_vaults', 'logo_path', 'INSERT') then
    raise exception '_verify: sessions can INSERT branding_vaults.logo_path (re-run 20261026_63)';
  end if;
  foreach r in array array['public.can_manage_branding_vault(uuid, uuid)', 'public.can_manage_branding_object(text)'] loop
    if to_regprocedure(r) is null
       or not (select prosecdef from pg_proc where oid = to_regprocedure(r))
       or not has_function_privilege('authenticated', r, 'EXECUTE')
       or has_function_privilege('anon', r, 'EXECUTE') then
      raise exception '_verify: % is missing, not SECURITY DEFINER, not callable by sessions, or open to guests (re-run 20261026_63)', r;
    end if;
  end loop;
  if to_regclass('storage.buckets') is not null then
    if not exists (select 1 from storage.buckets where id = 'branding') then
      raise warning '_verify: 20261026_63 — the bucket «branding» is missing; logo uploads fail. Run 64_AFTER_63_storage_policies_branding.sql as supabase_admin.';
    elsif exists (select 1 from storage.buckets where id = 'branding'
                   and (public or coalesce(file_size_limit, 0) = 0 or file_size_limit > 1048576
                        or allowed_mime_types is null
                        or not (allowed_mime_types <@ array['image/png', 'image/jpeg', 'image/webp']))) then
      raise exception '_verify: bucket «branding» is public, has no 1 MB limit, or accepts more than png/jpeg/webp (re-run 20261026_63 or storage_policies_branding.sql)';
    end if;
  end if;
  if to_regclass('storage.objects') is not null
     and (select count(*) from pg_policy p
           where p.polrelid = 'storage.objects'::regclass
             and p.polname in ('branding select own', 'branding insert own', 'branding update own', 'branding delete own')
             and (coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), ''))
                 ~ 'can_manage_branding_object') <> 4 then
    raise warning '_verify: 20261026_63 — the four owner-only Storage policies of bucket «branding» are not all there. The app still works (its routes use the service role after an RLS check), but a session calling the Storage API directly is not confined. Run 64_AFTER_63_storage_policies_branding.sql as supabase_admin.';
  end if;
  raise notice '_verify: 20261026_63 OK — branding vaults: one lawyer or one firm per row, read/write by the lawyer or the firm''s owner / managing partner / office admin only, logo_path server-only, no session delete, private bucket branding (1 MB, png/jpeg/webp)';
end $$;
-- <<< verify:branding_vault

-- >>> verify:attachments_path_ownership — supabase/tests/rls/attachments_path_ownership.test.sql
-- 2026-10-26 — 20261026_65_attachments_path_ownership.sql (security review,
-- finding 1). Read-only, safe to repeat. Before 65 runs it only reports (the
-- hole is open); after, it raises when a session guard trigger is missing,
-- disabled, DEFINER or not the first BEFORE trigger, when attachments carries
-- any INSERT policy but 65's own, or when the helpers are missing / open to
-- guests. Rows written before 65 whose file is outside the writer's folder
-- are a WARNING (the routes no longer serve them; worth a look).
do $$
declare t text; first_before text; n int; r text;
begin
  if to_regprocedure('public.guard_attachment_session_writes()') is null then
    raise notice '_verify: 20261026_65 is not applied yet — a session can still register an attachments / contract_versions row pointing at another user''s file, which the download routes then sign with the service role. Run 65_BEFORE_DEPLOY_20261026_65_attachments_path_ownership.sql';
    return;
  end if;
  foreach t in array array['public.attachments', 'public.contract_versions'] loop
    if to_regclass(t) is null then continue; end if;
    select tg.tgname into first_before
      from pg_trigger tg
     where tg.tgrelid = t::regclass and not tg.tgisinternal and (tg.tgtype & 2) = 2 and tg.tgenabled <> 'D'
     order by tg.tgname limit 1;
    if first_before is distinct from (case t when 'public.attachments' then 'trg_00_attachments_session_guard'
                                             else 'trg_00_contract_versions_session_guard' end) then
      raise exception '_verify: the path-ownership guard on % is missing, disabled or not the first BEFORE trigger (first: %) (re-run 20261026_65)', t, first_before;
    end if;
  end loop;
  if exists (select 1 from pg_proc where proname in ('guard_attachment_session_writes', 'guard_contract_version_session_writes')
              and pronamespace = 'public'::regnamespace and prosecdef) then
    raise exception '_verify: a path-ownership guard is SECURITY DEFINER — it would let every session through (re-run 20261026_65)';
  end if;
  select count(*) into n from pg_policy where polrelid = 'public.attachments'::regclass and polcmd = 'a';
  if n <> 1 or not exists (select 1 from pg_policy where polrelid = 'public.attachments'::regclass
                            and polname = 'attachments insert own file on own request') then
    raise exception '_verify: public.attachments carries % INSERT policies — an old one is back (re-run 20261026_65)', n;
  end if;
  foreach r in array array['public.storage_path_in_folder(text, uuid)', 'public.can_attach_to_request(text)'] loop
    if to_regprocedure(r) is null
       or not has_function_privilege('authenticated', r, 'EXECUTE')
       or has_function_privilege('anon', r, 'EXECUTE') then
      raise exception '_verify: % is missing, not callable by sessions, or open to guests (re-run 20261026_65)', r;
    end if;
  end loop;
  -- After 20261026_72 the routes read the folder the file was written in
  -- (folder_owner_id): a document 70 moved to the firm owner, kept for the
  -- other party or left by a deleted uploader is NOT outside its folder.
  if exists (select 1 from pg_attribute where attrelid = 'public.attachments'::regclass
              and attname = 'folder_owner_id' and not attisdropped) then
    execute 'select count(*) from public.attachments a
              where not public.storage_path_in_folder(a.storage_path, coalesce(a.folder_owner_id, a.owner_user_id))' into n;
  else
    select count(*) into n from public.attachments a where not public.storage_path_in_folder(a.storage_path, a.owner_user_id);
  end if;
  if n > 0 then
    raise warning '_verify: 20261026_65 — % attachments row(s) point outside the folder they were written in; the download routes no longer serve them. List (after 72): select id, request_id, owner_user_id, folder_owner_id, storage_path, created_at from public.attachments where not public.storage_path_in_folder(storage_path, coalesce(folder_owner_id, owner_user_id));', n;
  end if;
  if to_regclass('public.contract_versions') is not null then
    if exists (select 1 from pg_attribute where attrelid = 'public.contract_versions'::regclass
                and attname = 'folder_owner_id' and not attisdropped) then
      execute 'select count(*) from public.contract_versions v
                where not public.storage_path_in_folder(v.storage_path, coalesce(v.folder_owner_id, v.uploaded_by))' into n;
    else
      select count(*) into n from public.contract_versions v where not public.storage_path_in_folder(v.storage_path, v.uploaded_by);
    end if;
    if n > 0 then
      raise warning '_verify: 20261026_65 — % contract_versions row(s) point outside the folder they were written in (before 72: or the uploader''s account is gone); the download routes no longer serve them.', n;
    end if;
  end if;
  raise notice '_verify: 20261026_65 OK — attachments / contract_versions written by a session stay in the writer''s own folder, attachments only on a request the caller filed or is assigned to, file / uploader / request fixed after insert';
end $$;
-- <<< verify:attachments_path_ownership

-- >>> verify:document_shares_path_ownership — supabase/tests/rls/document_shares_path_ownership.test.sql
-- 2026-10-26 — 20261026_66_document_shares_path_ownership.sql (security
-- review, the document_shares half of finding 1). Read-only, safe to repeat.
-- Before 66 runs it only reports (the hole is open); after, it raises when the
-- session guard is missing, disabled, DEFINER or not the first BEFORE trigger,
-- when the FOR ALL owner_write policy is back or document_shares carries any
-- INSERT policy but 66's own, when can_share_attachment is missing / open to
-- guests, or when a session can write lawyer_profiles.licence_image_path.
-- Live shares that fail the rule are a WARNING (most likely a forged row).
do $$
declare first_before text; n int; r text;
begin
  if to_regclass('public.document_shares') is null then
    raise notice '_verify: 20261026_66 — public.document_shares does not exist here; nothing to check';
    return;
  end if;
  if to_regprocedure('public.guard_document_share_session_writes()') is null then
    raise notice '_verify: 20261026_66 is not applied yet — a session can still insert a document_shares row with any document_path, which /api/v1/share/[token]/verify signs with the service role. Run 66_NOW_20261026_66_document_shares_path_ownership.sql';
    return;
  end if;
  select tg.tgname into first_before
    from pg_trigger tg
   where tg.tgrelid = 'public.document_shares'::regclass and not tg.tgisinternal and (tg.tgtype & 2) = 2 and tg.tgenabled <> 'D'
   order by tg.tgname limit 1;
  if first_before is distinct from 'trg_00_document_shares_session_guard' then
    raise exception '_verify: the share guard on public.document_shares is missing, disabled or not the first BEFORE trigger (first: %) (re-run 20261026_66)', first_before;
  end if;
  if (select prosecdef from pg_proc where oid = 'public.guard_document_share_session_writes()'::regprocedure) then
    raise exception '_verify: the share guard is SECURITY DEFINER — it would let every session through (re-run 20261026_66)';
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.document_shares'::regclass and polname = 'document_shares_owner_write') then
    raise exception '_verify: the FOR ALL policy document_shares_owner_write is back on public.document_shares (re-run 20261026_66)';
  end if;
  select count(*) into n from pg_policy where polrelid = 'public.document_shares'::regclass and polcmd = 'a';
  if n <> 1 or not exists (select 1 from pg_policy where polrelid = 'public.document_shares'::regclass
                            and polname = 'document_shares insert own share of own file') then
    raise exception '_verify: public.document_shares carries % INSERT policies — an old one is back (re-run 20261026_66)', n;
  end if;
  r := 'public.can_share_attachment(text, text)';
  if to_regprocedure(r) is null
     or not (select prosecdef from pg_proc where oid = to_regprocedure(r))
     or not has_function_privilege('authenticated', r, 'EXECUTE')
     or has_function_privilege('anon', r, 'EXECUTE') then
    raise exception '_verify: % is missing, not DEFINER, not callable by sessions, or open to guests (re-run 20261026_66)', r;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'lawyer_profiles' and column_name = 'licence_image_path') then
    foreach r in array array['anon', 'authenticated'] loop
      if has_column_privilege(r, 'public.lawyer_profiles', 'licence_image_path', 'INSERT, UPDATE') then
        raise exception '_verify: % can write lawyer_profiles.licence_image_path — the admin queue signs it with the service role (re-run 20261016_10, then 20261019_20)', r;
      end if;
    end loop;
  end if;
  -- the folder the file was written in (folder_owner_id, 20261026_72) once it is recorded
  execute format(
    'select count(*)
       from public.document_shares s
      where (s.expires_at is null or s.expires_at > now())
        and not exists (select 1 from public.attachments a
                         where a.id::text = s.document_id
                           and a.storage_path = s.document_path
                           and a.owner_user_id = s.owner_id
                           and a.deleted_at is null
                           and public.storage_path_in_folder(a.storage_path, %s))',
    case when exists (select 1 from pg_attribute where attrelid = 'public.attachments'::regclass
                       and attname = 'folder_owner_id' and not attisdropped)
         then 'coalesce(a.folder_owner_id, a.owner_user_id)' else 'a.owner_user_id' end)
    into n;
  if n > 0 then
    raise warning '_verify: 20261026_66 — % live document_shares row(s) do not point at a live document of their own owner, in his folder (most likely forged; the deployed verify route refuses them). List: select s.id, s.owner_id, s.document_id, s.document_path, s.created_at, s.expires_at from public.document_shares s where (s.expires_at is null or s.expires_at > now()) and not exists (select 1 from public.attachments a where a.id::text = s.document_id and a.storage_path = s.document_path and a.owner_user_id = s.owner_id and a.deleted_at is null and public.storage_path_in_folder(a.storage_path, a.owner_user_id));', n;
  end if;
  raise notice '_verify: 20261026_66 OK — document_shares written by a session: own share of an own live document in its own folder, hash-only, owner / document / file / token fixed; licence_image_path not writable by a session';
end $$;
-- <<< verify:document_shares_path_ownership

-- >>> verify:account_deletion — supabase/tests/rls/account_deletion.test.sql
-- 2026-10-26 — 20261026_70_account_deletion.sql (D6, owner ٢٩٨: 60-day freeze
-- then purge; a firm member's case files, office notes and client documents
-- move to the firm owner, never deleted). Read-only, safe to repeat. NOTICE
-- while the file has not run (the code keeps the old behaviour: no
-- self-service deletion, the admin «حذف نهائي» deletes at once). RAISES when
-- it ran only partly or a guard was dropped since (a schema restore — re-run
-- 20261026_70). Also NOTICEs a key that blocks deleteUser, and any CASCADE key
-- from a table with a firm_id that transfer_firm_assets does not move.
do $$
declare
  fix     constant text := 'run SQL_batch_2026-10-26_owner_answers/70_BEFORE_DEPLOY_20261026_70_account_deletion.sql again';
  missing text := '';
  r       text;
  p       text;
  n       int;
  rec     record;
begin
  if to_regclass('public.account_deletion_requests') is null then
    raise notice '_verify: 20261026_70 is not applied yet — no self-service account deletion; the admin «حذف نهائي» still deletes at once and a firm member''s rows go with his account. Run 70_BEFORE_DEPLOY_20261026_70_account_deletion.sql before deploying D6';
    return;
  end if;
  if coalesce(obj_description('public.account_deletion_requests'::regclass, 'pg_class'), '') not like '%20261026_70%' then
    missing := missing || ' account_deletion_requests has lost its 20261026_70 comment;';
  end if;
  if to_regclass('public.firm_asset_transfers') is null then
    missing := missing || ' public.firm_asset_transfers is missing;';
  elsif not coalesce((select relrowsecurity from pg_class where oid = 'public.firm_asset_transfers'::regclass), false) then
    missing := missing || ' RLS is off on firm_asset_transfers;';
  end if;
  if not coalesce((select relrowsecurity from pg_class where oid = 'public.account_deletion_requests'::regclass), false) then
    missing := missing || ' RLS is off on account_deletion_requests;';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if not exists (select 1 from pg_roles where rolname = r) then continue; end if;
    foreach p in array array['INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege(r, 'public.account_deletion_requests', p) then
        missing := missing || format(' %s holds %s on account_deletion_requests;', r, p);
      end if;
    end loop;
  end loop;
  if to_regprocedure('public.transfer_firm_assets(uuid,uuid,text,boolean)') is null
     or to_regprocedure('public.account_purge_prepare(uuid)') is null
     or to_regprocedure('public.request_account_deletion(text)') is null
     or to_regprocedure('public.cancel_account_deletion()') is null then
    missing := missing || ' a D6 function is missing;';
  elsif exists (select 1 from pg_roles where rolname = 'authenticated')
        and (has_function_privilege('authenticated', 'public.transfer_firm_assets(uuid,uuid,text,boolean)', 'EXECUTE')
          or has_function_privilege('authenticated', 'public.account_purge_prepare(uuid)', 'EXECUTE')) then
    missing := missing || ' authenticated may execute a service-role D6 function;';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass
                  and tgname = 'trg_auth_users_account_keep_rules' and not tgisinternal and tgenabled <> 'D') then
    missing := missing || ' the keep-rules trigger on auth.users is missing or disabled (a deleted member would take the firm''s rows with him);';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.firm_members'::regclass
                  and tgname = 'trg_firm_members_removed_transfer' and not tgisinternal and tgenabled <> 'D') then
    missing := missing || ' the member-removal transfer trigger on firm_members is missing or disabled;';
  end if;
  if to_regclass('public.lawyer_profiles') is not null
     and not exists (select 1 from pg_trigger where tgrelid = 'public.lawyer_profiles'::regclass
                      and tgname = 'trg_lawyer_profiles_account_frozen_unlisted' and not tgisinternal) then
    missing := missing || ' lawyer_profiles has no frozen-account unlisting trigger;';
  end if;
  if to_regclass('public.entitlement_requests') is not null and exists (
       select 1 from pg_constraint con
         join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
        where con.conrelid = 'public.entitlement_requests'::regclass and con.contype = 'f'
          and a.attname = 'decided_by' and con.confdeltype <> 'n') then
    missing := missing || ' entitlement_requests.decided_by blocks account deletion again;';
  end if;
  -- the 2026-10-26 review fixes: the self-only cancel, the dry-run prepare
  -- with the after-delete file list, and the Storage read guard's helper
  if to_regprocedure('public.account_deletion_close(uuid,uuid)') is not null
     or to_regprocedure('public.account_keep_rules(uuid)') is not null
     or to_regprocedure('public.account_deletion_close(uuid,uuid,boolean)') is null
     or to_regprocedure('public.account_purge_storage_paths(uuid)') is null then
    missing := missing || ' an older 20261026_70 is applied (self-cancelable admin freezes, moves before the delete) — the 2026-10-26 review version is not;';
  elsif exists (select 1 from pg_roles where rolname = 'authenticated')
        and has_function_privilege('authenticated', 'public.account_purge_storage_paths(uuid)', 'EXECUTE') then
    missing := missing || ' authenticated may execute account_purge_storage_paths;';
  end if;
  if to_regprocedure('public.storage_object_held_by_other(text)') is null then
    missing := missing || ' storage_object_held_by_other is missing;';
  elsif exists (select 1 from pg_roles where rolname = 'authenticated')
        and not has_function_privilege('authenticated', 'public.storage_object_held_by_other(text)', 'EXECUTE') then
    missing := missing || ' authenticated cannot execute storage_object_held_by_other (every documents read would fail once 71 runs);';
  end if;
  if missing <> '' then
    raise exception '_verify: 20261026_70 —% %', missing, fix;
  end if;

  -- A NO ACTION / RESTRICT key to auth.users or profiles makes deleteUser
  -- fail; the purge then marks that account blocked.
  for rec in
    select format('%s.%s', con.conrelid::regclass, a.attname) as k
      from pg_constraint con
      join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
     where con.contype = 'f' and con.confdeltype in ('a', 'r')
       and con.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
  loop
    raise notice '_verify: 20261026_70 — % refuses account deletion (NO ACTION / RESTRICT); the purge marks such accounts blocked', rec.k;
  end loop;
  -- A CASCADE key on a table with a firm_id that is not in the transfer list.
  for rec in
    select distinct format('%s.%s', con.conrelid::regclass, a.attname) as k
      from pg_constraint con
      join pg_class c on c.oid = con.conrelid
      join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
      join pg_attribute a on a.attrelid = con.conrelid and a.attnum = any (con.conkey)
     where con.contype = 'f' and con.confdeltype = 'c'
       and con.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and exists (select 1 from pg_attribute fa
                    where fa.attrelid = con.conrelid and fa.attname = 'firm_id' and not fa.attisdropped)
       and not exists (select 1 from public.firm_asset_specs() s where s.tbl = c.relname and s.col = a.attname)
       and c.relname not in ('firm_members', 'case_team_members')
  loop
    raise notice '_verify: 20261026_70 — % CASCADEs with the account but transfer_firm_assets does not move it; add it to firm_asset_specs() if it is a firm asset', rec.k;
  end loop;

  select count(*) into n from public.account_deletion_requests where status in ('requested', 'purging', 'blocked');
  raise notice '_verify: 20261026_70 OK — account deletion: 60-day freeze, keep rules on auth.users delete, member removal moves firm rows to the owner; % active request(s), % blocked',
    n, (select count(*) from public.account_deletion_requests where status = 'blocked');
end $$;
-- <<< verify:account_deletion

-- >>> verify:storage_documents_read_guard — supabase/tests/rls/account_deletion.test.sql (T15)
-- 2026-10-26 — SQL_batch_2026-10-26_owner_answers/71_AFTER_70_storage_policies_documents_select.sql
-- (= supabase/storage_policies_documents.sql), run as supabase_admin after
-- 20261026_70. The documents bucket's owner-only SELECT policy must call
-- public.storage_object_held_by_other(name), or a removed firm member still
-- downloads the firm files he uploaded straight from the Storage API. Read-only.
-- NOTICE while 20261026_70 has not run; RAISES once it has and the policy
-- lacks the guard — 71 not run yet, or 17 run again after it.
do $$
declare
  n_sel   int;
  n_guard int;
begin
  if to_regprocedure('public.storage_object_held_by_other(text)') is null then
    raise notice '_verify: 71_AFTER_70 — 20261026_70 is not applied yet; "documents select own" carries no held-by-other guard until 70 and then 71 run';
    return;
  end if;
  if to_regclass('storage.objects') is null then
    raise exception '_verify: 71_AFTER_70 — storage.objects is not visible, the documents read guard cannot be checked';
  end if;
  -- by content, never by name (the Dashboard suffixes names): every
  -- permissive SELECT policy that can match the documents bucket
  select count(*),
         count(*) filter (where coalesce(pg_get_expr(p.polqual, p.polrelid), '') like '%storage_object_held_by_other(name)%')
    into n_sel, n_guard
    from pg_policy p
   where p.polrelid = 'storage.objects'::regclass and p.polcmd = 'r' and p.polpermissive
     and coalesce(pg_get_expr(p.polqual, p.polrelid), '') like '%documents%';
  if n_sel = 0 or n_guard <> n_sel then
    raise exception '_verify: 71_AFTER_70 — % of % documents SELECT policies call storage_object_held_by_other: a removed firm member can still read the firm files left in his folder. Run SQL_batch_2026-10-26_owner_answers/71_AFTER_70_storage_policies_documents_select.sql as supabase_admin (and never 17 after it)', n_guard, n_sel;
  end if;
  raise notice '_verify: 71_AFTER_70 OK — the documents SELECT policy refuses objects whose row belongs to someone else';
end $$;
-- <<< verify:storage_documents_read_guard

-- >>> verify:file_folder_owner — supabase/tests/rls/batch_2026_10_26_integration.test.sql
-- 2026-10-26 — 20261026_72_file_folder_owner.sql (where 65/66 meet 70/71):
-- attachments / contract_versions keep the folder their file was written in,
-- so a document 70 moves to the firm owner (or keeps for the other party, or
-- whose uploader is deleted) is still served by the routes, and a session
-- cannot register a path another account's row holds. Read-only, safe to
-- repeat. NOTICE while 72 has not run (the deployed routes select
-- folder_owner_id and fail every file download until it runs: run 72 BEFORE
-- the deploy). RAISES when it ran but a trigger is missing / disabled /
-- DEFINER / not right after 65's guard, when 66 was re-run after it
-- (can_share_attachment without folder_owner_id), when a row in its owner's
-- folder has no folder_owner_id, or when 70's movers are owned by a role the
-- path guards do not trust.
do $$
declare
  t text; pos int; expect text; n int; rec record;
begin
  -- 70's movers pass 65 / 72 only as postgres / supabase_admin: inside a
  -- SECURITY DEFINER function current_user is its owner.
  for rec in
    select p.oid::regprocedure::text as f, pg_get_userbyid(p.proowner) as o, p.prosecdef as d
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('transfer_firm_assets', 'account_keep_rules', 'account_delete_keep_rules', 'firm_member_removed_transfer')
  loop
    if not rec.d or rec.o not in ('postgres', 'supabase_admin') then
      raise exception '_verify: 20261026_70 — % is owned by % (definer: %): the path guards of 65 / 72 refuse its moves, member removals keep the files with the member and purges end blocked (re-run 20261026_70 as postgres)', rec.f, rec.o, rec.d;
    end if;
  end loop;

  if to_regprocedure('public.stamp_attachment_folder_owner()') is null then
    if to_regprocedure('public.guard_attachment_session_writes()') is null then
      raise notice '_verify: 20261026_72 waits for 20261026_65';
    else
      raise notice '_verify: 20261026_72 is not applied yet — the deployed download / ZIP / share routes read attachments.folder_owner_id and fail until it runs, and a document 70 moves to the firm owner cannot be served. Run 72_BEFORE_DEPLOY_20261026_72_file_folder_owner.sql BEFORE the deploy';
    end if;
    return;
  end if;
  foreach t in array array['public.attachments', 'public.contract_versions'] loop
    expect := case t when 'public.attachments' then 'trg_01_attachments_folder_owner' else 'trg_01_contract_versions_folder_owner' end;
    select s.p into pos from (
      select row_number() over (order by tg.tgname) as p, tg.tgname
        from pg_trigger tg
       where tg.tgrelid = t::regclass and not tg.tgisinternal and (tg.tgtype & 2) = 2 and tg.tgenabled <> 'D') s
     where s.tgname = expect;
    if pos is distinct from 2 then
      raise exception '_verify: 20261026_72 — % is missing, disabled or not right after 65''s guard on % (position %) (re-run 20261026_72)', expect, t, pos;
    end if;
  end loop;
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
              and proname in ('stamp_attachment_folder_owner', 'stamp_contract_version_folder_owner')) then
    raise exception '_verify: 20261026_72 — a folder-owner trigger is SECURITY DEFINER (re-run 20261026_72)';
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.attachments'::regclass and conname = 'attachments_folder_owner_check')
     or not exists (select 1 from pg_constraint where conrelid = 'public.contract_versions'::regclass and conname = 'contract_versions_folder_owner_check') then
    raise exception '_verify: 20261026_72 — a folder_owner_id CHECK is missing (re-run 20261026_72)';
  end if;
  if to_regprocedure('public.can_share_attachment(text, text)') is not null
     and position('folder_owner_id' in (select prosrc from pg_proc where oid = 'public.can_share_attachment(text, text)'::regprocedure)) = 0 then
    raise exception '_verify: 20261026_72 — can_share_attachment does not read folder_owner_id: 20261026_66 was re-run after 72, and a firm owner cannot share an inherited document (re-run 20261026_72)';
  end if;
  foreach t in array array['public.attachments', 'public.contract_versions'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated')
       and not has_column_privilege('authenticated', t, 'folder_owner_id', 'SELECT') then
      raise exception '_verify: 20261026_72 — authenticated cannot SELECT %.folder_owner_id: the ZIP / contract-version / copy / share routes read it through the session client and fail every download (grant it)', t;
    end if;
  end loop;
  execute 'select count(*) from public.attachments where folder_owner_id is null and public.storage_path_in_folder(storage_path, owner_user_id)' into n;
  if n > 0 then
    raise exception '_verify: 20261026_72 — % attachments row(s) in their owner''s folder have no folder_owner_id (re-run 20261026_72)', n;
  end if;
  execute 'select count(*) from public.contract_versions where folder_owner_id is null and public.storage_path_in_folder(storage_path, uploaded_by)' into n;
  if n > 0 then
    raise exception '_verify: 20261026_72 — % contract_versions row(s) in their uploader''s folder have no folder_owner_id (re-run 20261026_72)', n;
  end if;
  raise notice '_verify: 20261026_72 OK — attachments / contract_versions keep the folder their file was written in; moved, kept and orphaned-uploader files stay servable; a session cannot register a path another account''s row holds; 70''s movers owned by a trusted role';
end $$;
-- <<< verify:file_folder_owner

-- >>> verify:ai_runs — supabase/tests/rls/ai_runs.test.sql
-- 2026-10-27 — 20261027_10_ai_runs.sql (AI services wave 0). Read-only, safe to
-- repeat. Before 20261027_10 runs it only reports; after, it raises when a
-- session could write runs or move points, or a function lost its settings.
do $$
declare fn text; role_name text; col text; fn_owner text;
begin
  if to_regclass('public.ai_runs') is null then
    raise notice '_verify: 20261027_10 is not applied yet — no AI runs table'; return;
  end if;
  foreach fn in array array[
    'public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)',
    'public.ai_fail_run(uuid,text,text)', 'public.ai_sweep_runs()', 'public.ai_runs_retention()'] loop
    if to_regprocedure(fn) is null then
      raise exception '_verify: 20261027_10 — % is missing (re-run 20261027_10)', fn;
    end if;
    if not exists (select 1 from pg_proc where oid = to_regprocedure(fn) and prosecdef and proconfig @> array['search_path=""']) then
      raise exception '_verify: 20261027_10 — % is not SECURITY DEFINER with search_path '''' (re-run 20261027_10)', fn;
    end if;
    foreach role_name in array array['anon','authenticated'] loop
      if exists (select 1 from pg_roles where rolname = role_name) and has_function_privilege(role_name, fn, 'EXECUTE') then
        raise exception '_verify: 20261027_10 — % can EXECUTE % (re-run 20261027_10)', role_name, fn;
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') and not has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '_verify: 20261027_10 — service_role cannot EXECUTE %: every AI run fails (re-run 20261027_10)', fn;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.ai_runs'::regclass) then
    raise exception '_verify: 20261027_10 — RLS is off on public.ai_runs (re-run 20261027_10)';
  end if;
  foreach role_name in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name)
       and (has_table_privilege(role_name, 'public.ai_runs', 'INSERT') or has_table_privilege(role_name, 'public.ai_runs', 'UPDATE')
            or has_table_privilege(role_name, 'public.ai_runs', 'DELETE')) then
      raise exception '_verify: 20261027_10 — % can write public.ai_runs (re-run 20261027_10)', role_name;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    foreach col in array array['input','usage','model','source_ids','error_message'] loop
      if has_column_privilege('authenticated', 'public.ai_runs', col, 'SELECT') then
        raise exception '_verify: 20261027_10 — authenticated can read ai_runs.% (re-run 20261027_10)', col;
      end if;
    end loop;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'points_ledger_reason_check'
                  and conrelid = 'public.points_ledger'::regclass
                  and pg_get_constraintdef(oid) like '%usage_refund%') then
    raise exception '_verify: 20261027_10 — points_ledger_reason_check does not allow usage_refund: every AI refund fails (re-run 20261027_10)';
  end if;
  -- ai_start_run / ai_fail_run run as their owner: the owner must be able to
  -- run debit_points (service_role only), or every charged run fails 42501.
  foreach fn in array array['public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)',
                            'public.ai_fail_run(uuid,text,text)'] loop
    select pg_get_userbyid(proowner) into fn_owner from pg_proc where oid = to_regprocedure(fn);
    if fn_owner is null or not has_function_privilege(fn_owner, 'public.debit_points(uuid,int,text,text)', 'EXECUTE') then
      raise exception '_verify: 20261027_10 — %, the owner of %, cannot EXECUTE debit_points — every charged AI run fails; give them the same owner', coalesce(fn_owner, '(missing)'), fn;
    end if;
  end loop;
  raise notice '_verify: 20261027_10 OK — ai_runs own-row read without input / usage; only the server starts, fails, sweeps and clears runs; refunds allowed in the ledger';
end $$;
-- <<< verify:ai_runs
-- >>> verify:accounts_firms_owner_answers — supabase/tests/rls/accounts_firms_owner_answers.test.sql
-- 20261030_12 (owner answers ٣٠٧–٣١٣). Before it runs it only reports; after,
-- it raises when a note lost its original author, 20261026_70 was re-run over
-- it (the consulting-office rule ٣١٢ is gone), or the invoice guard is off.
do $$
declare t text; n bigint;
begin
  if to_regprocedure('public.account_deletion_owner_block()') is null then
    raise notice '_verify: 20261030_12 is not applied yet — no original_author_id / consulting-office rule / invoice guard'; return;
  end if;
  foreach t in array array['case_notes', 'dashboard_notes', 'lawyer_client_notes', 'consultation_notes'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    if not exists (select 1 from pg_attribute where attrelid = to_regclass('public.' || t) and attname = 'original_author_id' and not attisdropped) then
      raise exception '_verify: 20261030_12 — public.%.original_author_id is missing (re-run 20261030_12)', t;
    end if;
    execute format('select count(*) from public.%I where original_author_id is null', t) into n;
    if n > 0 then
      raise exception '_verify: 20261030_12 — % row(s) of public.% have no original author (re-run 20261030_12)', n, t;
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = to_regclass('public.' || t) and tgname = 'trg_note_original_author'
                    and not tgisinternal and tgenabled <> 'D') then
      raise exception '_verify: 20261030_12 — public.% has no original-author trigger (re-run 20261030_12)', t;
    end if;
  end loop;
  if not exists (select 1 from public.firm_asset_specs() s where s.tbl = 'hearings' and s.extra like '%firm_court_rows_stay_with_member%')
     or position('nzamy.firm_transfer_reason' in pg_get_functiondef('public.firm_member_removed_transfer()'::regprocedure)) = 0 then
    raise exception '_verify: 20261030_12 — the consulting-office rule (٣١٢) is gone: 20261026_70 was re-run after it (re-run 20261030_12)';
  end if;
  if to_regclass('public.payment_orders') is not null and not exists (
       select 1 from pg_trigger where tgrelid = 'public.payment_orders'::regclass
          and tgname = 'trg_payment_orders_keep_tax_invoice' and not tgisinternal and tgenabled <> 'D') then
    raise exception '_verify: 20261030_12 — the tax-invoice guard on payment_orders is missing (re-run 20261030_12)';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and not has_function_privilege('authenticated', 'public.account_deletion_owner_block()', 'EXECUTE') then
    raise exception '_verify: 20261030_12 — authenticated cannot ask its own deletion block (re-run 20261030_12)';
  end if;
  raise notice '_verify: 20261030_12 OK — notes keep their original author; a consulting office keeps a removed lawyer''s court rows with him; tax invoices never deleted';
end $$;
-- <<< verify:accounts_firms_owner_answers
-- >>> verify:invoice_collections — supabase/tests/rls/invoice_collections.test.sql
-- 2026-10-30 — 20261030_10_invoice_collections_atomic.sql (owner handoff
-- CODE-F02 / LIVE-F36). Read-only, safe to repeat. Before 20261030_10 runs it
-- only reports; after, it raises when a signed-in session could record a
-- payment or write the ledger, or the function lost its settings.
do $$
declare fn constant text := 'public.record_invoice_collection(text,uuid,bigint,text,bigint,text)'; role_name text;
begin
  if to_regclass('public.invoice_collections') is null then
    raise notice '_verify: 20261030_10 is not applied yet — invoice payments are still stored by overwrite'; return;
  end if;
  if to_regprocedure(fn) is null then
    raise exception '_verify: 20261030_10 — % is missing (re-run 20261030_10)', fn;
  end if;
  if not exists (select 1 from pg_proc where oid = to_regprocedure(fn) and prosecdef and proconfig @> array['search_path=""']) then
    raise exception '_verify: 20261030_10 — % is not SECURITY DEFINER with search_path '''' (re-run 20261030_10)', fn;
  end if;
  foreach role_name in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      if has_function_privilege(role_name, fn, 'EXECUTE') then
        raise exception '_verify: 20261030_10 — % can EXECUTE % (re-run 20261030_10)', role_name, fn;
      end if;
      if has_table_privilege(role_name, 'public.invoice_collections', 'INSERT')
         or has_table_privilege(role_name, 'public.invoice_collections', 'UPDATE')
         or has_table_privilege(role_name, 'public.invoice_collections', 'DELETE') then
        raise exception '_verify: 20261030_10 — % can write public.invoice_collections (re-run 20261030_10)', role_name;
      end if;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') and not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '_verify: 20261030_10 — service_role cannot EXECUTE %: every payment the lawyer records answers 503 (re-run 20261030_10)', fn;
  end if;
  if not exists (select 1 from pg_class where oid = 'public.invoice_collections'::regclass and relrowsecurity) then
    raise exception '_verify: 20261030_10 — RLS is off on public.invoice_collections (re-run 20261030_10)';
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'invoice_collections_idempotency_key_key') then
    raise exception '_verify: 20261030_10 — the idempotency key is not UNIQUE: a retried form could book a payment twice (re-run 20261030_10)';
  end if;
  raise notice '_verify: 20261030_10 OK — invoice payments are added under a lock, stale forms and overpayments refused, ledger server-only';
end $$;
-- <<< verify:invoice_collections
-- >>> verify:create_lawyer_invoice — supabase/tests/rls/create_lawyer_invoice.test.sql
-- 2026-10-30 — 20261030_20_create_invoice_atomic.sql (owner handoff CODE-F22 /
-- CODE-F21). Read-only, safe to repeat. Before 20261030_20 runs it only
-- reports; after, it raises when a signed-in session could issue an invoice or
-- the one-invoice-per-form key is gone.
do $$
declare fn constant text := 'public.create_lawyer_invoice(uuid,text,bigint,text,text,uuid,text,text,text,text,text)'; role_name text;
begin
  if to_regprocedure(fn) is null then
    raise notice '_verify: 20261030_20 is not applied yet — invoices are still issued as two separate writes'; return;
  end if;
  if not exists (select 1 from pg_proc where oid = to_regprocedure(fn) and prosecdef and proconfig @> array['search_path=""']) then
    raise exception '_verify: 20261030_20 — % is not SECURITY DEFINER with search_path '''' (re-run 20261030_20)', fn;
  end if;
  foreach role_name in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) and has_function_privilege(role_name, fn, 'EXECUTE') then
      raise exception '_verify: 20261030_20 — % can EXECUTE % (re-run 20261030_20)', role_name, fn;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') and not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '_verify: 20261030_20 — service_role cannot EXECUTE %: every new invoice answers 503 (re-run 20261030_20)', fn;
  end if;
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'payments_create_key_key') then
    raise exception '_verify: 20261030_20 — payments_create_key_key is missing: a retried form could issue a second invoice (re-run 20261030_20)';
  end if;
  raise notice '_verify: 20261030_20 OK — one invoice per form, issued in one transaction after the ownership checks; server only';
end $$;
-- <<< verify:create_lawyer_invoice

-- >>> verify:pricing_owner_package
-- 2026-10-30 — 20261030_16_pricing_owner_package.sql (owner answers ٢٩٩–٣٠٦).
-- Read-only, safe to repeat. While ind-ai still lists 39 a month the file has
-- not run: it only reports. After, it raises when a plan row's prices are not
-- the price book's (src/lib/pricing/priceBook.ts) or NEWCLIENT lost its stamp.
do $$
declare bad text; l14 boolean;
begin
  if to_regclass('public.subscription_plans') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'subscription_plans' and column_name = 'price_quarterly') then
    raise notice '_verify: 20261030_16 — subscription_plans has no price_quarterly yet (20261026_10 first)'; return;
  end if;
  -- 20261204_20 (batch l14) gives lawyer-pro («إدارة المكتب») its quarterly
  -- 1,200 and half-yearly 2,190; once that file ran (its lawyer-bundle row
  -- exists) those are the book's, before it they are still null.
  l14 := exists (select 1 from public.subscription_plans where id = 'lawyer-bundle');
  if exists (select 1 from public.subscription_plans where id = 'ind-ai' and price_monthly = 39) then
    raise notice '_verify: 20261030_16 is not applied yet — ind-ai still lists 39 a month (the admin MRR reads the old price; checkout charges the book)'; return;
  end if;
  -- 20270112_10 (owner v6, 13 Dec 2026) moves ind-ai's yearly 249 to 365 before
  -- VAT; until it runs the row still holds 249 (checked by verify:owner_ind_ai_365).
  select string_agg(p.id, ', ') into bad
    from public.subscription_plans p
    join (values
      ('ind-ai',                 29::numeric,  79::numeric,  149::numeric,
       case when exists (select 1 from public.subscription_plans where id = 'ind-ai' and price_yearly = 249)
            then 249::numeric else 365::numeric end),
      ('ind-preventive',         149,          null,         null,          1490),
      ('ind-litigation',         399,          null,         null,          3990),
      ('lawyer-pro',             399,          case when l14 then 1200::numeric end, case when l14 then 2190::numeric end, 3990),
      ('consultant-independent', 399,          null,         null,          3990),
      ('firm-basic',             990,          2990,         5490,          9900),
      ('firm-enterprise',        1490,         4490,         8190,          14900)
    ) as v(id, m, q, h, y) on v.id = p.id
   where (p.price_monthly, p.price_quarterly, p.price_semiannual, p.price_yearly)
         is distinct from (v.m, v.q, v.h, v.y);
  if bad is not null then
    raise exception '_verify: 20261030_16 — the subscription_plans prices of % are not the price book''s (re-run 20261030_16, then 20261204_20 if it ran)', bad;
  end if;
  -- Since 20261103_21 (metadata.first_order_rule = '20261103_21') the flag is
  -- the admin coupons page's: an un-ticked NEWCLIENT is a legitimate state
  -- there, checked by verify:s6_newclient_flag instead.
  if exists (select 1 from public.coupons where upper(code) = 'NEWCLIENT'
                and coalesce(metadata->>'first_paid_order_only', '') <> 'true'
                and coalesce(metadata->>'first_order_rule', '') <> '20261103_21') then
    raise exception '_verify: 20261030_16 — NEWCLIENT is not stamped first_paid_order_only (run 20261103_21_newclient_first_order_flag.sql, BEFORE the deploy)';
  end if;
  raise notice '_verify: 20261030_16 OK — subscription_plans holds the price book''s prices; NEWCLIENT is first-paid-order only (or, after 20261103_21, as an admin set it)';
end $$;
-- <<< verify:pricing_owner_package
-- >>> verify:library_activity_monitor
-- 2026-10-31 — 20261031_10_library_activity_monitor.sql («نشاط المكتبة»).
-- Before it runs it only reports; after, it checks the settings row, the one
-- overload of library_read_quota_hit, and that no session role reaches the
-- new tables or functions.
do $$
declare t text; f text;
begin
  if to_regclass('public.library_monitor_settings') is null then
    raise notice '_verify: 20261031_10 is not applied yet — no library activity monitor (caps stay the app constants)'; return;
  end if;
  if (select count(*) from public.library_monitor_settings) <> 1 then
    raise exception '_verify: 20261031_10 — library_monitor_settings must hold exactly one row (re-run 20261031_10)';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'library_read_quota_hit') <> 1 then
    raise exception '_verify: 20261031_10 — library_read_quota_hit has more than one overload (PostgREST would refuse the call)';
  end if;
  foreach t in array array['public.library_monitor_settings', 'public.library_user_limits',
                           'public.library_activity_hourly', 'public.library_review_flags'] loop
    if to_regclass(t) is null then
      raise exception '_verify: 20261031_10 — % is missing (re-run 20261031_10)', t;
    end if;
    if has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'SELECT')
       or has_table_privilege('authenticated', t, 'UPDATE') then
      raise exception '_verify: 20261031_10 — a session role can read or change %', t;
    end if;
  end loop;
  foreach f in array array['public.library_activity_bump(jsonb)', 'public.library_activity_top(timestamptz,int)',
                           'public.library_monitor_evaluate(uuid)', 'public.library_quota_limits(uuid,int,int,int,int)'] loop
    if to_regprocedure(f) is null then
      raise exception '_verify: 20261031_10 — % is missing (re-run 20261031_10)', f;
    end if;
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE') then
      raise exception '_verify: 20261031_10 — a session role can EXECUTE %', f;
    end if;
  end loop;
  raise notice '_verify: 20261031_10 OK — library caps, review rules and per-user limits come from the admin page; activity is service-only';
end $$;
-- <<< verify:library_activity_monitor
-- >>> verify:founder_membership — supabase/tests/rls/founder_membership.test.sql
-- 2026-11-01 — 20261101_10_founder_membership.sql («عضوية المحامي المؤسس»,
-- P3). Read-only, safe to repeat. Before 20261101_10 runs it only reports;
-- after, it raises when a table or function is missing, a second overload of
-- ai_start_run / ai_fail_run / ai_start_run_with_credit appeared (PGRST203),
-- ai_fail_run lost the founder credit restore (20261027_10 was re-run after
-- it), the kind CHECK refuses 'membership', the founder_campaign setting or
-- its capacity is missing, or a session role can EXECUTE a founder function.
-- Capacity is admin-editable («حملة المؤسس»): any whole number passes and is
-- printed; only a missing or non-integer one raises.
do $$
declare t text; f text; p text; src text; cap text; role_name text;
begin
  if to_regclass('public.founder_seats') is null then
    raise notice '_verify: 20261101_10 is not applied yet — no founder seats (the founder checkout answers 503 until it runs)'; return;
  end if;
  foreach t in array array['public.founder_seats', 'public.membership_credits', 'public.membership_credit_uses'] loop
    if to_regclass(t) is null then
      raise exception '_verify: 20261101_10 — % is missing (re-run 20261101_10)', t;
    end if;
    if not (select relrowsecurity from pg_class where oid = t::regclass) then
      raise exception '_verify: 20261101_10 — RLS is off on % (re-run 20261101_10)', t;
    end if;
    foreach role_name in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = role_name)
         and (has_table_privilege(role_name, t, 'INSERT') or has_table_privilege(role_name, t, 'UPDATE')
              or has_table_privilege(role_name, t, 'DELETE')) then
        raise exception '_verify: 20261101_10 — % can write % (re-run 20261101_10)', role_name, t;
      end if;
    end loop;
  end loop;
  foreach p in array array['ai_start_run', 'ai_fail_run', 'ai_start_run_with_credit'] loop
    if (select count(*) from pg_proc pp join pg_namespace n on n.oid = pp.pronamespace
         where n.nspname = 'public' and pp.proname = p) <> 1 then
      raise exception '_verify: 20261101_10 — public.% must have exactly one overload (PostgREST would refuse the call, PGRST203)', p;
    end if;
  end loop;
  select prosrc into src from pg_proc where oid = to_regprocedure('public.ai_fail_run(uuid,text,text)');
  if src is null or position('public.membership_credit_uses' in src) = 0 or position('restored_at is null' in src) = 0 then
    raise exception '_verify: 20261101_10 — ai_fail_run lost the founder credit restore: a failed credit run would keep the credit (20261027_10 re-run after it? re-run 20261101_10)';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'payment_orders_kind_check'
                  and conrelid = 'public.payment_orders'::regclass
                  and pg_get_constraintdef(oid) like '%''membership''%') then
    raise exception '_verify: 20261101_10 — payment_orders_kind_check does not allow membership: every founder checkout fails (re-run 20261101_10)';
  end if;
  if not exists (select 1 from public.platform_settings where key = 'founder_campaign') then
    raise exception '_verify: 20261101_10 — platform_settings has no founder_campaign row: the founder sale reads as closed (20261021_50, then 20261101_10)';
  end if;
  select value->>'capacity' into cap from public.platform_settings where key = 'founder_campaign';
  if cap is null or cap !~ '^[0-9]+$' then
    raise exception '_verify: 20261101_10 — founder_campaign.capacity is missing or not a whole number (%): the seats read the default 1096 (re-run 20261101_10, or save it in «حملة المؤسس»)', coalesce(cap, 'null');
  end if;
  foreach f in array array['public.founder_campaign_limits()', 'public.founder_reserve_seat(uuid,uuid)',
                           'public.founder_activate(uuid)', 'public.founder_revoke(uuid,text)',
                           'public.founder_release_expired()', 'public.founder_release_order(uuid)',
                           'public.founder_seat_summary()',
                           'public.ai_start_run_with_credit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,text)'] loop
    if to_regprocedure(f) is null then
      raise exception '_verify: 20261101_10 — % is missing (re-run 20261101_10)', f;
    end if;
    foreach role_name in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_roles where rolname = role_name) and has_function_privilege(role_name, f, 'EXECUTE') then
        raise exception '_verify: 20261101_10 — % can EXECUTE % (re-run 20261101_10)', role_name, f;
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') and not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception '_verify: 20261101_10 — service_role cannot EXECUTE %: the founder checkout / activation fails (re-run 20261101_10)', f;
    end if;
  end loop;
  raise notice '_verify: 20261101_10 OK — founder seats / credits / credit uses with RLS; one overload each of ai_start_run / ai_fail_run / ai_start_run_with_credit; ai_fail_run restores a credit once; kind membership allowed; capacity %; founder functions service role only', cap;
end $$;
-- <<< verify:founder_membership
-- >>> verify:wave1_pricing_rows
-- 2026-11-02 — 20261102_10_retire_cancelled_prices.sql and
-- 20261102_11_contract_draft_points_price.sql (Wave 1 safety: the two contract
-- rows of admin_pricing_catalog). Read-only, safe to repeat: SELECTs and RAISE.
-- Both files only UPDATE two rows and leave no schema marker, so "not run yet"
-- and "undone by a later re-run" (of the 20260518 seed, which puts 99 / 800
-- and «مشمول» back, or of 20261102_10, which puts «أو ٥٠٠ نقطة للعقد» back)
-- look the same: every wrong state RAISES and names the file(s) to re-run.
-- A missing row passes (the code catalogue then serves the same values). Each
-- select reads the audience 'individual' row only: a company's price lives in
-- its own row (e.g. 'contract-review-business', audience 'corporate', checked
-- by verify:s6_contract_review_business), never in these two. The Arabic
-- literals are the migrations' own, byte for byte.
-- Docker, from the repo root in Git Bash (R, M and "$F" as in the header of
-- supabase/tests/rls/contract_draft_points_price.test.sql):
--   B=$(mktemp -d)/verify_wave1_pricing_rows.sql
--   sed -n '/^-- >>> verify:wave1_pricing_rows/,/^-- <<< verify:wave1_pricing_rows/p' $M/_verify.sql > "$B"
--   PASS: bash $R/run.sh "$F" $M/20261102_10_retire_cancelled_prices.sql \
--           $M/20261102_11_contract_draft_points_price.sql "$B"
--   FAIL (each must raise): "$F" "$B" (seed 800); "$F" _10 "$B" (_11 not run);
--         "$F" _10 _11 "$S" "$B" (seed re-run; S = only the seed's
--         "insert into public.admin_pricing_catalog … updated_at = now();");
--         "$F" _10 _11 _10 "$B" (_10 re-run). All checked 2026-11-02, plus
--         _10 _11 _10 _11 (passes) and no table at all (two NOTICEs, passes).
do $$
declare r record;
begin
  if to_regclass('public.admin_pricing_catalog') is null then
    raise notice '_verify: 20261102_10 — public.admin_pricing_catalog is missing (20260518 not applied): the code catalogue serves the contract prices; nothing to check'; return;
  end if;
  select base_price, metadata into r from public.admin_pricing_catalog
   where service_id = 'contract-review' and audience = 'individual';
  if found and (r.base_price is distinct from 600
                or r.metadata->>'priceNote' is distinct from 'سعر الأفراد؛ يُؤكَّد بعد الاطلاع على العقد') then
    raise exception '_verify: 20261102_10 — contract-review shows % with the note «%», not 600 (q327): run 20261102_10, then 20261102_11 (not run yet, or the 20260518 seed was re-run after it)',
      r.base_price, coalesce(r.metadata->>'priceNote', 'null');
  end if;
  select base_price, metadata into r from public.admin_pricing_catalog
   where service_id = 'contract-draft' and audience = 'individual';
  if found and (r.base_price is distinct from 0
                or coalesce(r.metadata ? 'tag', false)
                or (coalesce(r.metadata->>'priceNote', '') not in ('أو ٥٠٠ نقطة للعقد', '٥٠٠ نقطة للعقد')
                    -- l12 (Q123a): the card now leads to the simple drafter, priced by an admin setting
                    and not (coalesce(r.metadata->>'priceNote', '') = 'بالنقاط، ويظهر سعره قبل كتابة العقد'
                             and coalesce(r.metadata->>'route', '') = '/ai/simple-contract'))) then
    raise exception '_verify: 20261102_10 — contract-draft shows % with the note «%» and the tag «%», not 0 with no tag: run 20261102_10, then 20261102_11 (not run yet, or the 20260518 seed was re-run after it)',
      r.base_price, coalesce(r.metadata->>'priceNote', 'null'), coalesce(r.metadata->>'tag', 'none');
  end if;
  raise notice '_verify: 20261102_10 OK — contract review 600 for individuals; contract drafting 0 SAR with no «الأكثر طلبا» tag (a missing row reads as the code catalogue)';
end $$;
do $$
declare r record;
begin
  if to_regclass('public.admin_pricing_catalog') is null then
    raise notice '_verify: 20261102_11 — public.admin_pricing_catalog is missing (20260518 not applied): nothing to check'; return;
  end if;
  select price_mode, metadata into r from public.admin_pricing_catalog
   where service_id = 'contract-draft' and audience = 'individual';
  if found and (r.price_mode is distinct from 'points'
                or (r.metadata->>'priceNote' is distinct from '٥٠٠ نقطة للعقد'
                    -- l12 (Q123a): simple drafter card, price from the admin setting simple_contract_price
                    and not (coalesce(r.metadata->>'priceNote', '') = 'بالنقاط، ويظهر سعره قبل كتابة العقد'
                             and coalesce(r.metadata->>'route', '') = '/ai/simple-contract'))
                or coalesce(r.metadata ? 'includedByPlan', false)) then
    raise exception '_verify: 20261102_11 — contract-draft is price_mode % with the note «%» and includedByPlan %, not points / «٥٠٠ نقطة للعقد»: the card still says «مشمول في الباقة» or «أو …». Run 20261102_11 (AFTER the deploy and after 20261102_10; again after any re-run of 20261102_10 or the 20260518 seed)',
      r.price_mode, coalesce(r.metadata->>'priceNote', 'null'), coalesce(r.metadata->>'includedByPlan', 'none');
  end if;
  raise notice '_verify: 20261102_11 OK — contract drafting is priced in points («٥٠٠ نقطة للعقد»), not «مشمول في الباقة» (a missing row reads as the code catalogue)';
end $$;
-- <<< verify:wave1_pricing_rows
-- >>> verify:s6_contract_review_business
-- 2026-11-03 — 20261103_20_contract_review_business_row.sql (owner-free wave,
-- S6-T1; q327): contract review for business is 800, in its own row
-- 'contract-review-business' (audience 'corporate', metadata.variantOf
-- 'contract-review'), because service_id is the table's primary key. Read-only,
-- safe to repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) when the row is missing, has another
-- audience, no variantOf, or no positive price. Passes (NOTICE) on any
-- positive base_price: an admin may edit it. HIDING the business price takes
-- effect ONLY through metadata.adminHidden = true (written together with
-- enabled = false by adminHiddenPatch, src/lib/pricingRepository.ts): the
-- server loader reads a disabled row only with that flag. A raw
-- enabled = false WITHOUT the flag is ignored — the row is never fetched and
-- the code catalogue keeps serving companies 800 — so the NOTICE says so
-- instead of reporting it as a working hide. The file is ON CONFLICT DO
-- NOTHING, so a wrong row is not fixed by a re-run — the message says to
-- delete it first.
-- Docker, from the repo root in Git Bash (R, M and "$F" as in the header of
-- supabase/tests/rls/contract_review_business_row.test.sql):
--   B=$(mktemp -d)/verify_s6_crb.sql
--   sed -n '/^-- >>> verify:s6_contract_review_business/,/^-- <<< verify:s6_contract_review_business/p' $M/_verify.sql > "$B"
--   PASS: bash $R/run.sh "$F" $M/20261102_10_retire_cancelled_prices.sql \
--           $M/20261102_11_contract_draft_points_price.sql \
--           $M/20261103_20_contract_review_business_row.sql "$B"
--   FAIL (each must raise): "$F" _10 _11 "$B" (row missing); the PASS chain
--         with a prelude that sets audience 'individual' on the row before "$B".
--   No table at all: one NOTICE, passes.
do $$
declare r record;
begin
  if to_regclass('public.admin_pricing_catalog') is null then
    raise notice '_verify: 20261103_20 — public.admin_pricing_catalog is missing (20260518 not applied): the code catalogue serves the business 800; nothing to check'; return;
  end if;
  select audience, base_price, enabled, metadata into r from public.admin_pricing_catalog
   where service_id = 'contract-review-business';
  if not found then
    raise exception '_verify: 20261103_20 — there is no contract-review-business row (the business 800 for contract review, q327): run 20261103_20_contract_review_business_row.sql (AFTER the deploy)';
  end if;
  if r.audience is distinct from 'corporate' or r.metadata->>'variantOf' is distinct from 'contract-review' then
    raise exception '_verify: 20261103_20 — contract-review-business has audience % and variantOf %, not corporate / contract-review: it would not reach companies. Run delete from public.admin_pricing_catalog where service_id = ''contract-review-business''; then run 20261103_20_contract_review_business_row.sql (AFTER the deploy)',
      coalesce(r.audience, 'null'), coalesce(r.metadata->>'variantOf', 'null');
  end if;
  if r.base_price is null or r.base_price <= 0 then
    raise exception '_verify: 20261103_20 — contract-review-business has price %, not a positive business price: set a positive base_price by hand (update … where service_id = ''contract-review-business''), or delete the row and run 20261103_20_contract_review_business_row.sql (AFTER the deploy)',
      coalesce(r.base_price::text, 'null');
  end if;
  if r.enabled then
    raise notice '_verify: 20261103_20 OK — companies see contract review from % SAR (any positive price an admin sets is accepted)', r.base_price;
  elsif coalesce(r.metadata->>'adminHidden', '') = 'true' then
    raise notice '_verify: 20261103_20 OK — the business price is HIDDEN by an admin (enabled = false + metadata.adminHidden): companies are quoted the individuals'' contract-review price';
  else
    raise notice '_verify: 20261103_20 OK, but note — contract-review-business has enabled = false WITHOUT metadata.adminHidden: the server ignores that row, so companies still see the code catalogue''s 800. To hide the business price, use the admin toggle (adminHiddenPatch), which also writes metadata.adminHidden = true';
  end if;
end $$;
-- <<< verify:s6_contract_review_business
-- >>> verify:s6_newclient_flag
-- 2026-11-03 — 20261103_21_newclient_first_order_flag.sql (owner-free wave,
-- S6-T9; owner ٣٠٥): NEWCLIENT's first-paid-order rule lives in its row
-- (metadata.first_paid_order_only), stamped metadata.first_order_rule =
-- '20261103_21'. From the deploy of S6-T10 on the code reads the row only,
-- never the name. Read-only, safe to repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) when a NEWCLIENT row has no marker. With
-- the marker it passes whatever the flag says: the admin coupons page owns
-- the flag from then on (an un-tick is a legitimate state, reported in the
-- NOTICE). No NEWCLIENT row passes (nothing to check). No coupons table:
-- one NOTICE, passes.
-- Docker: supabase/tests/rls/newclient_first_order_flag.test.sql runs this
-- block (its header has the chain, the negative control and the sed line).
do $$
declare r record;
begin
  if to_regclass('public.coupons') is null then
    raise notice '_verify: 20261103_21 — public.coupons is missing (20260603_phase1_003 not applied): nothing to check'; return;
  end if;
  select code, metadata into r from public.coupons where upper(code) = 'NEWCLIENT' limit 1;
  if not found then
    raise notice '_verify: 20261103_21 OK — there is no NEWCLIENT coupon: nothing to stamp'; return;
  end if;
  if coalesce(r.metadata->>'first_order_rule', '') <> '20261103_21' then
    raise exception '_verify: 20261103_21 — NEWCLIENT has no first_order_rule marker (its first-paid-order flag is %): from the deploy of S6-T10 the rule is read from the row only. Run 20261103_21_newclient_first_order_flag.sql (BEFORE the deploy)',
      coalesce(r.metadata->>'first_paid_order_only', 'absent');
  end if;
  if coalesce(r.metadata->'first_paid_order_only' = 'true'::jsonb, false) then  -- the JSON boolean the code reads (=== true), not the string "true"
    raise notice '_verify: 20261103_21 OK — NEWCLIENT is for the buyer''s first paid order only (from its row)';
  else
    raise notice '_verify: 20261103_21 OK, but note — an admin un-ticked NEWCLIENT''s «للطلب المدفوع الأول فقط» (flag %): it now applies to any order its other rules allow',
      coalesce(r.metadata->>'first_paid_order_only', 'absent');
  end if;
end $$;
-- <<< verify:s6_newclient_flag
-- >>> verify:s6_coupon_business_role
-- 2026-11-03 — 20261103_22_coupon_business_role.sql (owner-free wave,
-- S6-T11): a coupon for «الشركات» targets profiles.user_type 'corporate'; the
-- old page stored 'business', which no profile has. Read-only, safe to
-- repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) while any coupon still holds 'business' in
-- eligible_user_types — such a coupon matches no company. No coupons table
-- (or no eligible_user_types column): one NOTICE, passes.
-- Docker: supabase/tests/rls/coupon_business_role.test.sql runs this block
-- (its header has the chain, the negative control and the sed line).
do $$
declare left_codes text;
begin
  if to_regclass('public.coupons') is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'coupons' and column_name = 'eligible_user_types') then
    raise notice '_verify: 20261103_22 — public.coupons.eligible_user_types is missing (20260603_phase1_003 not applied): nothing to check'; return;
  end if;
  select string_agg(code, ', ' order by code) into left_codes
    from public.coupons where 'business' = any (eligible_user_types);
  if left_codes is not null then
    raise exception '_verify: 20261103_22 — coupon(s) % still target the user type ''business'', which no profile has: they reach no company. Run 20261103_22_coupon_business_role.sql (AFTER the deploy)', left_codes;
  end if;
  raise notice '_verify: 20261103_22 OK — no coupon targets ''business''; company coupons target ''corporate''';
end $$;
-- <<< verify:s6_coupon_business_role
-- >>> verify:library_fts_tashkeel_fold
-- 2026-11-03 — 20261103_14_library_fts_tashkeel_fold.sql (owner-free wave,
-- S1-T13, BUG-LIB-03): the fts of library.articles, library.principles and
-- library.feqh_blocks is built over library.fold_tashkeel(...). Read-only,
-- safe to repeat: SELECTs and RAISE.
-- THE ONE EXCEPTION to the RAISE-when-missing convention (preflight R14):
-- _14 is a STOP-POINT the user runs AFTER the deploy at a quiet hour, and
-- _verify may run days before that window. So:
--   * no fold_tashkeel function and no folded column → NOTICE «not applied
--     yet» and pass (search sends both forms meanwhile, S1-T9);
--   * the function without all three folded columns, a wrong grant, a missing
--     or API-readable matview, or a tashkeel probe that misses → RAISE;
--   * all three folded, the grants right and the probe hits → OK.
-- No library tables at all: one NOTICE, passes.
-- Docker: supabase/tests/rls/library_fts_tashkeel_fold.test.sql runs this
-- block before and after _14 (its header has the chain and the sed line).
do $$
declare
  t        text;
  def      text;
  folded   text := '';
  unfolded text := '';
  has_fn   boolean := to_regprocedure('library.fold_tashkeel(text)') is not null;
begin
  if to_regclass('library.articles') is null or to_regclass('library.principles') is null
     or to_regclass('library.feqh_blocks') is null then
    raise notice '_verify: 20261103_14 — the library tables are missing (20260626 not applied): nothing to check'; return;
  end if;
  foreach t in array array['library.articles', 'library.principles', 'library.feqh_blocks'] loop
    select pg_get_expr(d.adbin, d.adrelid) into def
      from pg_attribute a
      join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = to_regclass(t) and a.attname = 'fts' and not a.attisdropped;
    if def is not null and position('fold_tashkeel' in def) > 0 then
      folded := folded || ' ' || t;
    else
      unfolded := unfolded || ' ' || t;
    end if;
  end loop;
  if not has_fn and folded = '' then
    raise notice '_verify: 20261103_14 not applied yet — fts keeps tashkeel; the query sends the typed and the stripped form meanwhile. Run 20261103_14_library_fts_tashkeel_fold.sql AFTER the deploy, at a quiet hour (STOP-POINT, S1_RUN_NOTES.md)';
    return;
  end if;
  if not has_fn or unfolded <> '' then
    raise exception '_verify: 20261103_14 — partly applied (fold_tashkeel function: %, folded:%, not folded:%): run 20261103_14_library_fts_tashkeel_fold.sql again (AFTER the deploy, at a quiet hour)',
      has_fn, coalesce(nullif(folded, ''), ' none'), coalesce(nullif(unfolded, ''), ' none');
  end if;
  if not has_function_privilege('service_role', 'library.fold_tashkeel(text)', 'EXECUTE') then
    raise exception '_verify: 20261103_14 — service_role cannot EXECUTE library.fold_tashkeel(text): every insert into articles / principles / fiqh blocks (the owner''s loader) fails with 42501. Run 20261103_14 again (AFTER the deploy)';
  end if;
  if not has_function_privilege((select pg_get_userbyid(relowner) from pg_class where oid = 'library.articles'::regclass),
                                'library.fold_tashkeel(text)', 'EXECUTE') then
    raise exception '_verify: 20261103_14 — the owner of the library tables cannot EXECUTE library.fold_tashkeel(text): its writes (the SQL editor, the owner''s fix SQL) fail with 42501. Run 20261103_14 again (AFTER the deploy)';
  end if;
  if has_function_privilege('anon', 'library.fold_tashkeel(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'library.fold_tashkeel(text)', 'EXECUTE') then
    raise exception '_verify: 20261103_14 — anon or authenticated can EXECUTE library.fold_tashkeel(text): run 20261103_14 again (AFTER the deploy)';
  end if;
  if to_regclass('library.cross_section_search') is null then
    raise exception '_verify: 20261103_14 — library.cross_section_search is missing (dropped and not recreated): run 20261103_14 again (AFTER the deploy)';
  end if;
  if has_table_privilege('anon', 'library.cross_section_search', 'SELECT')
     or has_table_privilege('authenticated', 'library.cross_section_search', 'SELECT') then
    raise exception '_verify: 20261103_14 — library.cross_section_search is readable by anon or authenticated (it carries article snippets): run 20261103_14 again (AFTER the deploy)';
  end if;
  -- The probe: a voweled text must be found by the stripped word.
  if not (pg_catalog.to_tsvector('library.arabic', library.fold_tashkeel('القَرَارُ نافِذٌ'))
          @@ pg_catalog.to_tsquery('simple', '''القرار''')) then
    raise exception '_verify: 20261103_14 — the tashkeel probe missed: «القَرَارُ» folded is not found by ''القرار'' (library.fold_tashkeel or library.arabic changed). Run 20261103_14 again (AFTER the deploy)';
  end if;
  raise notice '_verify: 20261103_14 OK — articles, principles and fiqh blocks index text without tashkeel; fold_tashkeel is service_role only; the cross-section matview stays off the API';
end $$;
-- <<< verify:library_fts_tashkeel_fold
-- >>> verify:library_auto_lock_hours
-- 2026-11-03 — 20261103_10_library_auto_lock_hours.sql (owner-free wave,
-- S1-T14; owner q362): an automatic library lock ends after
-- library_monitor_settings.auto_lock_hours (default 24; 0 = until an admin
-- lifts it). Read-only, safe to repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) when the column or its check is missing,
-- when either function no longer reads it (20261031_10 re-run after
-- 20261103_10 puts the old bodies back), when library_security_lock_create
-- no longer converts an open automatic lock into the staff lock (20261030_80
-- re-run after it), or when a function has more than one overload. No
-- library_monitor_settings (20261031_10 not applied): one NOTICE, passes.
-- Docker: supabase/tests/rls/library_auto_lock_hours.test.sql runs this block
-- (its header has the chain, the negative controls and the sed line).
do $$
declare v_hours text; fn text;
begin
  if to_regclass('public.library_monitor_settings') is null then
    raise notice '_verify: 20261103_10 — public.library_monitor_settings is missing (20261031_10 not applied): nothing to check'; return;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'library_monitor_settings'
                    and column_name = 'auto_lock_hours') then
    raise exception '_verify: 20261103_10 — library_monitor_settings.auto_lock_hours is missing: automatic library locks never end. Run 20261103_10_library_auto_lock_hours.sql (BEFORE the deploy)';
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.library_monitor_settings'::regclass
                    and conname = 'library_monitor_settings_auto_lock_hours_check') then
    raise exception '_verify: 20261103_10 — the check library_monitor_settings_auto_lock_hours_check is missing. Run 20261103_10_library_auto_lock_hours.sql again (BEFORE the deploy)';
  end if;
  foreach fn in array array['public.library_read_quota_hit(uuid,text,int,int,int,int)',
                            'public.library_monitor_evaluate(uuid)'] loop
    if to_regprocedure(fn) is null then
      raise exception '_verify: 20261103_10 — % is missing. Run 20261031_10, then 20261103_10_library_auto_lock_hours.sql (BEFORE the deploy)', fn;
    end if;
    if position('auto_lock_hours' in pg_get_functiondef(to_regprocedure(fn))) = 0 then
      raise exception '_verify: 20261103_10 — % does not read auto_lock_hours (20261031_10 was re-run after it): its automatic locks never end. Run 20261103_10_library_auto_lock_hours.sql again (BEFORE the deploy)', fn;
    end if;
  end loop;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('library_read_quota_hit', 'library_monitor_evaluate')) <> 2 then
    raise exception '_verify: 20261103_10 — library_read_quota_hit / library_monitor_evaluate has more than one overload (PostgREST would refuse the call with PGRST203)';
  end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'library_security_lock_create') <> 1
     or to_regprocedure('public.library_security_lock_create(uuid,uuid,text,timestamptz)') is null
     or pg_get_function_identity_arguments('public.library_security_lock_create(uuid,uuid,text,timestamptz)'::regprocedure)
        <> 'p_user uuid, p_admin uuid, p_note text, p_until timestamp with time zone' then
    raise exception '_verify: 20261103_10 — library_security_lock_create is missing, changed its arguments or has more than one overload (PGRST203). Run 20261103_10_library_auto_lock_hours.sql again (BEFORE the deploy)';
  end if;
  if position('converted_from' in pg_get_functiondef('public.library_security_lock_create(uuid,uuid,text,timestamptz)'::regprocedure)) = 0 then
    raise exception '_verify: 20261103_10 — library_security_lock_create returns an open automatic lock unchanged (20261030_80 was re-run after it): a staff lock on an auto-locked reader ends with the automatic one. Run 20261103_10_library_auto_lock_hours.sql again (BEFORE the deploy)';
  end if;
  select string_agg(auto_lock_hours::text, ',') into v_hours from public.library_monitor_settings;
  raise notice '_verify: 20261103_10 OK — automatic library locks end after % hour(s) (0 = until an admin lifts it); a staff lock replaces an open automatic one', coalesce(v_hours, 'no settings row: 24');
end $$;
-- <<< verify:library_auto_lock_hours
-- >>> verify:library_invitation_grant_days
-- 2026-11-03 — 20261103_11_library_invitation_grant_days.sql (owner-free
-- wave, S1-T16; owner q378): a library invite code may carry its own number
-- of days (library.invitations.grant_days; null = the default 30). Read-only,
-- safe to repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) when the column or its check is missing.
-- No library.invitations (20260626 not applied): one NOTICE, passes.
-- Docker: supabase/tests/rls/library_invitation_grant_days.test.sql runs this
-- block (its header has the chain, the negative control and the sed line).
do $$
declare n_own int; n_all int;
begin
  if to_regclass('library.invitations') is null then
    raise notice '_verify: 20261103_11 — library.invitations is missing (20260626 not applied): nothing to check'; return;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'library' and table_name = 'invitations' and column_name = 'grant_days') then
    raise exception '_verify: 20261103_11 — library.invitations.grant_days is missing: every invite code gives 30 days and the admin cannot set a code''s own length. Run 20261103_11_library_invitation_grant_days.sql (BEFORE the deploy)';
  end if;
  if not exists (select 1 from pg_constraint
                  where conrelid = 'library.invitations'::regclass
                    and conname = 'library_invitations_grant_days_check') then
    raise exception '_verify: 20261103_11 — the check library_invitations_grant_days_check is missing. Run 20261103_11_library_invitation_grant_days.sql again (BEFORE the deploy)';
  end if;
  execute 'select count(*) filter (where grant_days is not null), count(*) from library.invitations' into n_own, n_all;
  raise notice '_verify: 20261103_11 OK — % of % invite code(s) carry their own number of days; the rest give 30', n_own, n_all;
end $$;
-- <<< verify:library_invitation_grant_days
-- >>> verify:library_eligibility_verifications
-- 2026-11-03 — 20261103_12_library_eligibility_verifications.sql (owner-free
-- wave, S1-T18; owner q375): the staff-verified library eligibility table.
-- Read-only, safe to repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) when the table is missing, when RLS is off,
-- when it has a policy, or when anon / authenticated hold any privilege on it
-- (users must never read or write their own eligibility). Its base schema is
-- auth.users, present on every Supabase database: no NOTICE-only case.
-- Docker: supabase/tests/rls/library_eligibility_verifications.test.sql runs
-- this block (its header has the chain, the negative controls and the sed line).
do $$
declare t constant text := 'public.library_eligibility_verifications'; n_active int; n_revoked int;
begin
  if to_regclass('auth.users') is null then
    raise notice '_verify: 20261103_12 — auth.users is missing (not a Supabase database): nothing to check'; return;
  end if;
  if to_regclass(t) is null then
    raise exception '_verify: 20261103_12 — % is missing: no account can be verified as eligible for the library. Run 20261103_12_library_eligibility_verifications.sql (BEFORE the deploy)', t;
  end if;
  if not (select c.relrowsecurity from pg_class c where c.oid = to_regclass(t)) then
    raise exception '_verify: 20261103_12 — RLS is off on %. Run 20261103_12_library_eligibility_verifications.sql again (BEFORE the deploy)', t;
  end if;
  if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'library_eligibility_verifications') then
    raise exception '_verify: 20261103_12 — % has a policy; it must have none (service role only). Drop it, then run 20261103_12 again (BEFORE the deploy)', t;
  end if;
  if has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'SELECT')
     or has_table_privilege('anon', t, 'INSERT') or has_table_privilege('authenticated', t, 'INSERT')
     or has_table_privilege('authenticated', t, 'UPDATE') or has_table_privilege('authenticated', t, 'DELETE') then
    raise exception '_verify: 20261103_12 — a session role (anon or authenticated) holds a privilege on %: a user could read or set his own eligibility. Run 20261103_12_library_eligibility_verifications.sql again (BEFORE the deploy)', t;
  end if;
  execute format('select count(*) filter (where revoked_at is null), count(*) filter (where revoked_at is not null) from %s', t)
    into n_active, n_revoked;
  raise notice '_verify: 20261103_12 OK — library eligibility is staff-only (% verified, % revoked)', n_active, n_revoked;
end $$;
-- <<< verify:library_eligibility_verifications
-- >>> verify:library_invitations_closed
-- 2026-11-03 — 20261103_15_library_invitations_close_public_read.sql
-- (owner-free wave, S1; approved by the user 2026-11-03): library invite codes
-- are readable by the service role only. Read-only, safe to repeat: SELECTs
-- and RAISE.
-- RAISES «run 20261103_15_library_invitations_close_public_read.sql (any
-- time)» when RLS is off, when a policy on library.invitations admits anon,
-- authenticated or PUBLIC (20260626 re-run puts «Allow public read on
-- library.invitations» back: the codes are listable with the public key), or
-- when anon / authenticated holds ANY table or column privilege on it — also
-- the grant alone, without a policy (20260922_01 re-run): RLS still returns no
-- row then, but the table is one permissive policy from the leak, and the fix
-- is one idempotent file that runs at any time.
-- RAISES too when service_role lost a privilege the invite routes need.
-- No library.invitations (20260626 not applied): one NOTICE, passes.
-- Docker: supabase/tests/rls/library_invitations_close_public_read.test.sql
-- runs this block (its header has the chain and the negative controls).
do $$
declare r text; p text; v_pol text; n int;
begin
  if to_regclass('library.invitations') is null then
    raise notice '_verify: 20261103_15 — library.invitations is missing (20260626 not applied): nothing to check'; return;
  end if;
  if not (select c.relrowsecurity from pg_class c where c.oid = 'library.invitations'::regclass) then
    raise exception '_verify: 20261103_15 — RLS is off on library.invitations: every invite code is readable with the public key. Run 20261103_15_library_invitations_close_public_read.sql (any time)';
  end if;
  select string_agg(quote_ident(pol.policyname), ', ' order by pol.policyname) into v_pol
    from pg_policies pol
   where pol.schemaname = 'library' and pol.tablename = 'invitations'
     and pol.roles && array['public', 'anon', 'authenticated']::name[];
  if v_pol is not null then
    raise exception '_verify: 20261103_15 — the policy % on library.invitations admits anon / authenticated: every invite code is readable with the public key. Run 20261103_15_library_invitations_close_public_read.sql (any time)', v_pol;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] loop
      if has_table_privilege(r, 'library.invitations', p) then
        raise exception '_verify: 20261103_15 — % holds % on library.invitations (20260922_01 or 20260626 re-run after 20261103_15?). No policy admits it, so no row is readable yet, but run 20261103_15_library_invitations_close_public_read.sql (any time)', r, p;
      end if;
    end loop;
    if has_any_column_privilege(r, 'library.invitations', 'SELECT, INSERT, UPDATE, REFERENCES') then
      raise exception '_verify: 20261103_15 — % holds a column privilege on library.invitations. Run 20261103_15_library_invitations_close_public_read.sql (any time)', r;
    end if;
  end loop;
  foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if not has_table_privilege('service_role', 'library.invitations', p) then
      raise exception '_verify: 20261103_15 — service_role lacks % on library.invitations: the invite routes fail. Run 20261103_15_library_invitations_close_public_read.sql (any time)', p;
    end if;
  end loop;
  select count(*) into n from pg_policies pol where pol.schemaname = 'library' and pol.tablename = 'invitations';
  raise notice '_verify: 20261103_15 OK — library invite codes: no anon / authenticated privilege, no policy admits them (% polic(ies) left), service_role reads and writes', n;
end $$;
-- <<< verify:library_invitations_closed

-- >>> verify:progress_events — supabase/tests/rls/progress_events.test.sql
-- 2026-11-03 — 20261103_31_progress_events.sql (S2 E1, runs BEFORE the deploy).
-- Read-only, safe to repeat. RAISES when the table is missing or a session could
-- write it, read its owner column, or run the prune. No public.ai_runs
-- (20261027_10 not applied): one NOTICE, passes.
do $$
declare r text; p text; c text;
begin
  if to_regclass('public.ai_runs') is null then
    raise notice '_verify: 20261103_31 — public.ai_runs is missing (20261027_10 not applied): nothing to check'; return;
  end if;
  if to_regclass('public.progress_events') is null then
    raise exception '_verify: 20261103_31 — public.progress_events is missing: run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  if not (select c2.relrowsecurity from pg_class c2 where c2.oid = 'public.progress_events'::regclass) then
    raise exception '_verify: 20261103_31 — RLS is off on public.progress_events: run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  if not exists (select 1 from pg_policies pol
                  where pol.schemaname = 'public' and pol.tablename = 'progress_events'
                    and pol.policyname = 'own progress events' and pol.cmd = 'SELECT') then
    raise exception '_verify: 20261103_31 — the policy «own progress events» is missing: run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach p in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if has_table_privilege(r, 'public.progress_events', p) then
        raise exception '_verify: 20261103_31 — % holds % on public.progress_events: run 20261103_31_progress_events.sql (BEFORE the deploy)', r, p;
      end if;
    end loop;
    if has_column_privilege(r, 'public.progress_events', 'user_id', 'SELECT') then
      raise exception '_verify: 20261103_31 — % reads progress_events.user_id: run 20261103_31_progress_events.sql (BEFORE the deploy)', r;
    end if;
  end loop;
  if has_any_column_privilege('anon', 'public.progress_events', 'SELECT') then
    raise exception '_verify: 20261103_31 — anon reads public.progress_events: run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  -- Since 20270110_10 no session reads progress_events at all: the waiting
  -- screen reads it with the service client (verify:ai_runs_sources_server_only).
  if not has_table_privilege('service_role', 'public.progress_events', 'INSERT') then
    raise exception '_verify: 20261103_31 — service_role cannot write public.progress_events: run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  if to_regprocedure('public.progress_events_prune()') is null then
    raise exception '_verify: 20261103_31 — progress_events_prune() is missing: run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  if not exists (select 1 from pg_proc where oid = to_regprocedure('public.progress_events_prune()') and prosecdef and proconfig @> array['search_path=""']) then
    raise exception '_verify: 20261103_31 — progress_events_prune() is not SECURITY DEFINER with search_path '''': run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_function_privilege(r, 'public.progress_events_prune()', 'EXECUTE') then
      raise exception '_verify: 20261103_31 — % can run progress_events_prune(): run 20261103_31_progress_events.sql (BEFORE the deploy)', r;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.progress_events_prune()', 'EXECUTE') then
    raise exception '_verify: 20261103_31 — service_role cannot run progress_events_prune(): run 20261103_31_progress_events.sql (BEFORE the deploy)';
  end if;
  raise notice '_verify: 20261103_31 OK — progress_events: no session writes or reads the owner column, service role writes, prune service role only';
end $$;
-- <<< verify:progress_events

-- >>> verify:letterhead_verify_card — supabase/tests/rls/letterhead_verify_card.test.sql
-- 2026-11-03 — 20261103_69_letterhead_verify_card.sql (S4 Task 22, q343, runs BEFORE
-- the deploy). Read-only, safe to repeat. RAISES when the columns or functions are
-- missing, when a session could write either column, or when anyone but the service
-- role could run the functions. No public.branding_vaults (20261026_63 not applied):
-- one NOTICE, passes.
do $$
declare r text; c text; f text;
begin
  if to_regclass('public.branding_vaults') is null then
    raise notice '_verify: 20261103_69 — public.branding_vaults is missing (20261026_63 not applied): nothing to check'; return;
  end if;
  foreach c in array array['verify_token', 'qr_verify_card'] loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'branding_vaults' and column_name = c) then
      raise exception '_verify: 20261103_69 — branding_vaults.% is missing: run 20261103_69_letterhead_verify_card.sql (BEFORE the deploy)', c;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_column_privilege(r, 'public.branding_vaults', c, 'UPDATE') or has_column_privilege(r, 'public.branding_vaults', c, 'INSERT') then
        raise exception '_verify: 20261103_69 — % can write branding_vaults.%: run 20261103_69_letterhead_verify_card.sql (BEFORE the deploy)', r, c;
      end if;
    end loop;
  end loop;
  foreach f in array array['public.letterhead_verification_card(text)', 'public.mint_letterhead_verify_token(uuid, text)'] loop
    if to_regprocedure(f) is null then
      raise exception '_verify: 20261103_69 — % is missing: run 20261103_69_letterhead_verify_card.sql (BEFORE the deploy)', f;
    end if;
    if not exists (select 1 from pg_proc where oid = to_regprocedure(f) and prosecdef and proconfig @> array['search_path=""']) then
      raise exception '_verify: 20261103_69 — % is not SECURITY DEFINER with search_path '''': run 20261103_69_letterhead_verify_card.sql (BEFORE the deploy)', f;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception '_verify: 20261103_69 — % can run %: run 20261103_69_letterhead_verify_card.sql (BEFORE the deploy)', r, f;
      end if;
    end loop;
    if not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception '_verify: 20261103_69 — service_role cannot run %: run 20261103_69_letterhead_verify_card.sql (BEFORE the deploy)', f;
    end if;
  end loop;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('letterhead_verification_card', 'mint_letterhead_verify_token')) <> 2 then
    raise exception '_verify: 20261103_69 — a verification-card function has an overload (PGRST203): drop the extra one, then run 20261103_69_letterhead_verify_card.sql';
  end if;
  raise notice '_verify: 20261103_69 OK — verification card: token and switch server-only, two functions service role only';
end $$;
-- <<< verify:letterhead_verify_card
-- >>> verify:owner_answers_prices
-- 2026-11-07 — 20261107_50_owner_answers_prices.sql (Task F, owner ٤٢٠ / ٤٣٣ /
-- ٤٣٦; runs AFTER the deploy). Read-only, safe to repeat. RAISES when the file
-- has not run (or a re-run of 20261022_10 / the 20260518 seed undid it): the
-- old plan name, a video-full row still offered, no voice-call row, NZAMY50
-- still open to plans. A price an admin changed since is a NOTICE, never an
-- error; so is a video-full row an admin offered again after the file ran
-- (stamped owner_433). A missing table: one NOTICE, passes.
do $$
declare r record; p text;
begin
  if to_regclass('public.subscription_plans') is not null then
    select name_ar, name_en into r from public.subscription_plans where id = 'ind-litigation';
    if found and (r.name_ar is distinct from 'عضوية الحماية القانونية' or r.name_en is distinct from 'Legal Protection Membership') then
      raise exception '_verify: 20261107_50 — ind-litigation is named «%» / %, not «عضوية الحماية القانونية» (owner ٤٢٠): run 20261107_50 (AFTER the deploy; again after any re-run of 20261022_10)', r.name_ar, r.name_en;
    end if;
  end if;
  if to_regclass('public.admin_pricing_catalog') is null then
    raise notice '_verify: 20261107_50 — public.admin_pricing_catalog is missing (20260518 not applied): the code catalogue serves the consultation prices';
  else
    if not exists (select 1 from public.admin_pricing_catalog where service_id = 'voice-call') then
      raise exception '_verify: 20261107_50 — no voice-call row (owner ٤٣٣): run 20261107_50 (AFTER the deploy)';
    end if;
    select enabled, metadata into r from public.admin_pricing_catalog where service_id = 'video-full';
    if found and not (r.enabled = false and coalesce(r.metadata->>'adminHidden', '') = 'true')
       and coalesce(r.metadata->>'owner_433', '') <> '' then
      raise notice '_verify: 20261107_50 — video-full was offered again on the admin pricing page after owner ٤٣٣ retired it (enabled %, adminHidden %): confirm with the owner',
        r.enabled, coalesce(r.metadata->>'adminHidden', 'none');
    elsif found and not (r.enabled = false and coalesce(r.metadata->>'adminHidden', '') = 'true') then
      raise exception '_verify: 20261107_50 — video-full is still offered (enabled %, adminHidden %): the 60-minute session is retired (owner ٤٣٣). Run 20261107_50 (AFTER the deploy; again after any re-run of the 20260518 seed, which rewrites the row''s enabled and metadata, stamp included)',
        r.enabled, coalesce(r.metadata->>'adminHidden', 'none');
    end if;
    select string_agg(format('%s %s', c.service_id, c.base_price), ', ' order by c.service_id) into p
      from public.admin_pricing_catalog c
      join (values ('written-opinion', 79), ('voice-call', 129), ('video-short', 199), ('in-person', 349)) as e(service_id, price)
        on e.service_id = c.service_id
     where c.base_price <> e.price;
    if p is not null then
      raise notice '_verify: 20261107_50 — consultation prices differ from the owner''s defaults 79 / 129 / 199 / 349 (an admin edit, or the 20260518 seed re-run): % — confirm with the owner', p;
    end if;
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'coupons' and column_name = 'excluded_kinds') then
    select excluded_kinds, metadata into r from public.coupons where code = 'NZAMY50';
    if found and not (r.excluded_kinds @> '{plan,library,topup}'::text[]) then
      if coalesce(r.metadata->>'owner_436', '') = '' then
        raise exception '_verify: 20261107_50 — NZAMY50 excludes only %, so it still applies to plans or the library (owner ٤٣٦: single services only): run 20261107_50 (AFTER the deploy)', r.excluded_kinds;
      end if;
      raise notice '_verify: 20261107_50 — NZAMY50 was edited on the admin coupons page since owner ٤٣٦ (excluded %): confirm with the owner', r.excluded_kinds;
    end if;
  end if;
  raise notice '_verify: 20261107_50 OK — «عضوية الحماية القانونية»; voice-call row present and video-full hidden; NZAMY50 single services only';
end $$;
-- <<< verify:owner_answers_prices
-- >>> verify:library_merged_regulation_names
-- 2026-11-07 — 20261107_10_library_merged_regulation_names.sql (owner q424 /
-- q380; any time): library.laws.merged_regulation_names text[] — the /laws
-- card's «يشتمل على: A • B» line. Read-only, safe to repeat: SELECTs and RAISE.
-- RAISES (naming the file to run) when the column or its fill function is
-- missing, the column is not text[], anon / authenticated can read it or run
-- the fill, service_role cannot read it, or trg_laws_updated_at was left
-- disabled. The owner's loader does not write the column, so a law with
-- regulation rows but no names (or names but no rows) after a library load is
-- a NOTICE — re-run 20261107_10 — never an error. No library.laws /
-- library.article_regulations (20260626 / 20260730 not applied): one NOTICE,
-- passes.
do $$
declare r text; typ text; n_missing int; n_stale int; n_named int;
begin
  if to_regclass('library.laws') is null or to_regclass('library.article_regulations') is null then
    raise notice '_verify: 20261107_10 — library.laws or library.article_regulations is missing (20260626 / 20260730 not applied): nothing to check'; return;
  end if;
  select pg_catalog.format_type(a.atttypid, a.atttypmod) into typ
    from pg_catalog.pg_attribute a
   where a.attrelid = 'library.laws'::regclass and a.attname = 'merged_regulation_names' and not a.attisdropped;
  if typ is null then
    raise exception '_verify: 20261107_10 — library.laws.merged_regulation_names is missing: no /laws card shows «يشتمل على». Run 20261107_10_library_merged_regulation_names.sql (any time)';
  end if;
  if typ <> 'text[]' then
    raise exception '_verify: 20261107_10 — library.laws.merged_regulation_names is %, not text[]: drop that column, then run 20261107_10_library_merged_regulation_names.sql (any time)', typ;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r)
       and has_column_privilege(r, 'library.laws', 'merged_regulation_names', 'SELECT') then
      raise exception '_verify: 20261107_10 — % can read library.laws.merged_regulation_names (the names leave the server uncleaned): run 20261004_01_library_column_lock.sql, then 20261107_10_library_merged_regulation_names.sql', r;
    end if;
  end loop;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role')
     and not has_column_privilege('service_role', 'library.laws', 'merged_regulation_names', 'SELECT') then
    raise exception '_verify: 20261107_10 — service_role cannot read library.laws.merged_regulation_names: /api/library/init cannot show the names. Run 20261004_01_library_column_lock.sql, then 20261107_10_library_merged_regulation_names.sql';
  end if;
  if to_regprocedure('library.refresh_merged_regulation_names()') is null then
    raise exception '_verify: 20261107_10 — library.refresh_merged_regulation_names() is missing: run 20261107_10_library_merged_regulation_names.sql (any time)';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_catalog.pg_roles where rolname = r)
       and has_function_privilege(r, 'library.refresh_merged_regulation_names()', 'EXECUTE') then
      raise exception '_verify: 20261107_10 — % can run library.refresh_merged_regulation_names(): run 20261107_10_library_merged_regulation_names.sql again (any time)', r;
    end if;
  end loop;
  if exists (select 1 from pg_catalog.pg_trigger
              where tgrelid = 'library.laws'::regclass
                and tgname = 'trg_laws_updated_at' and tgenabled = 'D') then
    raise exception '_verify: 20261107_10 — trg_laws_updated_at is disabled on library.laws: a law edit no longer stamps updated_at. Run: alter table library.laws enable trigger trg_laws_updated_at;';
  end if;
  select count(*) into n_missing
    from library.laws l
   where coalesce(cardinality(l.merged_regulation_names), 0) = 0
     and exists (select 1 from library.article_regulations x
                  where x.law_slug = l.slug and btrim(regexp_replace(coalesce(x.ref, ''), '\s+', ' ', 'g')) <> '');
  select count(*) into n_stale
    from library.laws l
   where cardinality(l.merged_regulation_names) > 0
     and not exists (select 1 from library.article_regulations x
                      where x.law_slug = l.slug and btrim(regexp_replace(coalesce(x.ref, ''), '\s+', ' ', 'g')) <> '');
  if n_missing > 0 or n_stale > 0 then
    raise notice '_verify: 20261107_10 — % law(s) have regulation rows but no names, % law(s) have names but no regulation rows (a library load since the file ran — the loader does not write the column): re-run 20261107_10_library_merged_regulation_names.sql (any time)', n_missing, n_stale;
  end if;
  select count(*) into n_named from library.laws where cardinality(merged_regulation_names) > 0;
  raise notice '_verify: 20261107_10 OK — merged_regulation_names is text[], server-only; % law(s) carry names', n_named;
end $$;
-- <<< verify:library_merged_regulation_names
-- >>> verify:library_caps_owner_426
-- 2026-11-07 — 20261107_20_library_caps_owner_426.sql (owner ٤٢٦; either order
-- relative to the deploy): «نشاط المكتبة» hourly numbers 50 documents / 240
-- requests / 60 searches. Read-only, safe to repeat: SELECTs and RAISE.
-- RAISES only when the column defaults are not 50 / 240 / 60 (the file has not
-- run). An admin may change the row on the page «نشاط المكتبة» on purpose, so a
-- row value other than the owner's is a NOTICE naming it; so is a missing row
-- (the code's fallbacks, also 50 / 240 / 60, apply). No
-- library_monitor_settings (20261031_10 not applied): one NOTICE, passes.
do $$
declare d text; r record;
begin
  if to_regclass('public.library_monitor_settings') is null then
    raise notice '_verify: 20261107_20 — public.library_monitor_settings is missing (20261031_10 not applied): nothing to check'; return;
  end if;
  select string_agg(format('%s default %s', c.column_name, coalesce(c.column_default, 'none')), ', ' order by c.column_name) into d
    from information_schema.columns c
    join (values ('hourly_docs', '50'), ('rule_hour_requests', '240'), ('rule_hour_searches', '60')) as e(column_name, val)
      on e.column_name = c.column_name
   where c.table_schema = 'public' and c.table_name = 'library_monitor_settings'
     and c.column_default is distinct from e.val;
  if d is not null then
    raise exception '_verify: 20261107_20 — library_monitor_settings: % (owner ٤٢٦: 50 / 240 / 60). Run 20261107_20_library_caps_owner_426.sql (either order) — it also sets the row to 50 / 240 / 60, replacing any number an admin set on «نشاط المكتبة»', d;
  end if;
  select hourly_docs, rule_hour_requests, rule_hour_searches into r from public.library_monitor_settings where id;
  if not found then
    raise notice '_verify: 20261107_20 — the library_monitor_settings row is missing: the code''s fallbacks (50 / 240 / 60) apply. Run 20261107_20_library_caps_owner_426.sql to re-create it';
  elsif (r.hourly_docs, r.rule_hour_requests, r.rule_hour_searches) is distinct from (50, 240, 60) then
    raise notice '_verify: 20261107_20 — the library caps are hourly_docs %, rule_hour_requests %, rule_hour_searches %, not the owner''s 50 / 240 / 60 (owner ٤٢٦): an admin edit on «نشاط المكتبة»? confirm with the owner',
      r.hourly_docs, r.rule_hour_requests, r.rule_hour_searches;
  end if;
  raise notice '_verify: 20261107_20 OK — library caps default to 50 documents / 240 requests / 60 searches an hour';
end $$;
-- <<< verify:library_caps_owner_426
-- >>> verify:deadline_cassation_urgent_194
-- 2026-11-07 — 20261107_30_deadline_cassation_urgent_194.sql (owner, plan ruling
-- R6; independent of the deploy): نظام المرافعات الشرعية المادة (١٩٤) —
-- cassation 30 days, urgent matters 15. Read-only, safe to repeat: SELECTs and
-- RAISE. RAISES (naming the file to run) when cassation does not cite (١٩٤) or
-- is not 30 days, or cassation_urgent is missing, not 15 days, inactive,
-- unverified, not citing (١٩٤) or not on cassation's trigger / calendar /
-- counting / holiday roll / degrees. No public.deadline_rules (20260904_phase5
-- not applied): one NOTICE, passes.
do $$
declare c record; u record;
begin
  if to_regclass('public.deadline_rules') is null then
    raise notice '_verify: 20261107_30 — public.deadline_rules is missing (20260904_phase5 not applied): nothing to check'; return;
  end if;
  select * into c from public.deadline_rules where code = 'cassation' and owner_user_id is null;
  if not found then
    raise exception '_verify: 20261107_30 — the platform rule cassation is missing: run 20260904_phase5_deadline_radar.sql (its seed), then 20261107_30_deadline_cassation_urgent_194.sql';
  end if;
  if c.period_days <> 30 or c.source_ar is distinct from 'نظام المرافعات الشرعية — المادة (١٩٤)' then
    raise exception '_verify: 20261107_30 — cassation is % days citing «%», not 30 days citing المادة (١٩٤): run 20261107_30_deadline_cassation_urgent_194.sql (any time)', c.period_days, c.source_ar;
  end if;
  select * into u from public.deadline_rules where code = 'cassation_urgent' and owner_user_id is null;
  if not found then
    raise exception '_verify: 20261107_30 — the platform rule cassation_urgent (15 days, المادة ١٩٤) is missing: run 20261107_30_deadline_cassation_urgent_194.sql (any time)';
  end if;
  if u.period_days <> 15 or not u.active or not u.verified_by_owner
     or u.source_ar is distinct from 'نظام المرافعات الشرعية — المادة (١٩٤)' then
    raise exception '_verify: 20261107_30 — cassation_urgent is % days, active %, verified %, citing «%» — not 15 / active / verified / المادة (١٩٤): run 20261107_30_deadline_cassation_urgent_194.sql again (any time)',
      u.period_days, u.active, u.verified_by_owner, u.source_ar;
  end if;
  if u.trigger_kind is distinct from c.trigger_kind or u.calendar is distinct from c.calendar
     or u.count_from_next_day is distinct from c.count_from_next_day
     or u.roll_forward_if_holiday is distinct from c.roll_forward_if_holiday
     or u.applies_to_degrees is distinct from c.applies_to_degrees then
    raise exception '_verify: 20261107_30 — cassation_urgent no longer counts like cassation (trigger, calendar, next day, holiday roll or degrees differ): run 20261107_30_deadline_cassation_urgent_194.sql again (any time)';
  end if;
  raise notice '_verify: 20261107_30 OK — cassation 30 days and cassation_urgent 15 days, both citing المادة (١٩٤)';
end $$;
-- <<< verify:deadline_cassation_urgent_194

-- >>> verify:founder_rejoinder_410
-- 2026-11-07 — 20261107_60_founder_rejoinder_410.sql (owner ٤١٠; BEFORE the
-- deploy): a founder drafting work also pays for the rejoinder (التعقيب).
-- Read-only, safe to repeat. RAISES when ai_start_run_with_credit exists but
-- does not list 'rejoinder'. No function (20261101_10 not applied): one NOTICE.
do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit'
   limit 1;
  if d is null then
    raise notice '_verify: 20261107_60 — public.ai_start_run_with_credit is missing (20261101_10 not applied): nothing to check'; return;
  end if;
  if d not like '%''rejoinder''%' then
    raise exception '_verify: 20261107_60 — a founder drafting work does not pay for the rejoinder (owner ٤١٠): run 20261107_60_founder_rejoinder_410.sql (BEFORE the deploy; again after any re-run of 20261101_10)';
  end if;
  raise notice '_verify: 20261107_60 OK — a founder drafting work pays for the rejoinder';
end $$;
-- <<< verify:founder_rejoinder_410

-- >>> verify:library_tier_columns_1108
-- 2026-11-08 — 20261108_10_library_decree_tier_columns_lock.sql (owner ٤٢٤ /
-- ٣٨٠ / ٣١٩; AFTER the deploy): a decree's number (ref), date, official link,
-- the raw summaries and fts are server-only; anon / authenticated read the 9
-- catalogue columns only. Read-only, safe to repeat. Keyed on the marker on
-- library.decrees_circulars: before the migration one NOTICE (and ok = false
-- rows in the SELECT, which is the truth before it runs).
-- The SELECT: one row per (role, locked column) — every row must say ok = true.
select '20261108_10 ' || r.role || ' cannot read decrees_circulars.' || c.col as check,
       not has_column_privilege(r.role, 'library.decrees_circulars', c.col, 'SELECT') as ok
  from (values ('anon'), ('authenticated')) as r(role)
 cross join (values ('ref'), ('date'), ('official_url'), ('summary'), ('summary_brief'), ('fts'), ('preamble')) as c(col)
union all
select '20261108_10 ' || r.role || ' holds no table-level SELECT on decrees_circulars',
       not has_table_privilege(r.role, 'library.decrees_circulars', 'SELECT')
  from (values ('anon'), ('authenticated')) as r(role)
union all
select '20261108_10 ' || r.role || ' still reads the catalogue columns (id, title, type, issuer, category, hashtags, created_at, updated_at, instrument_ar)',
       bool_and(has_column_privilege(r.role, 'library.decrees_circulars', c.col, 'SELECT'))
  from (values ('anon'), ('authenticated')) as r(role)
 cross join (values ('id'), ('title'), ('type'), ('issuer'), ('category'), ('hashtags'), ('created_at'), ('updated_at'), ('instrument_ar')) as c(col)
 group by r.role;

do $$
declare
  tbl     constant text := 'library.decrees_circulars';
  allowed constant text[] := array['id', 'title', 'type', 'issuer', 'category', 'hashtags', 'created_at', 'updated_at', 'instrument_ar'];
  r       text;
  col     text;
  missing text := '';
begin
  if coalesce(obj_description(tbl::regclass, 'pg_class'), '') not ilike '%tier columns server-only since 20261108_10%' then
    raise notice '_verify: 20261108_10 is not applied yet — a decree''s number, date, official link, summaries and fts are still anon-readable (apply it AFTER the deploy)';
    return;
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, tbl, 'SELECT') then
      missing := missing || format(' %s holds table-level SELECT on %s (20260922_01 / a schema dump re-applied? re-run 20261018_02 and 20261108_10);', r, tbl);
    end if;
    if has_any_column_privilege(r, tbl, 'INSERT') or has_any_column_privilege(r, tbl, 'UPDATE')
       or has_table_privilege(r, tbl, 'DELETE') or has_table_privilege(r, tbl, 'TRUNCATE') then
      missing := missing || format(' %s can write %s;', r, tbl);
    end if;
    foreach col in array allowed loop
      if not has_column_privilege(r, tbl, col, 'SELECT') then
        missing := missing || format(' %s cannot read catalogue column %s.%s (re-run 20261108_10);', r, tbl, col);
      end if;
    end loop;
    for col in
      select att.attname::text from pg_attribute att
       where att.attrelid = tbl::regclass and att.attnum > 0 and not att.attisdropped
    loop
      if not (col = any (allowed)) and has_column_privilege(r, tbl, col, 'SELECT') then
        missing := missing || format(' %s can read locked column %s.%s (20261019_40 re-run? re-run 20261108_10);', r, tbl, col);
      end if;
    end loop;
  end loop;
  if not has_table_privilege('service_role', tbl, 'SELECT') then
    missing := missing || format(' service_role cannot read %s (every decree page would 404);', tbl);
  end if;
  if not exists (select 1 from pg_policies
                  where schemaname || '.' || tablename = tbl
                    and cmd in ('SELECT', 'ALL') and roles && array['anon', 'public']::name[]) then
    missing := missing || format(' no read policy for anon on %s;', tbl);
  end if;
  if missing <> '' then
    raise exception '_verify: the decree tier-column lock (20261108_10) is broken —%', missing;
  end if;
  raise notice '_verify: 20261108_10 OK — decrees_circulars ref / date / official_url / summary / summary_brief / fts / preamble are server-only; 9 catalogue columns stay public';
end $$;
-- <<< verify:library_tier_columns_1108

-- >>> verify:firm_member_points_1108
-- 2026-11-08 — 20261108_30_firm_member_points_usage.sql (owner ٤٤٤ part 2:
-- per-member points counter on /dashboard/firm/finance). Any time — before or
-- after the deploy (the route answers { available: false } until it exists).
-- Read-only, safe to repeat. Every row must say ok = true.
select 'firm_member_points_usage exists' as check_name,
       to_regprocedure('public.firm_member_points_usage(uuid)') is not null as ok;

select 'firm_member_points_usage is SECURITY DEFINER with search_path = ''''' as check_name,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                   from pg_proc p where p.oid = to_regprocedure('public.firm_member_points_usage(uuid)')), false) as ok;

select 'anon cannot EXECUTE firm_member_points_usage' as check_name,
       case when to_regprocedure('public.firm_member_points_usage(uuid)') is null then false
            else not has_function_privilege('anon', 'public.firm_member_points_usage(uuid)', 'EXECUTE') end as ok;

select 'authenticated can EXECUTE firm_member_points_usage' as check_name,
       case when to_regprocedure('public.firm_member_points_usage(uuid)') is null then false
            else has_function_privilege('authenticated', 'public.firm_member_points_usage(uuid)', 'EXECUTE') end as ok;

-- the function's owner must bypass RLS on the three tables it reads for other
-- users, or every member but the caller silently reads «—» and 0
select 'firm_member_points_usage owner bypasses RLS on points_ledger / firm_members / profiles' as check_name,
       coalesce((
         select r.rolsuper or r.rolbypassrls
                or not exists (select 1 from pg_class c
                                where c.oid in ('public.points_ledger'::regclass, 'public.firm_members'::regclass, 'public.profiles'::regclass)
                                  and (c.relowner <> p.proowner or c.relforcerowsecurity))
           from pg_proc p join pg_roles r on r.oid = p.proowner
          where p.oid = to_regprocedure('public.firm_member_points_usage(uuid)')), false) as ok;

-- informational: with points_enforcement off nothing is debited and every counter reads 0
select 'points_enforcement (info — false/no row means every counter reads 0)' as check_name,
       true as ok,
       coalesce((select value::text from public.platform_settings where key = 'points_enforcement'), 'no row') as points_enforcement;
-- <<< verify:firm_member_points_1108

-- >>> verify:library_device_limit_1108
-- 2026-11-08 — 20261108_20_library_device_limit.sql (owner ٤٢٧; any time,
-- before or after the deploy): the library device limit. Two settings columns
-- on library_monitor_settings (shipped OFF at 2), public.user_devices (RLS:
-- the owner reads his own rows, never the hash), library_device_check /
-- library_device_revoke (SECURITY DEFINER, search_path '', service_role only).
-- Read-only, safe to repeat. Before the migration: one NOTICE and ok = false
-- rows in the SELECT, which is the truth before it runs.
select '20261108_20 library_monitor_settings has device_limit_enabled + device_limit' as check,
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name = 'library_monitor_settings'
           and column_name in ('device_limit_enabled', 'device_limit')) as ok
union all
select '20261108_20 public.user_devices exists with RLS on',
       coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.user_devices')), false)
union all
select '20261108_20 ' || f.fn || ' is SECURITY DEFINER with search_path ''''',
       exists (select 1 from pg_proc p where p.oid = to_regprocedure(f.fn) and p.prosecdef
                 and p.proconfig @> array['search_path=""'])
  from (values ('public.library_device_check(uuid,text,text)'),
               ('public.library_device_revoke(uuid,uuid,text,text,uuid)')) as f(fn)
union all
select '20261108_20 ' || r.role || ' cannot execute ' || f.fn,
       case when to_regprocedure(f.fn) is null then false
            else not has_function_privilege(r.role, f.fn, 'EXECUTE') end
  from (values ('anon'), ('authenticated')) as r(role)
 cross join (values ('public.library_device_check(uuid,text,text)'),
                    ('public.library_device_revoke(uuid,uuid,text,text,uuid)')) as f(fn)
union all
select '20261108_20 authenticated cannot read user_devices.device_hash nor write the table',
       case when to_regclass('public.user_devices') is null then false
            else not has_column_privilege('authenticated', 'public.user_devices', 'device_hash', 'SELECT')
             and not has_table_privilege('authenticated', 'public.user_devices', 'INSERT')
             and not has_table_privilege('authenticated', 'public.user_devices', 'UPDATE')
             and not has_table_privilege('authenticated', 'public.user_devices', 'DELETE')
             and not has_table_privilege('anon', 'public.user_devices', 'SELECT') end;

-- Informational (not a check): is the limit switched on, and at what number?
-- select device_limit_enabled, device_limit from public.library_monitor_settings where id;

do $$
begin
  if to_regprocedure('public.library_device_check(uuid,text,text)') is null then
    raise notice '_verify: 20261108_20 is not applied yet — no library device limit (the app fails open)';
  end if;
end $$;
-- <<< verify:library_device_limit_1108

-- >>> verify:drafter_section_edits_1108
-- 2026-11-08 — 20261108_40_drafter_section_edits.sql (owner ٤١٠ «عدّل هذا
-- القسم»: 5 free section edits per memo, 2 per section, then 10 points; 30 per
-- memo). Any time — before or after the deploy (the app refuses section edits,
-- uncharged, until it exists). Read-only, safe to repeat. Every row must say ok = true.
select 'ai_start_section_edit exists (one overload)' as check_name,
       to_regprocedure('public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)') is not null
       and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'ai_start_section_edit') = 1 as ok;

select 'ai_start_section_edit is SECURITY DEFINER with search_path = ''''' as check_name,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)')), false) as ok;

select 'anon / authenticated cannot EXECUTE ai_start_section_edit; service_role can' as check_name,
       case when to_regprocedure('public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)') is null then false
            else not has_function_privilege('anon', 'public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)', 'EXECUTE')
             and not has_function_privilege('authenticated', 'public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)', 'EXECUTE')
             and has_function_privilege('service_role', 'public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)', 'EXECUTE') end as ok;

-- it calls ai_start_run as its owner: the owner must be able to, or every section edit fails 42501
select 'the owner of ai_start_section_edit can EXECUTE ai_start_run' as check_name,
       coalesce((select has_function_privilege(p.proowner,
                   'public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)', 'EXECUTE')
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_section_edit(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb,int,int,int,int,int)')), false) as ok;
-- <<< verify:drafter_section_edits_1108

-- >>> verify:free_daily_question_1108
-- 2026-11-08 — 20261108_50_free_daily_question.sql (owner ٤١٢: one free quick
-- question a day per verified phone of an individual account; inert until
-- phone OTP exists). Any time — before or after the deploy. Read-only, safe to
-- repeat. Every row must say ok = true.
select 'verified_phones and ai_free_question_claims exist with RLS on' as check_name,
       coalesce((select bool_and(c.relrowsecurity) and count(*) = 2 from pg_class c
                  where c.oid in (to_regclass('public.verified_phones'), to_regclass('public.ai_free_question_claims'))), false) as ok;

select 'no session role can INSERT / UPDATE / DELETE verified_phones or the claims' as check_name,
       case when to_regclass('public.verified_phones') is null or to_regclass('public.ai_free_question_claims') is null then false
            else not exists (
              select 1 from (values ('anon'), ('authenticated')) r(role),
                            (values ('public.verified_phones'), ('public.ai_free_question_claims')) t(tbl),
                            (values ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
               where has_table_privilege(r.role, t.tbl, p.priv)) end as ok;

select 'verified_phones has no write policy; claims are not readable by a session' as check_name,
       case when to_regclass('public.ai_free_question_claims') is null then false
            else not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'verified_phones' and cmd <> 'SELECT')
             and not has_table_privilege('authenticated', 'public.ai_free_question_claims', 'SELECT')
             and not has_table_privilege('anon', 'public.ai_free_question_claims', 'SELECT') end as ok;

select 'the claim key is (phone, Riyadh day)' as check_name,
       coalesce((select pg_get_constraintdef(oid) = 'PRIMARY KEY (phone_e164, riyadh_day)'
                   from pg_constraint where conname = 'ai_free_question_claims_pkey'), false) as ok;

select 'ai_start_free_question: one overload, SECURITY DEFINER, search_path = '''', service role only' as check_name,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and has_function_privilege(p.proowner,
                              'public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)', 'EXECUTE')
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_free_question(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false)
       and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'ai_start_free_question') = 1 as ok;

-- informational: nobody is verified until phone OTP exists, so nobody gets a free question
select 'verified phones (info — 0 until OTP exists)' as check_name,
       true as ok,
       case when to_regclass('public.verified_phones') is null then null
            else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.verified_phones', false, true, '')))[1]::text end as verified_phones;
-- <<< verify:free_daily_question_1108

-- >>> verify:drafter_daily_limit_1108
-- 2026-11-08 — 20261108_41_drafter_daily_limit_excludes_sections.sql (final
-- review, owner ٤١٠: a legal-drafter section edit no longer counts toward the
-- drafter's daily limit, and the free draft after a succeeded analysis is never
-- refused for the day). Any time — before or after the deploy. Read-only, safe
-- to repeat. Every row must say ok = true (false = run 20261108_41).
select 'ai_start_run leaves legal-drafter section edits out of the daily count' as check_name,
       coalesce((select pg_get_functiondef(p.oid) like '%is distinct from ''section''%'
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false) as ok;

select 'ai_start_run never refuses the draft of a succeeded analysis for the day' as check_name,
       coalesce((select pg_get_functiondef(p.oid) like '%v_draft_after_analysis%'
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false) as ok;

select 'ai_start_run: one overload, SECURITY DEFINER, search_path = '''', service role only' as check_name,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false)
       and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'ai_start_run') = 1 as ok;
-- <<< verify:drafter_daily_limit_1108

-- >>> verify:library_invitation_redemptions
-- 2026-11-09 — 20261109_10_library_invitation_redemptions.sql (SAST-02): one
-- redemption per (library invitation code, account), recorded in the same
-- transaction as the grant. Run the file BEFORE the deploy.
-- Docker: supabase/tests/rls/library_invitation_redemptions.test.sql
select 'redeem_library_invitation(uuid, text) exists, SECURITY DEFINER, service role only (run 20261109_10)' as check,
       case when to_regprocedure('public.redeem_library_invitation(uuid, text)') is null then false
            else (select p.prosecdef and 'search_path=""' = any (coalesce(p.proconfig, '{}'))
                    from pg_proc p where p.oid = to_regprocedure('public.redeem_library_invitation(uuid, text)'))
                 and not has_function_privilege('anon', 'public.redeem_library_invitation(uuid, text)', 'EXECUTE')
                 and not has_function_privilege('authenticated', 'public.redeem_library_invitation(uuid, text)', 'EXECUTE')
                 and has_function_privilege('service_role', 'public.redeem_library_invitation(uuid, text)', 'EXECUTE') end as ok
union all
select 'library_invitation_redemptions: RLS on, no policy, no anon / authenticated privilege (run 20261109_10)',
       case when to_regclass('public.library_invitation_redemptions') is null then false
            else (select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.library_invitation_redemptions'))
                 and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'library_invitation_redemptions')
                 and not has_table_privilege('anon', 'public.library_invitation_redemptions', 'SELECT, INSERT, UPDATE, DELETE')
                 and not has_table_privilege('authenticated', 'public.library_invitation_redemptions', 'SELECT, INSERT, UPDATE, DELETE')
                 and has_table_privilege('service_role', 'public.library_invitation_redemptions', 'SELECT')
                 and has_table_privilege('service_role', 'public.library_invitation_redemptions', 'INSERT') end
union all
select 'the owner of redeem_library_invitation can EXECUTE library_grant_access (else every redeem fails)',
       case when to_regprocedure('public.redeem_library_invitation(uuid, text)') is null
              or to_regprocedure('public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)') is null then false
            else has_function_privilege((select pg_get_userbyid(p.proowner) from pg_proc p
                                          where p.oid = to_regprocedure('public.redeem_library_invitation(uuid, text)')),
                                        'public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)', 'EXECUTE') end;
-- <<< verify:library_invitation_redemptions

-- >>> verify:share_passcode_lockout
-- 2026-11-09 — 20261109_11_share_passcode_lockout.sql (SAST-04): share
-- passcodes checked in the database with a durable counter (5 wrong → 15-minute
-- lock). Run the file BEFORE the deploy.
-- Docker: supabase/tests/rls/share_passcode_lockout.test.sql
select 'share_passcode_check(text, text) exists, SECURITY DEFINER, service role only (run 20261109_11)' as check,
       case when to_regprocedure('public.share_passcode_check(text, text)') is null then false
            else (select p.prosecdef and 'search_path=""' = any (coalesce(p.proconfig, '{}'))
                    from pg_proc p where p.oid = to_regprocedure('public.share_passcode_check(text, text)'))
                 and not has_function_privilege('anon', 'public.share_passcode_check(text, text)', 'EXECUTE')
                 and not has_function_privilege('authenticated', 'public.share_passcode_check(text, text)', 'EXECUTE')
                 and has_function_privilege('service_role', 'public.share_passcode_check(text, text)', 'EXECUTE') end as ok
union all
select 'document_shares.failed_attempts + locked_until exist (run 20261109_11)',
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name = 'document_shares'
           and column_name in ('failed_attempts', 'locked_until'))
union all
select 'the owner of share_passcode_check can update document_shares past RLS (else every check answers none)',
       case when to_regprocedure('public.share_passcode_check(text, text)') is null then false
            else (select has_table_privilege(o.rolname, 'public.document_shares', 'SELECT')
                         and has_table_privilege(o.rolname, 'public.document_shares', 'UPDATE')
                         and (o.rolsuper or o.rolbypassrls
                              or o.oid = (select c.relowner from pg_class c where c.oid = 'public.document_shares'::regclass))
                    from pg_proc p join pg_roles o on o.oid = p.proowner
                   where p.oid = to_regprocedure('public.share_passcode_check(text, text)')) end;
-- <<< verify:share_passcode_lockout

-- >>> verify:group_membership_self_check
-- 2026-11-09 — 20261109_12_group_membership_self_check.sql (DB-01): group
-- reads use is_group_member_or_owner_self (the caller only); the two-argument
-- function is service role only. Any time.
-- Docker: supabase/tests/rls/group_membership_self_check.test.sql
select 'is_group_member_or_owner(uuid, uuid) not executable by anon / authenticated / PUBLIC (run 20261109_12)' as check,
       case when to_regprocedure('public.is_group_member_or_owner(uuid, uuid)') is null then true
            else not has_function_privilege('anon', 'public.is_group_member_or_owner(uuid, uuid)', 'EXECUTE')
                 and not has_function_privilege('authenticated', 'public.is_group_member_or_owner(uuid, uuid)', 'EXECUTE')
                 and not has_function_privilege('public', 'public.is_group_member_or_owner(uuid, uuid)', 'EXECUTE') end as ok
union all
select 'is_group_member_or_owner_self(uuid): authenticated yes, anon no (run 20261109_12)',
       case when to_regprocedure('public.is_group_member_or_owner_self(uuid)') is null then false
            else has_function_privilege('authenticated', 'public.is_group_member_or_owner_self(uuid)', 'EXECUTE')
                 and not has_function_privilege('anon', 'public.is_group_member_or_owner_self(uuid)', 'EXECUTE') end
union all
select 'no policy calls the two-argument function; both group SELECT policies are TO authenticated on the self check (run 20261109_12)',
       not exists (select 1 from pg_policies
                    where coalesce(qual, '') ~ 'is_group_member_or_owner\('
                       or coalesce(with_check, '') ~ 'is_group_member_or_owner\(')
       and (select count(*) = 2 from pg_policies
             where schemaname = 'public'
               and ((tablename = 'groups' and policyname = 'group members read their groups')
                 or (tablename = 'group_members' and policyname = 'group members read membership'))
               and roles = array['authenticated']::name[]
               and qual ~ 'is_group_member_or_owner_self\(');
-- <<< verify:group_membership_self_check

-- >>> verify:admin_audit_events_no_guest
-- 2026-11-09 — 20261109_13_admin_audit_events_no_guest_grant.sql (X-3): a guest
-- holds no privilege on the audit log; signed-in users keep SELECT (RLS: own
-- rows / admin all). Any time; re-run it after any re-run of 20261019_30.
-- Docker: supabase/tests/rls/admin_audit_events_no_guest_grant.test.sql
select 'anon holds no SELECT on admin_audit_events (run 20261109_13)' as check,
       case when to_regclass('public.admin_audit_events') is null then true
            else not (has_table_privilege('anon', 'public.admin_audit_events', 'SELECT')
                      or has_any_column_privilege('anon', 'public.admin_audit_events', 'SELECT')) end as ok
union all
select 'authenticated keeps SELECT on admin_audit_events (the activity feed)',
       case when to_regclass('public.admin_audit_events') is null then true
            else has_table_privilege('authenticated', 'public.admin_audit_events', 'SELECT') end;
-- <<< verify:admin_audit_events_no_guest

-- >>> verify:academy_certificates_policy
-- 2026-11-09 — 20261109_14_academy_certificates_policy_service_role.sql (X-4):
-- no write-capable policy on academy.certificates admits PUBLIC / anon /
-- authenticated. Any time. Passes where schema academy does not exist.
-- Docker: supabase/tests/rls/academy_certificates_policy.test.sql
select 'no write-capable policy on academy.certificates admits public / anon / authenticated (run 20261109_14)' as check,
       not exists (select 1 from pg_policies
                    where schemaname = 'academy' and tablename = 'certificates'
                      and cmd <> 'SELECT'
                      and roles && array['public', 'anon', 'authenticated']::name[]) as ok;
-- <<< verify:academy_certificates_policy

-- >>> verify:academy_answer_keys
-- 2026-11-09 — X-5 (OPS check, no migration): can a guest or a signed-in user
-- read the quiz answer key (academy.questions.correct_answer), directly or
-- through the view public.academy_questions? By the migrations alone: NO —
-- schema academy is never granted to the API roles, and the view is
-- security_invoker (20260922_04). This row checks the LIVE database, which was
-- restored from a dump and may carry grants the migrations do not show.
-- ok = false → run the guarded revoke in secdb-report.md (X-5).
select 'quiz answer keys not readable by anon / authenticated (directly or via public.academy_questions)' as check,
       not (
         -- directly: USAGE on the schema + SELECT on the column
         (case when to_regclass('academy.questions') is null then false
               else (has_schema_privilege('anon', 'academy', 'USAGE')
                     and has_column_privilege('anon', 'academy.questions', 'correct_answer', 'SELECT'))
                 or (has_schema_privilege('authenticated', 'academy', 'USAGE')
                     and has_column_privilege('authenticated', 'academy.questions', 'correct_answer', 'SELECT')) end)
         or
         -- through the view: an owner-rights view (no security_invoker) read by an API role
         (case when to_regclass('public.academy_questions') is null then false
               else (has_table_privilege('anon', 'public.academy_questions', 'SELECT')
                     or has_table_privilege('authenticated', 'public.academy_questions', 'SELECT'))
                    and not coalesce((select 'security_invoker=true' = any (coalesce(c.reloptions, '{}'))
                                             or 'security_invoker=on' = any (coalesce(c.reloptions, '{}'))
                                        from pg_class c where c.oid = to_regclass('public.academy_questions')), false) end)
       ) as ok;
-- <<< verify:academy_answer_keys

-- >>> verify:library_merged_regulations
-- 2026-11-09 — 20261109_20_library_merged_regulations.sql (item 4): the laws
-- row keeps the card fields of the file's merged_regulation_details; the
-- «يشتمل على» line reads it. Server-only. Run BEFORE the deploy and BEFORE the
-- owner's next library load (the loader preflight stops without it).
select 'library.laws.merged_regulations is jsonb and server-only (run 20261109_20)' as check,
       case when not exists (select 1 from information_schema.columns
                              where table_schema = 'library' and table_name = 'laws'
                                and column_name = 'merged_regulations' and data_type = 'jsonb') then false
            else not has_column_privilege('anon', 'library.laws', 'merged_regulations', 'SELECT')
                 and not has_column_privilege('authenticated', 'library.laws', 'merged_regulations', 'SELECT')
                 and has_column_privilege('service_role', 'library.laws', 'merged_regulations', 'SELECT') end as ok;
-- <<< verify:library_merged_regulations

-- >>> verify:library_principles_printed_page
-- 2026-11-09 — 20261109_21_library_principles_printed_page.sql (item 25): the
-- printed page of a principle / standalone precedent as the owner's export
-- states it. Server-only. Run BEFORE the owner's export carries printed_page
-- and BEFORE the next library load.
select 'library.principles.printed_page is text and server-only (run 20261109_21)' as check,
       case when not exists (select 1 from information_schema.columns
                              where table_schema = 'library' and table_name = 'principles'
                                and column_name = 'printed_page' and data_type = 'text') then false
            else not has_column_privilege('anon', 'library.principles', 'printed_page', 'SELECT')
                 and not has_column_privilege('authenticated', 'library.principles', 'printed_page', 'SELECT')
                 and has_column_privilege('service_role', 'library.principles', 'printed_page', 'SELECT') end as ok;
-- <<< verify:library_principles_printed_page

-- >>> verify:library_feqh_book_type_data01
-- 2026-11-09 — 20261109_22_library_feqh_book_type_data01.sql (DATA-01): «الأسس
-- العامة للعقود الإدارية» is wadi and «الأموال» لأبي عبيد is sharia. Any time.
-- false also when a book is missing (library wiped) or when a load made with
-- code older than this batch wrote the old guess again — re-run the file then.
select 'DATA-01: the two cited fiqh books carry the right type (run 20261109_22)' as check,
       exists (select 1 from library.feqh_books
                where title like 'الأسس العامة للعقود الإدارية%' and author like '%الطماوي%')
       and exists (select 1 from library.feqh_books
                    where author like '%عبيد%' and (id = 'الأموال' or id like 'الأموال\_%' or title = 'الأموال'))
       and not exists (select 1 from library.feqh_books
                        where title like 'الأسس العامة للعقود الإدارية%' and author like '%الطماوي%'
                          and type is distinct from 'wadi')
       and not exists (select 1 from library.feqh_books
                        where author like '%عبيد%' and (id = 'الأموال' or id like 'الأموال\_%' or title = 'الأموال')
                          and type is distinct from 'sharia') as ok;
-- <<< verify:library_feqh_book_type_data01


-- >>> verify:library_graph_rag
-- 2026-11-10 — 20261110_10_library_graph_rag.sql: private `library_graph`
-- schema (halfvec(768) Partial Expression HNSW index, permanent SHA-256
-- `embedding_vault`, zero foreign keys into `library.*` so clean wipes never
-- block, statement-level dirty triggers, and service_role-only `public.graph_rag_*`
-- RPCs). Always run `npm run db:backup-schema` before applying 20261110_10.
-- Docker: supabase/tests/rls/library_graph_rag.test.sql
select 'library_graph schema, halfvec(768) HNSW, zero FKs into library.*, and service_role-only graph_rag_* RPCs (run 20261110_10)' as check,
       case when to_regnamespace('library_graph') is null then false
            else to_regclass('library_graph.embedding_vault') is not null
                 and to_regclass('library_graph.nodes') is not null
                 and to_regclass('library_graph.node_embeddings') is not null
                 and to_regclass('library_graph.edges') is not null
                 and to_regclass('library_graph.idx_lg_hnsw_gemini_embedding_2_768') is not null
                 and exists (
                   select 1 from library_graph.embedding_models
                    where model_id = 'gemini-embedding-2-768' and is_default = true and dimensions = 768
                 )
                 and not exists (
                   select 1 from pg_catalog.pg_constraint c
                     join pg_catalog.pg_namespace n on n.oid = c.connamespace
                     join pg_catalog.pg_class refc on refc.oid = c.confrelid
                    where n.nspname = 'library_graph'
                      and c.contype = 'f'
                      and refc.relnamespace = 'library'::regnamespace
                 )
                 and not has_schema_privilege('anon', 'library_graph', 'USAGE')
                 and not has_schema_privilege('authenticated', 'library_graph', 'USAGE')
                 and to_regprocedure('public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)') is not null
                 and not has_function_privilege('anon', 'public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)', 'EXECUTE')
                 and not has_function_privilege('authenticated', 'public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)', 'EXECUTE')
                 and has_function_privilege('service_role', 'public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)', 'EXECUTE')
       end as ok;
-- <<< verify:library_graph_rag

-- >>> verify:library_graph_explorer
-- 2026-11-13 — 20261113_10_library_graph_explorer.sql: four read-only,
-- service_role-only RPCs behind /dashboard/admin/graph-explorer. Requires
-- 20261110_10.
select 'graph explorer RPCs exist, service_role only (run 20261113_10)' as check,
       case when to_regprocedure('public.graph_rag_explore_overview()') is null
              or to_regprocedure('public.graph_rag_explore_search(text, text[], integer)') is null
              or to_regprocedure('public.graph_rag_explore_neighborhood(text, integer, text[], integer)') is null
              or to_regprocedure('public.graph_rag_explore_node(text)') is null
            then false
            else not has_function_privilege('anon', 'public.graph_rag_explore_neighborhood(text, integer, text[], integer)', 'EXECUTE')
                 and not has_function_privilege('authenticated', 'public.graph_rag_explore_neighborhood(text, integer, text[], integer)', 'EXECUTE')
                 and has_function_privilege('service_role', 'public.graph_rag_explore_neighborhood(text, integer, text[], integer)', 'EXECUTE')
       end as ok;
-- <<< verify:library_graph_explorer


-- >>> verify:library_graph_rag_fixes
-- 2026-11-14 — 20261114_10_library_graph_rag_fixes.sql: no graph function
-- calls halfvec_dims() (pgvector has vector_dims(halfvec)) or
-- pg_catalog.greatest/least (SQL syntax, not functions); retrieve is ready only
-- after a finished pass with no library write since; sync_control has
-- abandon_running; status reports missing_vectors.
-- Docker: supabase/tests/rls/library_graph_rag.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'GraphRAG fixes: vector_dims, no pg_catalog.greatest, readiness, abandon_running (run 20261114_10)' as check,
       not exists (
         select 1 from pg_catalog.pg_proc p
          where p.proname like 'graph_rag_%'
            and (p.prosrc like '%halfvec_dims(%' or p.prosrc like '%pg_catalog.greatest(%' or p.prosrc like '%pg_catalog.least(%')
       )
       and coalesce(pg_catalog.pg_get_functiondef(coalesce(to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text, text[])'),
                                                             to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text)'),
                                                             to_regprocedure('public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)')))
                    like '%last_synced_at is not null and s.dirty = false%', false)
       and coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_sync_control(text, jsonb)'))
                    like '%abandon_running%', false)
       and coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_status()'))
                    like '%missing_vectors%', false)
       as ok;
-- <<< verify:library_graph_rag_fixes

-- >>> verify:library_graph_depth
-- 2026-11-15 — 20261115_10_library_graph_depth.sql: the graph holds law and
-- chapter nodes and PART_OF / NEXT_ARTICLE edges, and retrieve walks a second
-- hop. Run it BEFORE deploying the code that writes the new types.
-- Docker: supabase/tests/rls/library_graph_depth.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'GraphRAG depth: law/chapter nodes, PART_OF/NEXT_ARTICLE, two-hop retrieve (run 20261115_10)' as check,
       exists (select 1 from pg_catalog.pg_constraint c
                where c.conname = 'nodes_node_type_check'
                  and c.conrelid = to_regclass('library_graph.nodes')
                  and pg_catalog.pg_get_constraintdef(c.oid) like '%chapter%')
       and exists (select 1 from pg_catalog.pg_constraint c
                    where c.conname = 'node_embeddings_node_type_check'
                      and c.conrelid = to_regclass('library_graph.node_embeddings')
                      and pg_catalog.pg_get_constraintdef(c.oid) like '%chapter%')
       and exists (select 1 from pg_catalog.pg_constraint c
                    where c.conname = 'edges_edge_type_check'
                      and c.conrelid = to_regclass('library_graph.edges')
                      and pg_catalog.pg_get_constraintdef(c.oid) like '%NEXT_ARTICLE%')
       and coalesce(pg_catalog.pg_get_functiondef(coalesce(to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text, text[])'),
                                                             to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text)'),
                                                             to_regprocedure('public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)')))
                    like '%hop2_scored%', false)
       as ok;
-- <<< verify:library_graph_depth
-- >>> verify:library_graph_links
-- 2026-11-16 — 20261116_10_library_graph_links.sql: term nodes; SUBJECT_TO,
-- PENALIZES, DEFINES_TERM links; vector-built SIMILAR_TO / REPLACED_BY links
-- (origin auto_similarity, rebuilt per node via library_graph.similarity_state);
-- retrieve walks them plus a terms leg and a penalty leg; IMPLEMENTED_BY (the
-- library's article → regulation link); routing by section and judicial track
-- (graph_rag_retrieve_scoped + library_graph.route_factor). Run it BEFORE
-- deploying the code that writes the new types.
-- Docker: supabase/tests/rls/library_graph_links.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'GraphRAG links: terms, SUBJECT_TO/PENALIZES/DEFINES_TERM/IMPLEMENTED_BY, SIMILAR_TO/REPLACED_BY, routing (run 20261116_10)' as check,
       exists (select 1 from pg_catalog.pg_constraint c
                where c.conname = 'nodes_node_type_check'
                  and c.conrelid = to_regclass('library_graph.nodes')
                  and pg_catalog.pg_get_constraintdef(c.oid) like '%''term''%')
       and exists (select 1 from pg_catalog.pg_constraint c
                    where c.conname = 'edges_edge_type_check'
                      and c.conrelid = to_regclass('library_graph.edges')
                      and pg_catalog.pg_get_constraintdef(c.oid) like '%REPLACED_BY%'
                      and pg_catalog.pg_get_constraintdef(c.oid) like '%IMPLEMENTED_BY%')
       and exists (select 1 from pg_catalog.pg_constraint c
                    where c.conname = 'edges_origin_check'
                      and c.conrelid = to_regclass('library_graph.edges')
                      and pg_catalog.pg_get_constraintdef(c.oid) like '%auto_similarity%')
       and to_regclass('library_graph.similarity_state') is not null
       and to_regprocedure('public.graph_rag_build_similarity(text, integer, jsonb)') is not null
       and coalesce(pg_catalog.pg_get_functiondef(coalesce(to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text, text[])'),
                                                             to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text)'),
                                                             to_regprocedure('public.graph_rag_retrieve(text[], text, text, text, integer, integer, integer, integer, boolean)')))
                    like '%penalty_candidates%route_factor(%', false)
       and to_regprocedure('library_graph.route_factor(text, text, text, text, boolean, text[])') is not null
       as ok;
-- <<< verify:library_graph_links
-- >>> verify:library_graph_seeds
-- 2026-11-17 — 20261117_10_library_graph_seeds.sql: graph_rag_retrieve_scoped
-- gains p_seed_keys (the articles a question names lead the graph answer, are
-- never routed away, and their links follow them); the old ten-argument
-- signature is dropped. Run before or after the deploy (the code falls back).
-- Docker: supabase/tests/rls/library_graph_seeds.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'GraphRAG seeds: named articles lead the graph answer (run 20261117_10)' as check,
       coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_retrieve_scoped(text[], text, text, text, integer, integer, integer, integer, boolean, text, text[])'))
                like '%seed_nodes%rr.is_seed then 1.0%', false)
       and (select pg_catalog.count(*) from pg_catalog.pg_proc p
             where p.pronamespace = 'public'::regnamespace and p.proname = 'graph_rag_retrieve_scoped') = 1
       as ok;
-- <<< verify:library_graph_seeds
-- >>> verify:library_owner_links
-- 2026-11-18 — 20261118_10_library_owner_links.sql: library.laws.owner_links and
-- library.decrees_circulars.owner_links (the owner's own links from the
-- frontmatter: superseded_by, repealed_by, supersedes, repeals, affected_laws,
-- related_laws), server-only; the graph watchdog turns them into SUPERSEDES_LAW /
-- AMENDS_ARTICLE links. public.graph_rag_refresh_replacements() resets the
-- REPLACED_BY state of the repealed articles whose law gained or lost a
-- successor (library_graph.replacement_pairs). Run BEFORE the deploy and before
-- the owner's next load (his loader's preflight needs the column).
-- Docker: supabase/tests/rls/library_owner_links.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'Owner links: laws/decrees owner_links server-only, replacement refresh (run 20261118_10)' as check,
       exists (select 1 from information_schema.columns
                where table_schema = 'library' and table_name = 'laws'
                  and column_name = 'owner_links' and data_type = 'jsonb')
       and exists (select 1 from information_schema.columns
                    where table_schema = 'library' and table_name = 'decrees_circulars'
                      and column_name = 'owner_links' and data_type = 'jsonb')
       and not has_column_privilege('anon', 'library.laws', 'owner_links', 'SELECT')
       and not has_column_privilege('authenticated', 'library.laws', 'owner_links', 'SELECT')
       and not has_column_privilege('anon', 'library.decrees_circulars', 'owner_links', 'SELECT')
       and not has_column_privilege('authenticated', 'library.decrees_circulars', 'owner_links', 'SELECT')
       and to_regclass('library_graph.replacement_pairs') is not null
       and to_regprocedure('public.graph_rag_refresh_replacements()') is not null
       and not has_function_privilege('anon', 'public.graph_rag_refresh_replacements()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.graph_rag_refresh_replacements()', 'EXECUTE')
       as ok;
-- <<< verify:library_owner_links
-- >>> verify:library_graph_explorer_parity
-- 2026-11-19 — 20261119_10_library_graph_explorer_parity.sql: the admin graph
-- explorer's links carry their metadata (source = owner_links, a vector link's
-- sim / method), and public.graph_rag_explore_status() feeds its status tab.
-- Functions only; service_role only. Run before or after the deploy.
-- Docker: supabase/tests/rls/library_graph_explorer_parity.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'Graph explorer parity: link metadata + status tab (run 20261119_10)' as check,
       coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_explore_neighborhood(text, integer, text[], integer)'))
                like '%''metadata'',%a.metadata->>''source''%', false)
       and to_regprocedure('public.graph_rag_explore_status()') is not null
       and not has_function_privilege('anon', 'public.graph_rag_explore_status()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.graph_rag_explore_status()', 'EXECUTE')
       and has_function_privilege('service_role', 'public.graph_rag_explore_status()', 'EXECUTE')
       as ok;
-- <<< verify:library_graph_explorer_parity
-- >>> verify:library_graph_title_search_index
-- 2026-11-20 — 20261120_10_library_graph_title_search_index.sql: a trigram
-- index on library_graph.fold_tashkeel(title), so the admin graph explorer's
-- search box no longer reads every node for a title "contains" match (it timed
-- out at 8 s on prod). Index only. Run before or after the deploy.
-- Docker: supabase/tests/rls/library_graph_title_search_index.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'Graph explorer title search index (run 20261120_10)' as check,
       exists (select 1 from pg_catalog.pg_index i
                where i.indexrelid = to_regclass('library_graph.idx_lg_nodes_title_fold_trgm')
                  and i.indisvalid
                  and pg_catalog.pg_get_indexdef(i.indexrelid) like '%fold_tashkeel(title)%gin_trgm_ops%')
       as ok;
-- <<< verify:library_graph_title_search_index

-- >>> verify:library_graph_call_log
-- 2026-11-21 — 20261121_10_library_graph_call_log.sql: one row per graph call
-- (AI runs, the graph-retrieve endpoint, the explorer lab: path, time, miss
-- reason, lab options; no question text, no user id), kept 30 days, and the
-- explorer status tab's live numbers. Service_role only.
-- Docker: supabase/tests/rls/library_graph_call_log.test.sql (PG_IMAGE=pgvector/pgvector:pg16)
select 'Graph call log + live stats (run 20261121_10)' as check,
       case
         when to_regclass('library_graph.call_log') is null
           or to_regprocedure('public.graph_rag_log_call(jsonb)') is null
           or to_regprocedure('public.graph_rag_explore_live_stats(integer)') is null then false
         else (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('library_graph.call_log'))
              and not has_function_privilege('anon', 'public.graph_rag_log_call(jsonb)', 'EXECUTE')
              and not has_function_privilege('authenticated', 'public.graph_rag_explore_live_stats(integer)', 'EXECUTE')
              and not has_table_privilege('anon', 'library_graph.call_log', 'SELECT')
       end as ok;
-- <<< verify:library_graph_call_log

-- >>> verify:launch_2026_11_17
-- 2026-11-22 — the founder campaign + launch batch (owner package 17 Nov).
-- 20261122_10 with the deploy; 20261122_20/30/31/40/50 any time.
-- Docker: supabase/tests/rls/{founder_campaign_nov18,terms_acceptances,service_requests_open_view,
--   firm_row_write_check,lawyer_registry,academy_certificates_private}.test.sql
select 'Founder campaign 18 Nov - 17 Dec, advocate only (run 20261122_10; l23: 20261223_10 moves the end to 31 Jan 2027)' as check,
       coalesce((select value ->> 'starts_on' = '2026-11-18' and value ->> 'ends_on' in ('2026-12-17', '2027-01-31')
                   from public.platform_settings where key = 'founder_campaign'), false)
       and coalesce(pg_catalog.pg_get_functiondef(
             (select p.oid from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'public' and p.proname = 'founder_reserve_seat' limit 1)) like '%not_advocate%', false)
       as ok;
select 'Terms acceptances (run 20261122_20)' as check,
       to_regclass('public.terms_acceptances') is not null
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.terms_acceptances')), false)
       as ok;
select 'Open requests: requester/assignee only + marketplace_open_requests (run 20261122_30)' as check,
       to_regprocedure('public.marketplace_open_requests(integer, integer)') is not null
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid = 'public.service_requests'::regclass
                          and pg_catalog.pg_get_expr(polqual, polrelid) ilike '%lawyer_profiles%')
       as ok;
select 'Firm row write check on 5 tables (run 20261122_31)' as check,
       to_regprocedure('public.can_write_firm_row(uuid)') is not null
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polname in ('firm_id is the writer''s firm (insert)', 'firm_id is the writer''s firm (update)')
               and polpermissive = false
               and polrelid in ('public.hearings'::regclass, 'public.tasks'::regclass, 'public.case_stages'::regclass,
                                'public.case_graphs'::regclass, 'public.lawyer_clients'::regclass)) = 10
       as ok;
select 'Lawyer registry server-only (run 20261122_40)' as check,
       to_regclass('public.lawyer_registry') is not null
       and not has_table_privilege('anon', 'public.lawyer_registry', 'SELECT')
       and not has_table_privilege('authenticated', 'public.lawyer_registry', 'SELECT')
       and not has_function_privilege('anon', 'public.lawyer_registry_lookup(text, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.lawyer_registry_lookup(text, text)', 'EXECUTE')
       as ok;
select 'Academy certificates: holder only + verify by number and name (run 20261122_50)' as check,
       to_regclass('academy.certificates') is null
       or (not exists (select 1 from pg_policies
                        where schemaname = 'academy' and tablename = 'certificates'
                          and policyname = 'Public verify certificates')
           and to_regprocedure('public.academy_verify_certificate(text, text)') is not null)
       as ok;
select 'Several contracts per case (run 20261123_40)' as check,
       not exists (select 1 from pg_catalog.pg_index i
                    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
                   where i.indrelid = 'public.contracts'::regclass
                     and i.indisunique and i.indnatts = 1 and a.attname = 'request_id')
       and to_regclass('public.idx_contracts_request_id') is not null
       as ok;
-- <<< verify:launch_2026_11_17

-- >>> verify:l2_2026_11_17
-- 2026-11-24 — 20261124_10 (owner decisions 17 Nov: ٣ seat hold 15 minutes;
-- ٨ / ١٥ / ١٨ the founder's 100 library points = library_question 20).
-- Run any time, before the sale opens. A re-run of 20261122_10 puts the hold
-- back to 2 hours (re-run 20261124_10 after it).
-- Docker: supabase/tests/rls/founder_l2_2026_11_17.test.sql
select 'Founder seat hold 15 minutes, advocate rule kept (run 20261124_10)' as check,
       coalesce((select pg_catalog.pg_get_functiondef(p.oid) like '%15 minutes%'
                        and pg_catalog.pg_get_functiondef(p.oid) not like '%2 hours%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%not_advocate%'
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'founder_reserve_seat' limit 1), false)
       as ok;
select 'membership_credits allows library_question (run 20261124_10)' as check,
       coalesce((select pg_catalog.pg_get_constraintdef(c.oid) like '%library_question%'
                   from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.membership_credits'::regclass
                    and c.conname = 'membership_credits_kind_check'), false)
       as ok;
select 'founder_activate writes library_question 20; ai_start_run_with_credit pays it for library-assistant only (run 20261124_10)' as check,
       coalesce((select pg_catalog.pg_get_functiondef(p.oid) like '%''library_question'', 20, 20%'
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'founder_activate' limit 1), false)
       and coalesce((select pg_catalog.pg_get_functiondef(p.oid) like '%''library_question''%''library-assistant''%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%''rejoinder''%'
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit' limit 1), false)
       and (select pg_catalog.count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname in ('founder_activate', 'ai_start_run_with_credit')) = 2
       as ok;
select 'Every active founder seat has its library points (run 20261124_10)' as check,
       not exists (select 1 from public.founder_seats s
                    where s.status = 'active'
                      and not exists (select 1 from public.membership_credits c
                                       where c.seat_id = s.id and c.kind = 'library_question'))
       as ok;
-- <<< verify:l2_2026_11_17
-- >>> verify:l3_auth
-- 20261124_60 (TODO 3.5, real suspension): any time, before or after the deploy.
-- Docker: supabase/tests/rls/account_suspension.test.sql
-- (oid arguments: a missing function reads false here instead of raising.)
select 'Account suspension: end sessions + banned list, service role only (run 20261124_60)' as check,
       coalesce(
         to_regprocedure('public.admin_revoke_user_sessions(uuid)') is not null
         and to_regprocedure('public.admin_suspended_user_ids(uuid[])') is not null
         and not has_function_privilege('anon', to_regprocedure('public.admin_revoke_user_sessions(uuid)'), 'EXECUTE')
         and not has_function_privilege('authenticated', to_regprocedure('public.admin_revoke_user_sessions(uuid)'), 'EXECUTE')
         and not has_function_privilege('anon', to_regprocedure('public.admin_suspended_user_ids(uuid[])'), 'EXECUTE')
         and not has_function_privilege('authenticated', to_regprocedure('public.admin_suspended_user_ids(uuid[])'), 'EXECUTE'),
         false) as ok;
-- <<< verify:l3_auth
-- >>> verify:l3_contracts — supabase/tests/rls/invoice_links.test.sql
-- 2026-11-24 — 20261124_40_invoice_links.sql (owner package 13-Nov, N01-9 /
-- N01-10). Read-only, safe to repeat. Before 20261124_40 runs it only
-- reports; after, it raises when an invoice could not stand without a
-- placeholder case, or a session could issue one.
do $$
declare fn constant text := 'public.create_lawyer_invoice_v2(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text)'; role_name text;
begin
  if to_regprocedure(fn) is null then
    raise notice '_verify: 20261124_40 is not applied yet — every new invoice answers 503 on the new code (run 20261124_40 before the deploy)'; return;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'payments'
              and column_name = 'request_id' and is_nullable = 'NO') then
    raise exception '_verify: 20261124_40 — payments.request_id is still NOT NULL (re-run 20261124_40)';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'payments'
       and column_name in ('owner_user_id', 'lawyer_client_id', 'firm_id', 'contract_id')) <> 4 then
    raise exception '_verify: 20261124_40 — a payments link column is missing (re-run 20261124_40)';
  end if;
  if not exists (select 1 from pg_proc where oid = to_regprocedure(fn) and prosecdef and proconfig @> array['search_path=""']) then
    raise exception '_verify: 20261124_40 — % is not SECURITY DEFINER with search_path '''' (re-run 20261124_40)', fn;
  end if;
  foreach role_name in array array['anon','authenticated'] loop
    if exists (select 1 from pg_roles where rolname = role_name) and has_function_privilege(role_name, fn, 'EXECUTE') then
      raise exception '_verify: 20261124_40 — % can EXECUTE % (re-run 20261124_40)', role_name, fn;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') and not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '_verify: 20261124_40 — service_role cannot EXECUTE %: every new invoice answers 503 (re-run 20261124_40)', fn;
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.record_invoice_collection(text,uuid,bigint,text,bigint,text)')), 'pay.owner_user_id') = 0 then
    raise exception '_verify: 20261124_40 — record_invoice_collection cannot collect on an invoice without a case (re-run 20261124_40)';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'payments' and policyname = 'invoice owner reads own invoices')
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'invoice_collections' and policyname = 'invoice_collections_select_owner') then
    raise exception '_verify: 20261124_40 — an owner read policy is missing: invoices without a case vanish from the finance page (re-run 20261124_40)';
  end if;
  raise notice '_verify: 20261124_40 OK — invoices stand without a placeholder case; owner reads and collects; server only';
end $$;
-- <<< verify:l3_contracts
-- >>> verify:l3_firm
-- 2026-11-24 — 20261124_50_hearings_assignee.sql (owner N01-18): run BEFORE the
-- l3-firm deploy. After it, 20261019_21 refuses to re-run (its hard-coded
-- 2-pointer list no longer matches hearings' 3 SET NULL keys; it rolls back).
-- Docker: supabase/tests/rls/hearings_assignee.test.sql
select 'Hearings assignee: column (SET NULL to auth.users) + member check trigger (run 20261124_50)' as check,
       exists (select 1 from pg_catalog.pg_constraint c
                 join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
                where c.conrelid = 'public.hearings'::regclass and c.contype = 'f'
                  and a.attname = 'assignee_user_id'
                  and c.confrelid = 'auth.users'::regclass and c.confdeltype = 'n')
       and exists (select 1 from pg_catalog.pg_trigger t
                    where t.tgrelid = 'public.hearings'::regclass and t.tgname = 'trg_hearings_assignee_member'
                      and t.tgenabled in ('O', 'A'))
       and coalesce((select p.prosecdef from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.hearing_assignee_member_check()')), false)
       as ok;
select 'Hearings: the Art. 18 guard names assignee_user_id among its SET NULL pointers (run 20261124_50)' as check,
       to_regprocedure('public.refuse_consultant_court_rows()') is null
       or coalesce((select position('assignee_user_id' in encode(t.tgargs, 'escape')) > 0
                      from pg_catalog.pg_trigger t
                     where t.tgrelid = 'public.hearings'::regclass
                       and t.tgname = 'trg_00_refuse_consultant_court_rows'), false)
       as ok;
-- <<< verify:l3_firm
-- >>> verify:l3_requests
-- 2026-11-24 — open requests: city + server-written summary, no title (owner ١٠ + ١٩).
-- 20261124_30 BEFORE the deploy of batch/2026-11-17-l3-requests.
-- Docker: supabase/tests/rls/open_requests_city_summary.test.sql
select 'Open requests: city + public_summary, server-only summary, no title (run 20261124_30)' as check,
       exists (select 1 from pg_catalog.pg_attribute
                where attrelid = 'public.service_requests'::regclass and attname = 'city' and not attisdropped)
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.service_requests'::regclass and conname = 'service_requests_public_summary_check')
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.service_requests'::regclass and conname = 'service_requests_city_slug_check')
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.service_requests'::regclass
                      and tgname = 'trg_01_service_requests_public_summary_guard' and tgenabled <> 'D')
       and coalesce(pg_catalog.pg_get_function_result(to_regprocedure('public.marketplace_open_requests(integer, integer)'))
                      like '%public_summary%', false)
       and coalesce(pg_catalog.pg_get_function_result(to_regprocedure('public.marketplace_open_requests(integer, integer)'))
                      not like '%title%', false)
       and not has_function_privilege('anon', 'public.marketplace_open_requests(integer, integer)', 'EXECUTE')
       as ok;
-- <<< verify:l3_requests
-- >>> verify:l3_signup
-- Lawyer signup verification (owner ٢٠–٢١): run 20261124_70 after 20261122_40.
select 'Lawyer signup verification server-only + own-row read (run 20261124_70)' as check,
       to_regclass('public.lawyer_signup_verifications') is not null
       and to_regclass('public.lawyer_otp_challenges') is not null
       and to_regclass('public.lawyer_licence_images') is not null
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.lawyer_otp_challenges')), false)
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.lawyer_licence_images')), false)
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.lawyer_signup_verifications')), false)
       and not has_table_privilege('authenticated', 'public.lawyer_otp_challenges', 'SELECT')
       and not has_table_privilege('authenticated', 'public.lawyer_licence_images', 'SELECT')
       and not has_table_privilege('authenticated', 'public.lawyer_signup_verifications', 'SELECT')
       and not has_column_privilege('authenticated', 'public.lawyer_signup_verifications', 'mobile_change_new_mobile', 'SELECT')
       and not has_table_privilege('anon', 'public.lawyer_signup_verifications', 'SELECT')
       as ok;
select 'Lawyer signup RPCs service_role only (run 20261124_70)' as check,
       to_regprocedure('public.lawyer_otp_verify(uuid, text, text)') is not null
       and not has_function_privilege('authenticated', 'public.lawyer_signup_registry_mobile(uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.lawyer_signup_registry_check(uuid, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.lawyer_otp_issue(uuid, text, text, text, text, text, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.lawyer_otp_verify(uuid, text, text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.lawyer_signup_registry_mobile(uuid)', 'EXECUTE')
       as ok;
select 'Private bucket lawyer-licences, own-folder insert only (run 20261124_70 as supabase_admin)' as check,
       exists (select 1 from storage.buckets where id = 'lawyer-licences' and public = false)
       and exists (select 1 from pg_catalog.pg_policy
                    where polrelid = 'storage.objects'::regclass and polname = 'lawyer-licences insert own' and polcmd = 'a')
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid = 'storage.objects'::regclass and polcmd <> 'a'
                          and (coalesce(pg_catalog.pg_get_expr(polqual, polrelid), '')
                               || coalesce(pg_catalog.pg_get_expr(polwithcheck, polrelid), '')) like '%lawyer-licences%')
       as ok;
-- <<< verify:l3_signup
-- >>> verify:l4_email
-- Reminder e-mails (owner F1 / N01-16 / N05-L14): run 20261125_20 any time.
-- Docker: supabase/tests/rls/email_reminder_log.test.sql
select 'Reminder e-mail log, service role only (run 20261125_20)' as check,
       to_regclass('public.email_reminder_log') is not null
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.email_reminder_log')), false)
       and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'email_reminder_log')
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('public.email_reminder_log') and contype = 'p'
                      and pg_catalog.pg_get_constraintdef(oid) ilike '%kind, subject_id, recipient_user_id, due_on%')
       and coalesce(not has_table_privilege('authenticated', to_regclass('public.email_reminder_log'), 'SELECT'), false)
       and coalesce(not has_table_privilege('anon', to_regclass('public.email_reminder_log'), 'SELECT'), false)
       and coalesce(has_table_privilege('service_role', to_regclass('public.email_reminder_log'), 'INSERT'), false)
       as ok;
-- <<< verify:l4_email
-- >>> verify:l5_community
select 'Community search column + Arabic fold (run 20261125_53)' as check,
       exists (select 1 from pg_catalog.pg_attribute
                where attrelid = 'public.community_posts'::regclass and attname = 'search_fts'
                  and attgenerated = 's' and not attisdropped)
       and to_regclass('public.idx_community_posts_search_fts') is not null
       and to_regprocedure('public.community_fold(text)') is not null
       and has_function_privilege('authenticated', 'public.community_fold(text)', 'EXECUTE')
       as ok;
select 'Community saves own-row only, no guest (run 20261125_53)' as check,
       to_regclass('public.community_saves') is not null
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.community_saves')), false)
       and not has_table_privilege('anon', 'public.community_saves', 'SELECT')
       and not has_table_privilege('authenticated', 'public.community_saves', 'UPDATE')
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_saves'
                    and policyname = 'users save readable community posts' and with_check ilike '%community_post_readable%')
       as ok;
select 'Community best answer by the author only (run 20261125_53)' as check,
       to_regprocedure('public.community_set_best_answer(uuid, uuid)') is not null
       and not has_function_privilege('anon', 'public.community_set_best_answer(uuid, uuid)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.community_set_best_answer(uuid, uuid)', 'EXECUTE')
       and not has_column_privilege('authenticated', 'public.community_posts', 'accepted_answer_id', 'UPDATE')
       as ok;
select 'Community votes own-row + recount trigger (20261016_06, checked by 20261125_53)' as check,
       exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_community_votes_recount')
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_votes'
                    and cmd = 'INSERT' and with_check ilike '%community_post_readable%')
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_votes'
                    and cmd = 'DELETE' and qual ilike '%uid()%')
       as ok;
-- <<< verify:l5_community
-- >>> verify:l5_demo
-- Demo accounts (owner S3 / R11): run 20261125_50 after 20261124_10.
select 'Demo accounts: profiles.is_demo + flag guard (run 20261125_50)' as check,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_demo')
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.profiles'::regclass and tgname = 'trg_profiles_is_demo_guard' and not tgisinternal)
       and to_regprocedure('public.is_demo_user(uuid)') is not null
       and not has_function_privilege('authenticated', 'public.is_demo_user(uuid)', 'EXECUTE')
       as ok;
select 'Demo accounts: no payment, no founder seat (re-run 20261125_50 after any re-run of 20261124_10)' as check,
       exists (select 1 from pg_catalog.pg_trigger
                where tgrelid = 'public.payment_orders'::regclass and tgname = 'trg_demo_guard' and not tgisinternal)
       and pg_catalog.pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure) like '%demo_account%'
       and pg_catalog.pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure) like '%15 minutes%'
       and not has_function_privilege('authenticated', 'public.founder_reserve_seat(uuid, uuid)', 'EXECUTE')
       as ok;
select 'Demo accounts: every guarded table that exists here carries trg_demo_guard (run 20261125_50)' as check,
       not exists (
         select 1
           from (values ('community_posts', 'author_id'), ('community_answers', 'author_id'),
                        ('community_votes', 'user_id'), ('community_reports', 'reporter_user_id'),
                        ('reviews', 'reviewer_id'), ('library_issue_reports', 'user_id'),
                        ('marketplace_listings', 'owner_id'), ('marketplace_offers', 'offeror_id'),
                        ('service_requests', 'requester_user_id'), ('consultations', 'requester_user_id'),
                        ('lawyer_clients', 'owner_user_id')) v(t, col)
          where exists (select 1 from information_schema.columns c
                         where c.table_schema = 'public' and c.table_name = v.t and c.column_name = v.col)
            and not exists (select 1 from pg_catalog.pg_trigger tg
                             where tg.tgrelid = to_regclass('public.' || v.t)
                               and tg.tgname = 'trg_demo_guard' and not tg.tgisinternal))
       as ok;
-- <<< verify:l5_demo

-- >>> verify:l4_lawyer
-- Batch l4-lawyer (owner 13 Nov N01-19/21/22, F7, Q468–Q470): run 20261125_40 BEFORE the deploy.
select 'Restricted firm cases: column + case_visible + restrictive SELECT policies, authenticated only (run 20261125_40)' as check,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'service_requests' and column_name = 'is_restricted')
       and to_regprocedure('public.case_visible(text)') is not null
       and not has_function_privilege('anon', 'public.case_visible(text)', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_policy
                    where polrelid = 'public.service_requests'::regclass
                      and polname = 'restricted case: case team only' and not polpermissive and polcmd = 'r')
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polname = 'restricted case rows: case team only' and not polpermissive and polcmd = 'r'
               and polrelid in ('public.hearings'::regclass, 'public.tasks'::regclass, 'public.case_stages'::regclass,
                                'public.case_notes'::regclass, 'public.deadlines'::regclass)) = 5
       and not exists (select 1 from pg_catalog.pg_policy
                        where polname in ('restricted case: case team only', 'restricted case rows: case team only')
                          and not (polroles @> array[(select oid from pg_catalog.pg_roles where rolname = 'authenticated')]))
       as ok;
select 'Restricting a case only through set_case_restricted (run 20261125_40)' as check,
       to_regprocedure('public.set_case_restricted(text, boolean)') is not null
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                       where p.oid = to_regprocedure('public.set_case_restricted(text, boolean)')), false)
       and not has_function_privilege('anon', 'public.set_case_restricted(text, boolean)', 'EXECUTE')
       as ok;
select 'AI run linked to a case: ai_runs.case_request_id readable, not writable by sessions (run 20261125_40)' as check,
       to_regclass('public.ai_runs') is null
       or (exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'ai_runs' and column_name = 'case_request_id')
           and has_column_privilege('authenticated', 'public.ai_runs', 'case_request_id', 'SELECT')
           and not has_table_privilege('authenticated', 'public.ai_runs', 'UPDATE'))
       as ok;
select 'Firm invitation links: team_invitations written only by the definer functions (run 20261125_40)' as check,
       to_regclass('public.team_invitations') is not null
       and not has_table_privilege('authenticated', 'public.team_invitations', 'INSERT')
       and not has_table_privilege('authenticated', 'public.team_invitations', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.team_invitations', 'DELETE')
       and not has_table_privilege('anon', 'public.team_invitations', 'SELECT')
       and to_regprocedure('public.create_firm_team_invitation(uuid, text, text)') is not null
       and to_regprocedure('public.redeem_firm_team_invitation(text)') is not null
       and to_regprocedure('public.cancel_firm_team_invitation(uuid)') is not null
       and not has_function_privilege('anon', 'public.redeem_firm_team_invitation(text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.is_firm_manager(uuid, uuid)', 'EXECUTE')
       as ok;
select 'Leaving a firm: leave_firm + the removed-member transfer trigger (run 20261125_40; 20261026_70)' as check,
       to_regprocedure('public.leave_firm(uuid)') is not null
       and not has_function_privilege('anon', 'public.leave_firm(uuid)', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.firm_members'::regclass and tgname = 'trg_firm_members_removed_transfer'
                      and not tgisinternal and tgenabled <> 'D')
       as ok;
select 'Firm points counter: finance manager admitted + firm_points_overview (run 20261125_40)' as check,
       to_regprocedure('public.firm_points_overview(uuid)') is not null
       and not has_function_privilege('anon', 'public.firm_points_overview(uuid)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.firm_points_overview(uuid)', 'EXECUTE')
       and coalesce(position('finance_manager' in pg_catalog.pg_get_functiondef(to_regprocedure('public.firm_member_points_usage(uuid)'))) > 0, false)
       as ok;
-- <<< verify:l4_lawyer
-- >>> verify:l6_reader
-- Batch l6-reader (owner 13 Nov N06-40..43, the reader's law map): run 20261126_10 any time.
select 'Reader law map: library_reader_law_links, service role only, security invoker (run 20261126_10)' as check,
       to_regprocedure('public.library_reader_law_links(text, integer)') is not null
       and not has_function_privilege('anon', 'public.library_reader_law_links(text, integer)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.library_reader_law_links(text, integer)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.library_reader_law_links(text, integer)', 'EXECUTE')
       and not coalesce((select p.prosecdef from pg_catalog.pg_proc p
                          where p.oid = to_regprocedure('public.library_reader_law_links(text, integer)')), true)
       as ok;
-- <<< verify:l6_reader

-- >>> verify:l6_invoice
-- Batch l6-invoice (owner 17-Nov N01-11 / N01-14, Q484): run 20261126_30 BEFORE the deploy.
select 'Invoice VAT (Q484): create_lawyer_invoice_v3 + invoice_issuer_vat, service role only (run 20261126_30)' as check,
       to_regprocedure('public.create_lawyer_invoice_v3(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text)') is not null
       and to_regprocedure('public.invoice_issuer_vat(uuid)') is not null
       and not has_function_privilege('authenticated', 'public.create_lawyer_invoice_v3(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.invoice_issuer_vat(uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.invoice_issuer_vat(uuid)', 'EXECUTE')
       and coalesce(position('1500' in pg_catalog.pg_get_functiondef(to_regprocedure('public.create_lawyer_invoice_v3(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text)'))) > 0, false)
       as ok;
select 'Lawyer VAT number: branding_vaults.vat_number, shape-checked, no session write (run 20261126_30)' as check,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'branding_vaults' and column_name = 'vat_number')
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.branding_vaults'::regclass and conname = 'branding_vaults_vat_number_check')
       and not has_column_privilege('authenticated', 'public.branding_vaults', 'vat_number', 'UPDATE')
       and not has_column_privilege('authenticated', 'public.branding_vaults', 'vat_number', 'INSERT')
       as ok;
select 'Invoice void (N01-14): status void + reason/who/when CHECK + void_lawyer_invoice, service role only (run 20261126_30)' as check,
       exists (select 1 from pg_catalog.pg_constraint
                where conrelid = 'public.payments'::regclass and conname = 'payments_status_check'
                  and pg_catalog.pg_get_constraintdef(oid) like '%''void''%')
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.payments'::regclass and conname = 'payments_void_fields_check')
       and to_regprocedure('public.void_lawyer_invoice(text,uuid,text)') is not null
       and not has_function_privilege('authenticated', 'public.void_lawyer_invoice(text,uuid,text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.void_lawyer_invoice(text,uuid,text)', 'EXECUTE')
       as ok;
-- <<< verify:l6_invoice
-- >>> verify:l6_ledger
-- Batch l6-ledger (owner TODO F3/F4): run 20261126_40 BEFORE the deploy.
select 'Time entries / expenses / client trust ledger: RLS, finance-role reads, restricted-case policy, void guard, no session DELETE (run 20261126_40)' as check,
       to_regclass('public.time_entries') is not null
       and to_regclass('public.lawyer_expenses') is not null
       and to_regclass('public.client_trust_ledger') is not null
       and (select pg_catalog.bool_and(c.relrowsecurity) from pg_catalog.pg_class c
             where c.oid in ('public.time_entries'::regclass, 'public.lawyer_expenses'::regclass, 'public.client_trust_ledger'::regclass))
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polname = 'restricted case rows: case team only' and not polpermissive and polcmd = 'r'
               and polrelid in ('public.time_entries'::regclass, 'public.lawyer_expenses'::regclass, 'public.client_trust_ledger'::regclass)) = 3
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid in ('public.time_entries'::regclass, 'public.lawyer_expenses'::regclass, 'public.client_trust_ledger'::regclass)
                          and polcmd in ('d', '*'))
       and not has_table_privilege('authenticated', 'public.time_entries', 'DELETE')
       and not has_table_privilege('authenticated', 'public.lawyer_expenses', 'DELETE')
       and not has_table_privilege('authenticated', 'public.client_trust_ledger', 'DELETE')
       and not has_column_privilege('authenticated', 'public.client_trust_ledger', 'amount_halalas', 'UPDATE')
       and not has_column_privilege('authenticated', 'public.time_entries', 'firm_id', 'UPDATE')
       and not has_table_privilege('anon', 'public.time_entries', 'SELECT')
       and not has_table_privilege('anon', 'public.client_trust_ledger', 'SELECT')
       and (select pg_catalog.count(*) from pg_catalog.pg_trigger
             where tgname in ('trg_00_time_entries_guard', 'trg_00_lawyer_expenses_guard', 'trg_00_client_trust_ledger_guard')
               and not tgisinternal and tgenabled <> 'D') = 3
       as ok;
select 'Firm finance read rule + trust balance: definer, empty search_path, no guest EXECUTE (run 20261126_40)' as check,
       to_regprocedure('public.can_read_firm_finance(uuid)') is not null
       and to_regprocedure('public.client_trust_balance(uuid)') is not null
       and coalesce((select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_catalog.pg_proc p
                       where p.oid in (to_regprocedure('public.can_read_firm_finance(uuid)'),
                                       to_regprocedure('public.finance_target_ok(text, uuid, uuid)'),
                                       to_regprocedure('public.trust_reader_ok(uuid, uuid)'),
                                       to_regprocedure('public.trust_target_ok(uuid, text, uuid)'),
                                       to_regprocedure('public.client_trust_balance(uuid)'))), false)
       and not has_function_privilege('anon', 'public.client_trust_balance(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.can_read_firm_finance(uuid)', 'EXECUTE')
       and coalesce(position('finance_manager' in pg_catalog.pg_get_functiondef(to_regprocedure('public.can_read_firm_finance(uuid)'))) > 0, false)
       as ok;
select 'A voided invoice frees its billed time/expense lines (20261126_40 §4b)' as check,
       exists (select 1 from pg_trigger where tgname = 'trg_release_billed_lines_on_void'
               and tgrelid = 'public.payments'::regclass and not tgisinternal) as ok;
-- <<< verify:l6_ledger
-- >>> verify:l6_accounts
-- 2026-11-26 — 20261126_50_accounts_limits.sql (owner TODO R9, S9, firm seat cap):
-- run BEFORE the l6-accounts deploy (the onboarding claim writes the two new
-- columns). Re-run it after any re-run of 20261030_12 (firm_court_rows_stay_with_member).
-- Docker: supabase/tests/rls/accounts_limits_l6.test.sql
select 'R9: lawyer_profiles.practice_kind_confirmed_at (no session privilege) + firm_profiles.firm_kind (run 20261126_50)' as check,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'lawyer_profiles' and column_name = 'practice_kind_confirmed_at')
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.firm_profiles'::regclass and conname = 'firm_profiles_firm_kind_check')
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.lawyer_profiles'::regclass and tgname = 'trg_lawyer_profiles_kind_confirmed' and not tgisinternal)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.firm_profiles'::regclass and tgname = 'trg_firm_profiles_kind_guard' and not tgisinternal)
       and not has_column_privilege('authenticated', 'public.lawyer_profiles', 'practice_kind_confirmed_at', 'UPDATE')
       and pg_catalog.pg_get_functiondef('public.firm_court_rows_stay_with_member(uuid)'::regprocedure) like '%consulting_office%'
       as ok;
select 'S9: free solo lawyer capped at 5 active cases / 10 clients (run 20261126_50)' as check,
       exists (select 1 from pg_catalog.pg_trigger
                where tgrelid = 'public.service_requests'::regclass and tgname = 'trg_solo_lawyer_case_cap' and not tgisinternal)
       and (to_regclass('public.lawyer_clients') is null
            or exists (select 1 from pg_catalog.pg_trigger
                        where tgrelid = 'public.lawyer_clients'::regclass and tgname = 'trg_solo_lawyer_client_cap' and not tgisinternal))
       -- l16 (20261206_70, owner س٢١٢): after it the free allowance is the l16_roles block's to check (0/0 by default)
       and (select case when to_regprocedure('public.office_features_locked(uuid)') is null
                        then l.cases = 5 and l.clients = 10 else l.cases >= 0 and l.clients >= 0 end
              from public.solo_lawyer_limits() l)
       and not has_function_privilege('authenticated', 'public.solo_lawyer_is_capped(uuid)', 'EXECUTE')
       as ok;
select 'Firm seat cap: members + invitation links (basic 5 / enterprise 15 / max_seats override) (run 20261126_50)' as check,
       exists (select 1 from pg_catalog.pg_trigger
                where tgrelid = 'public.firm_members'::regclass and tgname = 'trg_firm_seat_cap' and not tgisinternal)
       and (to_regclass('public.team_invitations') is null
            or exists (select 1 from pg_catalog.pg_trigger
                        where tgrelid = 'public.team_invitations'::regclass and tgname = 'trg_firm_invite_seat_cap' and not tgisinternal))
       and public.firm_plan_seat_cap('firm-basic') = 5
       and public.firm_plan_seat_cap('firm-enterprise') = 15
       and not has_function_privilege('authenticated', 'public.firm_seat_cap(uuid)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.firm_seat_status(uuid)', 'EXECUTE')
       as ok;
-- <<< verify:l6_accounts
-- >>> verify:l6_pay
-- Batch l6-pay (Q511 pro-rata upgrade, coupon lock): run 20261126_60 BEFORE the deploy.
select 'Limited coupons reserved at checkout: coupon_reservations + coupon_reserve, service role only (run 20261126_60)' as check,
       case when to_regclass('public.coupon_reservations') is null
              or to_regprocedure('public.coupon_reserve(uuid, uuid, uuid)') is null then false else
       coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.coupon_reservations')), false)
       and not exists (select 1 from pg_catalog.pg_policy where polrelid = to_regclass('public.coupon_reservations'))
       and not has_table_privilege('anon', 'public.coupon_reservations', 'SELECT')
       and not has_table_privilege('authenticated', 'public.coupon_reservations', 'SELECT')
       and not has_table_privilege('authenticated', 'public.coupon_reservations', 'INSERT')
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                       where p.oid = to_regprocedure('public.coupon_reserve(uuid, uuid, uuid)')), false)
       and not has_function_privilege('anon', 'public.coupon_reserve(uuid, uuid, uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.coupon_reserve(uuid, uuid, uuid)', 'EXECUTE')
       end as ok;
select 'One prorated upgrade order per credited plan set: payment_orders_proration_once_key (run 20261126_60)' as check,
       to_regclass('public.payment_orders_proration_once_key') is not null
       and pg_catalog.pg_get_indexdef(to_regclass('public.payment_orders_proration_once_key')) like 'CREATE UNIQUE INDEX%proration%key%'
       as ok;
-- <<< verify:l6_pay
-- >>> verify:l6_tools
select 'Named case boards: canvas_boards with RLS as case_graphs, no guest grant, 20-board cap (run 20261126_70)' as check,
       to_regclass('public.canvas_boards') is not null
       and coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.canvas_boards')), false)
       and (select pg_catalog.count(*) from pg_catalog.pg_policy where polrelid = to_regclass('public.canvas_boards')) = 7
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polrelid = to_regclass('public.canvas_boards') and polpermissive = false) = 3
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = to_regclass('public.canvas_boards') and tgname = 'trg_canvas_boards_cap' and not tgisinternal)
       and not has_table_privilege('anon', 'public.canvas_boards', 'SELECT')
       and has_table_privilege('authenticated', 'public.canvas_boards', 'SELECT')
       as ok;
-- <<< verify:l6_tools
-- >>> verify:l7_misc
-- 2026-11-27 — owner ٢٣: staff publish to the lawyers' open requests (consultation / case / drafting),
-- test accounts (profiles.is_demo / test_accounts) never listed. Run 20261127_70 any time.
-- Docker: supabase/tests/rls/open_requests_publish.test.sql
select 'Open requests: staff publish + type filter + no test accounts (run 20261127_70)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_attribute
         where attrelid = 'public.service_requests'::regclass and not attisdropped
           and attname in ('marketplace_published_at', 'marketplace_published_by', 'marketplace_category')) = 3
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.service_requests'::regclass and conname = 'service_requests_marketplace_category_check')
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.service_requests'::regclass
                      and tgname = 'trg_02_service_requests_marketplace_guard' and tgenabled <> 'D')
       and coalesce(pg_catalog.pg_get_function_result(to_regprocedure('public.marketplace_open_requests(integer, integer)'))
                      like '%category%', false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                      'marketplace_published_at is not null') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                      'test_accounts') > 0, false)
       and not has_function_privilege('anon', 'public.marketplace_open_requests(integer, integer)', 'EXECUTE')
       as ok;
-- <<< verify:l7_misc
-- >>> verify:l7_testacct
-- One test-account mode (l7 decision 3): run 20261127_80 AFTER the l7 deploy (and after any re-run of 20261125_50).
select 'Test accounts: is_test_account (is_demo or test_accounts, not staff), service role only (run 20261127_80)' as check,
       to_regprocedure('public.is_test_account(uuid)') is not null
       and not has_function_privilege('authenticated', 'public.is_test_account(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.is_test_account(uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.test_account_stamp_rows(uuid)', 'EXECUTE')
       as ok;
select 'Test accounts pay in Moyasar TEST mode only: payment_orders.trg_demo_guard runs test_account_payment_guard (run 20261127_80)' as check,
       to_regprocedure('public.test_account_payment_guard()') is not null
       and exists (select 1 from pg_catalog.pg_trigger t
                    where t.tgrelid = 'public.payment_orders'::regclass and t.tgname = 'trg_demo_guard' and not t.tgisinternal
                      and t.tgfoid = to_regprocedure('public.test_account_payment_guard()'))
       and pg_catalog.pg_get_functiondef(to_regprocedure('public.test_account_payment_guard()')) like '%gateway_mode%'
       as ok;
select 'Test accounts: sandbox, no open request, caps 5/5 and the «تجريبي» tag cover test_accounts too (run 20261127_80)' as check,
       pg_catalog.pg_get_functiondef('public.demo_guard_sandbox_row()'::regprocedure) like '%is_test_account%'
       and pg_catalog.pg_get_functiondef('public.demo_guard_sandbox_row()'::regprocedure) like '%demo_account:open_request%'
       and pg_catalog.pg_get_functiondef('public.demo_guard_sandbox_row()'::regprocedure) like '%test_account%true%'
       and (select l.cases = 5 and l.consultations = 5 from public.demo_account_limits() l)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.test_accounts'::regclass and tgname = 'trg_test_accounts_stamp' and not tgisinternal)
       as ok;
-- <<< verify:l7_testacct
-- >>> verify:l7_founder
-- Batch l7 (decisions 1, 2, 3, 4 of 18 Nov 2026): run 20261127_10 AFTER the deploy.
-- Docker: supabase/tests/rls/founder_l7.test.sql
select 'Founder: a pending lawyer may pay, the seat waits in pending_verification and is revoked on rejection (run 20261127_10)' as check,
       coalesce((select pg_catalog.pg_get_constraintdef(c.oid) like '%pending_verification%'
                   from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.founder_seats'::regclass and c.conname = 'founder_seats_status_check'), false)
       and coalesce(pg_catalog.pg_get_indexdef(to_regclass('public.founder_seats_one_per_user')) like '%pending_verification%', false)
       and coalesce((select pg_catalog.pg_get_functiondef(p.oid) like '%''verified'', ''pending''%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%demo_account%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%15 minutes%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%not_advocate%'
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'founder_reserve_seat' limit 1), false)
       and coalesce((select pg_catalog.pg_get_functiondef(p.oid) like '%pending_verification%'
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'founder_revoke' limit 1), false)
       as ok;
select 'Founder: a paid order is never refused for want of a seat (founder_oversold), library_question kept (run 20261127_10)' as check,
       coalesce((select pg_catalog.pg_get_functiondef(p.oid) like '%founder_oversold%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%pending_verification%'
                        and pg_catalog.pg_get_functiondef(p.oid) like '%''library_question'', 20, 20%'
                        and pg_catalog.pg_get_functiondef(p.oid) not like '%return ''full''%'
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'founder_activate' limit 1), false)
       as ok;
select 'Founder counter: test / demo / test-mode seats never count, seats_left never negative, overflow for the admin (run 20261127_10)' as check,
       to_regprocedure('public.founder_seat_counted(uuid, uuid)') is not null
       and not has_function_privilege('authenticated', 'public.founder_seat_counted(uuid, uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.founder_seat_summary()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.founder_seat_summary()', 'EXECUTE')
       and exists (select 1 from information_schema.parameters
                    where specific_schema = 'public' and specific_name like 'founder_seat_summary%'
                      and parameter_mode = 'OUT' and parameter_name = 'overflow')
       as ok;
select 'Founder top-up discount rate setting founder_topup_discount_bps (run 20261127_10)' as check,
       exists (select 1 from public.platform_settings
                where key = 'founder_topup_discount_bps' and jsonb_typeof(value) = 'number')
       as ok;
-- <<< verify:l7_founder
-- >>> verify:l7_points — supabase/tests/rls/points_wallets_l7.test.sql
-- 2026-11-19 — 20261127_40_points_wallets.sql (batch l7, decisions 5–9):
-- wallets on points_lots, debit_points by wallet → plan → purchased →
-- bonus/gift, credit_wallet_points, points_expire_lots + expiry notices, the
-- free library questions once per account, four settings. Run BEFORE the
-- deploy. Read-only, safe to repeat. Every row must say ok = true
-- (false = run 20261127_40).
select 'points_lots.wallet_scope exists, checked, readable by its owner' as check_name,
       coalesce((select true from information_schema.columns
                  where table_schema = 'public' and table_name = 'points_lots' and column_name = 'wallet_scope'), false)
       and exists (select 1 from pg_constraint where conrelid = to_regclass('public.points_lots')
                    and conname = 'points_lots_wallet_scope_check')
       and coalesce((select has_column_privilege('authenticated', 'public.points_lots', 'wallet_scope', 'SELECT')
                      where to_regclass('public.points_lots') is not null
                        and exists (select 1 from information_schema.columns
                                     where table_schema = 'public' and table_name = 'points_lots' and column_name = 'wallet_scope')), false) as ok;

select 'points_lots_source_check allows plan / topup / bonus / gift and the old kinds' as check_name,
       coalesce((select pg_get_constraintdef(oid) like '%gift%' and pg_get_constraintdef(oid) like '%refund_restore%'
                        and pg_get_constraintdef(oid) like '%plan_monthly%'
                   from pg_constraint where conrelid = to_regclass('public.points_lots')
                    and conname = 'points_lots_source_check'), false) as ok;

select 'debit_points keeps the lock order and spends by wallet (one overload)' as check_name,
       coalesce((select pg_get_functiondef(p.oid) ~* 'order\s+by\s+pl\.expires_at\s*,\s*pl\.created_at\s*,\s*pl\.id\s+for\s+update'
                        and pg_get_functiondef(p.oid) like '%library_agent%'
                        and pg_get_functiondef(p.oid) like '%''library-assistant''%'
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_proc p where p.oid = to_regprocedure('public.debit_points(uuid,int,text,text)')), false)
       and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'debit_points') = 1 as ok;

select 'credit_wallet_points / points_expire_lots / ai_free_question_status: definer, search_path '''', service role only' as check_name,
       coalesce((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                 and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                 and has_function_privilege('service_role', p.oid, 'EXECUTE')) and count(*) = 3
                   from pg_proc p
                  where p.oid in (to_regprocedure('public.credit_wallet_points(uuid,int,text,timestamptz,uuid,text,text)'),
                                  to_regprocedure('public.points_expire_lots(int)'),
                                  to_regprocedure('public.ai_free_question_status(uuid)'))), false) as ok;

select 'ai_start_free_question is the once-only library question (one overload, service role only)' as check_name,
       coalesce((select pg_get_functiondef(p.oid) like '%ai_free_question_uses%'
                        and pg_get_functiondef(p.oid) like '%''library-assistant''%'
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_free_question(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false)
       and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'ai_start_free_question') = 1 as ok;

select 'points_lot_expiry_notices and ai_free_question_uses: RLS on, no session privilege' as check_name,
       coalesce((select bool_and(c.relrowsecurity) and count(*) = 2 from pg_class c
                  where c.oid in (to_regclass('public.points_lot_expiry_notices'), to_regclass('public.ai_free_question_uses'))), false)
       and case when to_regclass('public.points_lot_expiry_notices') is null or to_regclass('public.ai_free_question_uses') is null then false
                else not exists (
                  select 1 from (values ('anon'), ('authenticated')) r(role),
                                (values ('public.points_lot_expiry_notices'), ('public.ai_free_question_uses')) t(tbl),
                                (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) p(priv)
                   where has_table_privilege(r.role, t.tbl, p.priv)) end as ok;

select 'the four settings exist' as check_name,
       (select count(*) from public.platform_settings
         where key in ('library_plan_points', 'gift_valid_days', 'min_topup_by_account_type', 'free_questions_by_account_type')) = 4 as ok;

-- informational: lots that expired but still hold points (the cron empties them)
select 'expired lots still holding points (info — the points-expiry cron empties them)' as check_name,
       true as ok,
       (select count(*) from public.points_lots where expires_at <= now() and points_left > 0) as expired_with_points;
-- <<< verify:l7_points
-- >>> verify:l7_community
-- Batch l7-community (owner ٢٥ / ٤٠ / ٤٢): run 20261127_60 before or after the deploy.
select 'Community: posts and answers wait for review (pending_review/rejected, review trigger, author-only arm, setting row) (run 20261127_60)' as check,
       exists (select 1 from pg_catalog.pg_trigger where tgrelid = to_regclass('public.community_posts')
                  and tgname = 'trg_community_posts_review' and not tgisinternal)
       and exists (select 1 from pg_catalog.pg_trigger where tgrelid = to_regclass('public.community_answers')
                  and tgname = 'trg_community_answers_review' and not tgisinternal)
       and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'community_posts'
                  and policyname = 'anyone reads public community posts' and qual ilike '%pending_review%')
       and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'community_answers'
                  and policyname = 'anyone reads active community answers' and qual ilike '%pending_review%')
       and exists (select 1 from public.platform_settings where key = 'community_prepublish_review')
       and to_regprocedure('public.community_verified_office_users(uuid[])') is not null
       and not has_function_privilege('authenticated', 'public.community_verified_office_users(uuid[])', 'EXECUTE')
       as ok;
select 'Suspension freezes, never cancels: account_suspension_freezes + freeze open/lift, service role only (run 20261127_60)' as check,
       to_regclass('public.account_suspension_freezes') is not null
       and coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.account_suspension_freezes')), false)
       and not has_table_privilege('authenticated', 'public.account_suspension_freezes', 'SELECT')
       and to_regprocedure('public.account_freeze_open(uuid,uuid,text)') is not null
       and to_regprocedure('public.account_freeze_lift(uuid,uuid)') is not null
       and not has_function_privilege('authenticated', 'public.account_freeze_open(uuid,uuid,text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.account_freeze_lift(uuid,uuid)', 'EXECUTE')
       as ok;
select 'Library devices: e-mail code per new device, third device suspends, one open session (switch stays as set) (run 20261127_60)' as check,
       to_regprocedure('public.library_device_gate(uuid,text,text,uuid,boolean)') is not null
       and to_regprocedure('public.library_device_code_issue(uuid,text,text)') is not null
       and to_regprocedure('public.library_device_code_verify(uuid,text,text,uuid)') is not null
       and not has_function_privilege('authenticated', 'public.library_device_gate(uuid,text,text,uuid,boolean)', 'EXECUTE')
       and not has_column_privilege('authenticated', 'public.user_devices', 'code_hash', 'SELECT')
       as ok;
-- <<< verify:l7_community
-- >>> verify:l7_admin2fa
-- Batch l7-admin2fa (owner item 18, admin TOTP): run 20261127_50 before or after the deploy.
select 'Admin 2FA: is_admin() needs aal2 once a factor is verified; backup codes + login events service role only (run 20261127_50)' as check,
       position('aal2' in pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure)) > 0
       and position('mfa_factors' in pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure)) > 0
       and to_regclass('public.admin_mfa_backup_codes') is not null
       and to_regclass('public.admin_mfa_events') is not null
       and coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.admin_mfa_backup_codes')), false)
       and coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.admin_mfa_events')), false)
       and not exists (select 1 from pg_catalog.pg_policy where polrelid in (to_regclass('public.admin_mfa_backup_codes'), to_regclass('public.admin_mfa_events')))
       and not has_table_privilege('authenticated', 'public.admin_mfa_backup_codes', 'SELECT')
       and not has_table_privilege('anon', 'public.admin_mfa_backup_codes', 'SELECT')
       and not has_table_privilege('authenticated', 'public.admin_mfa_events', 'SELECT')
       and to_regprocedure('public.admin_mfa_backup_code_consume(uuid, text)') is not null
       and to_regprocedure('public.admin_mfa_backup_codes_replace(uuid, text[])') is not null
       and to_regprocedure('public.admin_login_seen(uuid, uuid, text, text, text)') is not null
       and not has_function_privilege('authenticated', 'public.admin_mfa_backup_code_consume(uuid, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.admin_mfa_backup_codes_replace(uuid, text[])', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.admin_login_seen(uuid, uuid, text, text, text)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.admin_mfa_backup_code_consume(uuid, text)', 'EXECUTE')
       as ok;
-- <<< verify:l7_admin2fa
-- >>> verify:l7_refund
-- Batch l7-refund (decision 10: a VAT credit note for every refund/void): run 20261127_30 before or after the deploy.
select 'Credit notes: payment_credit_notes (own-rows SELECT, no session write) + issue_payment_credit_note service role only (run 20261127_30)' as check,
       case when to_regclass('public.payment_credit_notes') is null
              or to_regprocedure('public.issue_payment_credit_note(uuid)') is null then false else
       coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.payment_credit_notes')), false)
       and (select pg_catalog.count(*) from pg_catalog.pg_policy where polrelid = to_regclass('public.payment_credit_notes')) = 1
       and not has_table_privilege('anon', 'public.payment_credit_notes', 'SELECT')
       and has_any_column_privilege('authenticated', 'public.payment_credit_notes', 'SELECT')
       and not has_table_privilege('authenticated', 'public.payment_credit_notes', 'INSERT')
       and not has_table_privilege('authenticated', 'public.payment_credit_notes', 'UPDATE')
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                       where p.oid = to_regprocedure('public.issue_payment_credit_note(uuid)')), false)
       and not has_function_privilege('anon', 'public.issue_payment_credit_note(uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.issue_payment_credit_note(uuid)', 'EXECUTE')
       end as ok;
select 'Every refunded / voided platform order has its credit note (run 20261127_30; a gap: «إصدار الإشعار الدائن» on the admin orders page)' as check,
       -- query_to_xml: the table is named only inside text, so this parses before 20261127_30 runs
       case when to_regclass('public.payment_credit_notes') is null then false else
       (xpath('/row/n/text()', query_to_xml(
         'select count(*) as n from public.payment_orders o
           where o.status in (''refunded'', ''voided'') and o.merchant = ''platform''
             and o.receipt_number is not null and o.paid_at is not null and o.live is not null
             and o.refunded_halalas = o.total_halalas
             and not exists (select 1 from public.payment_credit_notes c where c.order_id = o.id)', false, true, '')))[1]::text = '0'
       end as ok;
-- <<< verify:l7_refund
-- >>> verify:l8_offers
-- Batch l8-offers (owner item 5, the offers system): run 20261128_50 before or after the deploy.
select 'Offers: offers / offer_dismissals / offer_events — RLS on, no policy, no session privilege, offer_event_counts service role only (run 20261128_50)' as check,
       case when to_regclass('public.offers') is null or to_regclass('public.offer_dismissals') is null
              or to_regclass('public.offer_events') is null
              or to_regprocedure('public.offer_event_counts()') is null then false else
       coalesce((select bool_and(c.relrowsecurity) from pg_catalog.pg_class c
                  where c.oid in (to_regclass('public.offers'), to_regclass('public.offer_dismissals'), to_regclass('public.offer_events'))), false)
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid in (to_regclass('public.offers'), to_regclass('public.offer_dismissals'), to_regclass('public.offer_events')))
       and not has_table_privilege('anon', 'public.offers', 'SELECT')
       and not has_table_privilege('authenticated', 'public.offers', 'SELECT')
       and not has_table_privilege('authenticated', 'public.offers', 'UPDATE')
       and not has_table_privilege('authenticated', 'public.offer_dismissals', 'SELECT')
       and not has_table_privilege('authenticated', 'public.offer_dismissals', 'INSERT')
       and not has_table_privilege('authenticated', 'public.offer_events', 'INSERT')
       and not has_function_privilege('authenticated', 'public.offer_event_counts()', 'EXECUTE')
       and has_function_privilege('service_role', 'public.offer_event_counts()', 'EXECUTE')
       end as ok;
select 'Offers: the founder offer is a row — verified advocate lawyers only (consultant outside), seats read from the campaign, requires_invite_code present and empty (run 20261128_50)' as check,
       case when to_regclass('public.offers') is null then false else
       (xpath('/row/n/text()', query_to_xml(
         'select count(*) as n from public.offers
           where slug = ''founder-2026'' and campaign_id = ''founder-2026''
             and audience_account_types = array[''lawyer'']::text[] and audience_verification = ''verified''
             and seats_total is null and requires_invite_code is null', false, true, '')))[1]::text = '1'
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('public.offers') and conname = 'offers_founder_audience_check')
       end as ok;
-- <<< verify:l8_offers
-- >>> verify:l8_payref
-- Batch l8 payref (owner 18 Nov: founder discount = the membership year, ٥٣ extra-seat price stored only, ٥٦ individual 100): run 20261128_10 before or after the deploy.
select 'Payref settings: founder_topup_discount_expires (months/until), firm_extra_seat_price_sar {"sar"}, individual top-up minimum, no «lifetime» discount wording (run 20261128_10)' as check,
       exists (select 1 from public.platform_settings
                where key = 'founder_topup_discount_expires' and pg_catalog.jsonb_typeof(value) = 'object'
                  and (value ? 'months_after_activation' or value ? 'until'))
       and exists (select 1 from public.platform_settings where key = 'firm_extra_seat_price_sar' and value ? 'sar')
       and exists (select 1 from public.platform_settings where key = 'min_topup_by_account_type' and value ? 'individual')
       and not exists (select 1 from public.platform_settings
                        where key like 'founder_topup_discount%' and pg_catalog.strpos(coalesce(description, ''), 'مدى الحياة') > 0) as ok;
-- <<< verify:l8_payref
-- >>> verify:l8_libguard
-- Batch l8-libguard (owner message 18 Nov, items 2 + 3.2): run 20261128_30 before or after the deploy.
select 'Library public guard: library_public_protection, public_full_rulings_per_collection, library_feqh_free_pages seeded (run 20261128_30)' as check,
       (select pg_catalog.count(*) from public.platform_settings
         where key in ('library_public_protection', 'public_full_rulings_per_collection', 'library_feqh_free_pages')) = 3
       as ok;
select 'daily_full_read_limit = 50 for a person and a member; slow cap below it (run 20261128_30)' as check,
       coalesce((select s.daily_docs = 50 and s.member_daily_docs = 50 and s.slow_daily_docs < 50
                   from public.library_monitor_settings s where s.id), false)
       as ok;
select 'No full-text library column is readable by anon (full listing: supabase/one-time/rls_proof.sql)' as check,
       not exists (
         select 1 from (values ('library.articles', 'text'), ('library.principles', 'text'), ('library.principles', 'facts'),
                               ('library.principles', 'reasons'), ('library.principles', 'ruling'), ('library.principle_paragraphs', 'text'),
                               ('library.feqh_blocks', 'matn'), ('library.feqh_blocks', 'sharh'), ('library.decree_pages', 'content'),
                               ('library.laws', 'preamble')) as v(t, c)
          where case when exists (select 1 from information_schema.columns ic
                                   where ic.table_schema || '.' || ic.table_name = v.t and ic.column_name = v.c)
                     then has_column_privilege('anon', v.t, v.c, 'SELECT') else false end)
       as ok;
-- <<< verify:l8_libguard
-- >>> verify:l8_liblock
-- Batch l8-liblock (owner item 9 + ٥٨: the library per account type): run 20261128_20 before or after the deploy.
select 'Library per account type: setting + library_access_user_overrides (RLS, no session grant) + library_access_for service role only (run 20261128_20)' as check,
       case when to_regclass('public.library_access_user_overrides') is null
              or to_regprocedure('public.library_access_for(uuid)') is null then false else
       exists (select 1 from public.platform_settings where key = 'library_access_by_account_type')
       and coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.library_access_user_overrides')), false)
       and not has_table_privilege('anon', 'public.library_access_user_overrides', 'SELECT')
       and not has_table_privilege('authenticated', 'public.library_access_user_overrides', 'SELECT')
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                       where p.oid = to_regprocedure('public.library_access_for(uuid)')), false)
       and not has_function_privilege('anon', 'public.library_access_for(uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.library_access_for(uuid)', 'EXECUTE')
       end as ok;
select 'Free library questions (٥٨): only for a verified e-mail and an open library (ai_free_question_status of 20261128_20, not 20261127_40)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'library_access_for') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'email_confirmed_at') > 0,
                false) as ok;
-- <<< verify:l8_liblock

-- >>> verify:l8_refbox
-- Batch l8-refbox (owner decision ٦٠, the reader's law map shows only the link types matching his graph file): run 20261128_60 any time.
select 'Reader law map by link type: library_reader_law_links_typed, service role only, security invoker (run 20261128_60)' as check,
       to_regprocedure('public.library_reader_law_links_typed(text, text[], integer)') is not null
       and not has_function_privilege('anon', 'public.library_reader_law_links_typed(text, text[], integer)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.library_reader_law_links_typed(text, text[], integer)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.library_reader_law_links_typed(text, text[], integer)', 'EXECUTE')
       and not coalesce((select p.prosecdef from pg_catalog.pg_proc p
                          where p.oid = to_regprocedure('public.library_reader_law_links_typed(text, text[], integer)')), true)
       as ok;
-- <<< verify:l8_refbox
-- >>> verify:l9_parser
-- Batch l9-parser (owner file 18, our reply «خامساً» 2 + 3): run 20261129_70 BEFORE the next library load.
select 'Amendment cards: article_amendments.decree_id / paragraphs / text_status / position, still server-only (run 20261129_70)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_attribute
         where attrelid = 'library.article_amendments'::regclass and not attisdropped
           and attname in ('decree_id', 'paragraphs', 'text_status', 'position')) = 4
       and not has_table_privilege('anon', 'library.article_amendments', 'SELECT')
       and not has_table_privilege('authenticated', 'library.article_amendments', 'SELECT')
       as ok;
select 'Law summaries: laws.summary / summary_card / summary_status / summary_reviewed_at locked for anon; summary_brief = reviewed card first, else the preamble block (run 20261129_70)' as check,
       case when (select pg_catalog.count(*) from pg_catalog.pg_attribute
                   where attrelid = 'library.laws'::regclass and not attisdropped
                     and attname in ('summary', 'summary_card', 'summary_status', 'summary_reviewed_at')) <> 4
              or to_regprocedure('library.law_reviewed_summary_card(text, text)') is null then false else
       not has_column_privilege('anon', 'library.laws', 'summary', 'SELECT')
       and not has_column_privilege('anon', 'library.laws', 'summary_card', 'SELECT')
       and not has_column_privilege('authenticated', 'library.laws', 'summary', 'SELECT')
       and not has_column_privilege('authenticated', 'library.laws', 'summary_card', 'SELECT')
       and not has_function_privilege('anon', 'library.law_reviewed_summary_card(text, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'library.law_reviewed_summary_card(text, text)', 'EXECUTE')
       and has_function_privilege('service_role', 'library.law_reviewed_summary_card(text, text)', 'EXECUTE')
       and has_function_privilege('postgres', 'library.law_reviewed_summary_card(text, text)', 'EXECUTE')
       and coalesce((select a.attgenerated = 's'
                            and pg_catalog.pg_get_expr(d.adbin, d.adrelid) ~ 'law_reviewed_summary_card\(summary_card, summary_status\)'
                            and pg_catalog.pg_get_expr(d.adbin, d.adrelid) ~ 'law_summary_brief\(preamble\)'
                       from pg_catalog.pg_attribute a
                       join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                      where a.attrelid = 'library.laws'::regclass and a.attname = 'summary_brief' and not a.attisdropped), false)
       end as ok;
-- <<< verify:l9_parser
-- >>> verify:l9_secroles
-- Batch l9-secroles (owner file 15 rows 2, 3, 36): run 20261129_10 any time (before or after the deploy).
select 'Firm trainee / legal secretary read only assigned cases and clients: case_visible scoped branch + restrictive policies (run 20261129_10)' as check,
       case when to_regprocedure('public.firm_case_scoped_member(uuid)') is null then false else
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.case_visible(text)')), 'firm_case_scoped_member') > 0, false)
       and not has_function_privilege('anon', 'public.firm_case_scoped_member(uuid)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.firm_case_scoped_member(uuid)', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_policy
                    where polrelid = 'public.service_requests'::regclass
                      and polname = 'firm case: trainee and secretary see assigned cases only'
                      and not polpermissive and polcmd = 'r')
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polname = 'firm role scope: assigned only' and not polpermissive and polcmd = 'r'
               and polrelid in ('public.lawyer_clients'::regclass, 'public.lawyer_client_notes'::regclass,
                                'public.contracts'::regclass, 'public.consultations'::regclass)) = 4
       and not exists (select 1 from pg_catalog.pg_policy
                        where polname in ('firm case: trainee and secretary see assigned cases only', 'firm role scope: assigned only')
                          and not (polroles @> array[(select oid from pg_catalog.pg_roles where rolname = 'authenticated')]))
       and not exists (select 1 from (values ('time_entries'), ('lawyer_expenses'), ('client_trust_ledger')) v(t)
                        where to_regclass('public.' || v.t) is not null
                          and not exists (select 1 from pg_catalog.pg_policy p
                                           where p.polrelid = to_regclass('public.' || v.t)
                                             and p.polname = 'restricted case rows: case team only'
                                             and pg_catalog.pg_get_expr(p.polqual, p.polrelid) ilike '%created_by%'))
       end as ok;
select 'Company requests and roster by role on the server: business_case_reader / business_roster_reader (run 20261129_10)' as check,
       case when to_regprocedure('public.business_case_reader(uuid)') is null
              or to_regprocedure('public.business_roster_reader(uuid)') is null then false else
       exists (select 1 from pg_catalog.pg_policy
                where polrelid = 'public.service_requests'::regclass
                  and polname = 'business members read business service requests'
                  and pg_catalog.pg_get_expr(polqual, polrelid) ilike '%business_case_reader%')
       and exists (select 1 from pg_catalog.pg_policy
                    where polrelid = 'public.business_members'::regclass
                      and polname = 'business_members: own row, roster manager or admin can read'
                      and pg_catalog.pg_get_expr(polqual, polrelid) ilike '%business_roster_reader%')
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid = 'public.business_members'::regclass
                          and polname = 'business_members: own row, co-member, owner or admin can read')
       and not has_function_privilege('anon', 'public.business_case_reader(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.business_roster_reader(uuid)', 'EXECUTE')
       -- a policy naming a helper anon cannot execute must be TO authenticated (else every guest read is 42501)
       and not exists (select 1 from pg_catalog.pg_policy
                        where polname in ('business members read business service requests',
                                          'business_members: own row, roster manager or admin can read')
                          and not (polroles @> array[(select oid from pg_catalog.pg_roles where rolname = 'authenticated')]))
       end as ok;
select 'Company seat cap: business_profiles.max_seats (no session write) + trg_business_seat_cap (run 20261129_10)' as check,
       case when to_regprocedure('public.business_seat_cap(uuid)') is null
              or not exists (select 1 from information_schema.columns
                              where table_schema = 'public' and table_name = 'business_profiles' and column_name = 'max_seats') then false else
       exists (select 1 from pg_catalog.pg_trigger
                where tgrelid = 'public.business_members'::regclass and tgname = 'trg_business_seat_cap' and not tgisinternal)
       and not has_column_privilege('authenticated', 'public.business_profiles', 'max_seats', 'UPDATE')
       and not has_column_privilege('authenticated', 'public.business_profiles', 'max_seats', 'INSERT')
       and not has_function_privilege('authenticated', 'public.business_seat_cap(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.business_seat_status(uuid)', 'EXECUTE')
       end as ok;
-- <<< verify:l9_secroles

-- >>> verify:l9_secleak
-- Batch l9-secleak (owner file 15 #4 + #48, file 19 §1ب.2): run 20261129_20 after the deploy (before it, «عقودي» is empty for the old code).
select 'Contracts (#4): no client arm on "contracts select" nor can_access_contract; client_contracts_list / client_contract_detail / client_contract_versions definer, authenticated only, no notes/metadata (run 20261129_20)' as check,
       case when to_regprocedure('public.client_contract_detail(text)') is null
              or to_regprocedure('public.client_contracts_list()') is null
              or to_regprocedure('public.client_contract_versions(text)') is null then false else
       not exists (select 1 from pg_catalog.pg_policy p
                    where p.polrelid = 'public.contracts'::regclass and p.polcmd in ('r', '*')
                      and pg_catalog.pg_get_expr(p.polqual, p.polrelid) ~ 'client_user_id')
       and (select p.prosrc from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.can_access_contract(text)')) !~ 'client_user_id'
       and not exists (select 1 from pg_catalog.pg_proc p
                        where p.oid in (to_regprocedure('public.client_contract_detail(text)'),
                                        to_regprocedure('public.client_contracts_list()'),
                                        to_regprocedure('public.client_contract_versions(text)'))
                          and (not p.prosecdef or not p.proconfig @> array['search_path=""'] or p.prosrc ~ '(notes|metadata)'))
       and not has_function_privilege('anon', 'public.client_contract_detail(text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.client_contracts_list()', 'EXECUTE')
       and not has_function_privilege('anon', 'public.client_contract_versions(text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.client_contract_detail(text)', 'EXECUTE')
       end as ok;
select 'Share links (#48): revoked for good at the 20th wrong passcode, view_count, counters guard; service role only (run 20261129_20)' as check,
       case when to_regprocedure('public.share_count_view(text)') is null
              or to_regprocedure('public.share_passcode_check(text, text)') is null then false else
       (select count(*) = 4 from information_schema.columns
         where table_schema = 'public' and table_name = 'document_shares'
           and column_name in ('wrong_total', 'revoked_at', 'view_count', 'last_viewed_at'))
       and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.share_passcode_check(text, text)')), 'revoked') > 0
       and not has_function_privilege('anon', 'public.share_count_view(text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.share_count_view(text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.share_passcode_check(text, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.share_passcode_check(text, text)', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_trigger t
                    where t.tgrelid = 'public.document_shares'::regclass
                      and t.tgname = 'trg_01_document_shares_counters_guard' and t.tgenabled <> 'D')
       end as ok;
select 'Fake licences (file 19): no 1448-LAW- licence verified, trigger refuses it (run 20261129_20)' as check,
       case when to_regprocedure('public.is_fake_test_licence(text)') is null then false else
       exists (select 1 from pg_catalog.pg_trigger t
                where t.tgrelid = 'public.lawyer_profiles'::regclass
                  and t.tgname = 'trg_lawyer_profiles_no_fake_licence' and t.tgenabled <> 'D')
       and not exists (select 1 from public.lawyer_profiles lp
                        where lp.verification_status = 'verified'
                          and pg_catalog.upper(pg_catalog.regexp_replace(coalesce(lp.license_number, ''), '[^0-9A-Za-z]+', '', 'g')) like '1448LAW%')
       end as ok;
-- <<< verify:l9_secleak

-- >>> verify:l9_terms
-- Batch l9 terms (owner register 14 items 7 / 29 / 32 / 55): run 20261129_30 before the deploy (either order is safe).
select 'Minimum top-up 50 for every account type (register 14 item 7; run 20261129_30)' as check,
       coalesce((select pg_catalog.jsonb_typeof(value) = 'object'
                        and value ?& array['lawyer', 'firm', 'corporate', 'micro', 'government', 'ngo', 'provider', 'individual']
                        and not exists (select 1 from pg_catalog.jsonb_each_text(value) e where e.value <> '50')
                   from public.platform_settings where key = 'min_topup_by_account_type'), false) as ok;
select 'Founder discount described as top-ups AND any plan, never «الشحن وحده» (register 14 items 29 / 32; run 20261129_30)' as check,
       not exists (select 1 from public.platform_settings
                    where key like 'founder_topup_discount%' and pg_catalog.strpos(coalesce(description, ''), 'الشحن وحده') > 0) as ok;
-- <<< verify:l9_terms

-- >>> verify:l9_read
-- Batch l9 read (owner register 14 items 8 / 9 / 44 / 48): run 20261129_40 before or after the deploy.
select 'Library read log: full_text_reads (RLS on, service role only) + read limits 30 / 150 columns (run 20261129_40)' as check,
       case when to_regclass('public.full_text_reads') is null then false else
       coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.full_text_reads')), false)
       and not has_table_privilege('anon', 'public.full_text_reads', 'SELECT')
       and not has_table_privilege('authenticated', 'public.full_text_reads', 'SELECT')
       and exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.library_monitor_settings'::regclass
                    and attname = 'daily_full_read_limit' and not attisdropped)
       and exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.library_monitor_settings'::regclass
                    and attname = 'weekly_full_read_limit' and not attisdropped)
       end as ok;
select 'library_read_quota_hit is the 20261129_40 version: logs full text, weekly cap, no admin exemption, one overload (re-run 20261129_40 after any older library quota file)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_read_quota_hit(uuid,text,int,int,int,int)')), 'over_weekly') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_read_quota_hit(uuid,text,int,int,int,int)')), 'full_text_reads') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_read_quota_hit(uuid,text,int,int,int,int)')), '''exempt''') = 0
                and (select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'library_read_quota_hit') = 1
                and not has_function_privilege('authenticated', 'public.library_read_quota_hit(uuid,text,int,int,int,int)', 'EXECUTE'),
                false) as ok;
select 'Library devices never end a platform session: library_device_gate / library_device_code_verify without auth.sessions (re-run 20261129_40 after 20261127_60)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_device_gate(uuid,text,text,uuid,boolean)')), 'auth.sessions') = 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_device_code_verify(uuid,text,text,uuid)')), 'auth.sessions') = 0,
                false) as ok;
select 'The 50-point library gate setting library_min_points_to_browse exists (run 20261129_40)' as check,
       exists (select 1 from public.platform_settings where key = 'library_min_points_to_browse') as ok;
-- <<< verify:l9_read

-- >>> verify:l9_reader
-- Batch l9-reader (owner register 14 item 13: 2 full rulings per collection, no excerpt): run 20261129_50 any time (best before the deploy).
select 'Public rulings: public_full_rulings_per_collection = {"full":2} (run 20261129_50)' as check,
       exists (select 1 from public.platform_settings
                where key = 'public_full_rulings_per_collection'
                  and value = '{"full":2}'::jsonb) as ok;
-- <<< verify:l9_reader

-- >>> verify:l9_dash
-- Batch l9-dash (file 15 row 53, A1: support ticket replies): run 20261129_80 with the deploy (the code works without it; until it runs a session can plant a forged reply).
select 'Support ticket replies: only the service role writes metadata.replies (trigger support_tickets_guard_replies, security invoker; run 20261129_80)' as check,
       to_regprocedure('public.support_tickets_guard_replies()') is not null
       and not coalesce((select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.support_tickets_guard_replies()')), true)
       and exists (select 1 from pg_catalog.pg_trigger t
                    where t.tgrelid = to_regclass('public.support_tickets')
                      and t.tgname = 'support_tickets_guard_replies' and not t.tgisinternal and t.tgenabled <> 'D')
       as ok;
-- <<< verify:l9_dash

-- >>> verify:l9_testinfra
-- Batch l9-testinfra (owner file 19 §1ج: test tags, «مسح دفعة الاختبار», mail sink): run 20261129_90 before or after the deploy.
select 'Test tags: is_test + test_batch with trg_test_tag on every listed table; none on profiles / test_accounts / admin_audit_events (run 20261129_90)' as check,
       case when to_regclass('public.test_tag_tables') is null or to_regprocedure('public.test_tag_row()') is null then false else
       not exists (select 1 from public.test_tag_tables t
                    where to_regclass('public.' || quote_ident(t.table_name)) is not null
                      and (cardinality(t.owner_columns) > 0 or cardinality(t.parent_refs) > 0)
                      and not exists (select 1 from pg_catalog.pg_trigger g
                                       where g.tgrelid = to_regclass('public.' || quote_ident(t.table_name))
                                         and g.tgname = 'trg_test_tag' and not g.tgisinternal
                                         and g.tgfoid = to_regprocedure('public.test_tag_row()')))
       and exists (select 1 from public.test_tag_tables where table_name = 'service_requests')
       and not exists (select 1 from information_schema.columns
                        where table_schema = 'public' and column_name = 'is_test'
                          and table_name in ('profiles', 'test_accounts', 'admin_audit_events', 'platform_staff', 'lawyer_profiles'))
       end as ok;
select 'Test batch purge + mail sink: service role only, definer; purge audit append-only (run 20261129_90)' as check,
       case when to_regprocedure('public.test_batch_purge(text, boolean, uuid, text)') is null
              or to_regprocedure('public.test_mail_sink_check(text, uuid[], text, text, text)') is null
              or to_regclass('public.test_batch_purge_audit') is null then false else
       not has_function_privilege('anon', 'public.test_batch_purge(text, boolean, uuid, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.test_batch_purge(text, boolean, uuid, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.test_mail_sink_check(text, uuid[], text, text, text)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.test_account_set_batch(uuid, text, uuid)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.test_batch_purge(text, boolean, uuid, text)', 'EXECUTE')
       and not has_table_privilege('authenticated', 'public.test_batch_purge_audit', 'SELECT')
       and not has_table_privilege('authenticated', 'public.test_mail_sink', 'SELECT')
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.test_batch_purge(text, boolean, uuid, text)')), false)
       and (select count(*) from pg_catalog.pg_trigger
             where tgrelid = 'public.test_batch_purge_audit'::regclass and not tgisinternal
               and tgname in ('trg_test_batch_purge_audit_append_only', 'trg_test_batch_purge_audit_no_truncate')) = 2
       end as ok;
select 'Every test account has a current test batch (run 20261129_90)' as check,
       case when to_regclass('public.test_account_batches') is null or to_regprocedure('public.is_test_account(uuid)') is null then false else
       not exists (select 1 from (select p.id from public.profiles p where p.is_demo
                                  union select t.user_id from public.test_accounts t) x
                    where public.is_test_account(x.id)
                      and not exists (select 1 from public.test_account_batches b where b.user_id = x.id and b.until is null))
       end as ok;
-- <<< verify:l9_testinfra

-- >>> verify:l9_public
-- Batch l9-public (owner register 4 / 36): an individual's free questions on the general assistant (quick-answer), every other type's on the library assistant. Run 20261129_60 any time after 20261128_20.
select 'Free questions per account type: ai_start_free_question still accepts quick-answer (an individual''s tool when the setting names it; floating by default since 20261203_50) and the library assistant, one overload, service role only (run 20261129_60)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''quick-answer''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''library-assistant''') > 0
                        and p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_free_question(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false)
       and (select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'ai_start_free_question') = 1 as ok;
select 'Free questions: the library-open rule only for the library assistant; the e-mail rule for everyone (ai_free_question_status of 20261129_60)' as check,
       -- 20261202_50 (Q121) moved the «not an individual» test into public.ai_free_question_tool; accept either place.
       coalesce((pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'is distinct from ''individual''') > 0
                 or (pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'ai_free_question_tool(p_user) = ''library-assistant''') > 0
                     and to_regprocedure('public.ai_free_question_tool(uuid)') is not null
                     and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_tool(uuid)')), 'is distinct from ''individual''') > 0))
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'library_access_for') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'email_confirmed_at') > 0,
                false) as ok;
-- <<< verify:l9_public

-- >>> verify:l10_caps
-- Batch l10-caps (owner's library-agent package 19 Nov, gap 1.6): run 20261130_10 before the next library load with the l10 loader.
select 'Wide library text columns: articles.number_text, laws.issuing_instrument, laws.official_source_url are text (run 20261130_10)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_attribute a
         where not a.attisdropped and a.atttypid = 'pg_catalog.text'::pg_catalog.regtype
           and ((a.attrelid = 'library.articles'::regclass and a.attname = 'number_text')
             or (a.attrelid = 'library.laws'::regclass and a.attname in ('issuing_instrument', 'official_source_url')))) = 3
       as ok;
select 'Loader width check: library.library_column_widths() exists, service role only (run 20261130_10)' as check,
       case when to_regprocedure('library.library_column_widths()') is null then false else
       not has_function_privilege('anon', 'library.library_column_widths()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'library.library_column_widths()', 'EXECUTE')
       and has_function_privilege('service_role', 'library.library_column_widths()', 'EXECUTE')
       end as ok;
select 'v_laws_enactment_status (re-created by 20261130_10 if it read issuing_instrument): still security_invoker, still closed to anon / authenticated' as check,
       case when to_regclass('library.v_laws_enactment_status') is null then true else
       coalesce((select c.reloptions @> array['security_invoker=true'] from pg_catalog.pg_class c
                  where c.oid = 'library.v_laws_enactment_status'::regclass), false)
       and not has_any_column_privilege('anon', 'library.v_laws_enactment_status', 'SELECT')
       and not has_any_column_privilege('authenticated', 'library.v_laws_enactment_status', 'SELECT')
       end as ok;
-- <<< verify:l10_caps
-- >>> verify:l10_children
-- Batch l10-children (library agent 19 Nov §1.8: sub-legislation by parent_law_id): run 20261130_20 any time (before or after the deploy).
select 'Sub-legislation lookups: plain btree laws_parent_law_id_lookup_idx on library.laws (parent_law_id) (run 20261130_20)' as check,
       coalesce((select i.indrelid = 'library.laws'::regclass and i.indpred is null and i.indexprs is null
                        and i.indnatts = 1 and i.indisvalid
                   from pg_catalog.pg_index i
                  where i.indexrelid = to_regclass('library.laws_parent_law_id_lookup_idx')), false) as ok;
-- <<< verify:l10_children
-- >>> verify:l10_regref
-- Batch l10-relations (owner file 19 Nov §1.9): run 20261130_30 BEFORE the next library load.
select 'Merged regulations: articles.regulation_ref (server-only like the table) and chapters.regulation_ref (run 20261130_30)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_attribute
         where attrelid in ('library.articles'::regclass, 'library.chapters'::regclass)
           and attname = 'regulation_ref' and not attisdropped
           and pg_catalog.format_type(atttypid, atttypmod) = 'text' and not attnotnull) = 2
       and not has_table_privilege('anon', 'library.articles', 'SELECT')
       and not has_table_privilege('authenticated', 'library.articles', 'SELECT')
       and case when exists (select 1 from pg_catalog.pg_attribute
                              where attrelid = 'library.articles'::regclass and attname = 'regulation_ref' and not attisdropped)
                then not has_column_privilege('anon', 'library.articles', 'regulation_ref', 'SELECT')
                     and not has_column_privilege('authenticated', 'library.articles', 'regulation_ref', 'SELECT')
                     and has_column_privilege('service_role', 'library.articles', 'regulation_ref', 'UPDATE')
                     and has_column_privilege('service_role', 'library.chapters', 'regulation_ref', 'UPDATE')
                else false end
       as ok;
-- <<< verify:l10_regref
-- >>> verify:l10_owner_edges
-- Batch l10-relations (owner file 19 Nov §2/§3): run 20261130_40 AFTER 20261130_30.
select 'Owner edges: library_graph.owner_edges + owner_edges_deleted server-only (RLS forced, no anon/authenticated privilege) (run 20261130_40)' as check,
       case when to_regclass('library_graph.owner_edges') is null or to_regclass('library_graph.owner_edges_deleted') is null then false else
       (select pg_catalog.bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_catalog.pg_class c
         where c.oid in (to_regclass('library_graph.owner_edges'), to_regclass('library_graph.owner_edges_deleted')))
       and not has_table_privilege('anon', 'library_graph.owner_edges', 'SELECT')
       and not has_table_privilege('authenticated', 'library_graph.owner_edges', 'SELECT')
       and not has_table_privilege('anon', 'library_graph.owner_edges_deleted', 'SELECT')
       and not has_table_privilege('authenticated', 'library_graph.owner_edges_deleted', 'SELECT')
       and has_table_privilege('service_role', 'library_graph.owner_edges', 'INSERT')
       end as ok;
select 'Owner edges: resolver + importer functions are security definer, service_role only (run 20261130_40)' as check,
       case when to_regprocedure('public.graph_rag_resolve_owner_edges()') is null
              or to_regprocedure('public.graph_rag_owner_edges_load(jsonb, text)') is null
              or to_regprocedure('public.graph_rag_owner_edges_retire(text)') is null
              or to_regprocedure('public.graph_rag_owner_edges_mark_deleted(jsonb)') is null then false else
       (select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                   and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                   and has_function_privilege('service_role', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.graph_rag_resolve_owner_edges()'),
                         to_regprocedure('public.graph_rag_owner_edges_load(jsonb, text)'),
                         to_regprocedure('public.graph_rag_owner_edges_retire(text)'),
                         to_regprocedure('public.graph_rag_owner_edges_mark_deleted(jsonb)')))
       end as ok;
-- <<< verify:l10_owner_edges
-- >>> verify:l11_community
-- Batch l11-community (N05-C2 / owner ٤٢): run 20261201_50 before or after the deploy (after 20261127_60).
select 'Community: the owner of a verified firm reads and posts lawyers-only content; the lawyer badge stays with verified lawyers (run 20261201_50)' as check,
       case when to_regprocedure('public.community_lawyers_space_ok()') is null
              or to_regprocedure('public.community_is_verified_office()') is null then false else
       has_function_privilege('anon', 'public.community_lawyers_space_ok()', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.community_lawyers_space_ok()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.community_is_verified_office()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.community_verified_office_users(uuid[])', 'EXECUTE')
       and pg_catalog.pg_get_functiondef('public.community_post_readable(uuid)'::regprocedure) ilike '%community_lawyers_space_ok%'
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_posts'
                    and policyname = 'anyone reads public community posts'
                    and qual ilike '%community_lawyers_space_ok%' and qual ilike '%pending_review%')
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_posts'
                    and policyname = 'users create their own community posts' and with_check ilike '%community_lawyers_space_ok%')
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_posts'
                    and policyname = 'authors update their own community posts' and with_check ilike '%community_lawyers_space_ok%')
       and exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'community_answers'
                    and policyname = 'users create community answers'
                    and with_check ilike '%community_is_verified_lawyer%' and with_check not ilike '%community_lawyers_space_ok%')
       end as ok;
-- <<< verify:l11_community
-- >>> verify:l11_remind
-- Batch l11-remind (N01-15 / N01-10 / T10-F7): run 20261201_45 (any time, after 20261125_20).
select 'Reminder kinds: email_reminder_log accepts task_due_1d(_app), contract_pay_due/overdue(_app), firm_invite; still service role only (run 20261201_45)' as check,
       case when to_regclass('public.email_reminder_log') is null then false else
       (select bool_and(position(quote_literal(k) in coalesce(d.def, '')) > 0)
          from (select string_agg(pg_catalog.pg_get_constraintdef(con.oid), ' ') as def
                  from pg_catalog.pg_constraint con
                 where con.conrelid = 'public.email_reminder_log'::regclass and con.contype = 'c'
                   and pg_catalog.pg_get_constraintdef(con.oid) ~ '\mkind\M') d,
               unnest(array['hearing_1d', 'poa_30d', 'poa_7d', 'library_7d', 'library_3d',
                            'task_due_1d', 'task_due_1d_app', 'contract_pay_due', 'contract_pay_due_app',
                            'contract_pay_overdue', 'contract_pay_overdue_app', 'firm_invite']) as k)
       and not has_table_privilege('anon', 'public.email_reminder_log', 'SELECT')
       and not has_table_privilege('authenticated', 'public.email_reminder_log', 'SELECT')
       and not has_table_privilege('authenticated', 'public.email_reminder_log', 'INSERT')
       end as ok;
-- <<< verify:l11_remind
-- >>> verify:l11_firm
-- Batch l11-firm (O23 firm-wide fee statements; N01-5 encrypted party national ID): run 20261201_40.
select 'Firm fee statements: firm_fee_statement_reader is security definer, authenticated may run it, anon may not; the payments policy exists (run 20261201_40)' as check,
       case when to_regprocedure('public.firm_fee_statement_reader(uuid)') is null then false else
       (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
         where p.oid = to_regprocedure('public.firm_fee_statement_reader(uuid)'))
       and has_function_privilege('authenticated', 'public.firm_fee_statement_reader(uuid)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.firm_fee_statement_reader(uuid)', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_policies
                    where schemaname = 'public' and tablename = 'payments'
                      and policyname = 'firm finance reads firm statements' and cmd = 'SELECT')
       end as ok;
select 'Contract party national ID: both tables server-only (RLS forced, no policy, no anon/authenticated privilege), the access log append-only (run 20261201_40)' as check,
       case when to_regclass('public.contract_party_national_ids') is null or to_regclass('public.contract_party_id_access_log') is null then false else
       (select pg_catalog.bool_and(c.relrowsecurity and c.relforcerowsecurity) from pg_catalog.pg_class c
         where c.oid in (to_regclass('public.contract_party_national_ids'), to_regclass('public.contract_party_id_access_log')))
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid in (to_regclass('public.contract_party_national_ids'), to_regclass('public.contract_party_id_access_log')))
       and not has_table_privilege('anon', 'public.contract_party_national_ids', 'SELECT')
       and not has_table_privilege('authenticated', 'public.contract_party_national_ids', 'SELECT')
       and not has_table_privilege('authenticated', 'public.contract_party_national_ids', 'INSERT')
       and not has_table_privilege('anon', 'public.contract_party_id_access_log', 'SELECT')
       and not has_table_privilege('authenticated', 'public.contract_party_id_access_log', 'SELECT')
       and has_table_privilege('service_role', 'public.contract_party_national_ids', 'INSERT')
       and has_table_privilege('service_role', 'public.contract_party_id_access_log', 'INSERT')
       and not has_table_privilege('service_role', 'public.contract_party_id_access_log', 'UPDATE')
       and not has_table_privilege('service_role', 'public.contract_party_id_access_log', 'DELETE')
       end as ok;
-- <<< verify:l11_firm
-- >>> verify:l11_scrape
-- Batch l11-scrape (O18 non-subscriber view cap shipped OFF + verified crawlers; O19 sequential/parallel alerts + staff e-mail): run 20261201_30 after 20261129_40, before or after the deploy.
select 'Scrape guard: the 12 settings columns exist on library_monitor_settings (the cap switch ships OFF; turning it on is the owner''s decision) (run 20261201_30)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_attribute
         where attrelid = 'public.library_monitor_settings'::regclass and not attisdropped
           and attname in ('non_subscriber_view_limit_enabled', 'non_subscriber_daily_view_limit', 'non_subscriber_address_daily_limit',
                           'crawler_view_limits', 'agent_view_limits', 'rule_sequence_on', 'rule_sequence_docs', 'rule_sequence_gap_seconds',
                           'rule_parallel_on', 'rule_parallel_sessions', 'rule_parallel_minutes', 'alert_emails')) = 12 as ok;
select 'Scrape guard: library_public_views / library_crawler_daily / library_read_sessions are server-only (RLS on, no anon/authenticated privilege) (run 20261201_30)' as check,
       case when to_regclass('public.library_public_views') is null or to_regclass('public.library_crawler_daily') is null
              or to_regclass('public.library_read_sessions') is null then false else
       (select pg_catalog.bool_and(c.relrowsecurity) from pg_catalog.pg_class c
         where c.oid in (to_regclass('public.library_public_views'), to_regclass('public.library_crawler_daily'), to_regclass('public.library_read_sessions')))
       and not has_table_privilege('anon', 'public.library_public_views', 'SELECT')
       and not has_table_privilege('authenticated', 'public.library_public_views', 'SELECT')
       and not has_table_privilege('anon', 'public.library_read_sessions', 'SELECT')
       and not has_table_privilege('authenticated', 'public.library_read_sessions', 'SELECT')
       and not has_table_privilege('anon', 'public.library_crawler_daily', 'SELECT')
       and not has_table_privilege('authenticated', 'public.library_crawler_daily', 'SELECT')
       end as ok;
select 'Scrape guard: the evaluator is the 20261201_30 one (sequential + parallel rules, no admin exemption) and the new functions are service_role only (run 20261201_30)' as check,
       case when to_regprocedure('public.library_public_view_hit(text,text[],text,boolean)') is null
              or to_regprocedure('public.library_read_session_seen(uuid,text,text)') is null
              or to_regprocedure('public.library_review_flags_claim_email(int,int)') is null then false else
       pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.library_monitor_evaluate(uuid)'::regprocedure), 'l11_scrape') > 0
       and (select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                       and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                       and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                       and has_function_privilege('service_role', p.oid, 'EXECUTE'))
              from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.library_public_view_hit(text,text[],text,boolean)'),
                             to_regprocedure('public.library_public_view_stats(int)'),
                             to_regprocedure('public.library_read_session_seen(uuid,text,text)'),
                             to_regprocedure('public.library_review_flags_claim_email(int,int)')))
       end as ok;
-- <<< verify:l11_scrape
-- >>> verify:l11_pay
-- Batch l11 pay (register 20 / 55): run 20261201_20 (any order relative to the deploy).
select 'Offers for visitors: offers_audience_check lists guest, guest offers pinned to verification any, founder offer still lawyer-only (run 20261201_20)' as check,
       case when to_regclass('public.offers') is null then false else
       coalesce((select pg_catalog.pg_get_constraintdef(oid) like '%guest%' from pg_catalog.pg_constraint
                  where conrelid = 'public.offers'::regclass and conname = 'offers_audience_check'), false)
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.offers'::regclass and conname = 'offers_guest_verification_check')
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.offers'::regclass and conname = 'offers_founder_audience_check')
       end as ok;
select 'Founder renewal: setting row present, notice markers server-only (RLS on, no anon/authenticated privilege) (run 20261201_20)' as check,
       exists (select 1 from public.platform_settings where key = 'founder_renewal')
       and case when to_regclass('public.founder_renewal_notices') is null then false else
       (select relrowsecurity from pg_catalog.pg_class where oid = 'public.founder_renewal_notices'::regclass)
       and not has_table_privilege('anon', 'public.founder_renewal_notices', 'SELECT')
       and not has_table_privilege('authenticated', 'public.founder_renewal_notices', 'SELECT')
       and has_table_privilege('service_role', 'public.founder_renewal_notices', 'INSERT')
       end as ok;
-- <<< verify:l11_pay
-- >>> verify:l11_misc
-- Batch l11-misc (O22): run 20261201_60 any time (before or after the deploy).
select 'Feature flags: platform_settings.feature_flags is an object whose site_assistant (if set) is a boolean (run 20261201_60)' as check,
       coalesce((select jsonb_typeof(value) = 'object'
                        and (not (value ? 'site_assistant') or jsonb_typeof(value -> 'site_assistant') = 'boolean')
                   from public.platform_settings where key = 'feature_flags'), false) as ok;
-- <<< verify:l11_misc
-- >>> verify:l11_sec
-- Batch l11-sec: run 20261201_10 AFTER the code deploy (the old /api/v1/lawyer/clients reads the fee columns with the session).
select 'O1: lawyer_clients fee columns closed to sessions; lawyer_client_fees for authenticated only (run 20261201_10)' as check,
       case when to_regclass('public.lawyer_clients') is null or to_regprocedure('public.lawyer_client_fees(uuid[])') is null then false else
       not has_table_privilege('authenticated', 'public.lawyer_clients', 'SELECT')
       and not has_column_privilege('authenticated', 'public.lawyer_clients', 'fee_total_sar', 'SELECT')
       and not has_column_privilege('authenticated', 'public.lawyer_clients', 'fee_paid_sar', 'SELECT')
       and not has_column_privilege('anon', 'public.lawyer_clients', 'fee_total_sar', 'SELECT')
       and has_column_privilege('authenticated', 'public.lawyer_clients', 'name', 'SELECT')
       and has_function_privilege('authenticated', 'public.lawyer_client_fees(uuid[])', 'EXECUTE')
       and not has_function_privilege('anon', 'public.lawyer_client_fees(uuid[])', 'EXECUTE')
       end as ok;
select 'O2: library_device_gate has no admin exemption (re-run 20261201_10 after any re-run of 20261129_40)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_device_gate(uuid,text,text,uuid,boolean)')), '''exempt''') = 0, false) as ok;
select 'O3: hearings / tasks / dashboard_notes carry the restrictive «firm role scope: no-case rows own only» policy (run 20261201_10)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_policy
         where polname = 'firm role scope: no-case rows own only' and not polpermissive
           and polrelid in (to_regclass('public.hearings'), to_regclass('public.tasks'), to_regclass('public.dashboard_notes'))) = 3 as ok;
select 'R6: one verified account per mobile — trg_verified_phone_unique on profiles, lawyer_profiles, provider_profiles (run 20261201_10)' as check,
       (select pg_catalog.count(*) from pg_catalog.pg_trigger
         where tgname = 'trg_verified_phone_unique' and not tgisinternal
           and tgrelid in (to_regclass('public.profiles'), to_regclass('public.lawyer_profiles'), to_regclass('public.provider_profiles'))) = 3
       and not has_function_privilege('authenticated', 'public.verified_phone_taken(uuid,text)', 'EXECUTE') as ok;
-- <<< verify:l11_sec
-- >>> verify:l12_money
-- Batch l12 money (owner Q87 / Q88a / ١٥٢ / N6, 20 Nov 2026): run 20261202_10 before or after the deploy (before preferred).
-- It replaces the l9 minimum: the `verify:l9_terms` row «Minimum top-up 50 for every account type» answers f from now on (expected).
select 'Minimum top-up: individual 100, every other type 500 — no type left at the l9 value 50 (owner Q87; run 20261202_10)' as check,
       coalesce((select pg_catalog.jsonb_typeof(value) = 'object'
                        and value ?& array['lawyer', 'firm', 'corporate', 'micro', 'government', 'ngo', 'provider', 'individual']
                        and not exists (select 1 from pg_catalog.jsonb_each(value) e where e.value = '50'::jsonb)
                   from public.platform_settings where key = 'min_topup_by_account_type'), false) as ok;
select 'Top-up bonus is a setting (topup_bonus_pct, whole percent 0–100) and the founder rule is higher_only|both (Q88a / ١٥٢; run 20261202_10)' as check,
       coalesce((select pg_catalog.jsonb_typeof(value) = 'object'
                        and not exists (select 1 from pg_catalog.jsonb_each(value) e
                                         where pg_catalog.jsonb_typeof(e.value) <> 'number' or (e.value)::text::numeric not between 0 and 100)
                   from public.platform_settings where key = 'topup_bonus_pct'), false)
       and exists (select 1 from public.platform_settings where key = 'founder_bonus_rule' and value ->> 'mode' in ('higher_only', 'both')) as ok;
select 'Legal drafter prices are a setting with all 8 kinds, each 1 point or more (N6; run 20261202_10)' as check,
       coalesce((select value ?& array['claim', 'reply', 'rejoinder', 'supplementary', 'closing', 'appeal', 'cassation', 'petition']
                        and not exists (select 1 from pg_catalog.jsonb_each(value) e
                                         where pg_catalog.jsonb_typeof(e.value) <> 'number' or (e.value)::text::numeric < 1)
                   from public.platform_settings where key = 'ai_draft_prices'), false) as ok;
-- <<< verify:l12_money
-- >>> verify:l12_market
-- 2026-12-02 — l12 Q130a/Q151: the market opens to verified lawyers (asks + admin approval
-- window + admin assign + commission setting); Q131a community AI review log.
-- Run 20261202_70 after the l12 deploy (any time is safe). Docker: supabase/tests/rls/l12_market.test.sql
select 'l12 market: acceptances table (RLS, no direct writes) + settings + open list with hide/market filter (run 20261202_70)' as check,
       case when to_regclass('public.marketplace_acceptances') is null
              or to_regprocedure('public.marketplace_open_requests(integer, integer)') is null then false
       else coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.marketplace_acceptances')), false)
            and (select pg_catalog.count(*) from public.platform_settings
                  where key in ('marketplace_market', 'marketplace_commission_pct', 'community_ai_review')) = 3
            and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                  'marketplace_hidden_at is null') > 0
            and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.guard_service_request_marketplace_publish()')),
                                  'marketplace_hidden_at') > 0
            and not has_table_privilege('anon', 'public.marketplace_acceptances', 'SELECT')
            and not has_table_privilege('authenticated', 'public.marketplace_acceptances', 'INSERT')
            and not has_table_privilege('authenticated', 'public.marketplace_acceptances', 'UPDATE')
       end as ok;
select 'l12 market: lawyer calls to authenticated, admin calls service_role only (run 20261202_70)' as check,
       case when to_regprocedure('public.marketplace_request_accept(text)') is null
              or to_regprocedure('public.marketplace_acceptance_decide(uuid, uuid, boolean, text)') is null
              or to_regprocedure('public.marketplace_assign_lawyer(text, uuid, uuid)') is null
              or to_regprocedure('public.marketplace_overdue_acceptances(boolean)') is null
              or to_regprocedure('public.marketplace_open_requests_admin(integer, integer)') is null
              or to_regprocedure('public.marketplace_request_listable(text)') is null then false
       else has_function_privilege('authenticated', 'public.marketplace_request_accept(text)', 'EXECUTE')
            and not has_function_privilege('anon', 'public.marketplace_request_accept(text)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_acceptance_decide(uuid, uuid, boolean, text)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_assign_lawyer(text, uuid, uuid)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_overdue_acceptances(boolean)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_open_requests_admin(integer, integer)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_request_listable(text)', 'EXECUTE')
       end as ok;
select 'l12 community: AI review log is service-role only (run 20261202_70)' as check,
       case when to_regclass('public.community_ai_reviews') is null then false
       else coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.community_ai_reviews')), false)
            and not has_table_privilege('anon', 'public.community_ai_reviews', 'SELECT')
            and not has_table_privilege('authenticated', 'public.community_ai_reviews', 'SELECT')
       end as ok;
-- <<< verify:l12_market
-- >>> verify:l12_rules
-- Batch l12 rules (Q94a / Q100a / Q121 / Q96): run 20261202_50 any time after 20261201_30 and 20261129_60 (before or after the deploy).
select 'Q94a: library exceptions can end (expires_at / ends_with_subscription) and library_access_for honours it (run 20261202_50)' as check,
       case when to_regclass('public.library_access_user_overrides') is null or to_regprocedure('public.library_access_for(uuid)') is null then false else
       exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.library_access_user_overrides'::regclass and attname = 'expires_at' and not attisdropped)
       and exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.library_access_user_overrides'::regclass and attname = 'ends_with_subscription' and not attisdropped)
       and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_access_for(uuid)')), 'ends_with_subscription') > 0
       end as ok;
select 'Q100a: the non-subscriber list cap exists, server-only (RLS on, no session privilege) — OFF until the owner approves (run 20261202_50)' as check,
       case when to_regclass('public.library_public_list_items') is null or to_regprocedure('public.library_public_list_hit(text[],text[])') is null then false else
       (select relrowsecurity from pg_catalog.pg_class where oid = 'public.library_public_list_items'::regclass)
       and not has_table_privilege('anon', 'public.library_public_list_items', 'SELECT')
       and not has_table_privilege('authenticated', 'public.library_public_list_items', 'SELECT')
       and not has_function_privilege('anon', 'public.library_public_list_hit(text[],text[])', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.library_public_list_hit(text[],text[])', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.library_monitor_settings'::regclass and attname = 'non_subscriber_list_limit_enabled' and not attisdropped)
       end as ok;
select 'Q121 + Q96: free-question tool setting read by the free-question functions; reviewed-only summaries setting present (run 20261202_50)' as check,
       to_regprocedure('public.ai_free_question_tool(uuid)') is not null
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_free_question_status(uuid)')), 'ai_free_question_tool') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_start_free_question(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), 'ai_free_question_tool') > 0, false)
       and exists (select 1 from public.platform_settings where key = 'free_question_tool_by_account_type')
       and exists (select 1 from public.platform_settings where key = 'library_summaries_reviewed_only') as ok;
-- <<< verify:l12_rules
-- >>> verify:l12_lib_links
-- Batch l12 lib-links (owner L1, Q132, file 02 #43, file 10 ب34): run 20261202_30 AFTER 20261130_40, before or after the deploy.
select 'Library links: the law-wide links read, the link check, its run and history are service_role only with an empty search_path; link_checks server-only (run 20261202_30)' as check,
       case when to_regprocedure('public.graph_rag_law_article_links(text, integer, text[])') is null
              or to_regprocedure('public.graph_rag_link_check(integer)') is null
              or to_regprocedure('public.graph_rag_link_check_run(integer)') is null
              or to_regprocedure('public.graph_rag_link_check_history(integer)') is null
              or to_regclass('library_graph.link_checks') is null then false else
       (select pg_catalog.bool_and(p.proconfig @> array['search_path=""']
                                   and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                   and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                   and has_function_privilege('service_role', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.graph_rag_law_article_links(text, integer, text[])'),
                         to_regprocedure('public.graph_rag_link_check(integer)'),
                         to_regprocedure('public.graph_rag_link_check_run(integer)'),
                         to_regprocedure('public.graph_rag_link_check_history(integer)')))
       and (select c.relrowsecurity and c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('library_graph.link_checks'))
       and not has_table_privilege('anon', 'library_graph.link_checks', 'SELECT')
       and not has_table_privilege('authenticated', 'library_graph.link_checks', 'SELECT')
       end as ok;
select 'Library links: the owner links resolver publishes flagged links and falls back to the document (resolved_doc) (run 20261202_30)' as check,
       case when to_regprocedure('public.graph_rag_resolve_owner_edges()') is null or to_regclass('library_graph.owner_edges') is null then false else
       pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_resolve_owner_edges()')) like '%resolved_doc%'
       and pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_resolve_owner_edges()')) not like '%''held_flagged'' where status is null%'
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('library_graph.owner_edges') and conname = 'owner_edges_resolve_status_check'
                      and pg_catalog.pg_get_constraintdef(oid) like '%resolved_doc%')
       and not has_function_privilege('anon', 'public.graph_rag_resolve_owner_edges()', 'EXECUTE')
       end as ok;
-- <<< verify:l12_lib_links
-- >>> verify:l12_lib_draft
-- Batch l12 lib-draft (L11-log «سجلّي», L2 draft limits): run 20261202_40 any time (before or after the deploy).
select 'L11-log: ai_runs.user_hidden_at exists, sessions read only that column (never input), retention reads ai_runs_retention (run 20261202_40)' as check,
       case when to_regclass('public.ai_runs') is null
              or not exists (select 1 from pg_catalog.pg_attribute
                              where attrelid = 'public.ai_runs'::regclass and attname = 'user_hidden_at' and not attisdropped)
            then false else
       has_column_privilege('authenticated', 'public.ai_runs', 'user_hidden_at', 'SELECT')
       and not has_column_privilege('authenticated', 'public.ai_runs', 'input', 'SELECT')
       and not has_column_privilege('anon', 'public.ai_runs', 'user_hidden_at', 'SELECT')
       and not has_table_privilege('authenticated', 'public.ai_runs', 'UPDATE')
       and not has_function_privilege('authenticated', 'public.ai_runs_retention()', 'EXECUTE')
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_runs_retention()')), 'ai_runs_retention''') > 0, false)
       end as ok;
select 'L11-log / L2: settings ai_runs_retention (months 1–60) and library_draft_limits present (run 20261202_40)' as check,
       coalesce((select jsonb_typeof(value -> 'months') = 'number' from public.platform_settings where key = 'ai_runs_retention'), false)
       and coalesce((select jsonb_typeof(value -> 'max_items') = 'number' and jsonb_typeof(value -> 'share_excerpt_chars') = 'number'
                       from public.platform_settings where key = 'library_draft_limits'), false) as ok;
-- <<< verify:l12_lib_draft
-- >>> verify:l12_firm
-- Batch l12 firm: run 20261202_80 before or after the deploy; re-run it after any re-run of 20261129_10, 20261127_60 or 20261201_50.
select 'Q112: firm_case_scoped_member reads the firm_case_scope setting (trainee + secretary always); sessions cannot call the setting reader (run 20261202_80)' as check,
       to_regprocedure('public.firm_case_scope_roles()') is not null
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.firm_case_scoped_member(uuid)')), 'firm_case_scope_roles') > 0, false)
       and not has_function_privilege('authenticated', 'public.firm_case_scope_roles()', 'EXECUTE')
       and exists (select 1 from public.platform_settings where key = 'firm_case_scope') as ok;
select 'Q112: the finance manager sees no case file — restrictive policy on service_requests (run 20261202_80)' as check,
       exists (select 1 from pg_catalog.pg_policy
                where polname = 'firm case: finance manager sees no case files' and not polpermissive
                  and polrelid = to_regclass('public.service_requests')) as ok;
select 'Q113 / Q114: company tiers start at 5 seats; the extra firm seat has a price (run 20261202_80)' as check,
       public.business_plan_seat_cap('biz-sm-basic') = 5 and public.business_plan_seat_cap('dept-sm-basic') = 5
       and coalesce((select pg_catalog.jsonb_typeof(value -> 'sar') = 'number' from public.platform_settings where key = 'firm_extra_seat_price_sar'), false) as ok;
select 'N16: the restricted-case open log is append-only and closed to sessions (run 20261202_80)' as check,
       to_regclass('public.restricted_case_open_log') is not null
       and not has_table_privilege('authenticated', 'public.restricted_case_open_log', 'SELECT')
       and has_function_privilege('authenticated', 'public.log_restricted_case_open(text)', 'EXECUTE')
       and has_function_privilege('authenticated', 'public.restricted_case_open_log_read(text)', 'EXECUTE')
       and exists (select 1 from pg_catalog.pg_trigger where tgname = 'trg_restricted_case_open_log_append_only' and not tgisinternal) as ok;
select 'N18: «مكتب معتمد» = a registered law firm with an active office plan (run 20261202_80 after 20261201_50)' as check,
       case when to_regprocedure('public.community_verified_office_users(uuid[])') is null then false else
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.community_verified_office_users(uuid[])')), 'firm-enterprise') > 0, false)
       and not has_function_privilege('authenticated', 'public.community_verified_office_users(uuid[])', 'EXECUTE')
       end as ok;
select 'N21: founder storage fair use — setting, usage function (service role only), alert marker (run 20261202_80)' as check,
       exists (select 1 from public.platform_settings where key = 'founder_storage_fair_use')
       and to_regprocedure('public.founder_storage_usage()') is not null
       and not has_function_privilege('authenticated', 'public.founder_storage_usage()', 'EXECUTE')
       and to_regclass('public.founder_storage_alerts') is not null
       and not has_table_privilege('authenticated', 'public.founder_storage_alerts', 'SELECT') as ok;
-- <<< verify:l12_firm
-- >>> verify:l12_access
-- Batch l12-access: run 20261202_20 before (or after) the l12 deploy; the sign-in route fails open without it.
select 'l12 lockout: setting row, both tables RLS on with no anon/authenticated privilege, route functions service-role only (run 20261202_20)' as check,
       case when to_regclass('public.auth_login_locks') is null or to_regprocedure('public.auth_login_record(text,text,text,boolean)') is null then false else
       exists (select 1 from public.platform_settings where key = 'auth_login_lockout')
       and (select relrowsecurity from pg_catalog.pg_class where oid = 'public.auth_login_locks'::regclass)
       and (select relrowsecurity from pg_catalog.pg_class where oid = 'public.auth_login_attempts'::regclass)
       and not has_table_privilege('anon', 'public.auth_login_locks', 'SELECT')
       and not has_table_privilege('authenticated', 'public.auth_login_attempts', 'SELECT')
       and not has_function_privilege('authenticated', 'public.auth_login_record(text,text,text,boolean)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.hook_password_verification_attempt(jsonb)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.auth_login_record(text,text,text,boolean)', 'EXECUTE')
       end as ok;
select 'l12 test kinds (owner 109): test_accounts.kind present, caps and mail sink patched (run 20261202_20)' as check,
       exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'test_accounts' and column_name = 'kind')
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.demo_guard_sandbox_row()')), 'test_account_kind(v_u)') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.test_mail_sink_check(text,uuid[],text,text,text)')), 'u is distinct from v_own') > 0, false) as ok;
-- <<< verify:l12_access

-- >>> verify:l13_market_instant
-- 20261203_90 (owner Q151 ب): market acceptance is instant. The admin may switch it back on the
-- market settings page, so this only REPORTS the current mode (NOTICE) and never fails on it;
-- it raises only when the setting row itself is missing.
do $$
declare v text;
begin
  if to_regclass('public.platform_settings') is null then
    raise notice '_verify: 20261203_90 — public.platform_settings is missing'; return;
  end if;
  select value ->> 'accept_mode' into v from public.platform_settings where key = 'marketplace_market';
  if not found then
    raise exception '_verify: 20261203_90 — no marketplace_market setting: run 20261202_70, then 20261203_90';
  end if;
  raise notice '_verify: 20261203_90 OK — market acceptance mode is % (Q151: instant; an admin may switch it back)', coalesce(v, 'unset');
end $$;
-- <<< verify:l13_market_instant
-- >>> verify:l13_points — supabase/tests/rls/points_soonest_first_l13.test.sql
-- 2026-11-23 — 20261203_10_points_soonest_first.sql (batch l13, owner ١٦٥ ب):
-- debit_points spends the soonest-expiring eligible lot first whatever its
-- type (the library wallet stays the library assistant's only), and
-- points_available_for_tool («المتاح لهذه العملية»). Run before or after the
-- deploy; re-run it after any re-run of 20261127_40 or 20261022_20.
-- Read-only, safe to repeat. Every row must say ok = true (false = run 20261203_10).
select 'debit_points: soonest-expiring eligible lot first, no type preference, wallet rule kept (run 20261203_10)' as check_name,
       coalesce((select pg_get_functiondef(p.oid) ~* 'order\s+by\s+pl\.expires_at\s*,\s*pl\.created_at\s*,\s*pl\.id\s+for\s+update'
                        and pg_get_functiondef(p.oid) !~* 'case\s+when\s+pl\.(wallet_scope|source)'
                        and pg_catalog.strpos(pg_get_functiondef(p.oid), 'plan_monthly') = 0
                        and pg_catalog.strpos(pg_get_functiondef(p.oid), '(pl.wallet_scope = ''general'' or (v_lib and pl.wallet_scope = ''library_agent''))') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_proc p where p.oid = to_regprocedure('public.debit_points(uuid,int,text,text)')), false) as ok;
select 'points_available_for_tool: same wallet rule, definer, search_path '''', authenticated (own) + service role, never anon (run 20261203_10)' as check_name,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(pg_get_functiondef(p.oid), '(pl.wallet_scope = ''general'' or (v_lib and pl.wallet_scope = ''library_agent''))') > 0
                        and pg_catalog.strpos(pg_get_functiondef(p.oid), '42501') > 0
                        and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_proc p where p.oid = to_regprocedure('public.points_available_for_tool(uuid,text)')), false)
       and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'points_available_for_tool') = 1 as ok;
-- <<< verify:l13_points
-- >>> verify:l13_founder
-- Batch l13 founder: run 20261203_20 BEFORE the l13 deploy (the invite routes answer «قيد التفعيل» without it).
select 'l13 founder (owner ٣): an unpaid founder hold is free at exactly reserved_until in reserve / activate / summary; the sweep is a tidy-up (pinned by 20261203_20)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_reserve_seat(uuid, uuid)')), 'reserved_until > now()') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_activate(uuid)')), 'reserved_until > now()') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_seat_summary()')), 'reserved_until > now()') > 0, false)
       and coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_reserve_seat(uuid, uuid)')) !~ 'reserved_until\s*(>=|>\s*\(?\s*now\(\)\s*[-+])', false)
       and coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_activate(uuid)')) !~ 'reserved_until\s*(>=|>\s*\(?\s*now\(\)\s*[-+])', false)
       and coalesce(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_seat_summary()')) !~ 'reserved_until\s*(>=|>\s*\(?\s*now\(\)\s*[-+])', false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_release_expired()')), 'reserved_until <= now()') > 0, false) as ok;
select 'l13 founder (Q144 أ): founder invites — setting, server-only table (RLS on, no policy), create / redeem service role only, redeem gives lib-trial + points (run 20261203_20)' as check,
       case when to_regclass('public.founder_invites') is null
              or to_regprocedure('public.founder_invite_create(uuid)') is null
              or to_regprocedure('public.founder_invite_redeem(uuid, text)') is null then false else
       exists (select 1 from public.platform_settings where key = 'founder_invites')
       and coalesce((select relrowsecurity from pg_catalog.pg_class where oid = 'public.founder_invites'::regclass), false)
       and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'founder_invites')
       and not has_table_privilege('anon', 'public.founder_invites', 'SELECT')
       and not has_table_privilege('authenticated', 'public.founder_invites', 'SELECT')
       and not has_function_privilege('authenticated', 'public.founder_invite_create(uuid)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.founder_invite_redeem(uuid, text)', 'EXECUTE')
       and not has_function_privilege('anon', 'public.founder_invite_redeem(uuid, text)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.founder_invite_redeem(uuid, text)', 'EXECUTE')
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_invite_redeem(uuid, text)')), '''lib-trial''') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.founder_invite_redeem(uuid, text)')), 'credit_wallet_points') > 0, false)
       and coalesce((select s.monthly between 1 and 20 and s.points_scope in ('general', 'library_agent')
                       from public.founder_invite_settings() s), false)
       end as ok;
-- <<< verify:l13_founder
-- >>> verify:l13_vault — supabase/tests/rls/vault_document_session_columns.test.sql
-- 2026-11-23 — batch l13 vault (owner Q167). Read-only. (1) 20261203_80: a
-- session changes only the bin and the legal hold of a document row. (2) The
-- office's uploaded stationery (20261030_14, which had no block here): read by
-- the vault's managers only, written by the server only, its bucket private
-- and reached by no session Storage policy.
do $$
declare c text; n int;
begin
  -- (1) attachments: the session column guard
  if to_regclass('public.attachments') is not null then
    if to_regprocedure('public.guard_attachment_session_columns()') is null then
      raise notice '_verify: 20261203_80 is not applied yet — a session can still rename / retype a document row it may update. Run 20261203_80_vault_document_session_columns.sql (any time, before or after the deploy)';
    else
      if not exists (select 1 from pg_trigger
                      where tgrelid = 'public.attachments'::regclass
                        and tgname = 'trg_02_attachments_session_columns' and tgenabled <> 'D'
                        and tgfoid = 'public.guard_attachment_session_columns()'::regprocedure) then
        raise exception '_verify: 20261203_80 — the session column guard on attachments is missing or disabled (re-run 20261203_80)';
      end if;
      if coalesce((select prosecdef from pg_proc where oid = 'public.guard_attachment_session_columns()'::regprocedure), true) then
        raise exception '_verify: 20261203_80 — guard_attachment_session_columns is SECURITY DEFINER; it would let every session through (re-run 20261203_80)';
      end if;
      if coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.guard_attachment_session_columns()'::regprocedure),
                                    'deleted_at'', ''deleted_by'', ''legal_hold'', ''hold_reason'''), 0) = 0 then
        raise exception '_verify: 20261203_80 — guard_attachment_session_columns no longer lists the four session columns (re-run 20261203_80)';
      end if;
    end if;
  end if;

  -- (2) branding_assets + bucket branding-files (20261030_14)
  if to_regclass('public.branding_assets') is null then
    raise notice '_verify: 20261030_14 is not applied — the vault''s stationery upload says «يتطلب تحديث قاعدة البيانات»; nothing to check';
  else
    if not coalesce((select relrowsecurity from pg_class where oid = 'public.branding_assets'::regclass), false) then
      raise exception '_verify: RLS is off on branding_assets (re-run 20261030_14)';
    end if;
    select count(*) into n from pg_policy where polrelid = 'public.branding_assets'::regclass;
    if coalesce(n, 0) <> 1
       or exists (select 1 from pg_policy where polrelid = 'public.branding_assets'::regclass and polcmd <> 'r') then
      raise exception '_verify: branding_assets must carry exactly the one SELECT policy of 20261030_14 (found %)', n;
    end if;
    foreach c in array array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
      if exists (select 1 from pg_roles where rolname = 'authenticated')
         and has_table_privilege('authenticated', 'public.branding_assets', c) then
        raise exception '_verify: sessions hold % on branding_assets — its rows are the server''s only (re-run 20261030_14)', c;
      end if;
    end loop;
    foreach c in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if exists (select 1 from pg_roles where rolname = 'anon')
         and has_table_privilege('anon', 'public.branding_assets', c) then
        raise exception '_verify: guests hold % on branding_assets (re-run 20261030_14)', c;
      end if;
    end loop;
    if not exists (select 1 from pg_trigger where tgrelid = 'public.branding_assets'::regclass
                    and tgname = 'trg_branding_assets_guard' and tgenabled <> 'D') then
      raise exception '_verify: the folder guard of branding_assets is missing or disabled (re-run 20261030_14)';
    end if;
    if to_regclass('storage.buckets') is not null then
      if not exists (select 1 from storage.buckets where id = 'branding-files') then
        raise warning '_verify: 20261030_14 — the bucket «branding-files» is missing; stationery uploads fail. Create it private (5 MB; pdf, docx, png, webp) as supabase_admin';
      elsif exists (select 1 from storage.buckets where id = 'branding-files'
                      and (coalesce(public, true) or coalesce(file_size_limit, 0) = 0 or file_size_limit > 5242880
                           or allowed_mime_types is null
                           or not (allowed_mime_types <@ array['application/pdf',
                                     'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                                     'image/png', 'image/webp']))) then
        raise exception '_verify: bucket «branding-files» is public, has no 5 MB limit, or accepts more than pdf/docx/png/webp (re-run 20261030_14)';
      end if;
    end if;
    if to_regclass('storage.objects') is not null then
      if exists (select 1 from pg_policy
                  where polrelid = 'storage.objects'::regclass
                    and pg_catalog.strpos(coalesce(pg_get_expr(polqual, polrelid), '') || ' ' ||
                                          coalesce(pg_get_expr(polwithcheck, polrelid), ''), 'branding-files') > 0) then
        raise exception '_verify: a Storage policy names bucket «branding-files» — only the server (service role) may reach the vault''s stationery; drop it';
      end if;
      if exists (select 1 from pg_policy
                  where polrelid = 'storage.objects'::regclass
                    and pg_catalog.strpos(coalesce(pg_get_expr(polqual, polrelid), '') || ' ' ||
                                          coalesce(pg_get_expr(polwithcheck, polrelid), ''), 'bucket_id') = 0) then
        raise warning '_verify: a Storage policy names no bucket — it also reaches «branding-files». Run supabase/storage_policies_branding.sql as supabase_admin (it drops such policies)';
      end if;
    end if;
  end if;
  raise notice '_verify: l13_vault OK — document rows: sessions change only the bin and the legal hold (if 20261203_80 ran); stationery rows server-written, bucket branding-files private and session-free';
end $$;
-- <<< verify:l13_vault
-- >>> verify:l13_canvas
-- Batch l13-canvas (owner ١٨٩ (ب), the «لوحة» tab beside the case map): run 20261203_60 BEFORE the deploy.
select 'l13 free board: case_free_boards with RLS, 4 policies on case_board_open (invoker + is_case_worker), no guest grant, no session delete or move (run 20261203_60)' as check,
       case when to_regclass('public.case_free_boards') is null or to_regprocedure('public.case_board_open(text)') is null then false else
       coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.case_free_boards')), false)
       and (select pg_catalog.count(*) from pg_catalog.pg_policy where polrelid = to_regclass('public.case_free_boards')) = 4
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polrelid = to_regclass('public.case_free_boards') and polpermissive
               and coalesce(pg_catalog.pg_get_expr(polqual, polrelid), pg_catalog.pg_get_expr(polwithcheck, polrelid), '') ilike '%case_board_open(case_request_id)%') = 3
       and not coalesce((select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_board_open(text)')), true)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.case_board_open(text)')), 'is_case_worker') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.case_board_open(text)')), 'service_requests') > 0, false)
       and not has_table_privilege('anon', 'public.case_free_boards', 'SELECT')
       and not has_table_privilege('authenticated', 'public.case_free_boards', 'DELETE')
       and not has_column_privilege('authenticated', 'public.case_free_boards', 'case_request_id', 'UPDATE')
       and not has_column_privilege('authenticated', 'public.case_free_boards', 'created_by', 'UPDATE')
       and has_table_privilege('authenticated', 'public.case_free_boards', 'SELECT')
       end as ok;
-- <<< verify:l13_canvas
-- >>> verify:l13_assistant
-- Batch l13 assistant (owner Q181 ب / Q182): run 20261203_50 AFTER 20261202_50 and AFTER the l13 deploy. The older Q121 / l9 / l7 checks above stay valid: the bodies keep 'library-assistant', 'quick-answer', ai_free_question_uses, ai_free_question_tool and «is distinct from 'individual'».
select 'Q181: ai_free_question_tool accepts floating and defaults to it (individual), service role only (run 20261203_50; a re-run of 20261202_50 after it brings back quick-answer — re-run 20261203_50)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'then v_tool else ''floating'' end') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'is distinct from ''individual''') > 0
                        and p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.ai_free_question_tool(uuid)')), false) as ok;
select 'Q181: ai_start_free_question takes floating only as the account''s own tool, one overload, service role only (run 20261203_50)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''assistant'', ''floating'')') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'p_tool is distinct from public.ai_free_question_tool(p_user)') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'ai_free_question_uses') > 0
                        and p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.ai_start_free_question(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)')), false)
       and (select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'ai_start_free_question') = 1 as ok;
select 'Q181 + Q182: the individual''s tool setting is valid and names Q181; listen_voice present (run 20261203_50)' as check,
       coalesce((select pg_catalog.jsonb_typeof(value) = 'object' and value ->> 'individual' in ('floating', 'quick-answer', 'assistant')
                        and coalesce(description, '') like '%Q181%'
                   from public.platform_settings where key = 'free_question_tool_by_account_type'), false)
       and coalesce((select pg_catalog.jsonb_typeof(value -> 'voice') = 'string' from public.platform_settings where key = 'listen_voice'), false) as ok;
-- <<< verify:l13_assistant
-- >>> verify:l13_journal
-- Batch l13-journal (owner Q190–Q195): run 20261203_70 any time, before or after the deploy.
select 'l13 journal: 4 tables, RLS on, no anon privilege, admin-only policies, send log not writable by sessions (run 20261203_70)' as check,
       case when to_regclass('public.journal_entries') is null or to_regclass('public.journal_issues') is null
                 or to_regclass('public.journal_issue_entries') is null or to_regclass('public.journal_issue_sends') is null then false else
       coalesce((select bool_and(relrowsecurity) from pg_catalog.pg_class
                  where oid in (to_regclass('public.journal_entries'), to_regclass('public.journal_issues'),
                                to_regclass('public.journal_issue_entries'), to_regclass('public.journal_issue_sends'))), false)
       and not has_table_privilege('anon', 'public.journal_entries', 'SELECT')
       and not has_table_privilege('anon', 'public.journal_issues', 'SELECT')
       and not has_table_privilege('anon', 'public.journal_issue_sends', 'SELECT')
       and not has_table_privilege('authenticated', 'public.journal_issue_sends', 'INSERT')
       and not has_table_privilege('authenticated', 'public.journal_issue_sends', 'UPDATE')
       and has_table_privilege('service_role', 'public.journal_issue_sends', 'INSERT')
       and coalesce((select count(*) from pg_catalog.pg_policies
                      where schemaname = 'public' and tablename like 'journal\_%'
                        and coalesce(qual, '') not ilike '%is_admin()%'), 1) = 0
       and coalesce((select count(*) from pg_catalog.pg_policies
                      where schemaname = 'public' and tablename like 'journal\_%'), 0) = 4
       and exists (select 1 from pg_catalog.pg_constraint
                    where conname = 'journal_issues_approved_stamp' and conrelid = to_regclass('public.journal_issues'))
       end as ok;
-- <<< verify:l13_journal

-- >>> verify:l13_case_graph_insert
-- 20261203_95: a case map (public.case_graphs, one row per case) is created only by someone who
-- works on the case (restrictive insert policy using public.case_board_open). Read-only.
select 'Case map insert limited to the case''s workers (run 20261203_95)' as check,
       exists (select 1 from pg_catalog.pg_policies
                where schemaname = 'public' and tablename = 'case_graphs'
                  and policyname = 'case graph insert: case workers only'
                  and permissive = 'RESTRICTIVE' and cmd = 'INSERT'
                  and coalesce(with_check, '') like '%case_board_open%') as ok;
-- <<< verify:l13_case_graph_insert

-- >>> verify:l14_links
-- Batch l14 «links» (owner file 07 §2/§12, «تغطية الإحالات»): run 20261204_40 any time, before or after the deploy. Read-only.
select 'l14 links: graph_rag_link_coverage present, SECURITY INVOKER, empty search_path, service role only (run 20261204_40)' as check,
       coalesce((select not p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.graph_rag_link_coverage(text[],integer,integer)')), false) as ok;
select 'l14 links: the coverage never counts SIMILAR_TO or an article''s link to itself as a legal link (run 20261204_40)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'e.edge_type <> ''SIMILAR_TO''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'e.source_key <> e.target_key') > 0
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.graph_rag_link_coverage(text[],integer,integer)')), false) as ok;
-- <<< verify:l14_links
-- >>> verify:l14_paygate — supabase/tests/rls/l14_paygate.test.sql
-- 2026-11-24 — 20261204_60_l14_paygate.sql (batch l14, owner package of
-- 23 Nov §٤ / §٢-٣; BEFORE the deploy). Read-only, safe to repeat. NOTICEs
-- while the file has not run (no coupons.purpose): the admin coupon routes
-- then refuse to save a code (503). RAISES when it ran but the purpose
-- column or one of its two CHECKs is gone, the cap ceiling is not 0 < x <= 100,
-- a coupon above 25 % has no purpose, the library device limit allows more
-- than 2 (or a row holds one), or a session privilege came back on coupons.
-- Never reads device_limit_enabled (the admin's switch). A MANUAL check:
-- deploy.sh does not run this file.
do $$
declare
  def     text;
  missing text := '';
  r       text;
  p       text;
begin
  if to_regclass('public.coupons') is null then
    raise notice '_verify: 20261204_60 skipped — public.coupons not present';
    return;
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'coupons' and column_name = 'purpose') then
    raise notice '_verify: 20261204_60 is not applied yet — the admin coupons page cannot save a code until it runs. Run 20261204_60_l14_paygate.sql';
    return;
  end if;
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conrelid = 'public.coupons'::regclass and conname = 'coupons_max_discount_pct_check';
  if coalesce(def, '') not like '%max_discount_pct > %0%max_discount_pct <= %100%' then
    missing := missing || format(' coupons_max_discount_pct_check is not 0 < x <= 100 (%s);', coalesce(def, 'missing'));
  end if;
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conrelid = 'public.coupons'::regclass and conname = 'coupons_high_discount_purpose_check';
  if coalesce(def, '') not like '%max_discount_pct <= %25%purpose IS NOT NULL%' then
    missing := missing || ' coupons_high_discount_purpose_check (a cap above 25 needs a purpose) is missing;';
  end if;
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conrelid = 'public.coupons'::regclass and conname = 'coupons_purpose_check';
  if coalesce(def, '') not like '%purpose IS NULL%char_length%btrim%purpose%3%500%' then
    missing := missing || ' coupons_purpose_check (3–500 characters) is missing;';
  end if;
  if exists (select 1 from public.coupons where coalesce(max_discount_pct, 25) > 25 and purpose is null) then
    missing := missing || ' a coupon above 25 % has no purpose;';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege(r, 'public.coupons', p) then
        missing := missing || format(' %s holds %s on public.coupons;', r, p);
      end if;
    end loop;
  end loop;
  if to_regclass('public.library_monitor_settings') is not null then
    select pg_get_constraintdef(oid) into def from pg_constraint
     where conrelid = 'public.library_monitor_settings'::regclass and conname = 'library_monitor_settings_device_limit_check';
    if coalesce(def, '') not like '%device_limit >= 1%device_limit <= 2%' then
      missing := missing || format(' the library device limit is not 1–2 (%s) — 20261108_20 re-run before the l14 fix?;', coalesce(def, 'missing'));
    end if;
    if exists (select 1 from public.library_monitor_settings where coalesce(device_limit, 0) not between 1 and 2) then
      missing := missing || ' a library settings row holds a device limit outside 1–2;';
    end if;
  end if;
  if missing <> '' then
    raise exception '_verify: 20261204_60 —% run 20261204_60_l14_paygate.sql again', missing;
  end if;
  raise notice '_verify: 20261204_60 OK — coupons carry a purpose, the ceiling is 100 %% (above 25 only with a purpose), the library device limit is one or two';
end $$;
-- <<< verify:l14_paygate
-- >>> verify:l14_pricing
-- Batch l14 pricing (owner package of 23 Nov 2026: 01 §عاشرًا / §حادي عشر, ٢٠١). 20261204_20 runs
-- BEFORE the deploy. Before it runs the checks below answer ok = false («run 20261204_20»).
select 'l14 pricing: lawyer-pro is «إدارة المكتب» 399 (retired) / 1,200 / 2,190 / 3,990 and lawyer-bundle (tier pro, lawyer) 0 / 2,712 / 5,083 / 9,333 (run 20261204_20)' as check,
       coalesce((select count(*) = 2 and bool_and(
                          (p.price_monthly, p.price_quarterly, p.price_semiannual, p.price_yearly, p.tier, p.audience, p.name_ar)
                          is not distinct from
                          (case p.id when 'lawyer-pro' then 399::numeric else 0::numeric end,
                           case p.id when 'lawyer-pro' then 1200::numeric else 2712::numeric end,
                           case p.id when 'lawyer-pro' then 2190::numeric else 5083::numeric end,
                           case p.id when 'lawyer-pro' then 3990::numeric else 9333::numeric end,
                           'pro'::text, 'lawyer'::text,
                           case p.id when 'lawyer-pro' then 'إدارة المكتب' else 'إدارة المكتب + المكتبة القانونية' end))
                   from public.subscription_plans p where p.id in ('lawyer-pro', 'lawyer-bundle')), false) as ok;
select 'l14 pricing: a refunded PLAN order closes the library grant it made (the bundle), service role only (run 20261204_20)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'o.kind in (''plan'', ''library'')') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'set ends_at = greatest(starts_at + interval ''1 second'', now_at)') > 0
                        and p.prosecdef
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.finish_payment_refund(uuid,text,text)')), false) as ok;
select 'l14 pricing (owner ٢٠١): founder-invite trial points are the library assistant''s only — setting, reader and lots (run 20261204_20)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''library_agent''::text,') > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.founder_invite_settings()')), false)
       and coalesce((select s.points_scope = 'library_agent' from public.founder_invite_settings() s), false)
       and not exists (select 1 from public.platform_settings
                        where key = 'founder_invites' and pg_catalog.jsonb_typeof(value) = 'object'
                          and value ->> 'points_scope' is distinct from 'library_agent')
       and not exists (select 1 from public.points_lots l join public.founder_invites i on i.lot_id = l.id
                        where l.wallet_scope is distinct from 'library_agent') as ok;
select 'l14 pricing: no lawyer-service or AI-card row is left at the price 20261204_20 replaces (changed and stamped, or an admin''s own value kept; run 20261204_20)' as check,
       coalesce((select bool_and(c.service_id is null
                                 or c.metadata ->> 'owner_l14' is not null
                                 or c.base_price <> e.old_price)
                   from (values ('case-study', 1500::numeric, 'starting_from', 1600::numeric),
                                ('file-lawsuit', 600, 'starting_from', 1600), ('appeal', 1800, 'starting_from', 2000),
                                ('cassation', 2500, 'starting_from', 3000), ('enforce-judgment', 950, 'starting_from', 1200),
                                ('ai-consult', 0, 'points', 49), ('contract-analyze', 0, 'points', 79), ('ai-case-eval', 0, 'points', 79))
                          as e(service_id, price, mode, old_price)
                   left join public.admin_pricing_catalog c on c.service_id = e.service_id), false) as ok;
-- <<< verify:l14_pricing
-- >>> verify:l15_phone_otp
-- Batch l15 (user decisions 2026-11-24): the WhatsApp sign-up code. 20261205_10 runs BEFORE the
-- deploy. Before it runs the checks below answer ok = false («run 20261205_10»).
select 'l15 phone otp: profiles.phone_verified_at exists and no session role may write it; the guard trigger is on (run 20261205_10)' as check,
       coalesce((select not has_column_privilege('authenticated', 'public.profiles', 'phone_verified_at', 'UPDATE')
                        and not has_column_privilege('anon', 'public.profiles', 'phone_verified_at', 'UPDATE')
                   from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'phone_verified_at'), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                       where tgrelid = 'public.profiles'::regclass and tgname = 'trg_phone_verified_guard' and not tgisinternal), false) as ok;
select 'l15 phone otp: the codes table is server-only (RLS on, no policy, no anon/authenticated privilege) (run 20261205_10)' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'UPDATE')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.phone_otp_challenges')), false) as ok;
select 'l15 phone otp: issue / verify / gate are SECURITY DEFINER, service_role only (run 20261205_10)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.phone_otp_issue(uuid,text,text,text)'),
                                  to_regprocedure('public.phone_otp_verify(uuid,text,text,text)'),
                                  to_regprocedure('public.phone_otp_gate(uuid)'))), false) as ok;
select 'l15 phone otp: the switch row exists, and while on it carries the first switch-on time (run 20261205_10)' as check,
       coalesce((select pg_catalog.jsonb_typeof(s.value -> 'enabled') = 'boolean'
                        and ((s.value ->> 'enabled') = 'false' or (s.value ->> 'enabled_at') is not null)
                   from public.platform_settings s where s.key = 'signup_phone_otp'), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                       where tgrelid = 'public.platform_settings'::regclass and tgname = 'trg_signup_phone_otp_setting' and not tgisinternal), false) as ok;
-- <<< verify:l15_phone_otp
-- >>> verify:l16_d01 — supabase/tests/rls/requester_cancel_lock_definer.test.sql
-- l16 D-01: a session status change on service_requests must not hit 42501 —
-- the cancel-lock trigger runs as its owner; the helpers stay closed (20261016_07).
-- A re-run of 20260917 turns the trigger function back to INVOKER: this fails then.
select 'l16 D-01: the requester cancel lock is SECURITY DEFINER with an empty search_path, its trigger enabled, helpers still closed to sessions (run 20261206_10)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.enforce_requester_cancel_lock()')), false)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = 'public.service_requests'::regclass
                      and tgname = 'trg_enforce_requester_cancel_lock' and tgenabled <> 'D'
                      and tgfoid = to_regprocedure('public.enforce_requester_cancel_lock()'))
       and not coalesce(has_function_privilege('authenticated', 'public.service_request_requester_cancellable(text, text, jsonb)', 'EXECUTE'), true)
       and not coalesce(has_function_privilege('authenticated', 'public.service_request_delivered_at(jsonb)', 'EXECUTE'), true)
       and not coalesce(has_function_privilege('authenticated', 'public.enforce_requester_cancel_lock()', 'EXECUTE'), true) as ok;
-- <<< verify:l16_d01
-- >>> verify:l16_hold — supabase/tests/rls/attachment_hold_owner.test.sql
-- l16 س٢٠٣: a party places a hold on any file of its request; only the owner
-- (a case supervisor for a team member's file, or an admin) lifts it; only the
-- owner bins / restores; the other party files «طلب رفع الحجز».
select 'l16 س٢٠٣: the hold/bin owner guard is on attachments, SECURITY INVOKER, enabled (run 20261206_11)' as check,
       exists (select 1 from pg_catalog.pg_trigger
                where tgrelid = 'public.attachments'::regclass
                  and tgname = 'trg_03_attachments_hold_owner' and tgenabled <> 'D'
                  and tgfoid = to_regprocedure('public.guard_attachment_hold_owner()'))
       and not coalesce((select prosecdef from pg_catalog.pg_proc
                          where oid = to_regprocedure('public.guard_attachment_hold_owner()')), true) as ok;
select 'l16 س٢٠٣: restore_case_document no longer lets the other party restore (run 20261206_11; a re-run of 20261025_51 undoes it)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.restore_case_document(bigint)')), 'can_manage_attachment') > 0, false) as ok;
select 'l16 س٢٠٣: «طلب رفع الحجز» — append-only table closed to session writes; the definer RPC callable by signed-in users only (run 20261206_11)' as check,
       to_regclass('public.attachment_hold_lift_requests') is not null
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.attachment_hold_lift_requests')), false)
       and not coalesce(has_table_privilege('authenticated', to_regclass('public.attachment_hold_lift_requests'), 'INSERT'), true)
       and not coalesce(has_table_privilege('authenticated', to_regclass('public.attachment_hold_lift_requests'), 'UPDATE'), true)
       and not coalesce(has_table_privilege('anon', to_regclass('public.attachment_hold_lift_requests'), 'SELECT'), true)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = to_regclass('public.attachment_hold_lift_requests')
                      and tgname = 'trg_attachment_hold_lift_requests_append_only' and not tgisinternal)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.request_attachment_hold_lift(bigint, text)')), false)
       and coalesce(has_function_privilege('authenticated', to_regprocedure('public.request_attachment_hold_lift(bigint, text)'), 'EXECUTE'), false)
       and not coalesce(has_function_privilege('anon', to_regprocedure('public.request_attachment_hold_lift(bigint, text)'), 'EXECUTE'), true) as ok;
-- <<< verify:l16_hold
-- >>> verify:l16_breakglass — supabase/tests/rls/restricted_case_break_glass.test.sql
-- l16 س٢١٦: a platform admin reads no restricted firm case without a live
-- break-glass grant (written reason + a second super admin + ≤240 min + firm
-- notified + audit). A re-run of 20261125_40 / 20261129_10 puts is_admin() back
-- into case_visible: this fails until 20261206_12 is re-run.
select 'l16 س٢١٦: case_visible has no is_admin() arm, has the break-glass grant arm and keeps the scoped-member branch (run 20261206_12)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.case_visible(text)')), 'is_admin()') = 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.case_visible(text)')), 'restricted_case_grant_active(sr.id)') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.case_visible(text)')), 'firm_case_scoped_member') > 0, false) as ok;
select 'l16 س٢١٦: the break-glass grant table is closed to sessions, guarded (no delete, no rewrite), and its RPCs are SECURITY DEFINER for signed-in users only (run 20261206_12)' as check,
       to_regclass('public.restricted_case_access_grants') is not null
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.restricted_case_access_grants')), false)
       and not coalesce(has_table_privilege('authenticated', to_regclass('public.restricted_case_access_grants'), 'SELECT'), true)
       and not coalesce(has_table_privilege('authenticated', to_regclass('public.restricted_case_access_grants'), 'INSERT'), true)
       and not coalesce(has_table_privilege('anon', to_regclass('public.restricted_case_access_grants'), 'SELECT'), true)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = to_regclass('public.restricted_case_access_grants')
                      and tgname = 'trg_restricted_case_access_grants_guard' and not tgisinternal)
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('public.restricted_case_access_grants')
                      and conname = 'restricted_case_access_grants_two_people')
       and coalesce((select count(*) = 5
                            and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                         and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                         and not has_function_privilege('anon', p.oid, 'EXECUTE'))
                       from pg_catalog.pg_proc p
                      where p.oid in (to_regprocedure('public.restricted_case_access_request(text, text, integer)'),
                                      to_regprocedure('public.restricted_case_access_approve(uuid, text)'),
                                      to_regprocedure('public.restricted_case_access_reject(uuid, text)'),
                                      to_regprocedure('public.restricted_case_access_revoke(uuid)'),
                                      to_regprocedure('public.restricted_case_break_glass_read(text)'))), false)
       and not coalesce(has_function_privilege('authenticated', to_regprocedure('public.restricted_case_grant_active(text)'), 'EXECUTE'), true) as ok;
-- OPS (C54), a WARNING only: with fewer than two super admins nobody can give
-- the second approval yet.
do $$
declare n bigint;
begin
  if to_regclass('public.platform_staff') is null then
    return;
  end if;
  execute 'select count(*) from public.platform_staff ps join public.profiles p on p.id = ps.user_id
            where ps.staff_role = ''super_admin'' and p.user_type = ''admin''' into n;
  if n < 2 then
    raise warning '_verify: l16 س٢١٦ — fewer than two super_admin staff rows: a break-glass request cannot get its second approval until a second super admin is named (C54)';
  end if;
end $$;
-- <<< verify:l16_breakglass
-- >>> verify:l16_d54 — supabase/tests/rls/activity_events_firm_insert.test.sql
-- l16 D-54: a session writes an activity row naming a firm only as its owner or
-- an active member. A re-run of 20260903_phase1_case_tables puts the old check back.
select 'l16 D-54: the activity_events INSERT policy checks the firm, and it is the only INSERT-capable policy (run 20261206_13)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), 'firm_id') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), 'can_access_case_row') > 0
                   from pg_catalog.pg_policy p
                  where p.polrelid = to_regclass('public.activity_events')
                    and p.polname = 'activity insertable by actor' and p.polcmd = 'a'), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_policy p
                      where p.polrelid = to_regclass('public.activity_events') and p.polcmd in ('a', '*')), false) as ok;
-- <<< verify:l16_d54
-- >>> verify:l16_suspension_terms
-- Batch l16 (owner س٢١٥): every admin suspension has an end, a template and a reason; appeals are
-- server-only. 20261206_20 runs BEFORE the deploy. Before it runs the checks below answer ok = false
-- («run 20261206_20»).
select 'l16 suspension terms: account_suspension_freezes has ends_at / template / suspend_reason with their checks (run 20261206_20)' as check,
       coalesce((select count(*) = 3 from information_schema.columns
                  where table_schema = 'public' and table_name = 'account_suspension_freezes'
                    and column_name in ('ends_at', 'template', 'suspend_reason')), false)
       and coalesce((select count(*) = 3 from pg_catalog.pg_constraint
                      where conrelid = to_regclass('public.account_suspension_freezes')
                        and conname in ('account_suspension_freezes_template_check', 'account_suspension_freezes_ends_check',
                                        'account_suspension_freezes_reason_len')), false) as ok;
select 'l16 suspension terms: the appeals table is server-only (RLS on, no policy, no anon/authenticated privilege) with at most three waiting appeals per suspension — cap trigger, no one-new unique index (run 20261206_20)' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('anon', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'UPDATE')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.account_suspension_appeals')), false)
       and to_regclass('public.account_suspension_appeals_one_new') is null
       and coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                      where tgrelid = to_regclass('public.account_suspension_appeals')
                        and tgname = 'trg_account_suspension_appeals_cap' and tgenabled <> 'D' and not tgisinternal), false) as ok;
-- <<< verify:l16_suspension_terms
-- >>> verify:l16_priority
-- 2026-12-06 — l16 owner س٢٣: the Nezamy priority window (nzamy_priority_minutes, default 30,
-- counted in nzamy_working_hours) before a client's free request joins the lawyers' market;
-- the client's «افتحه للجميع فوراً». Run 20261206_40 any time vs the l16 deploy (after 20261202_70).
-- Docker: supabase/tests/rls/l16_priority.test.sql
select 'l16 priority: settings rows (minutes 0/15/30/60, working hours) + marketplace_release_at column (run 20261206_40)' as check,
       coalesce((select (value #>> '{}') in ('0', '15', '30', '60') from public.platform_settings where key = 'nzamy_priority_minutes'), false)
       and coalesce((select pg_catalog.jsonb_typeof(value) = 'object' from public.platform_settings where key = 'nzamy_working_hours'), false)
       and exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.service_requests'::regclass and attname = 'marketplace_release_at' and not attisdropped) as ok;
select 'l16 priority: the guard stamps and keeps the release moment; the lawyers'' list and listable hold the window; the admin view shows it (run 20261206_40)' as check,
       case when to_regprocedure('public.guard_service_request_marketplace_publish()') is null
              or to_regprocedure('public.marketplace_open_requests(integer, integer)') is null
              or to_regprocedure('public.marketplace_request_listable(text)') is null
              or to_regprocedure('public.marketplace_request_in_market(text, boolean)') is null
              or to_regprocedure('public.marketplace_open_requests_admin(integer, integer)') is null then false
       else pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.guard_service_request_marketplace_publish()')),
                              'new.marketplace_release_at := old.marketplace_release_at') > 0
            and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.guard_service_request_marketplace_publish()')),
                                  'nzamy_market_release_at') > 0
            and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                  'marketplace_release_at') > 0
            and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_request_listable(text)')),
                                  'marketplace_request_in_market(p_id, false)') > 0
            and coalesce(pg_catalog.pg_get_function_result(to_regprocedure('public.marketplace_open_requests_admin(integer, integer)')) like '%release_at%', false)
       end as ok;
select 'l16 priority: the release moment reads both settings and counts working minutes only (the arithmetic is checked by the file''s own verify) (run 20261206_40)' as check,
       coalesce((select p.prosecdef
                        and pg_catalog.strpos(p.prosrc, 'nzamy_priority_minutes') > 0
                        and pg_catalog.strpos(p.prosrc, 'nzamy_working_hours') > 0
                        and pg_catalog.strpos(p.prosrc, 'nzamy_add_working_minutes') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.nzamy_market_release_at(timestamptz, boolean)')), false)
       and coalesce((select not p.prosecdef and pg_catalog.strpos(p.prosrc, 'extract(dow from v_day)') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.nzamy_add_working_minutes(timestamptz, integer, jsonb)')), false) as ok;
select 'l16 priority: open-now, the hold read and the stamp to authenticated; the predicates and the admin view service_role only (run 20261206_40)' as check,
       case when to_regprocedure('public.service_request_market_open_now(text)') is null
              or to_regprocedure('public.nzamy_market_release_at(timestamptz, boolean)') is null
              or to_regprocedure('public.marketplace_request_in_market(text, boolean)') is null then false
       else has_function_privilege('authenticated', 'public.service_request_market_open_now(text)', 'EXECUTE')
            and not has_function_privilege('anon', 'public.service_request_market_open_now(text)', 'EXECUTE')
            and coalesce(has_function_privilege('authenticated', 'public.service_request_market_hold(text)', 'EXECUTE')
                         and not has_function_privilege('anon', 'public.service_request_market_hold(text)', 'EXECUTE'), false)
            and has_function_privilege('authenticated', 'public.nzamy_market_release_at(timestamptz, boolean)', 'EXECUTE')
            and not has_function_privilege('anon', 'public.nzamy_market_release_at(timestamptz, boolean)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_request_in_market(text, boolean)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_request_listable(text)', 'EXECUTE')
            and not has_function_privilege('authenticated', 'public.marketplace_open_requests_admin(integer, integer)', 'EXECUTE')
       end as ok;
-- <<< verify:l16_priority
-- >>> verify:l16_roles
-- Batch l16 «roles» (owner س٢١٢ «إدارة المكتب» paid, D-53 firm team managers): run 20261206_70 BEFORE the deploy, as supabase_admin.
select 'l16 roles: office gate — office_features_locked / office_plan_entitled / solo_lawyer_is_capped server-only, my_office_features_locked for sessions (run 20261206_70)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.office_features_locked(uuid)'),
                                  to_regprocedure('public.office_plan_entitled(uuid)'),
                                  to_regprocedure('public.solo_lawyer_is_capped(uuid)'))), false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.solo_lawyer_is_capped(uuid)')), 'office_features_locked') > 0, false)
       and coalesce(has_function_privilege('authenticated', to_regprocedure('public.my_office_features_locked()'), 'EXECUTE')
                    and not has_function_privilege('anon', to_regprocedure('public.my_office_features_locked()'), 'EXECUTE'), false) as ok;
select 'l16 roles: cases & clients — free allowance set (0/0 by default), only self-filed cases count (market intake free), both caps wired (run 20261206_70)' as check,
       coalesce((select l.cases >= 0 and l.clients >= 0 from public.solo_lawyer_limits() l), false)
       and coalesce(public.solo_lawyer_case_counts('{"assigned_to":"00000000-0000-0000-0000-000000000001","requester_user_id":"00000000-0000-0000-0000-000000000001","status":"assigned","receiver":"lawyer"}'::jsonb)
                    and not public.solo_lawyer_case_counts('{"assigned_to":"00000000-0000-0000-0000-000000000001","requester_user_id":"00000000-0000-0000-0000-000000000002","status":"assigned","receiver":"lawyer"}'::jsonb), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                       where tgrelid = to_regclass('public.service_requests') and tgname = 'trg_solo_lawyer_case_cap' and not tgisinternal
                         and pg_catalog.pg_get_triggerdef(oid) like '%requester_user_id%'), false)
       and (to_regclass('public.lawyer_clients') is null
            or coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                           where tgrelid = to_regclass('public.lawyer_clients') and tgname = 'trg_solo_lawyer_client_cap' and not tgisinternal), false)) as ok;
select 'l16 roles: 1 GB free storage — setting row, quota trigger on storage.objects, my_storage_quota for sessions only (run 20261206_70 as supabase_admin)' as check,
       coalesce((select pg_catalog.jsonb_typeof(s.value -> 'gb') = 'number' from public.platform_settings s where s.key = 'free_storage_quota'), false)
       and (to_regclass('storage.objects') is null
            or (coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                            where tgrelid = to_regclass('storage.objects') and tgname = 'trg_storage_quota_guard' and not tgisinternal), false)
                and coalesce(has_function_privilege('authenticated', to_regprocedure('public.my_storage_quota()'), 'EXECUTE')
                             and not has_function_privilege('anon', to_regprocedure('public.my_storage_quota()'), 'EXECUTE')
                             and not has_function_privilege('authenticated', to_regprocedure('public.storage_used_bytes(uuid)'), 'EXECUTE'), false))) as ok;
select 'l16 roles: firm team managers (managing_partner / hr_manager) — 2 policies + guard trigger on firm_members; review switch admits the managing partner (run 20261206_70)' as check,
       coalesce((select count(*) = 2 from pg_catalog.pg_policy
                  where polrelid = to_regclass('public.firm_members')
                    and polname in ('firm_members: team manager can insert', 'firm_members: team manager can update')), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_trigger
                       where tgrelid = to_regclass('public.firm_members') and tgname = 'trg_firm_members_manager_guard' and not tgisinternal), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.firm_team_manager(uuid)'), 'EXECUTE')
                    and not has_function_privilege('authenticated', to_regprocedure('public.firm_members_manager_guard()'), 'EXECUTE'), false)
       and (to_regprocedure('public.set_firm_public_reviews(boolean)') is null
            or coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.set_firm_public_reviews(boolean)')), 'managing_partner') > 0, false)) as ok;
-- <<< verify:l16_roles

-- >>> verify:l16_admin_account_type — supabase/tests/rls/admin_account_type_l16.test.sql
-- Batch l16-admin (owner package 25 Nov §٣.٣, C14 first slice): the admin account-type converter.
-- 20261206_80 runs BEFORE the deploy. Before it runs the checks below answer ok = false («run 20261206_80»).
select 'l16 admin account type: the conversion history is server-only (RLS on, no policy, no anon/authenticated privilege) (run 20261206_80)' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'UPDATE')
                        and not has_table_privilege('authenticated', c.oid, 'DELETE')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.account_type_conversions')), false) as ok;
select 'l16 admin account type: converter / state / blockers are SECURITY DEFINER with an empty search_path, service_role only (run 20261206_80)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)'),
                                  to_regprocedure('public.admin_account_type_state(uuid)'),
                                  to_regprocedure('public.admin_account_type_blockers(uuid)'))), false) as ok;
select 'l16 admin account type: the converter refuses open commitments, writes the audit row and deletes nothing (run 20261206_80)' as check,
       coalesce((select position('open_commitments' in d) > 0
                        and position('account_type_converted' in d) > 0
                        and position('admin_account_type_blockers' in d) > 0
                        and position('delete from' in lower(d)) = 0
                   from (select pg_catalog.pg_get_functiondef(to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)')) as d) f), false) as ok;
-- <<< verify:l16_admin_account_type

-- >>> verify:l16_pay
-- Batch l16-pay (owner س٢١٣, gap A-08 / A-59 / E-12): free-plan / points code redemptions, recorded
-- as full price → 100 % discount → net 0 with a free-activation receipt. 20261206_30 runs BEFORE the
-- deploy. Before it runs the checks below answer ok = false («run 20261206_30»).
select 'l16 pay: coupon_redemptions has RLS on, a full-discount CHECK, the once-per-user key, and no session write (run 20261206_30)' as check,
       coalesce((select c.relrowsecurity
                        and exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.conname = 'coupon_redemptions_full_discount_check')
                        and to_regclass('public.coupon_redemptions_once_key') is not null
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('anon', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'UPDATE')
                        and not has_table_privilege('authenticated', c.oid, 'DELETE')
                        and not has_column_privilege('authenticated', c.oid, 'user_id', 'SELECT')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.coupon_redemptions')), false) as ok;
select 'l16 pay: a signed-in user reads only his own redemptions (policy "own coupon redemptions") (run 20261206_30)' as check,
       coalesce((select count(*) = 1 from pg_catalog.pg_policy p
                  where p.polrelid = to_regclass('public.coupon_redemptions') and p.polname = 'own coupon redemptions'
                    and p.polcmd = 'r' and pg_catalog.pg_get_expr(p.polqual, p.polrelid) like '%user_id = %auth.uid()%'), false) as ok;
select 'l16 pay: coupon_redeem_open / coupon_redeem_finish are SECURITY DEFINER with an empty search_path, service_role only, and the open locks the coupon row (run 20261206_30)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.coupon_redeem_open(uuid,uuid,integer,timestamptz,timestamptz)'),
                                  to_regprocedure('public.coupon_redeem_finish(uuid,boolean,uuid)'))), false)
       and coalesce(position('for update' in lower(pg_catalog.pg_get_functiondef(
                      to_regprocedure('public.coupon_redeem_open(uuid,uuid,integer,timestamptz,timestamptz)')))) > 0, false) as ok;
-- <<< verify:l16_pay
-- >>> verify:l16_review — the independent review of batch l16
-- 20261206_95 (new, any time) + the in-place fixes of 20261206_11 / _20 / _70 / _80 (all before the
-- deploy). Before a file runs, its checks answer ok = false («run …»).
select 'l16 review: platform_settings is read-only for every session — no write policy, no INSERT/UPDATE/DELETE for anon / authenticated (run 20261206_95)' as check,
       coalesce(not exists (select 1 from pg_catalog.pg_policy
                             where polrelid = to_regclass('public.platform_settings') and polcmd <> 'r')
                and not has_table_privilege('authenticated', to_regclass('public.platform_settings'), 'INSERT')
                and not has_table_privilege('authenticated', to_regclass('public.platform_settings'), 'UPDATE')
                and not has_table_privilege('authenticated', to_regclass('public.platform_settings'), 'DELETE')
                and not has_table_privilege('anon', to_regclass('public.platform_settings'), 'INSERT')
                and not has_table_privilege('anon', to_regclass('public.platform_settings'), 'UPDATE')
                and not has_table_privilege('anon', to_regclass('public.platform_settings'), 'DELETE')
                and has_table_privilege('service_role', to_regclass('public.platform_settings'), 'UPDATE'), false) as ok;
select 'l16 review: «طلب رفع الحجز» and the file manager test are NULL-safe (a request with no assignee, a file with no owner) (run 20261206_11)' as check,
       coalesce(position('not coalesce(v_sr.requester_user_id = v_uid or v_sr.assigned_to = v_uid, false)'
                         in pg_catalog.pg_get_functiondef(to_regprocedure('public.request_attachment_hold_lift(bigint, text)'))) > 0
                and position('select coalesce(auth.uid() is not null'
                             in pg_catalog.pg_get_functiondef(to_regprocedure('public.can_manage_attachment(text, uuid)'))) > 0
                and position('coalesce(public.can_manage_attachment('
                             in pg_catalog.pg_get_functiondef(to_regprocedure('public.guard_attachment_hold_owner()'))) > 0, false) as ok;
select 'l16 review: «إدارة المكتب» is matched by plan id (office_plan_ids), never by tier (run 20261206_70)' as check,
       coalesce(position('''lawyer-pro''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.office_plan_ids()'))) > 0
                and position('''firm-basic''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.office_plan_ids()'))) > 0
                and position('consultant-independent' in pg_catalog.pg_get_functiondef(to_regprocedure('public.office_plan_ids()'))) = 0
                and position('office_plan_ids' in pg_catalog.pg_get_functiondef(to_regprocedure('public.office_plan_entitled(uuid)'))) > 0
                and position('s.tier' in pg_catalog.pg_get_functiondef(to_regprocedure('public.office_plan_entitled(uuid)'))) = 0, false) as ok;
select 'l16 review: a team manager''s insert is an invitation; partner / finance / HR roles only by the owner or the managing partner (run 20261206_70)' as check,
       coalesce(position('v_senior' in pg_catalog.pg_get_functiondef(to_regprocedure('public.firm_members_manager_guard()'))) > 0
                and position('new.status := ''invited''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.firm_members_manager_guard()'))) > 0, false) as ok;
select 'l16 review: the automatic suspension lift counts its failed tries (lift_attempts, lift_last_error) (run 20261206_20)' as check,
       coalesce((select count(*) = 2 from information_schema.columns
                  where table_schema = 'public' and table_name = 'account_suspension_freezes'
                    and column_name in ('lift_attempts', 'lift_last_error')), false) as ok;
-- l18 (owner ٢٢٣, 20261208_52) reversed the l16 reset to pending: this check now pins what both bodies
-- share (the audit row records the verification before and after); the reset's absence is checked in
-- the l18_answers block at the end of this file.
select 'l16 review: an account-type conversion records the licence verification before and after in its audit row (run 20261206_80; owner ٢٢٣ keeps it — see l18_answers)' as check,
       coalesce(position('''verification'', v_prev_verification'
                         in pg_catalog.pg_get_functiondef(to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)'))) > 0
                and position('verification_before'
                             in pg_catalog.pg_get_functiondef(to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)'))) > 0, false) as ok;
-- <<< verify:l16_review
-- >>> verify:l17_pwreset — supabase/tests/rls/l17_pwreset.test.sql
-- Batch l17: «نسيت كلمة المرور» by a WhatsApp code to the confirmed mobile. 20261207_10 runs BEFORE
-- the deploy. Before it runs the checks below answer ok = false («run 20261207_10»).
select 'l17 pwreset: the reset codes table is server-only (RLS on, no policy, no anon/authenticated privilege) (run 20261207_10)' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('anon', c.oid, 'INSERT')
                        and not has_table_privilege('anon', c.oid, 'UPDATE')
                        and not has_table_privilege('anon', c.oid, 'DELETE')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'INSERT')
                        and not has_table_privilege('authenticated', c.oid, 'UPDATE')
                        and not has_table_privilege('authenticated', c.oid, 'DELETE')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.password_reset_challenges')), false) as ok;
select 'l17 pwreset: pw_reset_target / pw_reset_issue / pw_reset_verify are SECURITY DEFINER with an empty search_path, service_role only (run 20261207_10)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.pw_reset_target(text)'),
                                  to_regprocedure('public.pw_reset_issue(uuid,text,text,text)'),
                                  to_regprocedure('public.pw_reset_verify(uuid,text,text,text)'))), false) as ok;
select 'l17 pwreset: a reset code never touches the sign-up codes, and a hit needs the number still confirmed (run 20261207_10)' as check,
       coalesce(position('phone_otp_challenges' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_verify(uuid,text,text,text)'))) = 0
                and position('phone_verified_at is not null' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_verify(uuid,text,text,text)'))) > 0
                and position('password_reset_challenges' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_otp_verify(uuid,text,text,text)'))) = 0, false) as ok;
select 'l17 pwreset: a mobile confirmed in place of another in the last 7 days opens no reset yet (pw_reset_target reads the sign-up code rows) (run 20261207_10)' as check,
       coalesce(position('recent_phone_change' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_target(text)'))) > 0
                and position('phone_otp_challenges' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_target(text)'))) > 0, false) as ok;
-- <<< verify:l17_pwreset
-- >>> verify:l18_signup — supabase/tests/rls/l18_signup.test.sql
-- Batch l18 (LIVE-01): a form sign-up is not sent through the onboarding wizard again. 20261208_10
-- runs AFTER the deploy. Before it runs the checks below answer ok = false («run 20261208_10»).
select 'l18 signup: a form sign-up''s profile starts onboarding_completed — BEFORE INSERT trigger on profiles, SECURITY DEFINER with an empty search_path, no session may call it (run 20261208_10)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and exists (select 1 from pg_catalog.pg_trigger t
                                     where t.tgrelid = to_regclass('public.profiles')
                                       and t.tgname = 'trg_profiles_form_signup_onboarded'
                                       and t.tgfoid = p.oid
                                       and t.tgenabled <> 'D'
                                       and (t.tgtype & 7) = 7)
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.profiles_form_signup_onboarded()')), false) as ok;
select 'l18 signup: only an e-mail sign-up from the forms is marked (GoTrue''s provider = email and a user_type) — a Google sign-up keeps the wizard (run 20261208_10)' as check,
       coalesce(position('''provider'' = ''email''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.profiles_form_signup_onboarded()'))) > 0
                and position('user_type' in pg_catalog.pg_get_functiondef(to_regprocedure('public.profiles_form_signup_onboarded()'))) > 0, false) as ok;
-- <<< verify:l18_signup
-- >>> verify:l18_phone_login — supabase/tests/rls/l18_phone_login.test.sql
-- Batch l18: a Saudi mobile on /login and /forgot-password finds its account only when exactly one
-- account has it confirmed. 20261208_20 runs BEFORE the deploy (after 20261207_10). Before it runs
-- the checks below answer ok = false («run 20261208_20»).
select 'l18 phone login: phone_sign_in_target / pw_reset_target_by_phone are SECURITY DEFINER with an empty search_path, service_role only (run 20261208_20)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.phone_sign_in_target(text)'),
                                  to_regprocedure('public.pw_reset_target_by_phone(text)'))), false) as ok;
select 'l18 phone login: a number confirmed on two accounts finds nobody; the reset by number applies the reset-by-e-mail rules (run 20261208_20)' as check,
       coalesce(position('''shared''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_sign_in_target(text)'))) > 0
                and position('phone_verified_at is not null' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_sign_in_target(text)'))) > 0
                and position('public.pw_reset_target(' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_target_by_phone(text)'))) > 0, false) as ok;
-- <<< verify:l18_phone_login
-- >>> verify:l18_access — owner ق٢٦-٢ / ق٢٦-٣ (run 20261208_40)
select 'l18 access: the library switch opens lawyer + consultant + firm by default, unless an admin saved another choice (run 20261208_40)' as check,
       coalesce((select ps.updated_by is not null
                        or ((ps.value -> 'lawyer') = 'true'::jsonb
                            and (ps.value -> 'consultant') = 'true'::jsonb
                            and (ps.value -> 'firm') = 'true'::jsonb)
                   from public.platform_settings ps
                  where ps.key = 'library_access_by_account_type'), false) as ok;
select 'l18 access: the free questions setting names the law firm (10 by default; an admin value is kept) (run 20261208_40)' as check,
       coalesce((select ps.value ? 'firm'
                   from public.platform_settings ps
                  where ps.key = 'free_questions_by_account_type'), false) as ok;
-- <<< verify:l18_access
-- >>> verify:l18_pay — supabase/tests/rls/l18_pay_free_activation.test.sql
-- Batch l18-pay (owner ق٢٦-١١, س٢٢٤ settled): a discount code that covers the whole price is activated at
-- 0 SAR with no card (coupon_redemptions), and a free-plan code may grant the library or the bundle.
-- 20261208_30 runs BEFORE the deploy; 20261208_31 (billing_company identity) any time. Before a file runs,
-- its checks answer ok = false («run …»).
select 'l18 pay: coupon_redeem_full_open / coupon_redeem_grant_library are SECURITY DEFINER with an empty search_path, service_role only (run 20261208_30)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.coupon_redeem_full_open(uuid,uuid,text,text,text,integer,timestamp with time zone)'),
                                  to_regprocedure('public.coupon_redeem_grant_library(uuid,text,integer,integer,timestamp with time zone)'))), false) as ok;
select 'l18 pay: a 0 SAR activation locks the coupon row, refuses a code that does not cover the price, and waits for an open order that may still be paid (run 20261208_30)' as check,
       coalesce(position('for update' in lower(pg_catalog.pg_get_functiondef(to_regprocedure('public.coupon_redeem_full_open(uuid,uuid,text,text,text,integer,timestamp with time zone)')))) > 0
                and position('not_full' in pg_catalog.pg_get_functiondef(to_regprocedure('public.coupon_redeem_full_open(uuid,uuid,text,text,text,integer,timestamp with time zone)'))) > 0
                and position('''pending''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.coupon_redeem_full_open(uuid,uuid,text,text,text,integer,timestamp with time zone)'))) > 0, false) as ok;
select 'l18 pay: a redemption''s library pass is granted once (coupon_redemptions.library_grant_id, not readable by a session) (run 20261208_30)' as check,
       coalesce(case when exists (select 1 from pg_catalog.pg_attribute
                                   where attrelid = to_regclass('public.coupon_redemptions') and attname = 'library_grant_id' and not attisdropped)
                     then not has_column_privilege('authenticated', 'public.coupon_redemptions', 'library_grant_id', 'SELECT')
                     else false end, false) as ok;
select 'l18 billing: billing_company holds CR 7049168854 (run 20261208_31 once; a later edit of the name in admin settings does not fail this check)' as check,
       coalesce((select s.value ->> 'cr_number' = '7049168854'
                   from public.platform_settings s where s.key = 'billing_company'), false) as ok;
-- <<< verify:l18_pay
-- >>> verify:l18_answers — supabase/tests/rls/l18_confirmed_phone_unique.test.sql, l18_convert_keeps_verification.test.sql, l18_contract_fees_firm_roles.test.sql
-- Batch l18-answers (owner answers ٢٢٣ / ٢٢٩ / ٢٣٥, 27 Nov). 20261208_50 / _52 / _53 run BEFORE the deploy (_52 must).
-- Before a file runs, its checks answer ok = false («run …»). 20261208_51 is a read-only report, not checked here.
select 'l18 answers: a second confirmation of the same mobile is refused — confirmed_phone_taken / confirmed_phone_guard are SECURITY DEFINER, empty search_path, no session EXECUTE, and trg_phone_verified_unique is enabled on profiles (run 20261208_50)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.confirmed_phone_taken(uuid,text)'),
                                  to_regprocedure('public.confirmed_phone_guard()'))), false)
       and exists (select 1 from pg_catalog.pg_trigger t
                    where t.tgrelid = to_regclass('public.profiles') and t.tgname = 'trg_phone_verified_unique'
                      and not t.tgisinternal and t.tgenabled <> 'D'
                      and t.tgfoid = to_regprocedure('public.confirmed_phone_guard()')) as ok;
select 'l18 answers: the unique index on confirmed mobiles exists (f until the shared numbers are cleaned up with 20261208_51 and 20261208_50 is re-run)' as check,
       coalesce(to_regclass('public.profiles_confirmed_phone_unique') is not null, false) as ok;
select 'l18 answers: the account-type converter keeps the licence verification (no reset to pending) and still refuses open commitments (run 20261208_52)' as check,
       coalesce(position('set verification_status = ''pending'''
                         in pg_catalog.pg_get_functiondef(to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)'))) = 0
                and position('v_verification_kept'
                             in pg_catalog.pg_get_functiondef(to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)'))) > 0
                and position('open_commitments'
                             in pg_catalog.pg_get_functiondef(to_regprocedure('public.admin_change_account_type(uuid,text,text,uuid)'))) > 0, false) as ok;
select 'l18 answers: a firm contract''s fee schedule is for the firm owner, managing partner and finance manager only — restrictive policy on contract_payments (run 20261208_53)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and position('finance_manager' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.contract_fees_visible(text)')), false)
       and exists (select 1 from pg_catalog.pg_policy p
                    where p.polrelid = to_regclass('public.contract_payments')
                      and p.polname = 'firm fee schedule: owner, managing partner, finance'
                      and not p.polpermissive and p.polcmd = '*'
                      and pg_catalog.pg_get_expr(p.polqual, p.polrelid) like '%contract_fees_visible(contract_id)%'
                      and pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) like '%contract_fees_visible(contract_id)%') as ok;
-- <<< verify:l18_answers
-- >>> verify:l18_pay_held — supabase/tests/rls/l18_pay_held_plans.test.sql
-- Batch l18-pay (owner ٢٣٩): a professional plan paid before the licence approval is held; the buyer
-- sees it on /dashboard/billing through my_licence_held_orders(). 20261208_32 runs BEFORE the deploy.
select 'l18 pay held: my_licence_held_orders() is SECURITY DEFINER with an empty search_path, keyed on auth.uid(), authenticated only, without the refund-review orders (run 20261208_32)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('auth.uid()' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('licence_review' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.my_licence_held_orders()')), false) as ok;
-- <<< verify:l18_pay_held
-- >>> verify:l18_review — supabase/tests/rls/l18_firm_open_requests.test.sql, l18_review_indexes.test.sql
-- Batch l18 review fixes. 20261208_90 runs any time (before the deploy is best). Before a file runs,
-- its check answers ok = false («run …»). The index check reads f until 20261208_20 has run.
select 'l18 review: the owner of a verified firm reads the open requests, with every 20261206_40 filter kept (run 20261208_90)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                  'fp.verification_status = ''verified''') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                      'marketplace_release_at') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.marketplace_open_requests(integer, integer)')),
                                      'test_accounts') > 0
                and not has_function_privilege('anon', 'public.marketplace_open_requests(integer, integer)', 'EXECUTE'), false) as ok;
select 'l18 review: exactly one index on the confirmed mobiles — the plain one of 20261208_20 until 20261208_50''s unique index exists, then only the unique one (run 20261208_20, then 20261208_50)' as check,
       (to_regclass('public.profiles_confirmed_phone_idx') is not null) <> (to_regclass('public.profiles_confirmed_phone_unique') is not null) as ok;
-- <<< verify:l18_review
-- >>> verify:l19_corr — supabase/tests/rls/l19_licence_expiry.test.sql
-- Batch l19 corr (owner ٢٤١): the licence expiry alerts. 20261209_10 runs any time (before or after
-- the deploy). Before it runs, both checks answer ok = false («run 20261209_10»).
select 'l19 corr: licence_expiry_alerts(uuid[], integer) is a stable SECURITY DEFINER with an empty search_path, service role only, verified accounts only, the later of the registry and the lawyer''s own date (run 20261209_10)' as check,
       coalesce((select p.prosecdef
                        and p.provolatile = 's'
                        and p.proconfig @> array['search_path=""']
                        and position('verification_status = ''verified''' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('greatest(r.expiry_date, lp.license_expiry)' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.licence_expiry_alerts(uuid[], integer)')), false) as ok;
select 'l19 corr: email_reminder_log accepts licence_expiry_30d_app, licence_expiry_7d_app and licence_expiry_0d_app, and still the 20261201_45 kinds (run 20261209_10)' as check,
       coalesce((select bool_and(position(quote_literal(k) in d.def) > 0)
                   from (select string_agg(pg_catalog.pg_get_constraintdef(con.oid), ' ') as def
                           from pg_catalog.pg_constraint con
                          where con.conrelid = to_regclass('public.email_reminder_log') and con.contype = 'c'
                            and pg_catalog.pg_get_constraintdef(con.oid) ~ '\mkind\M') d,
                        unnest(array['licence_expiry_30d_app', 'licence_expiry_7d_app', 'licence_expiry_0d_app',
                                     'task_due_1d_app', 'contract_pay_due_app', 'firm_invite']) as k), false) as ok;
-- <<< verify:l19_corr

-- >>> verify:l19_lawyer_otp_failed_delivery — supabase/tests/rls/l19_lawyer_otp_failed_delivery.test.sql
-- Batch l19-email (LIVE-18). 20261209_30 runs any time; before it runs this reads f («run 20261209_30»).
select 'l19 email: a lawyer code whose e-mail send failed burns no 60 s cooldown and no hourly code; the 24 h per-target limit and service_role-only stay (run 20261209_30)' as check,
       coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.lawyer_otp_issue(uuid, text, text, text, text, text, text)')),
                                  'delivery <> ''failed''') > 0
                and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.lawyer_otp_issue(uuid, text, text, text, text, text, text)')),
                                      'target_limit') > 0
                and not has_function_privilege('authenticated', to_regprocedure('public.lawyer_otp_issue(uuid, text, text, text, text, text, text)'), 'EXECUTE')
                and has_function_privilege('service_role', to_regprocedure('public.lawyer_otp_issue(uuid, text, text, text, text, text, text)'), 'EXECUTE'), false) as ok;
-- <<< verify:l19_lawyer_otp_failed_delivery
-- >>> verify:l19_devices — supabase/tests/rls/l19_account_device_gate.test.sql
-- Batch l19 devices (owner ٢٣٣ / LIVE-17): one mobile + one computer per account. 20261209_40 runs
-- BEFORE the deploy. Before it runs each check answers ok = false («run 20261209_40»).
select 'l19 devices: account_device_gate(uuid,text,text,text) is SECURITY DEFINER with an empty search_path, reads the account switch, exempts admins and platform_staff, service_role only (run 20261209_40)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('account_device_limit_enabled' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('platform_staff' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('''exempt''' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('d.kind = v_kind' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('v_recent >= 5' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_device_gate(uuid,text,text,text)')), false) as ok;
select 'l19 devices: library_monitor_settings.account_device_limit_enabled and user_devices.kind (mobile/desktop) exist (run 20261209_40)' as check,
       coalesce(exists (select 1 from pg_catalog.pg_attribute
                         where attrelid = to_regclass('public.library_monitor_settings')
                           and attname = 'account_device_limit_enabled' and not attisdropped)
                and exists (select 1 from pg_catalog.pg_constraint
                             where conrelid = to_regclass('public.user_devices') and conname = 'user_devices_kind_check'), false) as ok;
-- <<< verify:l19_devices
-- >>> verify:l19_grant_topup — supabase/tests/rls/l19_library_grant_topup.test.sql
-- Batch l19 (LIVE-10): an admin / request library grant tops the grantee up to 50 points, once per grant.
-- 20261209_50 runs before or after the deploy; before it runs both checks answer ok = false.
select 'l19 grant top-up: library_grant_points_topup(uuid) is SECURITY DEFINER with an empty search_path, locks the grant, credits through credit_wallet_points once per grant, service role only (run 20261209_50)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('for update' in lower(pg_catalog.pg_get_functiondef(p.oid))) > 0
                        and position('credit_wallet_points' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('library_grant_points_topups' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('pl.expires_at > v_from' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.library_grant_points_topup(uuid)')), false) as ok;
select 'l19 grant top-up: library_grant_points_topups has RLS on and no anon / authenticated read (run 20261209_50)' as check,
       coalesce((select c.relrowsecurity
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.library_grant_points_topups')), false) as ok;
-- <<< verify:l19_grant_topup
-- >>> verify:l19_office — supabase/tests/rls/l19_office_plan_level.test.sql
-- Batch l19 «office» (owner ق٢٦-٥): the office step of an account (none / office / enterprise) for the
-- sidebar and the page guard. 20261209_60 runs any time (before or after the deploy). Before it runs,
-- the check answers ok = false («run …»).
select 'l19 office: office_plan_level(uuid) answers ''none'' through office_features_locked and is SECURITY DEFINER with an empty search_path, service role only; my_office_plan_level() is for authenticated only (run 20261209_60)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('office_features_locked(p_user)' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('office_enterprise_plan_ids()' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.office_plan_level(uuid)')), false)
       and coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('auth.uid()' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.my_office_plan_level()')), false) as ok;
-- <<< verify:l19_office
-- >>> verify:l19_ind_ai_fair_use — supabase/tests/rls/l19_ind_ai_fair_use.test.sql
-- Batch l19 «plans» (owner ق٢٦-٦): the ind-ai fair use — 30 questions + 2 works a Riyadh month, counted on
-- the server. 20261209_70 runs BEFORE the deploy. Before it runs, every check answers ok = false («run …»).
select 'l19 plans: the ind-ai fair-use functions are SECURITY DEFINER with an empty search_path and service_role only (run 20261209_70)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.ind_ai_plan_active(uuid)'),
                                  to_regprocedure('public.ai_plan_allowance_status(uuid)'),
                                  to_regprocedure('public.ai_start_plan_allowance_run(uuid,text,text,text,int,int,text,timestamptz,boolean,jsonb,text[],int,uuid,jsonb)'))), false) as ok;
select 'l19 plans: the allowance matches plan id ind-ai and counts the Riyadh month, failed runs excluded, the setting clamped to 0..1000 (run 20261209_70)' as check,
       coalesce(position('s.plan_id = ''ind-ai''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ind_ai_plan_active(uuid)'))) > 0
                and position('Asia/Riyadh' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('r.status <> ''failed''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('least(1000, greatest(0,' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0, false) as ok;
select 'l19 plans: ai_plan_allowance_uses has RLS on, run_id as its key and no session access; the ind_ai_fair_use setting exists (run 20261209_70)' as check,
       coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.ai_plan_allowance_uses')), false)
       and coalesce(exists (select 1 from pg_catalog.pg_constraint k
                             where k.conrelid = to_regclass('public.ai_plan_allowance_uses') and k.contype = 'p'
                               and k.conname = 'ai_plan_allowance_uses_pkey'), false)
       and case when to_regclass('public.ai_plan_allowance_uses') is null then false
                else not has_table_privilege('authenticated', 'public.ai_plan_allowance_uses', 'SELECT')
                     and not has_table_privilege('anon', 'public.ai_plan_allowance_uses', 'SELECT') end
       and coalesce(exists (select 1 from public.platform_settings where key = 'ind_ai_fair_use'), false) as ok;
-- <<< verify:l19_ind_ai_fair_use

-- >>> verify:l19_grant_topup_follow — supabase/tests/rls/l19_grant_topup_follow.test.sql
-- l19 review (access S4): a library grant's top-up lot follows the grant's end (revoke / adjust).
-- 20261209_90 runs after 20261209_50 (before or after the deploy); before it runs the check answers ok = false.
select 'l19 grant top-up follows: trigger library_grant_topup_lot_follow on library_access_grants, its function SECURITY DEFINER with an empty search_path and no session grant (run 20261209_90)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('library_grant_points_topups' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.library_grant_topup_lot_follow()')), false)
       and coalesce(exists (select 1 from pg_catalog.pg_trigger tg
                             where tg.tgrelid = to_regclass('public.library_access_grants')
                               and tg.tgname = 'library_grant_topup_lot_follow' and tg.tgenabled <> 'D'), false) as ok;
-- <<< verify:l19_grant_topup_follow
-- >>> verify:seo2_author_unify — supabase/tests/rls/seo2_author_unify.test.sql
-- Batch seo2 (owner ٢٦٠): every article of his carries «أ.د. أشرف ويح», the owner's description and his page.
-- 20261211_10 runs right after the deploy (its address /team/ashraf-weeh exists from
-- the deploy on); before it runs the check answers ok = false on a database with his rows.
-- The same two patterns as the migration (Arabic, then the Latin spellings).
select 'seo2 author: no article keeps an old spelling of his byline, his title or a stored address other than /team/ashraf-weeh (run 20261211_10)' as check,
       not exists (select 1 from public.articles a
                    where (btrim(regexp_replace(regexp_replace(a.author_name, '[ـًٌٍَُِّْ]', '', 'g'), '\s+', ' ', 'g'))
                             ~ '^((الأستاذ\s+الدكتور|أ\s*\.?\s*د|د|أ)\s*[./]?\s*/?\s*)?[أا]شرف(\s+عبد\s*الرازق)?(\s+إبراهيم)?\s+ويد?ح$'
                           or btrim(regexp_replace(a.author_name, '\s+', ' ', 'g'))
                             ~* '^((prof|dr)\.?\s+)*ashraf\s+(abdelrazek\s+)?(ibrahim\s+)?(weeh|wih|weih)$')
                      and (a.author_name is distinct from 'أ.د. أشرف ويح'
                        or a.author_credentials is distinct from 'محامٍ مصري بدرجة نقض وأستاذ جامعي'
                        or a.author_url is distinct from 'https://nezamy.sa/team/ashraf-weeh')) as ok;
-- <<< verify:seo2_author_unify
-- >>> verify:l19_office_insert_guard — supabase/tests/rls/l19_office_insert_guard.test.sql
-- l19 review (access S5): a free-side session cannot insert «إدارة المكتب» rows straight through PostgREST.
-- 20261209_91 runs before or after the deploy; before it runs the check answers ok = false.
select 'l19 office insert guard: office_plan_insert_guard() asks office_features_locked, SECURITY DEFINER with an empty search_path, no session grant, and guards time_entries / lawyer_expenses / client_trust_ledger / contracts (run 20261209_91)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('office_features_locked(v_uid)' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.office_plan_insert_guard()')), false)
       and coalesce((select count(*) = 4 from pg_catalog.pg_trigger tg
                      where tg.tgname = 'trg_office_plan_insert_guard' and tg.tgenabled <> 'D'
                        and tg.tgrelid in (to_regclass('public.time_entries'), to_regclass('public.lawyer_expenses'),
                                           to_regclass('public.client_trust_ledger'), to_regclass('public.contracts'))), false) as ok;
-- <<< verify:l19_office_insert_guard
-- >>> verify:l20_ind_ai_fair_use_5 — supabase/tests/rls/l20_ind_ai_fair_use_5.test.sql
-- Batch l20 «ai» (L20-04, owner 28 Nov 2026): the ind-ai fair use is 5 questions + 2 works a Riyadh month.
-- Retired by 20270117_10 (release 29, owner v9): the default of 5 a month and the monthly setting; verify:r29_smart_plan_yearly checks the 60 / 5 a year.
select 'l20 ai: ai_plan_allowance_status stays SECURITY DEFINER, empty search_path, service_role only' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.ai_plan_allowance_status(uuid)')), false) as ok;
-- <<< verify:l20_ind_ai_fair_use_5
-- >>> verify:l20_coupons — supabase/tests/rls/l20_account_coupons.test.sql
-- Batch l20 (owner package of 28 Nov, L20-09): library-days and bundle codes in the account box.
-- 20261215_30 runs BEFORE the deploy; before it runs the checks below answer ok = false («run 20261215_30»).
select 'l20 coupons: coupons.discount_type takes library_days / bundle_grant (one CHECK), with library_days_granted, gift_points_valid_days and the shape CHECK (run 20261215_30)' as check,
       coalesce((select position('library_days' in pg_catalog.pg_get_constraintdef(k.oid)) > 0
                        and position('bundle_grant' in pg_catalog.pg_get_constraintdef(k.oid)) > 0
                        and position('plan_upgrade' in pg_catalog.pg_get_constraintdef(k.oid)) > 0
                   from pg_catalog.pg_constraint k
                  where k.conrelid = to_regclass('public.coupons') and k.conname = 'coupons_discount_type_check'), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_constraint k
                      where k.conrelid = to_regclass('public.coupons') and k.contype = 'c'
                        and pg_catalog.pg_get_constraintdef(k.oid) like '%plan_upgrade%'), false)
       and coalesce(exists (select 1 from pg_catalog.pg_constraint k
                             where k.conrelid = to_regclass('public.coupons') and k.conname = 'coupons_account_grant_shape_check'), false)
       and coalesce((select count(*) = 2 from pg_catalog.pg_attribute a
                      where a.attrelid = to_regclass('public.coupons') and not a.attisdropped
                        and a.attname in ('library_days_granted', 'gift_points_valid_days')), false) as ok;
select 'l20 coupons: coupon_redemptions takes library_days / bundle, keeps its full-discount CHECK, and a signed-in user reads library_days of his own rows only (never library_grant_id) (run 20261215_30)' as check,
       coalesce((select position('bundle' in pg_catalog.pg_get_constraintdef(k.oid)) > 0
                   from pg_catalog.pg_constraint k
                  where k.conrelid = to_regclass('public.coupon_redemptions') and k.conname = 'coupon_redemptions_kind_check'), false)
       and coalesce(exists (select 1 from pg_catalog.pg_constraint k
                             where k.conrelid = to_regclass('public.coupon_redemptions') and k.conname = 'coupon_redemptions_full_discount_check'), false)
       and coalesce((select has_column_privilege('authenticated', a.attrelid, a.attname, 'SELECT')
                             and not has_column_privilege('anon', a.attrelid, a.attname, 'SELECT')
                        from pg_catalog.pg_attribute a
                       where a.attrelid = to_regclass('public.coupon_redemptions') and a.attname = 'library_days' and not a.attisdropped), false)
       and coalesce((select not has_column_privilege('authenticated', a.attrelid, a.attname, 'SELECT')
                        from pg_catalog.pg_attribute a
                       where a.attrelid = to_regclass('public.coupon_redemptions') and a.attname = 'library_grant_id' and not a.attisdropped), false) as ok;
select 'l20 coupons: redeem_account_coupon is SECURITY DEFINER with an empty search_path, service_role only, locks the coupon row and grants the days through library_grant_access (run 20261215_30)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and position('for update' in lower(pg_catalog.pg_get_functiondef(p.oid))) > 0
                        and position('library_grant_access' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.redeem_account_coupon(uuid,text,integer,integer,timestamptz)')), false) as ok;
-- <<< verify:l20_coupons
-- >>> verify:l20_devices — supabase/tests/rls/l20_device_self_swap.test.sql
-- Batch l20 (L20-05 / owner ٢٥٣): self-service device removal (1 per 30 days, 2 per 90), idle release at 60 days,
-- test accounts first (the public switch untouched). 20261215_60 runs BEFORE the deploy; before it runs each
-- check answers ok = false («run 20261215_60»).
select 'l20 devices: account_device_self_remove(uuid,uuid,text) and account_device_swap_window(uuid) are SECURITY DEFINER with an empty search_path, service role only; the removal checks the caller''s own device, the window and writes the ledger (run 20261215_60)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('caller_unregistered' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('account_device_swap_window(p_user)' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('insert into public.account_device_self_swaps' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_device_self_remove(uuid,uuid,text)')), false)
       and coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and position('interval ''30 days''' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('interval ''90 days''' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_device_swap_window(uuid)')), false) as ok;
select 'l20 devices: account_device_gate releases idle devices (60 days) and reads the test accounts, keeping the l19 rules (run 20261215_60)' as check,
       coalesce((select position('''idle_release''' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('interval ''60 days''' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('account_device_limit_test_users' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('d.kind = v_kind' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('v_recent >= 5' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and position('platform_staff' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_device_gate(uuid,text,text,text)')), false) as ok;
select 'l20 devices: account_device_self_swaps has RLS on and no anon / authenticated access; library_monitor_settings.account_device_limit_test_users exists; revoke_reason allows idle_release (run 20261215_60)' as check,
       coalesce((select c.relrowsecurity
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'INSERT')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.account_device_self_swaps')), false)
       and coalesce(exists (select 1 from pg_catalog.pg_attribute
                             where attrelid = to_regclass('public.library_monitor_settings')
                               and attname = 'account_device_limit_test_users' and not attisdropped), false)
       and coalesce(exists (select 1 from pg_catalog.pg_constraint con
                             where con.conrelid = to_regclass('public.user_devices') and con.contype = 'c'
                               and pg_catalog.pg_get_constraintdef(con.oid) ~ 'idle_release'), false) as ok;
-- <<< verify:l20_devices
-- >>> verify:l20_article_merge — Docker-tested with a fixture built from the 2026-11-29 refetch (generated outside the repo; see the l20 merge report)
-- l20 (owner ٢٦٢): the 58 kept articles hold the merged body and no merged-away article is still published
-- next to its merged article. 20261215_80 runs right after the deploy; before it runs the check answers ok = false.
-- A kept article SKIPPED by the run (edited since 2026-11-29) also answers false here — merge it by hand.
select 'l20 article merge: all 58 kept articles hold the merged body, the 62 merged-away ones are not published, the backup table is service-only (run 20261215_80)' as check,
       coalesce((select count(*) = 58 from (values
    ('abuse-of-rights-malicious-lawsuits-saudi-arabia', '86e880ad562058493fe2c317fd0d2cdb'),
    ('anti-harassment-crimes-saudi-law', '680f13989ae4301d91d84055e7d6cb95'),
    ('assignment-of-right-debt-transfer-saudi-2026', 'c97d7dc709619915e35a1bc8cf963631'),
    ('bad-check-penalty-saudi-execution-steps', 'f829a7a0055d7fbe7cbd524a38d1aa2a'),
    ('combating-begging-penalties-deportation-saudi', 'd224d0af167315128ebd8df19aecc14b'),
    ('commercial-concealment-types-penalties-saudi', 'a15166cae4da6c5ea8c23dbe3a6f192d'),
    ('commercial-contracts-drafting-liquidated-damages-force-majeure', 'b9e8fdb35ae8dad857ff497fe0eca08c'),
    ('commercial-franchise-contract-disclosure-termination', 'd7f670a9a21c9b5304d9261097da5e9d'),
    ('commercial-fraud-penalties-saudi', '39418d0f2b0914d25102da5cf09ebc0d'),
    ('company-incorporation-saudi-arabia', 'c3e475dd08b3702208cbd19913949417'),
    ('completion-certificate-building-electricity-connection-saudi', '3129c5bc1f0650b2f80852893ddb99df'),
    ('corporate-trade-secrets-protection-saudi', '46e67343defaedaa967fa02e9a77d6c2'),
    ('custody-conditions-repeal-saudi-2026', '4f41b50c6524496d402a9a5d59f74121'),
    ('cyber-defamation-penalty-saudi-arabia', '41cfe1c9b0c91cd10a7fa739e73461bb'),
    ('decennial-liability-construction-contracts-saudi', '33639adb44c8f92436b7b18011f1dc0f'),
    ('domestic-takhbeeb-spouses-saudi', 'a5a959efce87c352656e77a9d7dbb005'),
    ('domestic-violence-and-child-protection-saudi', 'e1ad2083e863ad2d823b84c1b68c6980'),
    ('drug-crimes-and-penalties-saudi-arabia', '3c6a87d901a9c72c1d3e616b37499abe'),
    ('e-commerce-saudi-regulations-conditions-2026', '756badb056a26560c885f250a970fb32'),
    ('expropriation-property-compensation-saudi-arabia-2026', 'f35657730b210a07bbf0a149741bc409'),
    ('flexible-remote-work-saudi-labor-law', '09343c1e55139fe840caf32c8d8e2f5f'),
    ('foreign-companies-establishment-saudi-misa', '4f1dccff4096eb2d0311bfdc20218a66'),
    ('foreign-investment-saudi-misa-license', 'c94d5bbb5ace1842191eacd72034f82b'),
    ('freelance-document-terms-effect-saned-social-security', '982d251eba287bc290e2aeca9209aabb'),
    ('guardianship-minor-saudi-2026', 'e302e449b4d82b7ffa73052dfe72c615'),
    ('incorporating-professional-companies-lawyers-engineers', '646402259f1e322f07f4cea2bbda8877'),
    ('inheritance-settlement-saudi-2026', '16a2c241633a47177c343ef8e77b2e51'),
    ('judicial-custody-requirements-and-procedures-saudi', '5bd89ae0bbcb0ecf98b1065a4945ebf2'),
    ('juvenile-law-and-penalties-in-saudi-arabia-2026', 'a608a37d436f739d24266714d23b53b9'),
    ('labor-courts-settlement-wage-claims-saudi', 'd96f108b79ca1c3ca8bc0f68e0d9da93'),
    ('marriage-permit-non-saudi-wife-2026', 'cf3e59e819fd12508ec6207ba80c8f95'),
    ('military-retirement-disability-injuries', 'fea9a47baf7f761c3d37f984498a8e94'),
    ('military-trials-rights-personnel-saudi', '73e345c99bfd7b487b9d0ef2b8df397f'),
    ('new-foreign-investment-system-saudi', 'edfbb2f7319d75d0e61fde1839c7804c'),
    ('non-saudi-real-estate-ownership-regulations-2026', 'd30d5c8f591c372e16cba84430b3dcc4'),
    ('off-plan-sales-wafi-guarantees-saudi', '145b423f647fc0dbec5df3abd935267f'),
    ('parents-disobedience-elderly-rights-law-saudi-arabia', 'ea1d2065b09008ca1980649a43a67af0'),
    ('perjury-and-false-oath-saudi-penalties', 'ce5c706d23289f514615e59c4751b36a'),
    ('pollution-waste-dumping-penalties-saudi-2026', '805e45f0bc78d9628e1ce0551c37afc8'),
    ('power-influence-abuse-saudi-law', '1be65a5b65eca572a305e441fd6482f1'),
    ('professional-players-contracts-saudi-arabia', '41656b75f56096e40e9d3c2dff0fe82f'),
    ('protecting-software-applications-saudi-arabia', 'c3a7e85c1af13f93c53ec532e297dd17'),
    ('real-estate-contributions-rules-saudi', '227a73cc875f1534306a264010659458'),
    ('real-estate-finance-contract-risks', 'a1671dfe519509ffbc9d850655d153e0'),
    ('register-trademark-saudi-arabia-saip', '03d1cc13d6d73345c2bcfe832165dac3'),
    ('revocable-irrevocable-divorce-saudi-2026', 'e91c1c013aaea18889b27b5b720a1437'),
    ('safe-agreement-early-funding-equivalent-saudi', '12f4894d1ef4e0168e2b9b9370f325c9'),
    ('sama-banking-disputes-committee-guide', '2a78fbb00e161ec7d6235cbd52084c22'),
    ('saudi-execution-court-suspension-of-judgments', 'a1dc8487f29d5efc50d52dd09789640e'),
    ('saudi-labor-law-amendments-2026', '8621d0a70152d60e95a98925ddae03c1'),
    ('saudi-personal-data-protection-law-pdpl-2026', '59000796023d0d004c0de06f2e2aa092'),
    ('simulated-contracts-sham-sales-saudi-2026', '726518943bcb12939af349a1ad738807'),
    ('suspending-government-services-regulations-saudi-arabia-2026', 'f0d318dee84340180a0a84eaa2933bc6'),
    ('traffic-violation-appeal-saudi-arabia', '6ba014d318d72fc32dfac8d17481146b'),
    ('unauthorized-photography-penalty-saudi-arabia', '745c2b441d6ede1dcc8184796fb284b9'),
    ('unlicensed-wells-groundwater-penalties-saudi-2026', '47bf2fb5ba6d54be7e1e30948940b76b'),
    ('white-lands-fees-saudi-arabia-2026', 'e7970d199920ebaf190e184f7700e100'),
    ('wills-endowments-saudi-2026', '24fc46667b01f7f9d12251b51fc164eb')
       ) v(slug, new_md5) join public.articles a on a.slug = v.slug and md5(coalesce(a.body, '')) = v.new_md5 and a.status = 'published'), false)
       and coalesce((select count(*) = 0 from (values
    ('abuse-office-corruption-disciplinary-system-saudi-2026', 'power-influence-abuse-saudi-law'),
    ('anti-begging-law-saudi', 'combating-begging-penalties-deportation-saudi'),
    ('anti-harassment-punishments-saudi', 'anti-harassment-crimes-saudi-law'),
    ('banking-disputes-committees-saudi-rules', 'sama-banking-disputes-committee-guide'),
    ('check-without-balance-crimes-penalties-saudi', 'bad-check-penalty-saudi-execution-steps'),
    ('child-custody-priority-saudi-2026', 'custody-conditions-repeal-saudi-2026'),
    ('civil-assignment-rights-debts', 'assignment-of-right-debt-transfer-saudi-2026'),
    ('commercial-concealment-penalties-saudi', 'commercial-concealment-types-penalties-saudi'),
    ('commercial-franchise-rights-obligations-saudi', 'commercial-franchise-contract-disclosure-termination'),
    ('commercial-fraud-violations-reputation-businesses', 'commercial-fraud-penalties-saudi'),
    ('company-incorporation-saudi-arabia-2026', 'company-incorporation-saudi-arabia'),
    ('construction-contract-decennial-liability-saudi-2026', 'decennial-liability-construction-contracts-saudi'),
    ('counter-letter-sham-sales-saudi-2026', 'simulated-contracts-sham-sales-saudi-2026'),
    ('court-inheritance-division-saudi-2026', 'inheritance-settlement-saudi-2026'),
    ('defamation-slander-twitter-cybercrime-saudi', 'cyber-defamation-penalty-saudi-arabia'),
    ('domestic-violence-penalties-saudi-law', 'domestic-violence-and-child-protection-saudi'),
    ('drafting-commercial-contracts-conditions-nullity-saudi', 'commercial-contracts-drafting-liquidated-damages-force-majeure'),
    ('drug-possession-saudi-2026-use-trafficking', 'drug-crimes-and-penalties-saudi-arabia'),
    ('e-commerce-store-obligations-consumer-rights', 'e-commerce-saudi-regulations-conditions-2026'),
    ('ecommerce-law-saudi-consumer-rights-2026', 'e-commerce-saudi-regulations-conditions-2026'),
    ('foreign-investment-misa-licenses-saudi', 'foreign-investment-saudi-misa-license'),
    ('freelance-document-vs-commercial-registration-saudi', 'freelance-document-terms-effect-saned-social-security'),
    ('insufficient-funds-check-crime-saudi-law', 'bad-check-penalty-saudi-execution-steps'),
    ('judicial-receivership-partner-dismissal-saudi', 'judicial-custody-requirements-and-procedures-saudi'),
    ('juvenile-criminal-rights-saudi-law', 'juvenile-law-and-penalties-in-saudi-arabia-2026'),
    ('labor-courts-jurisdictions-lawsuit-steps-saudi', 'labor-courts-settlement-wage-claims-saudi'),
    ('legal-equivalent-safe-agreement-saudi-system', 'safe-agreement-early-funding-equivalent-saudi'),
    ('malicious-lawsuits-penalties-saudi-arabia', 'abuse-of-rights-malicious-lawsuits-saudi-arabia'),
    ('marriage-saudi-man-foreign-woman', 'marriage-permit-non-saudi-wife-2026'),
    ('military-court-martial-disciplinary-procedures-saudi', 'military-trials-rights-personnel-saudi'),
    ('non-saudi-real-estate-investment-2026', 'non-saudi-real-estate-ownership-regulations-2026'),
    ('off-plan-buying-wafi-platform-saudi', 'off-plan-sales-wafi-guarantees-saudi'),
    ('officers-individuals-military-retirement-system-saudi', 'military-retirement-disability-injuries'),
    ('parental-abuse-penalties-saudi-2026', 'parents-disobedience-elderly-rights-law-saudi-arabia'),
    ('perjury-saudi-system-penalties-procedures-2026', 'perjury-and-false-oath-saudi-penalties'),
    ('photography-public-places-privacy-saudi', 'unauthorized-photography-penalty-saudi-arabia'),
    ('player-transfer-disputes-professional-contracts-saudi-arabia', 'professional-players-contracts-saudi-arabia'),
    ('professional-companies-saudi-conditions-procedures', 'incorporating-professional-companies-lawyers-engineers'),
    ('prohibiting-non-saudis-flexible-work-rules', 'flexible-remote-work-saudi-labor-law'),
    ('property-expropriation-public-benefit-compensation-saudi', 'expropriation-property-compensation-saudi-arabia-2026'),
    ('protecting-smart-apps-ip-startups', 'protecting-software-applications-saudi-arabia'),
    ('protection-of-trade-secrets-saudi-arabia', 'corporate-trade-secrets-protection-saudi'),
    ('real-estate-contributions-licensing-saudi', 'real-estate-contributions-rules-saudi'),
    ('real-estate-finance-problems-saudi', 'real-estate-finance-contract-risks'),
    ('registering-foreign-company-saudi', 'foreign-companies-establishment-saudi-misa'),
    ('revocable-divorce-najiz-saudi-2026', 'revocable-irrevocable-divorce-saudi-2026'),
    ('sama-banking-finance-committees-jurisdiction', 'sama-banking-disputes-committee-guide'),
    ('saudi-building-completion-certificate-rules-2026', 'completion-certificate-building-electricity-connection-saudi'),
    ('saudi-data-protection-compliance-pdpl-2026', 'saudi-personal-data-protection-law-pdpl-2026'),
    ('saudi-labor-law-new-amendments-2026', 'saudi-labor-law-amendments-2026'),
    ('saudi-real-estate-expropriation-public-benefit-2026', 'expropriation-property-compensation-saudi-arabia-2026'),
    ('saudi-real-estate-white-lands-fees-rules-2026', 'white-lands-fees-saudi-arabia-2026'),
    ('suspension-of-execution-in-saudi-law', 'saudi-execution-court-suspension-of-judgments'),
    ('takhbeeb-spousal-alienation-crime-saudi', 'domestic-takhbeeb-spouses-saudi'),
    ('trademark-protection-saudi-arabia', 'register-trademark-saudi-arabia-saip'),
    ('traffic-violation-appeal-saher-system', 'traffic-violation-appeal-saudi-arabia'),
    ('travel-ban-and-service-suspension-lifting-rules', 'suspending-government-services-regulations-saudi-arabia-2026'),
    ('trusteeship-minor-saudi-2026', 'guardianship-minor-saudi-2026'),
    ('updated-foreign-investment-system-saudi', 'new-foreign-investment-system-saudi'),
    ('waste-management-saudi-mowan-2026', 'pollution-waste-dumping-penalties-saudi-2026'),
    ('well-drilling-licenses-groundwater-saudi-2026', 'unlicensed-wells-groundwater-penalties-saudi-2026'),
    ('wills-endowments-establishment-saudi-2026', 'wills-endowments-saudi-2026')
       ) w(slug, kept_slug) join public.articles a on a.slug = w.slug and a.status = 'published'), false)
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.article_merge_backup_l20')), false)
       and case when to_regclass('public.article_merge_backup_l20') is null then false
                else not has_table_privilege('anon', 'public.article_merge_backup_l20', 'SELECT')
                     and not has_table_privilege('authenticated', 'public.article_merge_backup_l20', 'SELECT') end as ok;
-- <<< verify:l20_article_merge
-- >>> verify:l20_execution_imprisonment_fix — Docker-tested with the same fixture (see the l20 merge report)
-- l20 (owner ruling 5): the execution-imprisonment article no longer says the imprisonment was abolished,
-- in its body or its structured-data FAQ. 20261215_81 runs after 20261215_80; before it runs ok = false.
select 'l20 execution imprisonment: cancellation-execution-imprisonment-saudi-2026 holds the corrected body and FAQ (run 20261215_81)' as check,
       coalesce((select (md5(coalesce(a.body, '')) = '1dba6ed3ba2ebae88c3e53d6e824f77e'
                         -- l21 P-07 (20261220_73) rewrites it on م/237: that state passes too
                         or (position('م/237' in coalesce(a.body, '')) > 0 and position('م/53' in coalesce(a.body, '')) = 0))
                        and position('نعم، اعتمد النظام الجديد' in coalesce(a.aeo_pairs::text, '')) = 0
                   from public.articles a where a.slug = 'cancellation-execution-imprisonment-saudi-2026'), false) as ok;
-- <<< verify:l20_execution_imprisonment_fix
-- >>> verify:l20_whatsapp_otp_limits — supabase/tests/rls/l20_whatsapp_otp_limits.test.sql
-- l20 (L20-01): WhatsApp code limits shared by the sign-up and reset codes (per number, per visitor hash).
-- 20261215_40 runs BEFORE the deploy; before it runs the checks answer ok = false.
select 'l20 whatsapp otp limits: the 5-argument phone_otp_issue / pw_reset_issue and whatsapp_otp_shared_limits are SECURITY DEFINER with an empty search_path, service_role only, and apply the shared limits (run 20261215_40)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.phone_otp_issue(uuid,text,text,text,text)'),
                                  to_regprocedure('public.pw_reset_issue(uuid,text,text,text,text)'),
                                  to_regprocedure('public.whatsapp_otp_shared_limits(text,text)'))), false)
       and coalesce(position('whatsapp_otp_shared_limits' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_otp_issue(uuid,text,text,text,text)'))) > 0
                and position('whatsapp_otp_shared_limits' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_issue(uuid,text,text,text,text)'))) > 0, false) as ok;
select 'l20 whatsapp otp limits: the 4-argument issue functions forward to their 5-argument twins (run 20261215_40)' as check,
       coalesce(position('null::text' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_otp_issue(uuid,text,text,text)'))) > 0
                and position('null::text' in pg_catalog.pg_get_functiondef(to_regprocedure('public.pw_reset_issue(uuid,text,text,text)'))) > 0, false) as ok;
select 'l20 whatsapp otp limits: both code tables carry ip_hash (run 20261215_40)' as check,
       coalesce((select count(*) = 2 from information_schema.columns
                  where table_schema = 'public' and column_name = 'ip_hash'
                    and table_name in ('phone_otp_challenges', 'password_reset_challenges')), false) as ok;
-- <<< verify:l20_whatsapp_otp_limits
-- >>> verify:l20_signup_phone_guard — supabase/tests/rls/l20_signup_phone_guard.test.sql
-- l20 (LIVE-29-01 part 1): no NEW account with a mobile confirmed on another account or reserved by a live code.
-- 20261215_41 runs before or after the deploy; before it runs the check answers ok = false.
select 'l20 signup phone guard: signup_phone_unavailable (service_role only) and trg_signup_phone_guard (BEFORE INSERT on profiles) are in place, SECURITY DEFINER with an empty search_path (run 20261215_41)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.signup_phone_unavailable(uuid,text)'),
                                  to_regprocedure('public.signup_phone_guard()'))), false)
       and coalesce(has_function_privilege('service_role', 'public.signup_phone_unavailable(uuid,text)', 'EXECUTE'), false)
       and coalesce(exists (select 1 from pg_catalog.pg_trigger tg
                             where tg.tgrelid = 'public.profiles'::regclass and tg.tgname = 'trg_signup_phone_guard'
                               and tg.tgenabled <> 'D' and not tg.tgisinternal
                               and tg.tgfoid = to_regprocedure('public.signup_phone_guard()')), false) as ok;
-- <<< verify:l20_signup_phone_guard
-- >>> verify:l20_paylinks — supabase/tests/rls/l20_admin_payment_links.test.sql
-- l20 (L20-08): admin payment links on Moyasar invoices — service role only, the paid apply under a row lock, receipt once.
-- 20261215_20 runs before or after the deploy; before it runs the check answers ok = false.
select 'l20 payment links: admin_payment_links has RLS on, no policy and no anon/authenticated privilege; admin_payment_link_apply and next_payment_link_reference are SECURITY DEFINER with an empty search_path, row-locked, service role only (run 20261215_20)' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and not has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not has_table_privilege('anon', c.oid, 'SELECT')
                        and not has_table_privilege('authenticated', c.oid, 'UPDATE')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.admin_payment_links')), false)
       and coalesce((select p.prosecdef
                            and p.proconfig @> array['search_path=""']
                            and position('for update' in lower(pg_catalog.pg_get_functiondef(p.oid))) > 0
                            and position('public.next_receipt_number()' in pg_catalog.pg_get_functiondef(p.oid)) > 0
                            and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                            and not has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.admin_payment_link_apply(uuid, text, text, timestamp with time zone, integer, text, text, uuid)')), false)
       and coalesce((select p.prosecdef and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.next_payment_link_reference()')), false) as ok;
-- <<< verify:l20_paylinks
-- >>> verify:live29_delete_test_accounts — supabase/tests/rls/live29_delete_test_accounts.test.sql
-- LIVE-29-04 (batch l20, owner 29 Nov): the six frozen test accounts are gone and admin@nezamy.sa is not.
-- 20261215_70 is run by hand (dry run, then apply with the typed confirm) after its pg_dump backup;
-- before the apply the check answers ok = false. The six addresses are matched by md5 (they are written
-- out only in 20261215_70 itself).
select 'live29 delete: none of the six test accounts remains, admin@nezamy.sa is still there (run 20261215_70 with -v confirm)' as check,
       coalesce(not exists (select 1 from auth.users u
                             where pg_catalog.md5(pg_catalog.lower(u.email)) in (
                               'ba31cdfe82b10d987c383141484a2b57', 'ab93e0b5de34f69c45bfcc70ed2acff8', '11175832cff2ccbd78e14659b67926bf',
                               'fbb212c070017a004ed6e443c7b0ab5b', '0ab823ee74eae513b4b75fea5fbba386', '01ba7e73e56f0b46757eaed9579bf79b')), false)
       and coalesce(exists (select 1 from auth.users u where pg_catalog.lower(u.email) = 'admin@nezamy.sa'), false) as ok;
-- <<< verify:live29_delete_test_accounts
-- >>> verify:live29_account_facts — supabase/tests/rls/live29_admin_account_facts.test.sql
-- LIVE-29-01/02 (batch l20): the admin screens' facts (confirmed mobile, last sign-in, library, shared number, balance).
-- 20261215_71 runs before or after the deploy; before it runs the check answers ok = false.
select 'live29 account facts: admin_account_facts(uuid[]) and its credits helper, SECURITY DEFINER with an empty search_path, no anon / authenticated execute (run 20261215_71)' as check,
       coalesce((select pg_catalog.bool_and(p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.admin_account_facts(uuid[])'),
                                  to_regprocedure('public.admin_account_library_credits(uuid)'))), false)
       and to_regprocedure('public.admin_account_facts(uuid[])') is not null
       and to_regprocedure('public.admin_account_library_credits(uuid)') is not null as ok;
-- <<< verify:live29_account_facts
-- >>> verify:live29_laws_hub_order — supabase/tests/rls/live29_laws_hub_order.test.sql
-- LIVE-29-03 (batch l20): the /laws hub order — Arabic first, a leading file index ignored, the slug breaking ties.
-- 20261215_72 runs before the deploy (or after: the hub falls back to the old order); before it runs ok = false.
select 'live29 laws hub order: view library.laws_hub_order (hub_group, hub_title), not readable by anon / authenticated (run 20261215_72)' as check,
       coalesce(to_regclass('library.laws_hub_order') is not null
                and not has_table_privilege('anon', to_regclass('library.laws_hub_order'), 'SELECT')
                and not has_table_privilege('authenticated', to_regclass('library.laws_hub_order'), 'SELECT')
                and exists (select 1 from pg_catalog.pg_attribute a
                             where a.attrelid = to_regclass('library.laws_hub_order') and a.attname = 'hub_group' and not a.attisdropped)
                and exists (select 1 from pg_catalog.pg_attribute a
                             where a.attrelid = to_regclass('library.laws_hub_order') and a.attname = 'hub_title' and not a.attisdropped), false) as ok;
-- <<< verify:live29_laws_hub_order
-- >>> verify:l20_library_trial
-- Batch l20 campaign (LAWYER30 v3.4 + lib-m1 + L20-02): run 20261215_10 BEFORE the deploy, 20261215_11 before or after.
select 'l20 campaign: library_access_grants accepts lib-m1 and campaign_trial (run 20261215_10)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''lib-m1''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.library_access_grants'::regclass and c.conname = 'library_access_grants_plan_ref_check'), false)
       and coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''campaign_trial''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.library_access_grants'::regclass and c.conname = 'library_access_grants_source_check'), false) as ok;
select 'l20 campaign (L20-02 / ٢٤٥): library_min_points_to_browse is 0 — reading the library needs no points (run 20261215_10)' as check,
       coalesce((select (ps.value -> 'points') = '0'::jsonb from public.platform_settings ps where ps.key = 'library_min_points_to_browse'), false) as ok;
select 'l20 campaign: library_plan_points names lib-m1 (25 by the owner) or no row exists (code default 25) (run 20261215_10)' as check,
       coalesce((select ps.value ? 'lib-m1' from public.platform_settings ps where ps.key = 'library_plan_points'), true) as ok;
select 'l20 campaign: LAWYER30 tables server-only, redeem_verified_lawyer_trial_coupon definer + service role only (run 20261215_10)' as check,
       to_regclass('public.verified_library_trial_campaign') is not null
       and to_regclass('public.library_trial_coupon_redemptions') is not null
       and to_regclass('public.library_engagement_events') is not null
       and to_regclass('public.library_trial_followups') is not null
       and coalesce((select bool_and(c.relrowsecurity) from pg_catalog.pg_class c
                      where c.oid in (to_regclass('public.verified_library_trial_campaign'), to_regclass('public.library_trial_coupon_redemptions'),
                                      to_regclass('public.library_engagement_events'), to_regclass('public.library_trial_followups'))), false)
       and not coalesce(has_table_privilege('authenticated', 'public.library_trial_coupon_redemptions', 'SELECT'), true)
       and not coalesce(has_table_privilege('anon', 'public.verified_library_trial_campaign', 'SELECT'), true)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)')), false)
       and not coalesce(has_function_privilege('authenticated', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE'), true)
       and not coalesce(has_function_privilege('anon', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE'), true) as ok;
select 'l20 campaign: the library_30d_launch_v3 campaign row exists (opened by the operator with the owner''s closing date)' as check,
       coalesce((select count(*) = 1 from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3'), false) as ok;
select 'l20 campaign (v3.4 §7.2): founder_activate writes no independent_output, keeps drafting_work 6 + library_question 20 (run 20261215_11)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'independent_output') = 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''library_question'', 20, 20') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''drafting_work'', 6, 6') > 0
                        and p.proconfig @> array['search_path=""']
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.founder_activate(uuid)')), false) as ok;
-- <<< verify:l20_library_trial
-- >>> verify:l21_journal_media_load
-- Batch l21-journal (delivery 30 Nov §1.1–1.2): run 20261220_60 BEFORE the deploy, 20261220_61 after it (pictures ship with the deploy).
select 'l21 journal: entries carry source_key / section_code / image_path / library_links / is_featured with their named checks (run 20261220_60)' as check,
       coalesce((select count(*) = 5 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.journal_entries')
                    and attname in ('source_key', 'section_code', 'image_path', 'library_links', 'is_featured') and not attisdropped), false)
       and coalesce((select count(*) = 4 from pg_catalog.pg_constraint
                  where conrelid = to_regclass('public.journal_entries')
                    and conname in ('journal_entries_source_key_check', 'journal_entries_section_code_check',
                                    'journal_entries_image_path_check', 'journal_entries_library_links_check')), false)
       and coalesce((select i.indisunique and i.indpred is null from pg_catalog.pg_index i
                  where i.indexrelid = to_regclass('public.journal_entries_source_key_uq')), false) as ok;
select 'l21 journal: issues carry cover / banner / social paths + open_to_registered_until, anon still holds nothing (run 20261220_60)' as check,
       case when to_regclass('public.journal_entries') is null or to_regclass('public.journal_issues') is null then false else
       coalesce((select count(*) = 4 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.journal_issues')
                    and attname in ('cover_path', 'banner_path', 'social_path', 'open_to_registered_until') and not attisdropped), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_constraint
                  where conrelid = to_regclass('public.journal_issues') and conname = 'journal_issues_media_paths_check'), false)
       and not coalesce(has_table_privilege('anon', 'public.journal_entries', 'SELECT'), true)
       and not coalesce(has_table_privilege('anon', 'public.journal_issues', 'SELECT'), true)
       end as ok;
select 'l21 journal: the November 2026 issue is loaded — 12 news items keyed 2026-11/… and the 2026-11 issue row (run 20261220_61 after the deploy)' as check,
       -- query_to_xml: the column is named only inside text, so this parses before 20261220_60 runs
       case when to_regclass('public.journal_entries') is null or to_regclass('public.journal_entries_source_key_uq') is null then false else
       coalesce((xpath('/row/n/text()', query_to_xml(
         'select count(*) as n from public.journal_entries where source_key like ''2026-11/%'' ', false, true, '')))[1]::text::int >= 12, false)
       and coalesce((xpath('/row/n/text()', query_to_xml(
         'select count(*) as n from public.journal_issues where period_month = date ''2026-11-01'' ', false, true, '')))[1]::text::int = 1, false)
       end as ok;
-- <<< verify:l21_journal_media_load
-- >>> verify:l21_points_enforcement — batch l21 «points» (owner P-01); supabase/tests/rls/l21_points.test.sql
select 'l21 points (P-01): platform_settings.points_enforcement is the JSON boolean true — AI runs debit non-admin accounts (run 20261220_10 after the deploy)' as check,
       coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) as ok;
-- <<< verify:l21_points_enforcement
-- >>> verify:l21_lawyer30_open — batch l21 «points» (owner P-02): LAWYER30 1–31 Dec 2026
-- (strict state is checked once by 20261220_11's own verify; here the invariant, so an
-- owner closing the campaign early does not turn _verify red: open only on his window)
select 'l21 points (P-02): LAWYER30 library_30d_launch_v3 exists, and when active it carries the owner''s window 2026-12-01 00:00+03 → 2026-12-31 23:59:59+03 (or 2027-01-31 23:59:59+03 after l24''s 20261224_10) on lib-m1 (run 20261220_11 after the deploy)' as check,
       coalesce((select not c.is_active
                        or (c.starts_at = '2026-12-01 00:00:00+03'::timestamptz
                            and c.ends_at in ('2026-12-31 23:59:59+03'::timestamptz, '2027-01-31 23:59:59+03'::timestamptz) -- l24: extended by 20261224_10
                            and c.plan_ref = 'lib-m1')
                        -- l28 (20261229_10): after laws_offer_set_stage1_start the row is the free stage, [least(1 Dec, start), start + 240 h)
                        -- (l30: only while no paid150 start is stored)
                        or (c.plan_ref = 'lib-m1' and c.starts_at <= c.ends_at - 240 * interval '1 hour'
                            and not exists (select 1 from public.platform_settings p2
                                             where p2.key = 'laws_offer_stage2_starts_at' and pg_catalog.jsonb_typeof(p2.value) = 'string')
                            and exists (select 1 from public.platform_settings ps
                                         where ps.key = 'laws_offer_stage1_starts_at' and pg_catalog.jsonb_typeof(ps.value) = 'string'
                                           and ps.value #>> '{}' = pg_catalog.to_char((c.ends_at - 240 * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')))
                        -- l30 (20270107_30): with the paid150 start stored, the row is the free stage and ends exactly at it
                        or (c.plan_ref = 'lib-m1' and c.starts_at < c.ends_at
                            and exists (select 1 from public.platform_settings ps
                                         where ps.key = 'laws_offer_stage2_starts_at' and pg_catalog.jsonb_typeof(ps.value) = 'string'
                                           and ps.value #>> '{}' = pg_catalog.to_char(c.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')))
                   from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3'), false) as ok;
-- <<< verify:l21_lawyer30_open
-- >>> verify:l21_quick_answer_live — batch l21 «points» (owner P-01 / ٢٥١): quick-answer open, never with charging off
-- (20261220_12's own verify checks «live» once; here the invariant: an admin may switch the
-- tool to staff / off from the panel, but it is never live while charging is off)
select 'l21 points (P-01 / ٢٥١): quick-answer is never live while points_enforcement is off (run 20261220_12 after 20261220_10)' as check,
       coalesce((select ps.value -> 'quick-answer' ->> 'mode' from public.platform_settings ps where ps.key = 'ai_tools'), 'off') is distinct from 'live'
       or coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) as ok;
-- <<< verify:l21_quick_answer_live
-- >>> verify:l21_free_memo
-- Batch l21 memo (LAWYER30 v4 free memo, owner v4.5 file 03 §2–§5): run 20261220_20 BEFORE the deploy and before 20261220_11.
select 'l21 memo: membership_credits takes the seat-less LAWYER30 credit, once per lawyer (run 20261220_20)' as check,
       coalesce((select not a.attnotnull from pg_catalog.pg_attribute a
                  where a.attrelid = 'public.membership_credits'::regclass and a.attname = 'seat_id' and not a.attisdropped), false)
       and coalesce(to_regclass('public.membership_credits_lawyer30_once') is not null, false)
       and coalesce((select count(*) = 2 from pg_catalog.pg_constraint c
                       where c.conrelid = 'public.membership_credits'::regclass
                         and c.conname in ('membership_credits_source_check', 'membership_credits_seat_or_source')), false) as ok;
select 'l21 memo: service_requests_status_check accepts pending_manual_fulfillment and keeps the older statuses (run 20261220_20)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''pending_manual_fulfillment''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''pending_assignment''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''cancelled''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.service_requests'::regclass and c.conname = 'service_requests_status_check'), false) as ok;
select 'l21 memo: free_memo_uses / free_memo_nudges exist, RLS on, closed to sessions (run 20261220_20)' as check,
       coalesce((select bool_and(c.relrowsecurity
                                 and not has_table_privilege('authenticated', c.oid, 'SELECT')
                                 and not has_table_privilege('anon', c.oid, 'SELECT'))
                        and count(*) = 2
                   from pg_catalog.pg_class c
                  where c.oid in (to_regclass('public.free_memo_uses'), to_regclass('public.free_memo_nudges'))), false) as ok;
select 'l21 memo: platform_settings.sayegh_v2_enabled exists (false = the team writes the free memo) (run 20261220_20)' as check,
       coalesce((select jsonb_typeof(ps.value) = 'boolean' from public.platform_settings ps where ps.key = 'sayegh_v2_enabled'), false) as ok;
select 'l21 memo: the redemption creates the free memo credit (not for a founder seat) and keeps the l20 rules (run 20261220_20)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''lawyer30_offer_v4''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''pending_verification''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'library_grant_access') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'v_left < 5') > 0
                        and p.prosecdef and p.proconfig @> array['search_path=""']
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)')), false) as ok;
select 'l21 memo: free_memo_request_create / admin_free_memo_usage are definer, service role only (run 20261220_20)' as check,
       coalesce((select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
                        and count(*) = 2
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)'),
                                  to_regprocedure('public.admin_free_memo_usage(integer)'))), false) as ok;
select 'l21 memo: a cancelled free memo request gives its credit back once (trg_90, run 20261220_20)' as check,
       coalesce((select count(*) = 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.service_requests'::regclass
                    and t.tgname = 'trg_90_service_requests_free_memo_restore' and not t.tgisinternal), false) as ok;
select 'l21 memo (fixer H1): trg_01 locks a free memo request''s status to the team — never the market, never out of cancelled — and is SECURITY INVOKER (run 20261220_20)' as check,
       coalesce((select count(*) = 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.service_requests'::regclass
                    and t.tgname = 'trg_01_service_requests_free_memo_lock' and not t.tgisinternal and t.tgenabled <> 'D'), false)
       and coalesce((select not p.prosecdef from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.guard_free_memo_request_status()')), false) as ok;
select 'l21 memo (fixer M3 / L5 / kinds): free_memo_request_create takes the owner''s seven kinds, re-checks the licence, and goes automatic only with the stage D credit run (run 20261220_20)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, '''rejoinder''') = 0
                        and pg_catalog.strpos(p.prosrc, 'licence_not_verified') > 0
                        and pg_catalog.strpos(p.prosrc, 'ai_start_run_with_credit') > 0
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)')), false) as ok;
-- <<< verify:l21_free_memo
-- >>> verify:l21_partner_ops_role
-- l21 partner builder — 20261220_30_partner_ops_role.sql (owner package v4.5, file 01, partner_ops).
-- Read-only, safe to repeat. Each row must be ok = true after 20261220_30 runs.
select '20261220_30: platform_staff_role_check lists super_admin / operations / auditor / partner_ops (run 20261220_30)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''partner_ops''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''super_admin''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''operations''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''auditor''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = to_regclass('public.platform_staff') and c.conname = 'platform_staff_role_check'), false) as ok
union all
select '20261220_30: claim_payment_refund admits super_admin and partner_ops admins, definer, search_path '''', no session EXECUTE (run 20261220_30 again after any re-run of 20261022_32)',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''partner_ops''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''super_admin''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'user_type = ''admin''') > 0
                        and p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.claim_payment_refund(uuid,uuid,text)')), false)
union all
select '20261220_30: no is_admin() session policy on library_issue_reports / journal_* lets partner_ops in (run 20261220_30 again after any re-run of 20261203_70)',
       coalesce((select count(*) = 0
                   from pg_catalog.pg_policy p
                   join pg_catalog.pg_class c on c.oid = p.polrelid
                   join pg_catalog.pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
                  where c.relname in ('library_issue_reports', 'journal_entries', 'journal_issues', 'journal_issue_entries', 'journal_issue_sends')
                    and coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '') like '%is_admin()%'
                    and pg_catalog.strpos(coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), ''), 'partner_ops') = 0), false)
union all
select '20261220_30 (l21 fixer, money L1): invitations_admin_all / broadcasts_admin_all / entitlement_requests_admin_update keep is_admin() and leave partner_ops out (run 20261220_30 again after any re-run of 20261016_09 / 20260716_security_hardening)',
       coalesce((select count(*) = 3
                        and bool_and(pg_catalog.strpos(coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), ''), 'partner_ops') > 0
                                     and pg_catalog.strpos(coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), ''), 'is_admin()') > 0)
                   from pg_catalog.pg_policy p
                   join pg_catalog.pg_class c on c.oid = p.polrelid
                   join pg_catalog.pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
                  where (c.relname, p.polname) in (('invitations', 'invitations_admin_all'), ('broadcasts', 'broadcasts_admin_all'),
                                                   ('entitlement_requests', 'entitlement_requests_admin_update'))), false);
-- <<< verify:l21_partner_ops_role
-- >>> verify:l21_owner_refers_to_article — supabase/tests/rls/library_refers_to_article_l21.test.sql
-- Batch l21 library (delivery 30-Nov §2.2): run 20261220_70 AFTER 20261202_30, before or after the deploy, BEFORE the importer --apply.
select 'l21 library: the owner links resolver places refers_to_article as CITES_ARTICLE (source: article or inline regulation item), keeps the l12 document fallback, service_role only (run 20261220_70)' as check,
       coalesce(case when to_regprocedure('public.graph_rag_resolve_owner_edges()') is null or to_regclass('library_graph.owner_edges') is null then false else
       pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_resolve_owner_edges()')) like '%type = ''refers_to_article''%'
       and pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_resolve_owner_edges()')) like '%library.article_regulations%'
       and pg_catalog.pg_get_functiondef(to_regprocedure('public.graph_rag_resolve_owner_edges()')) like '%resolved_doc%'
       and exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('library_graph.owner_edges') and conname = 'owner_edges_resolve_status_check'
                      and pg_catalog.pg_get_constraintdef(oid) like '%source_article_not_found%')
       and not has_function_privilege('anon', 'public.graph_rag_resolve_owner_edges()', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.graph_rag_resolve_owner_edges()', 'EXECUTE')
       end, false) as ok;
-- <<< verify:l21_owner_refers_to_article
-- >>> verify:l21_basis_alerts — supabase/tests/rls/library_basis_alerts_l21.test.sql
-- Batch l21 library (delivery 30-Nov §2.2 «تغيّر السند»): run 20261220_71 after 20261130_40, before or after the deploy; then the alerts importer.
select 'l21 library: basis-changed alerts — library_graph.basis_alerts server-only (RLS forced, no anon/authenticated privilege); load / retire / resolve / the reader''s read are security definer, service_role only (run 20261220_71)' as check,
       coalesce(case when to_regclass('library_graph.basis_alerts') is null
                   or to_regprocedure('public.library_basis_alerts_load(jsonb, text)') is null
                   or to_regprocedure('public.library_basis_alerts_retire(text)') is null
                   or to_regprocedure('public.library_basis_alerts_resolve()') is null
                   or to_regprocedure('public.library_principle_basis_alerts(text[])') is null then false else
       (select c.relrowsecurity and c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('library_graph.basis_alerts'))
       and not has_table_privilege('anon', 'library_graph.basis_alerts', 'SELECT')
       and not has_table_privilege('authenticated', 'library_graph.basis_alerts', 'SELECT')
       and (select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                       and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                       and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                       and has_function_privilege('service_role', p.oid, 'EXECUTE'))
              from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.library_basis_alerts_load(jsonb, text)'),
                             to_regprocedure('public.library_basis_alerts_retire(text)'),
                             to_regprocedure('public.library_basis_alerts_resolve()'),
                             to_regprocedure('public.library_principle_basis_alerts(text[])')))
       end, false) as ok;
-- <<< verify:l21_basis_alerts
-- >>> verify:l21_execution_article_m237 — Docker inputs in the l21 library report (p07_*)
-- Batch l21 (owner v4.5 P-07): run 20261220_73 after 20261215_80 (and _81 if it ran); before or after the deploy. Replaces the l20 md5 check above, which reads false after it.
select 'l21 P-07: cancellation-execution-imprisonment-saudi-2026 is written on نظام التنفيذ 1447هـ (م/237) — no م/53, no abolition claim in the body or the FAQ (run 20261220_73)' as check,
       coalesce((select position('م/237' in coalesce(a.body, '')) > 0
                        and position('م/53' in coalesce(a.body, '')) = 0
                        and position('نعم، اعتمد النظام الجديد' in coalesce(a.aeo_pairs::text, '')) = 0
                   from public.articles a where a.slug = 'cancellation-execution-imprisonment-saudi-2026'), false) as ok;
-- <<< verify:l21_execution_article_m237
-- >>> verify:l21_orphan_test_note — Docker inputs in the l21 library report (note_*)
-- Batch l21 library (delivery 30-Nov §2.6): 20261220_72 is a dry run without -v confirm; with it, it deletes the one orphan empty test note.
select 'l21 library: the orphan empty test note 9ad963d0 is gone (run 20261220_72 with -v confirm=DELETE-ORPHAN-NOTE-9ad963d0)' as check,
       coalesce(to_regclass('public.law_article_notes') is not null
                and not exists (select 1 from public.law_article_notes where id = '9ad963d0-7997-46bd-9aeb-f7d3419a49f3'), false) as ok;
-- <<< verify:l21_orphan_test_note
-- >>> verify:l21_library_counter
-- Batch l21 counter (owner file 04 §1, TC-19): run 20261220_40 BEFORE the deploy.
select 'l21 counter: library_counter_state / library_counter_steps exist, RLS on, closed to anon / authenticated (run 20261220_40)' as check,
       -- l21 fixer (correctness L8): CASE guards — a text name is never resolved before the tables exist
       case when to_regclass('public.library_counter_state') is null or to_regclass('public.library_counter_steps') is null then false else
         coalesce((select bool_and(c.relrowsecurity) from pg_catalog.pg_class c
                    where c.oid in (to_regclass('public.library_counter_state'), to_regclass('public.library_counter_steps'))), false)
         and not coalesce(has_table_privilege('authenticated', 'public.library_counter_state', 'SELECT'), true)
         and not coalesce(has_table_privilege('anon', 'public.library_counter_steps', 'SELECT'), true)
       end as ok;
select 'l21 counter: library_counter_public / _tick / _real / _settings / _admin are definer, search_path '''', service role only (run 20261220_40)' as check,
       case when to_regprocedure('public.library_counter_public()') is null or to_regprocedure('public.library_counter_tick(text)') is null then false else
         coalesce((select count(*) = 5 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
                     from pg_catalog.pg_proc p
                    where p.oid in (to_regprocedure('public.library_counter_public()'), to_regprocedure('public.library_counter_tick(text)'),
                                    to_regprocedure('public.library_counter_real(text)'), to_regprocedure('public.library_counter_settings(text)'),
                                    to_regprocedure('public.library_counter_admin()'))), false)
         and not coalesce(has_function_privilege('anon', 'public.library_counter_public()', 'EXECUTE'), true)
         and not coalesce(has_function_privilege('authenticated', 'public.library_counter_tick(text)', 'EXECUTE'), true)
       end as ok;
select 'l21 counter: the tick keeps the never-down rule, the lock and the stored steps (run 20261220_40)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'greatest(v_shown, v_last)') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'pg_advisory_xact_lock') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.library_counter_tick(text)')), false) as ok;
select 'l21 counter: platform_settings library_counter and founder_counter exist with base_offset / crossover_threshold (run 20261220_40)' as check,
       coalesce((select count(*) = 2 and bool_and((s.value ? 'base_offset') and (s.value ? 'crossover_threshold'))
                   from public.platform_settings s where s.key in ('library_counter', 'founder_counter')), false) as ok;
-- <<< verify:l21_library_counter
-- >>> verify:l21_platform_reviews
-- Batch l21 counter (owner file 04 §2, TC-21): run 20261220_41 BEFORE the deploy.
select 'l21 reviews: platform_reviews exists, RLS on, own-row read only, no anon read, no authenticated write (run 20261220_41)' as check,
       -- l21 fixer (correctness L8): CASE guards — a text name is never resolved before the table exists
       case when to_regclass('public.platform_reviews') is null then false else
         coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.platform_reviews')), false)
         and not coalesce(has_table_privilege('anon', 'public.platform_reviews', 'SELECT'), true)
         and not coalesce(has_table_privilege('authenticated', 'public.platform_reviews', 'INSERT'), true)
         and not coalesce(has_table_privilege('authenticated', 'public.platform_reviews', 'UPDATE'), true)
         and not exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'platform_reviews' and cmd <> 'SELECT')
       end as ok;
select 'l21 reviews: platform_review_submit / _moderate (bound to the text seen) / platform_reviews_published are definer, service role only (run 20261220_41)' as check,
       case when to_regprocedure('public.platform_review_submit(uuid, integer, text, text)') is null
              or to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)') is null
              or to_regprocedure('public.platform_reviews_published(integer)') is null then false else
         coalesce((select count(*) = 3 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
                     from pg_catalog.pg_proc p
                    where p.oid in (to_regprocedure('public.platform_review_submit(uuid, integer, text, text)'),
                                    to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)'),
                                    to_regprocedure('public.platform_reviews_published(integer)'))), false)
         and not coalesce(has_function_privilege('anon', 'public.platform_reviews_published(integer)', 'EXECUTE'), true)
         and not coalesce(has_function_privilege('authenticated', 'public.platform_review_submit(uuid, integer, text, text)', 'EXECUTE'), true)
         and not coalesce(has_function_privilege('authenticated', 'public.platform_review_moderate(uuid, uuid, text, text, timestamptz)', 'EXECUTE'), true)
         and to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text)') is null
       end as ok;
-- <<< verify:l21_platform_reviews
-- >>> verify:l21_execution_article_conditions_m237 — l21 fixer (review correctness H1); Docker inputs in the l21 fixer report
-- Batch l21 (owner v4.5 P-07, the second article): run 20261220_74 after 20261215_80; before or after the deploy.
select 'l21 P-07 (second article): execution-imprisonment-conditions-saudi-2026 is written on نظام التنفيذ 1447هـ (م/237) — no م/53, no abolition heading, no arts. 83/84 in the FAQ (run 20261220_74)' as check,
       coalesce((select position('م/237' in coalesce(a.body, '')) > 0
                        and position('م/53' in coalesce(a.body, '')) = 0
                        and position('إلغاء الحبس التنفيذي في نظام التنفيذ الجديد' in coalesce(a.body, '')) = 0
                        and position('المادة 83' in coalesce(a.aeo_pairs::text, '')) = 0
                   from public.articles a where a.slug = 'execution-imprisonment-conditions-saudi-2026'), false) as ok;
-- <<< verify:l21_execution_article_conditions_m237
-- >>> verify:l21_regulation_sections (l21 regs, library delivery 30-Nov §2.3)
-- 20261220_75 runs at the NEXT FULL LIBRARY RELOAD only (not in the l21 deploy): before it this reads t
-- (nothing applied); after it t (all applied, every row valid). f = half applied, or a bad row.
select 'l21 regs: article_regulations §2.3 is all-or-nothing — article_id NOT NULL with no link_basis/implements_article (before the reload), or nullable with both columns, the 3 checks and the general index (20261220_75)' as check,
       case when to_regclass('library.article_regulations') is null then false else
         coalesce((
           select case
                    when a.attnotnull then
                      not exists (select 1 from pg_catalog.pg_attribute x
                                   where x.attrelid = 'library.article_regulations'::regclass and not x.attisdropped
                                     and x.attname in ('link_basis', 'implements_article'))
                    else
                      (select count(*) = 2 from pg_catalog.pg_attribute x
                        where x.attrelid = 'library.article_regulations'::regclass and not x.attisdropped
                          and x.attname in ('link_basis', 'implements_article'))
                      and (select count(*) = 3 from pg_catalog.pg_constraint c
                            where c.conrelid = 'library.article_regulations'::regclass and c.convalidated
                              and c.conname in ('article_regulations_link_basis_check',
                                                'article_regulations_implements_article_len_check',
                                                'article_regulations_general_no_article_number_check'))
                      and to_regclass('library.idx_article_regulations_general') is not null
                  end
             from pg_catalog.pg_attribute a
            where a.attrelid = 'library.article_regulations'::regclass and a.attname = 'article_id'), false)
         and not coalesce(has_any_column_privilege('anon', 'library.article_regulations', 'SELECT'), true)
         and not coalesce(has_any_column_privilege('authenticated', 'library.article_regulations', 'SELECT'), true)
       end as ok;
-- <<< verify:l21_regulation_sections
-- >>> verify:l22_journal_agent (batch l22: the owner's agent uploads the journal's news as drafts)
-- Run 20261222_10 before (or with) the deploy. Before it: f. After it: t.
select 'l22 journal agent: private Storage bucket journal-media, 2 MB, exactly image/webp + image/png + image/jpeg (run 20261222_10)' as check,
       case when to_regclass('storage.buckets') is null then false else
         coalesce((select b.public = false
                          and b.file_size_limit = 2097152
                          and b.allowed_mime_types @> array['image/webp', 'image/png', 'image/jpeg']::text[]
                          and array['image/webp', 'image/png', 'image/jpeg']::text[] @> b.allowed_mime_types
                     from storage.buckets b where b.id = 'journal-media'), false)
       end as ok;
-- <<< verify:l22_journal_agent
-- >>> verify:l23_memo (batch l23 memo: the lawyer cancels his LAWYER30 free memo himself, once, before the team takes it — owner س٨)
-- Run 20261223_30 BEFORE the deploy. Before it: f. After it: t.
set search_path = '';
select 'l23 memo: membership_credits.self_cancel_count (not null, >= 0) and free_memo_uses.self_cancelled_at exist (run 20261223_30)' as check,
       coalesce((select a.attnotnull from pg_catalog.pg_attribute a
                  where a.attrelid = pg_catalog.to_regclass('public.membership_credits') and a.attname = 'self_cancel_count' and not a.attisdropped), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_constraint c
                      where c.conrelid = pg_catalog.to_regclass('public.membership_credits')
                        and c.conname = 'membership_credits_self_cancel_count_check'), false)
       and coalesce((select count(*) = 1 from pg_catalog.pg_attribute a
                      where a.attrelid = pg_catalog.to_regclass('public.free_memo_uses') and a.attname = 'self_cancelled_at' and not a.attisdropped), false) as ok;
select 'l23 memo: free_memo_self_cancel is SECURITY DEFINER (search_path ''''), owned by a role trg_01 trusts, service role only (run 20261223_30)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.pg_get_userbyid(p.proowner) in ('postgres', 'supabase_admin', 'service_role')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = pg_catalog.to_regprocedure('public.free_memo_self_cancel(uuid, text, boolean)')), false) as ok;
select 'l23 memo: free_memo_self_cancel keeps «before the team takes it» (pending_manual_fulfillment, unassigned, undelivered), the limit of 1 and the restore check (run 20261223_30)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, '''pending_manual_fulfillment''') > 0
                        and pg_catalog.strpos(p.prosrc, 'assigned_to is not null') > 0
                        and pg_catalog.strpos(p.prosrc, 'deliveredAt') > 0
                        and pg_catalog.strpos(p.prosrc, 'v_limit    constant int := 1') > 0
                        and pg_catalog.strpos(p.prosrc, 'self_cancel_count >= v_limit') > 0
                        and pg_catalog.strpos(p.prosrc, 'free_memo_self_cancel_restore_failed') > 0
                   from pg_catalog.pg_proc p
                  where p.oid = pg_catalog.to_regprocedure('public.free_memo_self_cancel(uuid, text, boolean)')), false) as ok;
SET search_path = public, extensions;  -- back to this file's own path (line 13), not the role default
-- <<< verify:l23_memo
-- >>> verify:l23_reviews (batch l23 reviews: automatic check of verified platform reviews, owner س٢٦م)
-- Run 20261223_40 BEFORE the deploy. Before it: f. After it: t. Reads no policy text; prosrc is the verbatim body.
select 'l23 reviews: platform_reviews has moderation_source / auto_verdict / auto_reason / auto_checked_at, none readable by authenticated (run 20261223_40)' as check,
       case when to_regclass('public.platform_reviews') is null then false else
         coalesce((select count(*) = 4 from pg_catalog.pg_attribute a
                    where a.attrelid = to_regclass('public.platform_reviews') and not a.attisdropped
                      and a.attname in ('moderation_source', 'auto_verdict', 'auto_reason', 'auto_checked_at')), false)
         and not coalesce((select bool_or(has_column_privilege('authenticated', 'public.platform_reviews', a.attname, 'SELECT'))
                             from pg_catalog.pg_attribute a
                            where a.attrelid = to_regclass('public.platform_reviews') and not a.attisdropped
                              and a.attname in ('moderation_source', 'auto_verdict', 'auto_reason', 'auto_checked_at')), true)
       end as ok;
select 'l23 reviews: platform_review_auto_approve (pending text checked, switch, verified author) / _auto_hold are definer, service role only; submit clears the check, moderate marks manual (run 20261223_40)' as check,
       case when to_regprocedure('public.platform_review_auto_approve(uuid, timestamptz, text)') is null
              or to_regprocedure('public.platform_review_auto_hold(uuid, timestamptz, text)') is null
              or to_regprocedure('public.platform_review_submit(uuid, integer, text, text)') is null
              or to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)') is null then false else
         coalesce((select count(*) = 2 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
                     from pg_catalog.pg_proc p
                    where p.oid in (to_regprocedure('public.platform_review_auto_approve(uuid, timestamptz, text)'),
                                    to_regprocedure('public.platform_review_auto_hold(uuid, timestamptz, text)'))), false)
         and not coalesce(has_function_privilege('anon', 'public.platform_review_auto_approve(uuid, timestamptz, text)', 'EXECUTE'), true)
         and not coalesce(has_function_privilege('authenticated', 'public.platform_review_auto_approve(uuid, timestamptz, text)', 'EXECUTE'), true)
         and not coalesce(has_function_privilege('authenticated', 'public.platform_review_auto_hold(uuid, timestamptz, text)', 'EXECUTE'), true)
         and coalesce((select strpos(p.prosrc, 'r.updated_at = p_seen_at') > 0 and strpos(p.prosrc, 'r.status = ''pending''') > 0
                              and strpos(p.prosrc, 'reviews_auto_moderation') > 0 and strpos(p.prosrc, 'moderated_by = null') > 0
                         from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.platform_review_auto_approve(uuid, timestamptz, text)')), false)
         and coalesce((select strpos(p.prosrc, 'auto_reason = null') > 0
                         from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.platform_review_submit(uuid, integer, text, text)')), false)
         and coalesce((select strpos(p.prosrc, 'updated_at = p_seen_at') > 0 and strpos(p.prosrc, 'moderation_source = ''manual''') > 0
                         from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)')), false)
       end as ok;
-- <<< verify:l23_reviews
-- >>> verify:l23_journal_auto (batch l23-journal: the journal's automatic monthly publication, owner 1-Dec ENH-17)
-- Run 20261223_20 BEFORE the deploy. Before it: f. After it: t.
select 'l23 journal auto: journal_issues carries preview_sent_at / auto_publish_at / vetoed_at / vetoed_by with the 48-hour and veto checks (run 20261223_20)' as check,
       case when to_regclass('public.journal_issues') is null then false else
         coalesce((select count(*) = 4 from pg_catalog.pg_attribute
                    where attrelid = to_regclass('public.journal_issues')
                      and attname in ('preview_sent_at', 'auto_publish_at', 'vetoed_at', 'vetoed_by') and not attisdropped), false)
         and coalesce((select count(*) = 2 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('public.journal_issues') and convalidated
                      and conname in ('journal_issues_auto_publish_window_check', 'journal_issues_veto_stamp_check')), false)
         and not coalesce(has_table_privilege('anon', 'public.journal_issues', 'SELECT'), true)
       end as ok;
select 'l23 journal auto: an approval without an admin is refused unless previewed, not vetoed and 48 hours past (trigger + function with an empty search_path, run 20261223_20)' as check,
       case when to_regclass('public.journal_issues') is null then false else
         coalesce((select t.tgenabled <> 'D' from pg_catalog.pg_trigger t
                    where t.tgrelid = to_regclass('public.journal_issues')
                      and t.tgname = 'trg_journal_issues_auto_approve_guard'
                      and t.tgfoid = to_regprocedure('public.journal_issue_auto_approve_guard()')), false)
         and coalesce((select p.proconfig @> array['search_path=""']
                    from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.journal_issue_auto_approve_guard()')), false)
       end as ok;
-- <<< verify:l23_journal_auto
-- >>> verify:l21_sayegh_v2_staging
-- l21 Sayegh v2 STAGING ONLY (branch staging/sayegh-v2) — 20261220_50 + 20261220_51.
-- Read-only, safe to repeat. Every row must say ok = true once both files ran;
-- before they run the rows say false (the truth), never an error.
select 'l21 sayegh-v2: ai_prompts and ai_run_stages exist, RLS on, no anon / authenticated privilege (run 20261220_50)' as check,
       coalesce((select bool_and(case when to_regclass(t) is null then false
                                      else (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass(t))
                                           and not has_table_privilege('anon', t, 'SELECT')
                                           and not has_table_privilege('authenticated', t, 'SELECT')
                                           and not has_table_privilege('authenticated', t, 'INSERT') end)
                   from unnest(array['public.ai_prompts', 'public.ai_run_stages']) as t), false) as ok;
select 'l21 sayegh-v2: one active text per (tool, stage) (run 20261220_50)' as check,
       coalesce(to_regclass('public.ai_prompts_one_active_idx') is not null, false) as ok;
select 'l21 sayegh-v2: platform_settings.sayegh_v2_enabled exists (false until the owner switches the free memo to v2)' as check,
       coalesce((select pg_catalog.jsonb_typeof(value) = 'boolean' from public.platform_settings where key = 'sayegh_v2_enabled'), false) as ok;
select 'l21 sayegh-v2: ai_start_run_with_credit pays sayegh-v2 (founder or lawyer30_offer_v4) only while the flag is on, keeps rejoinder / library_question, definer search_path '''' (run 20261220_51)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''sayegh-v2''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'sayegh_v2_enabled') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''lawyer30_offer_v4''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''rejoinder''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''library-assistant''') > 0
                        and p.prosecdef and p.proconfig @> array['search_path=""']
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit' limit 1), false)
       and coalesce((select pg_catalog.count(*) = 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                      where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit'), false) as ok;
-- <<< verify:l21_sayegh_v2_staging
-- >>> verify:l23_sayegh
-- l23 sayegh (owner 1 Dec 2026 §٦ س١٢/س١٤) — 20261223_50: the super_admin's stage-text functions and the blank fills of a v2 memo.
-- Read-only, safe to repeat. Before the file runs every row says false (never an error); after it, all true.
select 'l23 sayegh: ai_prompt_add + ai_prompt_set_status exist, definer, search_path '''', per-stage lock, service role only (run 20261223_50)' as check,
       coalesce((select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                            and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'pg_advisory_xact_lock') > 0
                                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'))
                        and pg_catalog.count(*) = 2
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname in ('ai_prompt_add', 'ai_prompt_set_status')), false) as ok;
select 'l23 sayegh: ai_run_blank_fills exists, RLS on, no policy, no anon / authenticated privilege (run 20261223_50)' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'ai_run_blank_fills')
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT')
                   from pg_catalog.pg_class c where c.oid = pg_catalog.to_regclass('public.ai_run_blank_fills')), false) as ok;
select 'l23 sayegh: the blank-fill row is tied to its own user''s succeeded sayegh-v2 run, court_ready = no blank left (run 20261223_50)' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(t.tgfoid), '''sayegh-v2''') > 0
                   from pg_catalog.pg_trigger t
                  where t.tgrelid = pg_catalog.to_regclass('public.ai_run_blank_fills') and t.tgname = 'trg_ai_run_blank_fills_guard'), false)
       and coalesce((select true from pg_catalog.pg_constraint c
                       where c.conrelid = pg_catalog.to_regclass('public.ai_run_blank_fills') and c.conname = 'ai_run_blank_fills_ready_check'), false) as ok;
-- <<< verify:l23_sayegh

-- >>> verify:l23_landing
-- 2026-12-03 — batch l23 «landing» (owner replies of 1 Dec 2026, file 01 §١
-- items ٣ and ٤): 20261223_10 moves founder_campaign.ends_on to 2027-01-31
-- (Riyadh; the 18 Nov campaign only, never shortened); 20261223_11 sets the
-- counters: founder base_offset 38, library 71, a 1..5 step every 2 days,
-- crossover_threshold 150 for both. Display only: the seat cap stays the
-- real seats (founder_reserve_seat / founder_seat_summary, untouched).
-- Docker: supabase/tests/rls/l23_landing_founder.test.sql
select 'l23_landing: founder window open through 31 Jan 2027 Riyadh (run 20261223_10)' as check,
       coalesce((select value ->> 'starts_on' is distinct from '2026-11-18' or (value ->> 'ends_on') >= '2027-01-31'
                   from public.platform_settings where key = 'founder_campaign'), false)
       and coalesce(public.founder_campaign_active(timestamptz '2027-01-31 23:59:59+03'), false) as ok;
select 'l23_landing: counters founder 38 / library 71, 1..5 every 2 days, crossover 150 (run 20261223_11)' as check,
       coalesce((select value @> '{"base_offset": 38, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150}'::jsonb
                   from public.platform_settings where key = 'founder_counter'), false)
       and coalesce((select value @> '{"base_offset": 71, "step_days": 2, "step_min": 1, "step_max": 5, "crossover_threshold": 150}'::jsonb
                       from public.platform_settings where key = 'library_counter'), false) as ok;
-- <<< verify:l23_landing

-- >>> verify:l24_offer
-- 2026-12-03 — batch l24 «offer» (owner replies of 1–2 Dec 2026, file 01 item ١١ / س٢):
-- 20261224_10 extends LAWYER30 (library_30d_launch_v3) to 2027-01-31 23:59:59 Riyadh.
-- Read-only, safe to repeat. Before the file runs the row says false; after it, true
-- (a campaign closed on purpose also reads true: nothing to extend).
-- Docker: supabase/tests/rls/l24_offer_lawyer30.test.sql
select 'l24_offer: LAWYER30 open 2026-12-01 00:00+03 → 2027-01-31 23:59:59+03 on lib-m1, or closed on purpose (run 20261224_10 after the deploy)' as check,
       coalesce((select not c.is_active
                        or (c.starts_at = '2026-12-01 00:00:00+03'::timestamptz
                            and c.ends_at = '2027-01-31 23:59:59+03'::timestamptz
                            and c.plan_ref = 'lib-m1' and c.coupon_code = 'LAWYER30' and c.trial_days = 30)
                        -- l28 (20261229_10): after laws_offer_set_stage1_start the row is the free stage, [least(1 Dec, start), start + 240 h)
                        -- (l30: only while no paid150 start is stored)
                        or (c.plan_ref = 'lib-m1' and c.coupon_code = 'LAWYER30' and c.trial_days = 30
                            and c.starts_at <= c.ends_at - 240 * interval '1 hour'
                            and not exists (select 1 from public.platform_settings p2
                                             where p2.key = 'laws_offer_stage2_starts_at' and pg_catalog.jsonb_typeof(p2.value) = 'string')
                            and exists (select 1 from public.platform_settings ps
                                         where ps.key = 'laws_offer_stage1_starts_at' and pg_catalog.jsonb_typeof(ps.value) = 'string'
                                           and ps.value #>> '{}' = pg_catalog.to_char((c.ends_at - 240 * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')))
                        -- l30 (20270107_30): with the paid150 start stored, the row is the free stage and ends exactly at it
                        or (c.plan_ref = 'lib-m1' and c.coupon_code = 'LAWYER30' and c.trial_days = 30
                            and c.starts_at < c.ends_at
                            and exists (select 1 from public.platform_settings ps
                                         where ps.key = 'laws_offer_stage2_starts_at' and pg_catalog.jsonb_typeof(ps.value) = 'string'
                                           and ps.value #>> '{}' = pg_catalog.to_char(c.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')))
                   from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3'), false) as ok;
-- <<< verify:l24_offer

-- >>> verify:l24_admin
-- 2026-12-03 — batch l24 «admin» (owner replies of 1–2 Dec 2026, file 01 item ١٤ §1):
-- 20261224_50 adds two PostgREST computed fields on profiles so the admin
-- users list's plan / status filters narrow on the server. Service role only.
-- Docker: supabase/tests/rls/admin_user_filters_l24.test.sql
select 'l24_admin: admin_user_plan_key / admin_user_status_key — definer, search_path empty, service role only (run 20261224_50)' as check,
       coalesce((select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                            and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
                        and pg_catalog.count(*) = 2
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname in ('admin_user_plan_key', 'admin_user_status_key')), false) as ok;
-- <<< verify:l24_admin

-- >>> verify:l26_entity_rows
-- 2026-12-05 — batch l26 task 9 (owner package of 4 Dec 2026, B6 / B7):
-- 20261226_10 creates the missing firm_profiles / business_profiles rows of
-- `firm` / `corporate` accounts (an admin type change wrote the type alone);
-- from the l26 deploy on, the admin route creates the row itself. Read-only,
-- safe to repeat. Before the file runs on a database with such accounts the
-- first row says false; after it, true.
-- Fix round 1: an account that is an ACTIVE member of another firm / company
-- (same kind) is skipped on purpose — an empty owned row would switch its
-- dashboard away from the one it works in. The first row leaves those out;
-- the info row counts them (0 expected; any number is an admin's decision).
-- Docker: supabase/tests/rls/l26_entity_rows_backfill.test.sql
select 'l26_entity_rows: zero firm / corporate profiles without their firm_profiles / business_profiles row, active members elsewhere excepted (run 20261226_10)' as check,
       not exists (select 1 from public.profiles p
                    where (p.user_type = 'firm'
                           and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
                           and not exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active'))
                       or (p.user_type = 'corporate'
                           and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
                           and not exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active'))) as ok;
select 'l26_entity_rows (info — firm / corporate accounts without their row because they are active members of another firm / company; 20261226_10 skips them)' as check,
       true as ok,
       (select count(*) from public.profiles p
         where (p.user_type = 'firm'
                and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
                and exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active'))
            or (p.user_type = 'corporate'
                and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
                and exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active'))) as skipped_members_elsewhere;
-- <<< verify:l26_entity_rows

-- >>> verify:l26_amendment_unmerged
-- 2026-12-05 — batch l26 task 16 (library agent's reply to the owner package
-- of 4 Dec 2026, item 2.7ب-3): 20261226_30 adds
-- library.article_amendments.unmerged (boolean not null default false) — true
-- for a card from a «تعديلات المادة» block, an amendment not merged into the
-- article's text; the reader shows those in their own fold. The table stays
-- server-only (20260929_01). Read-only, safe to repeat. False until
-- 20261226_30 runs; the l26 seeder's preflight refuses a load until then.
select 'l26_amendment_unmerged: library.article_amendments.unmerged is boolean not null default false, and anon / authenticated still cannot read the table (run 20261226_30)' as check,
       exists (select 1
                 from pg_catalog.pg_attribute a
                 join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                where a.attrelid = 'library.article_amendments'::regclass
                  and a.attname = 'unmerged'
                  and not a.attisdropped
                  and a.atttypid = 'boolean'::regtype
                  and a.attnotnull
                  and pg_catalog.pg_get_expr(d.adbin, d.adrelid) = 'false')
       and not has_table_privilege('anon', 'library.article_amendments', 'SELECT')
       and not has_table_privilege('authenticated', 'library.article_amendments', 'SELECT') as ok;
select 'l26_amendment_unmerged (info — cards in the «تعديلات المادة» fold; 0 until a library load with the l26 seeder)' as check,
       true as ok,
       -- query_to_xml: the column is named only inside text, so this parses before 20261226_30 runs
       case when not exists (select 1 from pg_catalog.pg_attribute
                              where attrelid = 'library.article_amendments'::regclass and attname = 'unmerged' and not attisdropped) then null
            else (xpath('/row/n/text()', query_to_xml('select count(*) as n from library.article_amendments where unmerged', false, true, '')))[1]::text end as unmerged_cards;
-- <<< verify:l26_amendment_unmerged

-- >>> verify:l26_journal_gate (batch l26: the journal's two-layer auto-approval gate and the durable q42 return stamp)
-- Run 20261226_20 (any time; the code tolerates it missing and then approves nothing automatically). Before it: f. After it: t.
select 'l26 journal gate: journal_entries carries auto_review_state / auto_review_reason / auto_checked_at / returned_at / returned_by with their checks and one foreign key (run 20261226_20)' as check,
       case when to_regclass('public.journal_entries') is null then false else
         coalesce((select count(*) = 5 from pg_catalog.pg_attribute
                    where attrelid = to_regclass('public.journal_entries')
                      and attname in ('auto_review_state', 'auto_review_reason', 'auto_checked_at', 'returned_at', 'returned_by') and not attisdropped), false)
         and coalesce((select count(*) = 3 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('public.journal_entries') and convalidated
                      and conname in ('journal_entries_auto_review_state_check', 'journal_entries_auto_review_reason_check',
                                      'journal_entries_returned_stamp_check')), false)
         and coalesce((select count(*) = 1 from pg_catalog.pg_constraint
                    where conrelid = to_regclass('public.journal_entries') and conname = 'journal_entries_returned_by_fkey'), false)
         and not coalesce(has_table_privilege('anon', 'public.journal_entries', 'SELECT'), true)
       end as ok;
select 'l26 journal gate: a system approval (approved_by null) of an item an admin returned to draft is refused, and returned_at is never cleared (trigger + function with an empty search_path, run 20261226_20)' as check,
       case when to_regclass('public.journal_entries') is null then false else
         coalesce((select t.tgenabled <> 'D' from pg_catalog.pg_trigger t
                    where t.tgrelid = to_regclass('public.journal_entries')
                      and t.tgname = 'trg_journal_entries_returned_guard'
                      and t.tgfoid = to_regprocedure('public.journal_entry_returned_guard()')), false)
         and coalesce((select p.proconfig @> array['search_path=""']
                    from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.journal_entry_returned_guard()')), false)
       end as ok;
-- <<< verify:l26_journal_gate

-- >>> verify:graph_sync_timeouts (the graph watchdog's RPCs: a statement_timeout PostgREST hoists past the 8s authenticator cap)
-- Run 20261226_40 (any time). Before it: f. After it: t.
select 'graph watchdog RPCs: statement_timeout 30s (status, sync_control, upsert_nodes/edges, missing/store_embeddings) and 55s (prune_stale, relink_vault, resolve_owner_edges), search_path still empty (run 20261226_40)' as check,
       coalesce((select count(*) = 9 from (values
                   ('public.graph_rag_status()', 'statement_timeout=30s'),
                   ('public.graph_rag_sync_control(text, jsonb)', 'statement_timeout=30s'),
                   ('public.graph_rag_upsert_nodes(jsonb, timestamptz)', 'statement_timeout=30s'),
                   ('public.graph_rag_upsert_edges(jsonb, timestamptz)', 'statement_timeout=30s'),
                   ('public.graph_rag_prune_stale(timestamptz)', 'statement_timeout=55s'),
                   ('public.graph_rag_relink_vault(text)', 'statement_timeout=55s'),
                   ('public.graph_rag_missing_embeddings(text, text, integer)', 'statement_timeout=30s'),
                   ('public.graph_rag_store_embeddings(text, jsonb)', 'statement_timeout=30s'),
                   ('public.graph_rag_resolve_owner_edges()', 'statement_timeout=55s')) as w(sig, want)
                  join pg_catalog.pg_proc p on p.oid = to_regprocedure(w.sig)
                 where p.proconfig @> array[w.want, 'search_path=""']), false) as ok;
-- <<< verify:graph_sync_timeouts

-- >>> verify:basis_alerts_resolve_where (library_basis_alerts_resolve runs through the API: its last UPDATE has a WHERE, so pg_safeupdate allows it)
-- Run 20261226_50 (any time). Before it: f. After it: t.
select 'library_basis_alerts_resolve: the final UPDATE on its temp table has WHERE true (pg_safeupdate), still security definer with an empty search_path (run 20261226_50)' as check,
       coalesce((select p.prosrc ~ 'else ''resolved'' end\)\s+where true;'
                        and p.prosecdef
                        and p.proconfig = array['search_path=""']
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.library_basis_alerts_resolve()')), false) as ok;
-- <<< verify:basis_alerts_resolve_where

-- >>> verify:enh15_thinking_spaces (ENH-15 «مساحة التفكير الحر»: one space per lawyer, owner-only RLS, shared spaces reach colleagues only through the server)
-- Run 20261227_10 (any time before the deploy that ships the space). Before it: f. After it: t.
select 'enh15 thinking_spaces: table with RLS on, exactly 4 policies all scoped to owner_user_id = auth.uid() (no member policy), thinking_space_firm_ok(uuid) security definer, the share guard trigger, the unshare-on-leave trigger on firm_members, no anon grant (run 20261227_10)' as check,
       case when to_regclass('public.thinking_spaces') is null then false else
         coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.thinking_spaces')), false)
         and coalesce((select count(*) = 4 from pg_catalog.pg_policy where polrelid = to_regclass('public.thinking_spaces')), false)
         and not exists (select 1 from pg_catalog.pg_policy p
                          where p.polrelid = to_regclass('public.thinking_spaces')
                            and coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)) !~ 'owner_user_id = (auth\.)?uid\(\)')
         and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                         from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.thinking_space_firm_ok(uuid)')), false)
         and exists (select 1 from pg_catalog.pg_trigger t
                      where t.tgrelid = to_regclass('public.thinking_spaces') and t.tgname = 'trg_thinking_spaces_share_guard' and t.tgenabled <> 'D')
         and exists (select 1 from pg_catalog.pg_trigger t
                      where t.tgrelid = to_regclass('public.firm_members') and t.tgname = 'trg_thinking_spaces_unshare_on_leave' and t.tgenabled <> 'D')
         and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                         from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.thinking_spaces_unshare_on_leave()')), false)
         and not coalesce(has_table_privilege('anon', 'public.thinking_spaces', 'SELECT'), true)
         and not coalesce(has_function_privilege('anon', 'public.thinking_space_firm_ok(uuid)', 'EXECUTE'), true)
         and not coalesce(has_column_privilege('authenticated', 'public.thinking_spaces', 'owner_user_id', 'UPDATE'), true)
       end as ok;
-- <<< verify:enh15_thinking_spaces

-- >>> verify:l27_accounts (batch l27: the service-request limit's index; the team's typed-in journal drafts in the automatic gate)
-- Run 20261228_20 (any time). Before it: f. After it: t.
select 'l27 accounts: service_requests carries the (requester_user_id, created_at) index the request limit counts on (run 20261228_20)' as check,
       exists (select 1
                 from pg_catalog.pg_index i
                 join pg_catalog.pg_class c on c.oid = i.indexrelid
                where i.indrelid = to_regclass('public.service_requests')
                  and c.relname = 'idx_service_requests_requester_created'
                  and i.indisvalid and i.indnatts = 2) as ok;
select 'l27 accounts: no typed-in journal draft of December 2026 on waits outside the automatic gate unless an admin returned it (run 20261228_20)' as check,
       case when to_regclass('public.journal_entries') is null
              or not exists (select 1 from pg_catalog.pg_attribute
                              where attrelid = to_regclass('public.journal_entries') and attname = 'auto_review_state' and not attisdropped)
            then false
       else
         -- query_to_xml: the gate columns are named only inside text, so this parses before 20261226_20 runs
         (xpath('/row/n/text()', query_to_xml(
            'select count(*) as n from public.journal_entries e
              where e.source_key is null and e.status = ''draft'' and e.published_on >= date ''2026-12-01''
                and e.auto_review_state is null and e.returned_at is null
                and not exists (select 1 from public.admin_audit_events a
                                 where a.target_type = ''journal_entry'' and a.target_id = e.id::text
                                   and a.action in (''journal_entry_unapprove'', ''journal_entry_update''))',
            false, true, '')))[1]::text = '0'
         and exists (select 1 from pg_catalog.pg_class c
                      where c.relname = 'idx_service_requests_requester_created'
                        and c.relnamespace = 'public'::regnamespace and c.relkind = 'i')
       end as ok;
-- <<< verify:l27_accounts
-- >>> verify:l27_business_case_map (batch l27: the company's own case map and quick board, beside the lawyer's, never shared)
-- Run 20261228_10 BEFORE the deploy. Before it: f. After it: t.
select 'l27 business case map: business_case_graphs and business_case_free_boards exist with RLS on and four policies each, every permissive one asking business_case_map_open (run 20261228_10)' as check,
       coalesce((select bool_and(c.relrowsecurity)
                   and pg_catalog.count(*) = 2
                   from pg_catalog.pg_class c
                  where c.oid in (to_regclass('public.business_case_graphs'), to_regclass('public.business_case_free_boards'))), false)
       and (select pg_catalog.count(*) from pg_catalog.pg_policy
             where polrelid in (to_regclass('public.business_case_graphs'), to_regclass('public.business_case_free_boards'))) = 8
       and not exists (select 1 from pg_catalog.pg_policy
                        where polrelid in (to_regclass('public.business_case_graphs'), to_regclass('public.business_case_free_boards'))
                          and polpermissive
                          and coalesce(pg_catalog.pg_get_expr(polqual, polrelid), pg_catalog.pg_get_expr(polwithcheck, polrelid)) not like '%business_case_map_open(case_request_id)%') as ok;
select 'l27 business case map: business_case_map_open is SECURITY INVOKER, business_case_side_ok is SECURITY DEFINER with an empty search_path, and anon cannot run either (run 20261228_10)' as check,
       coalesce((select not p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.business_case_map_open(text)')), false)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.business_case_side_ok(text)')), false)
       and to_regprocedure('public.business_case_side_ok(text)') is not null
       and not coalesce(pg_catalog.has_function_privilege('anon', to_regprocedure('public.business_case_side_ok(text)')::oid, 'execute'), true)
       and not coalesce(pg_catalog.has_function_privilege('anon', to_regprocedure('public.business_case_map_open(text)')::oid, 'execute'), true) as ok;
-- <<< verify:l27_business_case_map
-- >>> verify:l27_request_limit (batch l27: the service-request limit held in the database, not only by the route)
-- Run 20261228_30 AFTER the deploy. Before it: f. After it: t.
select 'l27 request limit: trg_03_service_requests_request_limit (BEFORE INSERT, per row, enabled) runs service_requests_request_limit(), SECURITY DEFINER with an empty search_path, which no session role may call (run 20261228_30)' as check,
       exists (select 1 from pg_catalog.pg_trigger t
                where t.tgrelid = to_regclass('public.service_requests')
                  and t.tgname = 'trg_03_service_requests_request_limit'
                  and t.tgenabled = 'O'
                  and t.tgfoid = to_regprocedure('public.service_requests_request_limit()')
                  and (t.tgtype & 7) = 7 and (t.tgtype & 16) = 0)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.service_requests_request_limit()')), false)
       and not coalesce(pg_catalog.has_function_privilege('authenticated', to_regprocedure('public.service_requests_request_limit()')::oid, 'execute'), true)
       and not coalesce(pg_catalog.has_function_privilege('anon', to_regprocedure('public.service_requests_request_limit()')::oid, 'execute'), true) as ok;
-- <<< verify:l27_request_limit
-- >>> verify:l28_laws_offer (batch l28 Track O: /laws-offer in three stages — free, 150, 300)
-- Run 20261229_10 BEFORE the deploy. Before it: f. After it: t (the key may still be empty = legacy).
-- After the deploy the admin switch — select public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03'); —
-- keeps this t: once the key is set, the LAWYER30 row must exist and end exactly 240 h after it.
-- Fix round 1: the redeem function also refuses in paid150 / paid300 whatever the row says
-- (f after a stray re-run of 20261220_20, which drops that guard and the claim insert).
-- Docker: supabase/tests/rls/l28_laws_offer.test.sql + l28_laws_offer_stray_rerun.test.sql
-- l30 (20270107_30): once a paid150 start is stored (laws_offer_stage2_starts_at), the row ends exactly at it instead.
select 'l28 laws-offer: laws_offer_claims (RLS on, sessions read only), the stage / paid check / paid grant / switch functions SECURITY DEFINER with an empty search_path and service role only, the LAWYER30 redemption writes the claim and is closed in the paid stages, and once the stage-1 key is set the LAWYER30 row exists and ends at the free end — the stored paid150 start (l30), else 240 h after the start (run 20261229_10)' as check,
       coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.laws_offer_claims')), false)
       and not coalesce(pg_catalog.has_table_privilege('authenticated', to_regclass('public.laws_offer_claims')::oid, 'INSERT'), true)
       and not coalesce(pg_catalog.has_table_privilege('anon', to_regclass('public.laws_offer_claims')::oid, 'SELECT'), true)
       and coalesce((select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                                and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                                                and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                                and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
                            and pg_catalog.count(*) = 5
                       from pg_catalog.pg_proc p
                      where p.oid in (to_regprocedure('public.laws_offer_stage1_start()'),
                                      to_regprocedure('public.laws_offer_stage(timestamp with time zone)'),
                                      to_regprocedure('public.laws_offer_paid_check(uuid)'),
                                      to_regprocedure('public.laws_offer_paid_grant(uuid)'),
                                      to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone, boolean)'))), false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)')),
                                      'insert into public.laws_offer_claims') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)')),
                                      'public.laws_offer_stage(now()) in (''paid150'', ''paid300'')') > 0, false)
       -- no key: nothing to match; a key: its LAWYER30 row must exist (an inner join — a missing row is f, never t)
       -- and end at the free end: the stored paid150 start (l30, 'laws_offer_stage2_starts_at'), else 240 h after the start
       and (not exists (select 1 from public.platform_settings ps where ps.key = 'laws_offer_stage1_starts_at')
            or coalesce((select case when pg_catalog.jsonb_typeof(s2.value) = 'string'
                                     then s2.value #>> '{}' = pg_catalog.to_char(c.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                                     else ps.value #>> '{}' = pg_catalog.to_char((c.ends_at - 240 * interval '1 hour') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') end
                           from public.platform_settings ps
                           join public.verified_library_trial_campaign c on c.slug = 'library_30d_launch_v3'
                           left join public.platform_settings s2 on s2.key = 'laws_offer_stage2_starts_at'
                          where ps.key = 'laws_offer_stage1_starts_at'), false)) as ok;
-- <<< verify:l28_laws_offer
-- >>> verify:l30_laws_offer_dates (owner package v3 12-11, item 5: LAWYER30 free until 31 Dec 2026, 150 from 1 Jan 2027, no automatic 300)
-- Run 20270107_30 right after the code deploy, before 2026-12-20 00:00 Riyadh. Before it: f. After it: t.
-- f again after it: a re-run of 20261229_10 (it puts back the l28 laws_offer_stage — free 10 days, 150 for 30 days,
--   then 300 automatically — and the old stage-1 setter) → re-run 20270107_30; or the LAWYER30 row does not end at
--   the stored paid150 start → select public.laws_offer_set_stage_dates(<paid150 start>, <paid300 start or null>);
--   or a paid300 start not after the paid150 start.
-- Docker: supabase/tests/rls/l30_laws_offer_dates.test.sql
select 'l30 laws-offer dates: laws_offer_stage reads laws_offer_stage_between over the three keys, the stage-1 setter keeps the stored paid150 start, laws_offer_stage2_start / laws_offer_stage3_start / laws_offer_set_stage_dates SECURITY DEFINER with an empty search_path and service role only, the paid150 start stored (ISO) and the paid300 start null or after it, and the LAWYER30 row ends exactly at the paid150 start (run 20270107_30)' as check,
       to_regprocedure('public.laws_offer_stage_between(timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone)') is not null
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.laws_offer_stage(timestamp with time zone)')),
                                      'laws_offer_stage_between') > 0, false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone, boolean)')),
                                      'laws_offer_stage2_start') > 0, false)
       and coalesce((select pg_catalog.bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                                                and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                                                and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                                and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
                            and pg_catalog.count(*) = 3
                       from pg_catalog.pg_proc p
                      where p.oid in (to_regprocedure('public.laws_offer_stage2_start()'),
                                      to_regprocedure('public.laws_offer_stage3_start()'),
                                      to_regprocedure('public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)'))), false)
       -- the stored keys, in the setter's format («YYYY-MM-DDTHH:MI:SS.US Z»), compared as text: an unreadable value is f, never an error
       and exists (select 1 from public.platform_settings ps
                     where ps.key = 'laws_offer_stage2_starts_at' and pg_catalog.jsonb_typeof(ps.value) = 'string'
                       and ps.value #>> '{}' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$')
       and exists (select 1 from public.platform_settings p3
                     join public.platform_settings p2 on p2.key = 'laws_offer_stage2_starts_at'
                    where p3.key = 'laws_offer_stage3_starts_at'
                      and (pg_catalog.jsonb_typeof(p3.value) = 'null'
                           or (pg_catalog.jsonb_typeof(p3.value) = 'string'
                               and p3.value #>> '{}' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$'
                               and p3.value #>> '{}' > p2.value #>> '{}')))
       -- the LAWYER30 row ends exactly at the paid150 start (an inner join — a missing row is f)
       and coalesce((select ps.value #>> '{}' = pg_catalog.to_char(c.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
                       from public.platform_settings ps
                       join public.verified_library_trial_campaign c on c.slug = 'library_30d_launch_v3'
                      where ps.key = 'laws_offer_stage2_starts_at'), false) as ok;
-- <<< verify:l30_laws_offer_dates
-- >>> verify:outreach (feature 2026-12-07 «حملات واتساب للمحامين»: the outreach tables, bucket and functions, the marketing staff role, is_admin() without it)
-- Run 20261230_10 BEFORE the deploy. Before it: f. After it: t.
-- A later re-run of 20261127_50 (admin MFA) or 20261220_30 (partner_ops) puts back is_admin() / the role check
-- without marketing: f again — run 20261230_10 again.
-- Docker: supabase/tests/rls/outreach_whatsapp.test.sql
select 'outreach: seven outreach tables (RLS on, no policy, nothing for anon / authenticated) and the settings row (daily_limit default 200, interval floor 2000 ms — review I2 / M10); outreach_webhook_events.state (review C2); ten functions service role only; bucket outreach-media public 5 MB jpeg/png; platform_staff takes marketing; is_admin() keeps the aal2 clause and leaves marketing out (run 20261230_10)' as check,
       coalesce((select pg_catalog.count(*) = 7
                        and pg_catalog.bool_and(c.relrowsecurity)
                        and pg_catalog.bool_and(not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE'))
                        and pg_catalog.bool_and(not pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE'))
                        and pg_catalog.bool_and(not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid))
                   from pg_catalog.pg_class c
                  where c.oid in (to_regclass('public.outreach_contacts'), to_regclass('public.outreach_imports'),
                                  to_regclass('public.outreach_campaigns'), to_regclass('public.outreach_messages'),
                                  to_regclass('public.outreach_replies'), to_regclass('public.outreach_webhook_events'),
                                  to_regclass('public.outreach_settings'))), false)
       and case when to_regclass('public.outreach_settings') is null then false
                else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.outreach_settings where id = 1', false, true, '')))[1]::text = '1' end
       and coalesce((select pg_catalog.count(*) = 10
                        and pg_catalog.bool_and(not p.prosecdef
                                                and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                                                and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                                and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.outreach_merge_contacts(jsonb, uuid, integer)'),
                                  to_regprocedure('public.outreach_search(jsonb, integer, integer, boolean)'),
                                  to_regprocedure('public.outreach_facets()'),
                                  to_regprocedure('public.outreach_claim_next(uuid, uuid)'),
                                  to_regprocedure('public.outreach_mark_sent(uuid, boolean, text, text, text)'),
                                  to_regprocedure('public.outreach_apply_status(text, text, timestamp with time zone, text)'),
                                  to_regprocedure('public.outreach_requeue(uuid, text)'),
                                  to_regprocedure('public.outreach_sent_24h(timestamp with time zone)'),
                                  to_regprocedure('public.outreach_webhook_begin(text, text)'),
                                  to_regprocedure('public.outreach_record_reply(jsonb, text)'))), false)
       and exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = to_regclass('public.outreach_webhook_events') and a.attname = 'state' and not a.attisdropped)
       and coalesce((select pg_catalog.pg_get_expr(d.adbin, d.adrelid) = '200'
                       from pg_catalog.pg_attrdef d
                       join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                      where d.adrelid = to_regclass('public.outreach_settings') and a.attname = 'daily_limit'), false)
       and coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '2000') > 0
                       from pg_catalog.pg_constraint c
                      where c.conrelid = to_regclass('public.outreach_settings') and c.conname = 'outreach_settings_interval_check'), false)
       and case when to_regclass('storage.buckets') is null then true
                else (xpath('/row/ok/text()', query_to_xml(
                        $q$select exists (select 1 from storage.buckets
                                          where id = 'outreach-media' and public = true and file_size_limit = 5242880
                                            and allowed_mime_types @> array['image/jpeg', 'image/png']::text[]
                                            and array['image/jpeg', 'image/png']::text[] @> allowed_mime_types) as ok$q$,
                        false, true, '')))[1]::text = 'true' end
       and coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''marketing''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''partner_ops''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = to_regclass('public.platform_staff') and c.conname = 'platform_staff_role_check'), false)
       and coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.is_admin()')), 'staff_role = ''marketing''') > 0
                    and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.is_admin()')), 'aal2') > 0
                    and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.is_admin()')), 'mfa_factors') > 0, false) as ok;
-- <<< verify:outreach

-- >>> verify:marketing_platform_staff (marketing role unlock 2026-12-07: a marketing admin is not platform staff in the database's own staff tests)
-- Run 20261231_10 BEFORE the deploy that makes the role assignable. Before it: f. After it: t.
-- A later re-run of any of the eight functions' own migrations (listed in 20261231_10's header) puts back the
-- admin-only test: f again — run 20261231_10 again.
-- Docker: supabase/tests/rls/marketing_platform_staff.test.sql
select 'marketing_platform_staff: acts_as_platform_staff(uuid) (security definer, empty search_path, service_role only — never anon / authenticated); the eight staff tests ask it (library_access_for, library_monitor_notify_admins, request_attachment_hold_lift, library_device_check, library_security_lock_create, community_review_on_write, service_requests_request_limit, library_grant_points_topup) and their owners may execute it (run 20261231_10)' as check,
       coalesce((select p.prosecdef
                        and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.acts_as_platform_staff(uuid)')), false)
       and coalesce((select pg_catalog.count(*) = 8
                        and pg_catalog.bool_and(pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'acts_as_platform_staff(') > 0)
                        and pg_catalog.bool_and(pg_catalog.has_function_privilege(pg_catalog.pg_get_userbyid(p.proowner),
                                                  to_regprocedure('public.acts_as_platform_staff(uuid)'), 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.library_access_for(uuid)'),
                                  to_regprocedure('public.library_monitor_notify_admins(text, text, text)'),
                                  to_regprocedure('public.request_attachment_hold_lift(bigint, text)'),
                                  to_regprocedure('public.library_device_check(uuid, text, text)'),
                                  to_regprocedure('public.library_security_lock_create(uuid, uuid, text, timestamp with time zone)'),
                                  to_regprocedure('public.community_review_on_write()'),
                                  to_regprocedure('public.service_requests_request_limit()'),
                                  to_regprocedure('public.library_grant_points_topup(uuid)'))), false) as ok;
-- <<< verify:marketing_platform_staff

-- >>> verify:outreach_filter_stop (owner package 2026-12-07: «طلب إيقاف العرض» and «من أوقفوا العرض: هم فقط» in the contacts filters)
-- Run 20261231_20 BEFORE the deploy that sends the new keys. Before it: f. After it: t.
-- A later re-run of 20261230_10 (outreach_search) puts the old body back: f again — run 20261231_20 again.
-- Docker: supabase/tests/rls/outreach_filter_stop.test.sql
select 'outreach_filter_stop: outreach_search reads optedOutOnly as its own AND (never inside the includeOptedOut clause) and takes replied = stop; still service role only, not definer (run 20261231_20)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, '(f -> ''optedOutOnly'') = ''true''::jsonb') > 0
                    and pg_catalog.strpos(p.prosrc, 'and (not v_only or c.opted_out_at is not null)') > 0
                    and pg_catalog.strpos(p.prosrc, 'where (v_opted or c.opted_out_at is null)') > 0
                    and pg_catalog.strpos(p.prosrc, 'v_replied not in (''stop'', ''video_brochure'', ''call_request'', ''text'')') > 0
                    and not p.prosecdef
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.outreach_search(jsonb, integer, integer, boolean)')), false) as ok;
-- <<< verify:outreach_filter_stop

-- >>> verify:marketing_sign_in_rules (owner reply 2026-12-08, decision 4: a «تسويق» account confirms its mobile by WhatsApp and is held to the device limit whatever the switches say)
-- Run 20270102_10 BEFORE the deploy of the same patch. Before it: f. After it: t.
-- A later re-run of 20261205_10 (phone_otp_gate) or 20261209_40 / 20261215_60 (account_device_gate) puts the old
-- body back: f again — run 20270102_10 again.
-- Docker: supabase/tests/rls/marketing_sign_in_rules.test.sql
select 'marketing_sign_in_rules: phone_otp_gate holds a marketing admin until phone_verified_at (reason marketing), account_device_gate limits it whatever the switch and never exempts it; both still security definer, empty search_path, never anon / authenticated (run 20270102_10)' as check,
       coalesce((select pg_catalog.count(*) = 2
                        and pg_catalog.bool_and(p.prosecdef
                                                and 'search_path=""' = any (p.proconfig)
                                                and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                                                and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                                and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.phone_otp_gate(uuid)'),
                                  to_regprocedure('public.account_device_gate(uuid,text,text,text)'))), false)
       and coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''reason'', ''marketing''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'ps.staff_role = ''marketing''') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.phone_otp_gate(uuid)')), false)
       and coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'or v_marketing)') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), 'if not v_marketing then') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_device_gate(uuid,text,text,text)')), false) as ok;
-- <<< verify:marketing_sign_in_rules

-- >>> verify:lawyer_verified_at_sync (owner reply 2026-12-08, note 1: an approved lawyer's profiles.verified_at is not left empty)
-- Run 20270102_20 any time. Before it: f while a verified lawyer has an empty profiles.verified_at. After it: t.
-- An approval made by the OLD code (before this patch's deploy) after the run leaves a new gap: f again — run it again.
-- Docker: supabase/tests/rls/lawyer_verified_at_sync.test.sql
select 'lawyer_verified_at_sync: no lawyer whose lawyer_profiles.verification_status is verified has an empty profiles.verified_at (run 20270102_20)' as check,
       coalesce((select pg_catalog.count(*) = 0
                   from public.lawyer_profiles lp
                   join public.profiles p on p.id = lp.user_id
                  where lp.verification_status = 'verified'
                    and p.verified_at is null), false) as ok;
-- <<< verify:lawyer_verified_at_sync
-- >>> verify:outreach_retest (owner reply 2026-12-08 note ٤: a super admin's re-test of a template to a TEST number)
-- Run 20270101_10 BEFORE the deploy (the code falls back safely without it). Before it: f. After it: t.
-- A later re-run of 20261230_10 (outreach_claim_next) puts the old body back: f again — run 20270101_10 again.
-- Docker: supabase/tests/rls/outreach_retest.test.sql
select 'outreach_retest: outreach_settings.test_phones (≤ 5, +9665…, CHECK) and outreach_campaigns.retest exist; outreach_claim_next waives «already sent» only for a re-test campaign to a number in test_phones, keeps the opt-out skip; still service role only, not definer (run 20270101_10)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'or (not (c.phone_e164 = any (v_tests))') > 0
                    and pg_catalog.strpos(p.prosrc, 'when coalesce(v_camp.retest, false)') > 0
                    and pg_catalog.strpos(p.prosrc, 'c.opted_out_at is not null') > 0
                    and not p.prosecdef
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                    and exists (select 1 from pg_catalog.pg_attribute a
                                 where a.attrelid = to_regclass('public.outreach_settings') and a.attname = 'test_phones' and not a.attisdropped)
                    and exists (select 1 from pg_catalog.pg_constraint c
                                 where c.conrelid = to_regclass('public.outreach_settings') and c.conname = 'outreach_settings_test_phones_check')
                    and exists (select 1 from pg_catalog.pg_attribute a
                                 where a.attrelid = to_regclass('public.outreach_campaigns') and a.attname = 'retest' and not a.attisdropped)
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.outreach_claim_next(uuid, uuid)')), false) as ok;
-- <<< verify:outreach_retest
-- >>> verify:outreach_auto_reply_media (owner package 2026-12-07 §3 item 2: the auto-reply sends a real video + PDF + the campaign link, per campaign kind; editable triggers)
-- Run 20270101_20 BEFORE the deploy (the code falls back to the old text reply without it). Before it: f. After it: t.
-- Docker: supabase/tests/rls/outreach_auto_reply_media.test.sql (+ outreach_auto_reply_media_rerun.test.sql)
select 'outreach_auto_reply_media: outreach_settings.trigger_keywords (1..30, CHECK) and auto_replies (a non-empty object: founder and library seeded, CHECK) and outreach_campaigns.auto_reply_track (null | founder | library, CHECK) exist (run 20270101_20)' as check,
       coalesce((select (select count(*) from pg_catalog.pg_constraint c
                          where c.conname in ('outreach_settings_trigger_keywords_check', 'outreach_settings_auto_replies_check',
                                              'outreach_campaigns_auto_reply_track_check')) = 3
                    and exists (select 1 from pg_catalog.pg_attribute a
                                 where a.attrelid = to_regclass('public.outreach_campaigns') and a.attname = 'auto_reply_track' and not a.attisdropped)
                    and jsonb_typeof(to_jsonb(s) -> 'auto_replies') = 'object'
                    and (to_jsonb(s) -> 'auto_replies') <> '{}'::jsonb
                    and jsonb_array_length(to_jsonb(s) -> 'trigger_keywords') >= 1
                   from public.outreach_settings s
                  where s.id = 1), false) as ok;
-- <<< verify:outreach_auto_reply_media
-- >>> verify:firm_invite_mp_owner_only (profile review 2026-12-10: a managing_partner invitation by link is the firm owner's alone)
-- Run 20270103_10 any time (the route of the same patch refuses first). Before it: f. After it: t.
-- Docker: supabase/tests/rls/firm_invite_mp_owner_only.test.sql
select 'firm_invite_mp_owner_only: create_firm_team_invitation refuses a managing_partner invitation unless the caller owns the firm; still SECURITY DEFINER, search_path empty, never anon (run 20270103_10)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'only the firm owner may invite a managing partner') > 0
                    and pg_catalog.strpos(p.prosrc, 'fp.owner_user_id = v_uid') > 0
                    and p.prosecdef
                    and p.proconfig @> array['search_path=""']
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.create_firm_team_invitation(uuid, text, text)')), false) as ok;
-- <<< verify:firm_invite_mp_owner_only
-- >>> verify:l27_frozen_identity_release (owner package 12-10, L-27 — REVERSED by owner v3 12-11 / 20270107_40: a freeze keeps the mobile and the licence number)
-- Run 20270105_10 any time (the app words the refused restore either way). Before it: f. After it: t.
-- Since 20270107_40 this entry checks only the column, the trigger and the grants; it no longer asks an open admin
--   freeze to hold a released_identity (a freeze keeps its identifiers now — see l27rev_freeze_keeps_identity).
-- f after 20270107_40: the trigger or a function was dropped — run 20270107_40 again. NEVER re-run 20270105_10 alone:
--   its backfill would release every open admin freeze again.
-- Docker: supabase/tests/rls/l27_frozen_identity_release.test.sql (+ prelude_l27_frozen_before.sql; without 20270107_40)
select 'l27_frozen_identity_release: account_deletion_requests.released_identity exists; trg_account_deletion_requests_identity is enabled; release / reclaim / the trigger function are SECURITY DEFINER, empty search_path, service role only (run 20270107_40)' as check,
       coalesce((select exists (select 1 from pg_catalog.pg_attribute a
                                 where a.attrelid = to_regclass('public.account_deletion_requests')
                                   and a.attname = 'released_identity' and not a.attisdropped)
                    and exists (select 1 from pg_catalog.pg_trigger t
                                 where t.tgrelid = to_regclass('public.account_deletion_requests')
                                   and t.tgname = 'trg_account_deletion_requests_identity'
                                   and not t.tgisinternal and t.tgenabled <> 'D'
                                   and t.tgfoid = to_regprocedure('public.account_deletion_identity_hold()'))
                    and (select pg_catalog.count(*) = 3
                           from pg_catalog.pg_proc p
                          where p.oid in (to_regprocedure('public.account_identity_release(uuid)'),
                                          to_regprocedure('public.account_identity_reclaim(uuid, jsonb)'),
                                          to_regprocedure('public.account_deletion_identity_hold()'))
                            and p.prosecdef
                            and p.proconfig @> array['search_path=""']
                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE'))), false) as ok;
-- <<< verify:l27_frozen_identity_release
-- >>> verify:years_experience_from_signup (review note S2-a: the sign-up experience band reaches lawyer_profiles.years_experience; «٧-١٥ سنة» is 10, not 15)
-- Run 20270106_10 any time (no code changes with it). Before it: f. After it: t.
-- f again after it: the trigger was dropped or disabled, or the mapping changed — run 20270106_10 again.
-- Docker: supabase/tests/rls/years_experience_signup.test.sql
select 'years_experience_from_signup: signup_experience_years maps ٧-١٥ سنة → 10 (and أكثر من ١٥ سنة → 15) by exact match; trg_lawyer_profiles_experience_from_signup is an enabled BEFORE INSERT row trigger on a SECURITY DEFINER function; both functions have an empty search_path and no anon / authenticated EXECUTE (run 20270106_10)' as check,
       coalesce((select p.prosrc ~ '''٧-١٥ سنة''\s+then 10\M'
                    and p.prosrc ~ '''أكثر من ١٥ سنة''\s+then 15\M'
                    and p.prosrc !~* '\mlike\M'
                    and p.proconfig @> array['search_path=""']
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    and exists (select 1 from pg_catalog.pg_proc f
                                 where f.oid = to_regprocedure('public.lawyer_profile_experience_from_signup()')
                                   and f.prosecdef
                                   and f.proconfig @> array['search_path=""']
                                   and not pg_catalog.has_function_privilege('anon', f.oid, 'EXECUTE')
                                   and not pg_catalog.has_function_privilege('authenticated', f.oid, 'EXECUTE'))
                    and exists (select 1 from pg_catalog.pg_trigger t
                                 where t.tgrelid = to_regclass('public.lawyer_profiles')
                                   and t.tgname = 'trg_lawyer_profiles_experience_from_signup'
                                   and not t.tgisinternal and t.tgenabled <> 'D'
                                   and (t.tgtype & 31) = 7
                                   and t.tgfoid = to_regprocedure('public.lawyer_profile_experience_from_signup()'))
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.signup_experience_years(text)')), false) as ok;
-- <<< verify:years_experience_from_signup
-- >>> verify:invoice_seller_snapshot (review note S1-d: a platform tax invoice keeps the seller it was issued with)
-- Run 20270106_20 any time (the code reads the snapshot when there is one, the settings otherwise). Before it: f. After it: t.
-- f again after it: the trigger was dropped or disabled, OR a platform invoice was numbered after the first snapshot
--   without one (the trigger's WARNING «claimed without a seller snapshot»: billing_company could not be read) — find it with
--   select id, receipt_number, paid_at from public.payment_orders where merchant = 'platform' and receipt_number is not null
--     and not (metadata ? 'seller_snapshot') order by paid_at desc limit 20;
-- Docker: supabase/tests/rls/invoice_seller_snapshot.test.sql
select 'invoice_seller_snapshot: trg_payment_orders_seller_snapshot is an enabled BEFORE INSERT OR UPDATE row trigger on a SECURITY DEFINER function with an empty search_path and no anon / authenticated EXECUTE; every platform invoice numbered since the first snapshot carries one (run 20270106_20)' as check,
       coalesce((select p.prosecdef
                    and p.proconfig @> array['search_path=""']
                    and pg_catalog.strpos(p.prosrc, 'seller_snapshot') > 0
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    and exists (select 1 from pg_catalog.pg_trigger t
                                 where t.tgrelid = to_regclass('public.payment_orders')
                                   and t.tgname = 'trg_payment_orders_seller_snapshot'
                                   and not t.tgisinternal and t.tgenabled <> 'D'
                                   and (t.tgtype & 31) = 23
                                   and t.tgfoid = p.oid)
                    and not exists (select 1 from public.payment_orders o
                                     where o.merchant = 'platform' and o.receipt_number is not null
                                       and not (o.metadata ? 'seller_snapshot')
                                       and o.paid_at > (select pg_catalog.min((x.metadata #>> '{seller_snapshot,taken_at}')::timestamptz)
                                                          from public.payment_orders x
                                                         where x.metadata ? 'seller_snapshot'))
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.payment_orders_seller_snapshot()')), false) as ok;
-- <<< verify:invoice_seller_snapshot
-- >>> verify:l27rev_freeze_keeps_identity (owner package v3 12-11, L-27 reversed: an admin freeze keeps the e-mail, the mobile and the licence number reserved; only the permanent delete frees them)
-- Run 20270107_40 any time (the app reads the same columns either way). Before it: f. After it: t,
--   unless a row was skipped by its give-back (a collision — its NOTICE names the request id).
-- f after it: (a) the trigger function releases again (20270105_10 was re-run) or was dropped — run 20270107_40 again; or
--   (b) an open request still holds a released_identity: the frozen account's mobile / licence are not back on it.
--   Find them (ids only): select id, status from public.account_deletion_requests
--     where status in ('requested', 'purging', 'blocked') and released_identity is not null;
--   then the admin's «استعادة» (refused while the collision lasts) or a purge resolves each one.
-- Docker: supabase/tests/rls/l27rev_freeze_keeps_identity.test.sql (+ prelude_l27rev_released.sql)
select 'l27rev_freeze_keeps_identity: account_deletion_identity_hold() no longer calls account_identity_release, still calls account_identity_reclaim, and is the enabled trg_account_deletion_requests_identity; no open request still holds a released_identity (run 20270107_40)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'account_identity_release') = 0
                    and pg_catalog.strpos(p.prosrc, 'account_identity_reclaim') > 0
                    and p.prosecdef
                    and p.proconfig @> array['search_path=""']
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                    and exists (select 1 from pg_catalog.pg_trigger t
                                 where t.tgrelid = to_regclass('public.account_deletion_requests')
                                   and t.tgname = 'trg_account_deletion_requests_identity'
                                   and not t.tgisinternal and t.tgenabled <> 'D'
                                   and t.tgfoid = p.oid)
                    and not exists (select 1 from public.account_deletion_requests r
                                     where r.status in ('requested', 'purging', 'blocked')
                                       and pg_catalog.to_jsonb(r) -> 'released_identity' is not null
                                       and pg_catalog.jsonb_typeof(pg_catalog.to_jsonb(r) -> 'released_identity') <> 'null')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.account_deletion_identity_hold()')), false) as ok;
-- <<< verify:l27rev_freeze_keeps_identity
-- >>> verify:l27rev_admin_frozen_filter (owner L-27 request, kept by v3 12-11: «المجمَّدون» on the admin users list)
-- Run 20270107_40 any time (until it runs, only «المجمَّدون» answers «needs a database update», 503). Before it: f. After it: t.
-- f again after it: admin_user_frozen was dropped or opened to a user role — run 20270107_40 again.
-- Docker: supabase/tests/rls/l27rev_freeze_keeps_identity.test.sql (F1–F2)
select 'l27rev_admin_frozen_filter: admin_user_frozen(profiles) is a STABLE SECURITY DEFINER computed field with an empty search_path over the open deletion requests, no anon / authenticated EXECUTE (run 20270107_40)' as check,
       coalesce((select p.prosecdef
                    and p.provolatile = 's'
                    and p.proconfig @> array['search_path=""']
                    and pg_catalog.strpos(p.prosrc, 'account_deletion_requests') > 0
                    and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                    and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.admin_user_frozen(public.profiles)')), false) as ok;
-- <<< verify:l27rev_admin_frozen_filter
-- >>> verify:brief_check_live — owner package v3 (memo review, «مراجع المذكرات AI وفق قرار المالك»): the memo review is the AI review only
-- Run 20270108_10 before the deploy or with it (the release refuses the team order). Before it: the first check f (brief-check off: the review tab says the review is unavailable). After it: t, t.
-- First check f after it: the run's NOTICE says why nothing was written (no ai_tools row, no brief-check entry, not a JSON object), or an
--   admin set the tool to off / staff since — there is no team order to fall back on: set it live in /dashboard/admin/ai-usage.
-- Second check: the l21 invariant (as quick-answer's) — never live while points_enforcement is off (20270108_10 refuses to write then).
-- Docker: supabase/tests/rls/brief_check_live.test.sql (+ brief_check_live.fixture.sql)
select 'brief_check_live: ai_tools.brief-check.mode is live — the memo review is the AI review only, no team order (run 20270108_10, or /dashboard/admin/ai-usage)' as check,
       coalesce((select ps.value -> 'brief-check' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false) as ok;
select 'brief_check_live: brief-check is never live while points_enforcement is off' as check,
       coalesce((select ps.value -> 'brief-check' ->> 'mode' from public.platform_settings ps where ps.key = 'ai_tools'), 'off') is distinct from 'live'
       or coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) as ok;
-- <<< verify:brief_check_live

-- >>> verify:service_requests_session_insert_guard (review 2026-12-12: a session's own insert into service_requests stores no more than POST /api/v1/service-requests would)
-- Run 20270109_10 any time (the route already writes only rows that pass). Before it: f. After it: t.
-- f again after it: the trigger was dropped or disabled, or the function lost its trusted-role pass, its empty search_path or became SECURITY DEFINER — run 20270109_10 again.
-- Docker: supabase/tests/rls/service_requests_session_insert_guard.test.sql (P1–P10 pass, N1–N19 refused, T trusted roles)
select 'service_requests_session_insert_guard: trg_00_service_requests_session_insert_guard is an enabled BEFORE INSERT row trigger on service_requests, its function SECURITY INVOKER with an empty search_path that lets postgres / service_role / supabase_admin pass (run 20270109_10)' as check,
       coalesce((select t.tgenabled = 'O'
                    and (t.tgtype & 1) = 1
                    and (t.tgtype & 2) = 2
                    and (t.tgtype & 4) = 4
                    and (t.tgtype & 8) = 0
                    and (t.tgtype & 16) = 0
                    and not p.prosecdef
                    and p.proconfig @> array['search_path=""']
                    and pg_catalog.strpos(p.prosrc, '''service_role''') > 0
                    and pg_catalog.strpos(p.prosrc, 'service_requests session insert:') > 0
                   from pg_catalog.pg_trigger t
                   join pg_catalog.pg_proc p on p.oid = t.tgfoid
                  where t.tgrelid = to_regclass('public.service_requests')
                    and t.tgname = 'trg_00_service_requests_session_insert_guard'
                    and not t.tgisinternal), false) as ok;
-- <<< verify:service_requests_session_insert_guard

-- >>> verify:ai_runs_sources_server_only (release 7's G-R1: an individual cannot reach his answers' sources through /rest/v1)
-- Run 20270110_10 AFTER the deploy (the code before it reads these columns with the session). Before it: f. After it: t.
-- f again after it: 20261027_10 or 20261103_31 was re-run and granted them back — run 20270110_10 again.
-- Docker: supabase/tests/rls/ai_runs_sources_server_only.test.sql
select 'ai_runs_sources_server_only: no session reads ai_runs.output / ai_runs.citations or any column of progress_events, the service role reads all three (run 20270110_10)' as check,
       (to_regclass('public.ai_runs') is not null and to_regclass('public.progress_events') is not null
        and not has_column_privilege('authenticated', 'public.ai_runs', 'output', 'SELECT')
        and not has_column_privilege('authenticated', 'public.ai_runs', 'citations', 'SELECT')
        and not has_column_privilege('anon', 'public.ai_runs', 'output', 'SELECT')
        and not has_column_privilege('anon', 'public.ai_runs', 'citations', 'SELECT')
        and not has_any_column_privilege('authenticated', 'public.progress_events', 'SELECT')
        and not has_any_column_privilege('anon', 'public.progress_events', 'SELECT')
        and has_column_privilege('service_role', 'public.ai_runs', 'output', 'SELECT')
        and has_column_privilege('service_role', 'public.ai_runs', 'citations', 'SELECT')
        and has_table_privilege('service_role', 'public.progress_events', 'SELECT')) as ok;
select 'ai_runs_sources_server_only: the owner still reads his run''s status and step (the activity pages and the polls'' other columns)' as check,
       (to_regclass('public.ai_runs') is not null
        and has_column_privilege('authenticated', 'public.ai_runs', 'status', 'SELECT')
        and has_column_privilege('authenticated', 'public.ai_runs', 'progress_step', 'SELECT')) as ok;
-- <<< verify:ai_runs_sources_server_only

-- >>> verify:service_request_ai_context_withdraw (owner v3, 09 item 3: the individual withdraws the AI summary he attached)
-- Run 20270111_10 any time (the route answers «غير متاح الآن» until it does). Before it: f. After it: t.
-- Docker: supabase/tests/rls/service_request_ai_context_withdraw.test.sql
select 'service_request_ai_context_withdraw: withdraw_service_request_ai_context(text) is SECURITY DEFINER with search_path '''', authenticated may run it, anon may not (run 20270111_10)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.withdraw_service_request_ai_context(text)'))
                and has_function_privilege('authenticated', 'public.withdraw_service_request_ai_context(text)', 'EXECUTE')
                and not has_function_privilege('anon', 'public.withdraw_service_request_ai_context(text)', 'EXECUTE'), false) as ok;
-- <<< verify:service_request_ai_context_withdraw

-- >>> verify:owner_ind_ai_365 (owner v6, 13 Dec 2026: the smart plan for individuals is 365 a year before VAT)
-- Run 20270112_10 WITH the deploy (checkout charges the code's 365 from the deploy on; this row is what
-- the admin's subscriptions / revenue / stats read). Before it: f. After it: t.
-- Docker: supabase/tests/rls/owner_ind_ai_365.test.sql
select 'owner_ind_ai_365: ind-ai lists 365 a year (before VAT) and keeps 29 / 79 / 149 (run 20270112_10)' as check,
       exists (select 1 from public.subscription_plans
                where id = 'ind-ai' and price_yearly = 365
                  and price_monthly = 29 and price_quarterly = 79 and price_semiannual = 149) as ok;
-- <<< verify:owner_ind_ai_365
-- >>> verify:seeded_coupons_riyadh_end (owner v6, 13 Dec 2026: NEWCLIENT ends 31 Dec 2027, Riyadh time)
-- Before 20270112_20: f. After it: t. Docker: supabase/tests/rls/coupons_riyadh_end.test.sql
select 'seeded_coupons_riyadh_end: no seeded code ends at 23:59:59 UTC on 31 Dec 2027 (run 20270112_20)' as check,
       not exists (select 1 from public.coupons
                    where code in ('NEWCLIENT', 'NZAMY50')
                      and valid_until = timestamptz '2027-12-31 23:59:59+00') as ok;
-- <<< verify:seeded_coupons_riyadh_end

-- >>> verify:lawyer_no_email_signup (release 18, the optional lawyer e-mail: a lawyer signs up with a mobile and no e-mail)
-- Run 20270113_10 BEFORE the deploy (after 20261208_20 and 20261215_41). Before it: f. After it: t.
-- f again after it: 20261208_20 was re-run and put the old resolver back — run 20270113_10 again.
-- Docker: supabase/tests/rls/lawyer_no_email_signup.test.sql
select 'lawyer_no_email_signup: is_no_email and profiles_no_email_signup are SECURITY DEFINER with an empty search_path, no session may run them; trg_profiles_no_email_signup (BEFORE INSERT on profiles) takes the per-number lock (run 20270113_10)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.is_no_email(text)'),
                                  to_regprocedure('public.profiles_no_email_signup()'))), false)
       and coalesce(exists (select 1 from pg_catalog.pg_trigger tg
                             where tg.tgrelid = 'public.profiles'::regclass and tg.tgname = 'trg_profiles_no_email_signup'
                               and tg.tgenabled <> 'D' and not tg.tgisinternal and (tg.tgtype & 7) = 7
                               and tg.tgfoid = to_regprocedure('public.profiles_no_email_signup()')), false)
       and coalesce(position('pg_advisory_xact_lock' in pg_catalog.pg_get_functiondef(to_regprocedure('public.profiles_no_email_signup()'))) > 0, false) as ok;
select 'lawyer_no_email_signup: phone_sign_in_target also finds the one e-mail-less account holding a mobile unconfirmed, and keeps the exactly-one rule (run 20270113_10)' as check,
       coalesce(position('public.is_no_email(' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_sign_in_target(text)'))) > 0
                and position('''shared''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_sign_in_target(text)'))) > 0
                and position('phone_verified_at is not null' in pg_catalog.pg_get_functiondef(to_regprocedure('public.phone_sign_in_target(text)'))) > 0, false) as ok;
select 'lawyer_no_email_signup: an e-mail-less account cannot change onto a number another account holds — trg_profiles_no_email_phone_change (BEFORE UPDATE row trigger on profiles) runs profiles_no_email_phone_change, SECURITY DEFINER with an empty search_path, no session may run it, per-number lock, 23505 confirmed_phone_taken (run 20270113_10)' as check,
       coalesce((select p.prosecdef
                        and p.proconfig @> array['search_path=""']
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.profiles_no_email_phone_change()')), false)
       and coalesce(exists (select 1 from pg_catalog.pg_trigger tg
                             where tg.tgrelid = 'public.profiles'::regclass and tg.tgname = 'trg_profiles_no_email_phone_change'
                               and tg.tgenabled <> 'D' and not tg.tgisinternal and (tg.tgtype & 19) = 19
                               and tg.tgfoid = to_regprocedure('public.profiles_no_email_phone_change()')), false)
       and coalesce(position('pg_advisory_xact_lock' in pg_catalog.pg_get_functiondef(to_regprocedure('public.profiles_no_email_phone_change()'))) > 0
                and position('confirmed_phone_taken' in pg_catalog.pg_get_functiondef(to_regprocedure('public.profiles_no_email_phone_change()'))) > 0, false) as ok;
-- <<< verify:lawyer_no_email_signup

-- >>> verify:account_email_add (release 18, the «مؤجل» half: an e-mail-less lawyer adds an e-mail later, confirmed by a code)
-- Run 20270113_20 BEFORE the deploy (after 20270113_10). Before it: f. After it: t.
-- Docker: supabase/tests/rls/account_email_add.test.sql
select 'account_email_add: email_add_challenges is server-only — RLS on, no policy, no privilege for anon / authenticated, service_role reads and writes it (run 20270113_20)' as check,
       coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.email_add_challenges'))
                and not exists (select 1 from pg_catalog.pg_policy pol where pol.polrelid = to_regclass('public.email_add_challenges'))
                and not has_table_privilege('anon', to_regclass('public.email_add_challenges'), 'SELECT')
                and not has_table_privilege('authenticated', to_regclass('public.email_add_challenges'), 'SELECT')
                and not has_table_privilege('authenticated', to_regclass('public.email_add_challenges'), 'INSERT')
                and not has_table_privilege('authenticated', to_regclass('public.email_add_challenges'), 'UPDATE')
                and has_table_privilege('service_role', to_regclass('public.email_add_challenges'), 'UPDATE'), false) as ok;
select 'account_email_add: email_add_issue / email_add_verify / email_add_taken are SECURITY DEFINER with an empty search_path, service_role only (run 20270113_20)' as check,
       coalesce((select count(*) = 3
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.email_add_issue(uuid, text, text)'),
                                  to_regprocedure('public.email_add_verify(uuid, text)'),
                                  to_regprocedure('public.email_add_taken(text)'))), false) as ok;
select 'account_email_add: only an e-mail-less account (is_no_email), 3 sends an hour, 10 minutes, 5 attempts, one use (run 20270113_20)' as check,
       coalesce(position('public.is_no_email(' in pg_catalog.pg_get_functiondef(to_regprocedure('public.email_add_issue(uuid, text, text)'))) > 0
                and position('sent_count >= 3' in pg_catalog.pg_get_functiondef(to_regprocedure('public.email_add_issue(uuid, text, text)'))) > 0
                and position('''10 minutes''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.email_add_issue(uuid, text, text)'))) > 0
                and position('public.is_no_email(' in pg_catalog.pg_get_functiondef(to_regprocedure('public.email_add_verify(uuid, text)'))) > 0
                and position('attempts >= 5' in pg_catalog.pg_get_functiondef(to_regprocedure('public.email_add_verify(uuid, text)'))) > 0
                and position('code_hash = null' in pg_catalog.pg_get_functiondef(to_regprocedure('public.email_add_verify(uuid, text)'))) > 0, false) as ok;
-- <<< verify:account_email_add
-- >>> verify:r29_smart_plan_yearly — supabase/tests/rls/r29_smart_plan_yearly.test.sql
-- Release 29 track B (owner v9, 16 Dec 2026: OWN16-09, decision 12): the ind-ai fair use is 60 questions +
-- 5 contracts a SUBSCRIPTION YEAR; the top-up bonus table; the yearly subscriber's discount on a pack.
-- 20270117_10 runs BEFORE the deploy. Before it runs, every check answers ok = false («run …»).
-- It REPLACES the first two checks of verify:l20_ind_ai_fair_use_5 (default 5; 5 / 2 a month), which answer
-- f from then on. Read only.
select 'r29 smart plan: the subscription-year functions are SECURITY DEFINER with an empty search_path, service_role only (run 20270117_10)' as check,
       coalesce((select count(*) = 2
                        and bool_and(p.prosecdef
                                     and p.proconfig @> array['search_path=""']
                                     and not has_function_privilege('anon', p.oid, 'EXECUTE')
                                     and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                                     and has_function_privilege('service_role', p.oid, 'EXECUTE'))
                   from pg_catalog.pg_proc p
                  where p.oid in (to_regprocedure('public.ai_plan_allowance_window(uuid)'),
                                  to_regprocedure('public.ai_plan_allowance_status(uuid)'))), false) as ok;
select 'r29 smart plan: the status defaults to 60 / 5, counts inside ai_plan_allowance_window, and keeps the failed-run rule and the clamp (run 20270117_10)' as check,
       coalesce(position('v_q      int := 60;' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('v_w      int := 5;' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('public.ai_plan_allowance_window(p_user)' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('r.status <> ''failed''' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0
                and position('least(1000, greatest(0,' in pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'))) > 0, false) as ok;
select 'r29 smart plan: every active unexpired ind-ai subscriber has exactly one window, and it holds now() (run 20270117_10)' as check,
       case when to_regprocedure('public.ai_plan_allowance_window(uuid)') is null then false
            else (pg_catalog.xpath('/table/row/ok/text()', pg_catalog.query_to_xml(
              'select not exists (
                 select 1 from (select distinct s.user_id from public.subscriptions s
                                 where s.status = ''active'' and s.plan_id = ''ind-ai''
                                   and (s.current_period_end is null or s.current_period_end > pg_catalog.now())) u
                  where (select count(*) from public.ai_plan_allowance_window(u.user_id) w
                          where w.window_from <= pg_catalog.now() and pg_catalog.now() < w.window_to) <> 1) as ok',
              false, false, '')))[1]::text = 'true' end as ok;
select 'r29 smart plan: ind_ai_fair_use is 60 questions + 5 contracts a year with no monthly keys (run 20270117_10; another number means someone set it by hand)' as check,
       coalesce((select value -> 'questions_per_year' = '60'::jsonb and value -> 'works_per_year' = '5'::jsonb
                        and not (value ? 'questions_per_month') and not (value ? 'works_per_month')
                   from public.platform_settings where key = 'ind_ai_fair_use'), false) as ok;
select 'r29 top-ups: topup_bonus_pct is the owner''s table 0 / 20 / 40 / 50 / 50 / 50 / 50 (run 20270117_10; another number means an admin set it)' as check,
       coalesce((select value = '{"topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50}'::jsonb
                   from public.platform_settings where key = 'topup_bonus_pct'), false) as ok;
select 'r29 top-ups: annual_topup_discount_pct gives the yearly ind-ai subscriber 5 % on 100 and 15 % on 250 (run 20270117_10; another number means an admin set it)' as check,
       coalesce((select value @> '{"ind-ai": {"topup-100": 5, "topup-250": 15}}'::jsonb
                   from public.platform_settings where key = 'annual_topup_discount_pct'), false) as ok;
-- <<< verify:r29_smart_plan_yearly
-- >>> verify:team_phone_gate (owner package v9, OWN16-02: a linked, enabled team member is not asked for a mobile code)
-- Run 20270117_20 any time after 20270116_10. Before it: f. After it: t.
-- A later re-run of 20261205_10 or 20270102_10 (phone_otp_gate) puts the old body back: f again — run 20270117_20 again.
-- Docker: supabase/tests/rls/team_phone_gate.test.sql
select 'team_phone_gate: phone_otp_gate exempts an ENABLED team_controls member (reason team) and still holds a marketing admin; security definer, empty search_path, never anon / authenticated (run 20270117_20)' as check,
       coalesce((select p.prosecdef
                        and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and pg_catalog.strpos(p.prosrc, 'tc.user_id = p_user and tc.enabled') > 0
                        and pg_catalog.strpos(p.prosrc, 'ps.staff_role = ''marketing''') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.phone_otp_gate(uuid)')), false) as ok;
-- <<< verify:team_phone_gate
-- >>> verify:newclient_off (owner package v9: the coupon NEWCLIENT stops)
-- Run 20270117_30 any time. Before it: f. After it: t. An admin who switches the coupon on again turns it f: that is the report.
select 'newclient_off: the coupon NEWCLIENT is not active (run 20270117_30)' as check,
       not exists (select 1 from public.coupons c where pg_catalog.upper(c.code) = 'NEWCLIENT' and c.active is distinct from false) as ok;
-- <<< verify:newclient_off
-- >>> verify:delete_and_ban — supabase/tests/rls/r29_delete_and_ban.test.sql
-- Read-only checks for 20270117_50_delete_and_ban.sql. Every row: ok = t expected.
select '20270117_50 account_bans is server-only: RLS on, no policy, no privilege for anon / authenticated, service_role reads only' as check,
       coalesce((select c.relrowsecurity
                        and not exists (select 1 from pg_policy where polrelid = c.oid)
                        and not has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and not has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and has_table_privilege('service_role', c.oid, 'SELECT')
                        and not has_table_privilege('service_role', c.oid, 'INSERT, UPDATE, DELETE')
                   from pg_class c where c.oid = to_regclass('public.account_bans')), false) as ok
union all
select '20270117_50 the ban functions are SECURITY DEFINER, empty search_path, service_role only',
       (select count(*) = 7 from pg_proc p
         where p.oid in (to_regprocedure('public.account_banned(uuid, text, text)'),
                         to_regprocedure('public.confirmed_phone_taken(uuid, text)'),
                         to_regprocedure('public.account_ban_email_guard()'),
                         to_regprocedure('public.account_ban_licence_guard()'),
                         to_regprocedure('public.signup_identity_held(text, text)'),
                         to_regprocedure('public.account_ban_and_claim(uuid, uuid, text)'),
                         to_regprocedure('public.account_ban_lift(uuid, uuid, text, text)'))
           and p.prosecdef and p.proconfig @> array['search_path=""']
           and not has_function_privilege('anon', p.oid, 'EXECUTE')
           and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
           and has_function_privilege('service_role', p.oid, 'EXECUTE'))
union all
select '20270117_50 the two guards are bound and enabled (auth.users e-mail, lawyer_profiles licence number)',
       (select count(*) = 2 from pg_trigger t
         where t.tgenabled <> 'D'
           and ((t.tgrelid = 'auth.users'::regclass and t.tgname = 'trg_auth_users_account_ban')
             or (t.tgrelid = 'public.lawyer_profiles'::regclass and t.tgname = 'trg_lawyer_profiles_licence_ban')))
union all
select '20270117_50 a banned mobile is refused by the existing mobile rule (confirmed_phone_taken asks account_banned)',
       coalesce(position('account_banned' in (select prosrc from pg_proc
                 where oid = to_regprocedure('public.confirmed_phone_taken(uuid, text)'))) > 0, false);
-- <<< verify:delete_and_ban
-- >>> verify:translation_price — one data row, no test file
-- Read-only check for 20270117_51_translation_price.sql. One row; ok = t expected.
select '20270117_51 translation price' as check,
       not exists (
         select 1 from public.admin_pricing_catalog
          where service_id = 'translation'
            and (base_price = 300
                 or coalesce(metadata ->> 'priceNote', '') ~ '[0-9٠-٩]')
       ) as ok,
       (select string_agg(base_price::text || ' / ' || price_mode || ' / enabled=' || enabled::text, ', ')
          from public.admin_pricing_catalog where service_id = 'translation') as row_now;
-- <<< verify:translation_price
-- >>> verify:refresh_replacements_where (the graph watchdog's replacement refresh runs on the REST path)
-- Run 20270117_60 any time. Before it: f. After it: t. A later re-run of 20261118_10 puts the old body back: f again.
select 'refresh_replacements_where: graph_rag_refresh_replacements deletes with a WHERE (safeupdate refuses it otherwise); empty search_path, service role only (run 20270117_60)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'delete from library_graph.replacement_pairs where true;') > 0
                        and pg_catalog.strpos(p.prosrc, 'delete from library_graph.replacement_pairs;') = 0
                        and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.graph_rag_refresh_replacements()')), false) as ok;
-- <<< verify:refresh_replacements_where
-- >>> verify:staff_permissions (owner package v9, OWN16-02: permissions per staff member)
-- Run 20270118_10 any time. Before it: f. After it: t. Needs 20261019_30 (platform_staff).
-- Docker: supabase/tests/rls/staff_permissions.test.sql
select 'staff_permissions: platform_staff carries extra_actions / revoked_actions behind a closed list that never names a refund, the team, a deletion or view-as; a role change empties them; only the service role writes through the audited function (run 20270118_10)' as check,
       coalesce((select pg_catalog.strpos(d, 'orders.manage') > 0
                        and pg_catalog.strpos(d, 'payments.refund') = 0 and pg_catalog.strpos(d, 'staff.manage') = 0
                        and pg_catalog.strpos(d, 'users.delete') = 0 and pg_catalog.strpos(d, 'users.view_as') = 0
                   from (select pg_catalog.pg_get_constraintdef(c.oid) d from pg_catalog.pg_constraint c
                          where c.conrelid = to_regclass('public.platform_staff') and c.conname = 'platform_staff_permissions_check') x), false)
       and exists (select 1 from pg_catalog.pg_trigger t where t.tgrelid = to_regclass('public.platform_staff')
                    and t.tgname = 'trg_platform_staff_role_resets_permissions' and t.tgenabled <> 'D')
       and coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz)')), false)
       and not pg_catalog.has_table_privilege('authenticated', 'public.platform_staff', 'UPDATE') as ok;
-- <<< verify:staff_permissions
-- >>> verify:team_two_step (owner package v9, OWN16-02: the authenticator app on every team account)
-- Run 20270118_20 after 20270116_10 and before the deploy. Before it: f. After it: t.
-- A later re-run of 20261127_50 puts the old backup-codes body back: f again — run 20270118_20 again.
select 'team_two_step: linking marks the account nezamy_team, every linked account carries the mark, and a linked member may hold backup codes; both functions stay off anon / authenticated (run 20270118_20)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, '{"nezamy_team":true}') > 0 and p.prosecdef
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.team_control_change(uuid, uuid, text, jsonb)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'public.team_controls') > 0 and p.prosecdef
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.admin_mfa_backup_codes_replace(uuid, text[])')), false)
       and not exists (select 1 from public.team_controls tc join auth.users u on u.id = tc.user_id
                        where u.raw_app_meta_data ->> 'nezamy_team' is distinct from 'true') as ok;
-- <<< verify:team_two_step

-- ===== Release 30 (owner package v9, 17–18 Dec 2026) =====
-- Run order: 20270119_10, _20 … _25, _30, _31, _40, _50, _51, _52, _54, _55, _60 before the deploy; _53 AFTER the deploy only.
-- >>> verify:20270119_10_client_business_founder_plans
-- verify r30_founder_plans (20270119_10): read-only. Every line must be t.
select '20270119_10 two campaigns, both configured' as check,
       (select count(*) = 2 and bool_and(s.state <> 'closed') from public.founder_plan_seats() s) as ok
union all
select '20270119_10 counts never pass the capacity',
       (select bool_and(s.active + s.reserved + s.lapsed <= s.capacity) from public.founder_plan_seats() s)
union all
select '20270119_10 the lawyer plan still has its own count',
       (select f.capacity > 0 and f.seats_left >= 0 from public.founder_seat_summary() f)
union all
select '20270119_10 seat functions know the two plans and keep the lawyer rules',
       pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure) like '%founder_plan_reserve%'
       and pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure) like '%not_advocate%'
       and pg_get_functiondef('public.founder_activate(uuid)'::regprocedure) like '%founder_plan_activate%'
       and pg_get_functiondef('public.founder_activate(uuid)'::regprocedure) like '%pending_verification%'
union all
select '20270119_10 the status is kept by paid years only',
       pg_get_functiondef('public.founder_sync_continuity(uuid)'::regprocedure)
         like '%and sub.status in (''active'', ''expired'', ''past_due'', ''cancelled'')%and exists (select 1 from public.payment_orders o where o.id::text = sub.metadata ->> ''order_id'' and o.status = ''paid'');%'
union all
select '20270119_10 plan biz-sm-pro exists', exists (select 1 from public.subscription_plans p where p.id = 'biz-sm-pro' and p.tier = 'pro')
union all
select '20270119_10 the public counter reads the lawyer campaign only',
       to_regprocedure('public.library_counter_real(text)') is null
       or pg_get_functiondef(to_regprocedure('public.library_counter_real(text)')) like '%founder-2026%'
union all
select '20270119_10 office tools read the lawyer campaign only',
       to_regprocedure('public.office_plan_entitled(uuid)') is null
       or pg_get_functiondef(to_regprocedure('public.office_plan_entitled(uuid)')) like '%founder-2026%'
union all
select '20270119_10 storage alert reads the lawyer campaign only',
       to_regprocedure('public.founder_storage_usage()') is null
       or pg_get_functiondef(to_regprocedure('public.founder_storage_usage()')) like '%founder-2026%'
union all
select '20270119_10 service role only',
       not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public'
                      and p.proname in ('founder_grace_days', 'founder_plan_config', 'founder_plan_taken', 'founder_plan_reserve',
                                        'founder_plan_activate', 'founder_plan_seats', 'founder_sync_continuity',
                                        'founder_manual_grant', 'founder_manual_revoke', 'founder_reserve_seat', 'founder_activate')
                      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')))
union all
select '20270119_10 reminders table closed to sessions',
       (select c.relrowsecurity from pg_class c where c.oid = 'public.founder_plan_reminders'::regclass)
       and not has_table_privilege('anon', 'public.founder_plan_reminders', 'SELECT')
       and not has_table_privilege('authenticated', 'public.founder_plan_reminders', 'SELECT');
-- <<< verify:20270119_10_client_business_founder_plans
-- >>> verify:20270119_20_consultations_private
-- verify:consultations_private (owner v9, rule ح٦). Read-only. Before 20270119_20: f. After it: t.
-- A later re-run of 20261206_12 or 20261017_41 puts the old bodies back: f again — run 20270119_20 again.
-- Docker: supabase/tests/rls/r30c_consultations_private.test.sql
select 'consultations_private: a firm consultation is read and changed by its people only; sharing it is for its filer and its lawyer (run 20270119_20)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'sr.type = ''consultation''') > 0 and p.prosecdef
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_visible(text)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'sr.type <> ''consultation''') > 0 and p.prosecdef
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.can_manage_case_team(text)')), false)
       and (select count(*) = 2 from pg_catalog.pg_policies
             where schemaname = 'public' and policyname = 'firm consultation: its people only'
               and permissive = 'RESTRICTIVE' and tablename in ('service_requests', 'consultations')) as ok;
-- <<< verify:20270119_20_consultations_private
-- >>> verify:20270119_21_firm_activity_by_role
-- verify:firm_activity_by_role (owner v9, rule ح٨). Read-only. Before 20270119_21: f. After it: t.
-- Docker: supabase/tests/rls/r30c_firm_activity_by_role.test.sql
select 'firm_activity_by_role: the details of a firm''s log follow the reader''s role (run 20270119_21)' as check,
       exists (select 1 from pg_catalog.pg_policies
                where schemaname = 'public' and tablename = 'activity_events' and permissive = 'RESTRICTIVE'
                  and policyname = 'firm activity: details by role' and cmd = 'SELECT')
       and coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_activity_detail(uuid, uuid, uuid, text)')), false) as ok;
-- <<< verify:20270119_21_firm_activity_by_role
-- >>> verify:20270119_22_trainee_restricted_documents
-- verify:trainee_restricted_documents (owner v9, rule ح٩). Read-only. Before 20270119_22: f. After it: t.
-- Docker: supabase/tests/rls/r30c_trainee_restricted_documents.test.sql
select 'trainee_restricted_documents: a firm trainee reads only his own uploads on a restricted case (run 20270119_22)' as check,
       exists (select 1 from pg_catalog.pg_policies
                where schemaname = 'public' and tablename = 'attachments' and permissive = 'RESTRICTIVE'
                  and policyname = 'restricted case documents: not for a trainee' and cmd = 'SELECT')
       and coalesce((select p.prosecdef and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.trainee_on_restricted_case(text)')), false) as ok;
-- <<< verify:20270119_22_trainee_restricted_documents
-- >>> verify:20270119_23_firm_deadlines_and_court_roles
-- verify:firm_deadlines_and_court_roles (owner v9, rules ح٣ and ح٢٣). Read-only. Before 20270119_23: f. After it: t.
-- Docker: supabase/tests/rls/r30c_firm_deadlines_and_court_roles.test.sql
select 'firm_deadlines_and_court_roles: no-case deadlines to their owner and managers, closing named and limited, court rows by firm role (run 20270119_23)' as check,
       exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'deadlines'
                  and policyname = 'firm deadline: no-case rows' and permissive = 'RESTRICTIVE' and cmd = 'SELECT')
       and (select count(*) = 6 from pg_catalog.pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'
                  and tablename in ('hearings', 'case_stages', 'deadlines') and policyname like 'firm court rows by role (%')
       and exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'public.deadlines'::regclass
                  and tgname = 'trg_10_firm_deadline_status' and not tgisinternal and tgenabled = 'O')
       and coalesce((select not p.prosecdef and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.my_deadlines()')), false) as ok;
-- <<< verify:20270119_23_firm_deadlines_and_court_roles
-- >>> verify:20270119_24_licence_change_review
-- verify:licence_change_review (owner v9, rule ح٥). Read-only. Before 20270119_24: f. After it: t.
-- Docker: supabase/tests/rls/r30c_licence_change_review.test.sql
select 'licence_change_review: a verified lawyer''s new licence number goes back to review, the old one is kept (run 20270119_24)' as check,
       exists (select 1 from pg_catalog.pg_trigger g
                where g.tgrelid = 'public.lawyer_profiles'::regclass and g.tgname = 'trg_lawyer_licence_change_review' and g.tgenabled = 'O')
       and coalesce((select p.prosecdef and p.prosrc like '%licence_history%' from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.lawyer_licence_change_review()')), false) as ok;
-- <<< verify:20270119_24_licence_change_review
-- >>> verify:20270119_25_expense_recharge_kind
-- verify:expense_recharge_kind (owner v9, rule ح٢). Read-only. Before 20270119_25: f. After it: t.
-- Docker: supabase/tests/rls/r30c_expense_recharge_kind.test.sql
select 'expense_recharge_kind: expenses are classified, an unclassified one is never billed, VAT leaves out what was paid in the client''s name (run 20270119_25)' as check,
       exists (select 1 from pg_catalog.pg_trigger g
                where g.tgrelid = 'public.lawyer_expenses'::regclass and g.tgname = 'trg_01_lawyer_expenses_recharge' and g.tgenabled = 'O')
       and coalesce((select p.prosecdef and p.prosrc like '%paid_on_behalf_halalas%'
                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.create_lawyer_invoice_v4(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text,uuid[])')), false)
       and exists (select 1 from information_schema.column_privileges c
                    where c.table_schema = 'public' and c.table_name = 'lawyer_expenses' and c.column_name = 'recharge_kind'
                      and c.grantee = 'authenticated' and c.privilege_type = 'UPDATE')
       and coalesce((select p.prosrc like '%recharge_kind%' from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.finance_row_guard()')), false) as ok;
-- <<< verify:20270119_25_expense_recharge_kind
-- >>> verify:targeted_offers (owner package v9, OWN16-04: an offer or a grant for chosen accounts)
-- Run 20270119_30 any time after 20261201_20. Before it: f. After it: t. Read-only.
select 'targeted_offers: an offer may be for chosen accounts only; offer_targets, offer_target_requests and both functions are server-only; the founder and guest rules still hold (run 20270119_30)' as check,
       coalesce((select pg_catalog.strpos(d, 'accounts') > 0 and pg_catalog.strpos(d, 'provider') > 0 and pg_catalog.strpos(d, 'guest') > 0
                   from (select pg_catalog.pg_get_constraintdef(c.oid) d from pg_catalog.pg_constraint c
                          where c.conrelid = to_regclass('public.offers') and c.conname = 'offers_audience_check') x), false)
       and (select pg_catalog.count(*) = 3 from pg_catalog.pg_constraint c where c.conrelid = to_regclass('public.offers')
             and c.conname in ('offers_accounts_audience_check', 'offers_guest_verification_check', 'offers_founder_audience_check'))
       and coalesce((select r.relrowsecurity from pg_catalog.pg_class r where r.oid = to_regclass('public.offer_targets')), false)
       and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = to_regclass('public.offer_targets'))
       and not coalesce(pg_catalog.has_table_privilege('authenticated', to_regclass('public.offer_targets'), 'SELECT'), true)
       and coalesce((select r.relrowsecurity from pg_catalog.pg_class r where r.oid = to_regclass('public.offer_target_requests')), false)
       and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = to_regclass('public.offer_target_requests'))
       and not coalesce(pg_catalog.has_table_privilege('authenticated', to_regclass('public.offer_target_requests'), 'SELECT'), true)
       and (select pg_catalog.count(*) = 2
                   and pg_catalog.bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
              from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid)'),
                             to_regprocedure('public.offer_target_claim(uuid, uuid, timestamptz)'))) as ok;
-- <<< verify:targeted_offers
-- >>> verify:activity_signals (owner package v9, OWN15-02: the activity label)
-- Run 20270119_31 any time after 20261215_60. Before it: f. After it: t. Read-only.
select 'activity_signals: account_activity_signals(uuid[]) exists, is read-only (stable), security definer with an empty search_path, service role only (run 20270119_31)' as check,
       coalesce((select p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_activity_signals(uuid[])')), false) as ok;
-- <<< verify:activity_signals
-- >>> verify:20270119_40_letterhead_pdf_margins
-- 20270119_40_letterhead_pdf_margins.sql — read-only; every row must be t.
select '20270119_40 margins: both columns are there (integer, nullable)' as label,
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name = 'branding_assets'
           and column_name in ('margin_top_mm', 'margin_bottom_mm')
           and data_type = 'integer' and is_nullable = 'YES') as ok
union all
select '20270119_40 margins: the limits are enforced by the table',
       exists (select 1 from pg_constraint
                where conrelid = 'public.branding_assets'::regclass and conname = 'branding_assets_pdf_margins' and convalidated)
union all
select '20270119_40 margins: sessions cannot write them, guests cannot read them',
       not has_column_privilege('authenticated', 'public.branding_assets', 'margin_top_mm', 'UPDATE')
   and not has_column_privilege('authenticated', 'public.branding_assets', 'margin_bottom_mm', 'UPDATE')
   and not has_column_privilege('anon', 'public.branding_assets', 'margin_top_mm', 'SELECT')
union all
select '20270119_40 margins: RLS is on for branding_assets',
       (select relrowsecurity from pg_class where oid = 'public.branding_assets'::regclass);
-- <<< verify:20270119_40_letterhead_pdf_margins
-- >>> verify:20270119_50_member_consent_all_entities
-- read-only checks for 20270119_50_member_consent_all_entities.sql (label, ok)
select 'r30 G1: the consent guard runs BEFORE INSERT OR UPDATE on the four membership tables (run 20270119_50 again after any re-run of 20260921_03 / 20260922_02)' as check,
       (select count(*) = 4 from pg_catalog.pg_trigger g
         where not g.tgisinternal and g.tgname like 'trg\_%\_members\_invitation\_answer'
           and g.tgtype::int & 4 = 4 and g.tgtype::int & 16 = 16 and g.tgtype::int & 2 = 2) as ok
union all
select 'r30 G1: government_members and ngo_members carry accepted_at',
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name in ('government_members', 'ngo_members') and column_name = 'accepted_at')
union all
select 'r30 G1: no insert / update policy on a membership table admits an administrator''s session',
       (select count(*) = 0 from pg_catalog.pg_policies
         where schemaname = 'public' and tablename in ('firm_members', 'business_members', 'government_members', 'ngo_members')
           and cmd in ('INSERT', 'UPDATE', 'ALL')
           and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin()%')
union all
select 'r30 G1: information - active firm / company members without an acceptance date: '
         || (select count(*) from (select 1 from public.firm_members where status = 'active' and accepted_at is null
                                   union all
                                   select 1 from public.business_members where status = 'active' and accepted_at is null) q)
         || ' (they stay members; always true)',
       true;
-- <<< verify:20270119_50_member_consent_all_entities
-- >>> verify:20270119_51_staff_authenticator_reset
-- read-only checks for 20270119_51_staff_authenticator_reset.sql (label, ok)
select 'r30 M3: staff_authenticator_reset() is security definer, empty search_path, service role only' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.staff_authenticator_reset(uuid,uuid,text)')), false) as ok
union all
select 'r30 M3: is_admin() asks a team-marked account for a verified authenticator (run 20270119_51 again after any re-run of 20261127_50 / 20261230_10)',
       pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'nezamy_team') > 0
       and pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'staff_role = ''marketing''') > 0;
-- <<< verify:20270119_51_staff_authenticator_reset
-- >>> verify:20270119_52_refund_claim_super_admin
-- read-only check for 20270119_52_refund_claim_super_admin.sql (label, ok)
select 'r30 M7 (owner v9 ح٢١): claim_payment_refund admits the super admin only; service role only, empty search_path (run 20270119_52)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and p.prosrc like '%v_role is distinct from ''super_admin''%'
                        and p.prosrc not like '%in (''super_admin'', ''partner_ops'')%'
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.claim_payment_refund(uuid,uuid,text)')), false) as ok;
-- <<< verify:20270119_52_refund_claim_super_admin
-- >>> verify:20270119_53_admin_direct_writes
-- read-only checks for 20270119_53_admin_direct_writes.sql (label, ok)
select 'r30 M4: no session policy on money, entitlements, licences or a panel switch lets an administrator write without public.is_super_admin() (run 20270119_53 again after any re-run of the files that created them)' as check,
       (select count(*) = 0 from pg_catalog.pg_policies p
         where p.schemaname = 'public'
           and p.tablename in ('entitlement_requests', 'invitations', 'lawyer_profiles', 'provider_profiles', 'broadcasts', 'articles',
                               'blog_sections', 'journal_entries', 'journal_issues', 'journal_issue_entries', 'support_tickets',
                               'community_reports', 'library_issue_reports', 'feature_requests', 'contact_messages', 'case_disbursements', 'court_cost_notices')
           and p.cmd in ('ALL', 'INSERT', 'UPDATE', 'DELETE')
           and coalesce(p.qual, '') || coalesce(p.with_check, '') like '%is_admin()%'
           and coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%is_super_admin()%') as ok
union all
select 'r30 M4: the administrators still read invitations, broadcasts, articles and support tickets',
       (select count(*) = 4 from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.cmd = 'SELECT'
           and p.policyname in ('invitations_admin_read', 'broadcasts_admin_read', 'articles_admin_read', 'support_tickets_admin_read'));
-- <<< verify:20270119_53_admin_direct_writes
-- >>> verify:20270119_54_staff_permissions_role_check
-- read-only check for 20270119_54_staff_permissions_role_check.sql (label, ok)
select 'r30 L3: staff_permissions_change also takes the role its lists were computed for; service role only, empty search_path (run 20270119_54)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and p.prosrc like '%v_role is distinct from p_role%' and p.prosrc like '%for update%'
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.staff_permissions_change(uuid,uuid,text,text[],text[],timestamptz,text)')), false) as ok;
-- <<< verify:20270119_54_staff_permissions_role_check
-- >>> verify:20270119_55_entity_full_answers
-- read-only checks for 20270119_55_entity_full_answers.sql (label, ok)
select 'r30 OWN16-23: the three entity tables carry full_answers_verified_at and its guard trigger (run 20270119_55)' as check,
       (select count(*) = 3 from information_schema.columns where table_schema = 'public' and column_name = 'full_answers_verified_at'
          and table_name in ('business_profiles', 'government_profiles', 'ngo_profiles'))
       and (select count(*) = 3 from pg_catalog.pg_trigger where tgname = 'entity_full_answers_guard' and not tgisinternal and tgenabled <> 'D') as ok
union all
select 'r30 OWN16-23: no session may write the mark',
       coalesce((select bool_and(not has_column_privilege(r.role, 'public.' || c.table_name, c.column_name, 'UPDATE')
                                 and not has_column_privilege(r.role, 'public.' || c.table_name, c.column_name, 'INSERT'))
                   from information_schema.columns c, (values ('anon'), ('authenticated')) as r(role)
                  where c.table_schema = 'public' and c.column_name = 'full_answers_verified_at'), false)
union all
select 'r30 OWN16-23: the reader, the state and the switch are service role only with an empty search_path',
       (select count(*) = 3 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.entity_full_answers_of(uuid)'), to_regprocedure('public.entity_full_answers_state(uuid)'),
                         to_regprocedure('public.entity_full_answers_set(uuid,uuid,boolean,text)')));
-- <<< verify:20270119_55_entity_full_answers
-- >>> verify:20270119_60_library_named_seats
-- read-only checks for 20270119_60_library_named_seats.sql (label, ok)
select 'r30 named library seats: library_seats + library_seat_events exist with RLS on and no session access (run 20270119_60)' as check,
       coalesce((select bool_and(c.relrowsecurity) and count(*) = 2 from pg_catalog.pg_class c
                  where c.oid in (to_regclass('public.library_seats'), to_regclass('public.library_seat_events'))), false)
       and coalesce(not has_table_privilege('authenticated', 'public.library_seats', 'SELECT')
                    and not has_table_privilege('anon', 'public.library_seats', 'SELECT')
                    and not has_table_privilege('authenticated', 'public.library_seat_events', 'SELECT')
                    and not has_table_privilege('anon', 'public.library_seat_events', 'SELECT'), false) as ok
union all
select 'r30 named library seats: one row per order slot; a holder''s points pointer is cleared with its lot; no unique index refuses the next period''s seat (re-run 20270119_60)',
       exists (select 1 from pg_catalog.pg_constraint where conname = 'library_seats_order_slot_key')
       and exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = to_regclass('public.library_seats') and c.contype = 'f'
                      and c.confrelid = to_regclass('public.points_lots') and c.confdeltype = 'n')
       and to_regclass('public.library_seats_one_per_person') is null
       and to_regclass('public.library_seats_entity_holder_idx') is not null
union all
select 'r30 named library seats: payment_orders accepts the kind seats and every earlier kind',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''seats''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''membership''') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), '''service''') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = to_regclass('public.payment_orders') and c.conname = 'payment_orders_kind_check'), false)
union all
select 'r30 named library seats: the twelve seat functions are service role only with an empty search_path',
       (select count(*) = 12 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.library_seat_entity_of(uuid)'), to_regprocedure('public.library_seat_managed_entity(uuid)'),
                         to_regprocedure('public.library_seat_holder_ok(text,uuid,uuid)'), to_regprocedure('public.library_seat_holder_gone(text,uuid,uuid)'),
                         to_regprocedure('public.library_seat_active_for(uuid)'), to_regprocedure('public.library_seat_plan_refs(uuid)'),
                         to_regprocedure('public.library_seats_held(text,uuid)'), to_regprocedure('public.library_seat_reserve(uuid)'),
                         to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)'),
                         to_regprocedure('public.library_seat_assign(uuid,uuid,uuid)'), to_regprocedure('public.library_seat_withdraw(uuid,uuid)'),
                         to_regprocedure('public.library_seats_overview(text,uuid)')))
union all
select 'r30 named library seats: no account awaiting deletion is named; a test-mode seat opens the library to test accounts only; positions are seats running now',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_holder_ok(text,uuid,uuid)')), 'account_deletion_requests') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_active_for(uuid)')), 'is_test_account') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_plan_refs(uuid)')), 'is_test_account') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seats_held(text,uuid)')), 's.starts_at <= now()') > 0), false)
union all
select 'r30 named library seats: every change of holder counts unless the previous one left; a renewed bundle carries its holder',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_assign(uuid,uuid,uuid)')), 'library_seat_holder_gone') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)')), '''renewal''') > 0), false)
union all
select 'r30 named library seats: library_access_for still answers admin, exception and type, and a named seat opens it (re-run 20270119_60 after 20261231_10)',
       coalesce((select pg_catalog.strpos(d, 'library_seat_active_for') > 0 and pg_catalog.strpos(d, 'acts_as_platform_staff') > 0
                        and pg_catalog.strpos(d, 'ends_with_subscription') > 0
                   from (select pg_catalog.pg_get_functiondef(to_regprocedure('public.library_access_for(uuid)')) as d) x), false)
union all
select 'r30 named library seats: a refund closes the order''s seats and keeps the l14 grant rule (re-run 20270119_60 after 20261204_20)',
       coalesce((select pg_catalog.strpos(d, 'library_seats') > 0 and pg_catalog.strpos(d, 'o.kind in (''plan'', ''library'')') > 0
                        and pg_catalog.strpos(d, 'set ends_at = greatest(starts_at + interval ''1 second'', now_at)') > 0
                   from (select pg_catalog.pg_get_functiondef(to_regprocedure('public.finish_payment_refund(uuid,text,text)')) as d) x), false);
-- <<< verify:20270119_60_library_named_seats
-- >>> verify:20270120_10_manual_statement_paid_on_behalf
-- verify:manual_statement_paid_on_behalf (owner v9, rule ح٢). Read-only. Before 20270120_10: f. After it: t.
-- Docker: supabase/tests/rls/manual_statement_paid_on_behalf.test.sql
select 'manual_statement_paid_on_behalf: a manual statement keeps what was paid in the client''s name out of the VAT; server only; v3 and v4 still there (run 20270120_10)' as check,
       coalesce((select p.prosecdef
                        and p.prosrc like '%(p_amount_halalas - p_paid_on_behalf_halalas) * vat_rate_bp%'
                        and p.prosrc like '%''paid_on_behalf_halalas'', p_paid_on_behalf_halalas%'
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.create_lawyer_invoice_v5(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text,bigint)')), false)
       and to_regprocedure('public.create_lawyer_invoice_v3(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text)') is not null
       and to_regprocedure('public.create_lawyer_invoice_v4(uuid,text,bigint,text,text,uuid,text,text,text,text,text,text,uuid[])') is not null as ok;
-- <<< verify:20270120_10_manual_statement_paid_on_behalf
-- >>> verify:20270121_20_yearly_topup_discount_pros
-- verify r32_yearly_topup_pros (20270121_20): read-only. Every row must be t. The percents are the admin's to change: only the plans are asked for, and an empty map means he switched the discount off.
select '20270121_20 the yearly discount names the smart plan and the six professional holders, or is switched off' as check,
       coalesce((select pg_catalog.jsonb_typeof(s.value) = 'object'
                    and (s.value = '{}'::jsonb or s.value ?& array['ind-ai', 'lawyer-pro', 'firm-basic', 'lawyer-bundle', 'firm-enterprise', 'lib-annual', 'lawyer-founder-2026'])
                   from public.platform_settings s where s.key = 'annual_topup_discount_pct'), false) as ok
union all
select '20270121_20 every yearly percent is a whole number from 0 to 50',
       coalesce((select pg_catalog.bool_and(pg_catalog.jsonb_typeof(p.value) = 'number' and p.value::text ~ '^[0-9]+$' and p.value::text::numeric <= 50)
                   from public.platform_settings s, pg_catalog.jsonb_each(s.value) plan, pg_catalog.jsonb_each(plan.value) p
                  where s.key = 'annual_topup_discount_pct'), false)
       or exists (select 1 from public.platform_settings s where s.key = 'annual_topup_discount_pct' and s.value = '{}'::jsonb);
-- <<< verify:20270121_20_yearly_topup_discount_pros
-- >>> verify:20270121_30_member_private_space
-- verify:member_private_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270121_30: f. After it: t.
-- A later re-run of 20261126_50 or 20261206_70 puts the old cap bodies back: f again — run 20270121_30 again.
-- Docker: supabase/tests/rls/r32c_member_private_space.test.sql
select 'member_private_space: the case and client limits read the stored scope, and a row on a case with no firm carries no firm (run 20270121_30)' as check,
       (select count(*) = 2 from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.solo_lawyer_case_cap()'), to_regprocedure('public.solo_lawyer_client_cap()'))
           and p.prosecdef and pg_catalog.strpos(p.prosrc, 'office_scope_capped(v_user, v_firm)') > 0)
       and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.office_scope_capped(uuid,uuid)'), 'EXECUTE'), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.office_plan_entitled_self(uuid)'), 'EXECUTE'), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.office_plan_entitled_firm(uuid)'), 'EXECUTE'), false)
       and (select count(distinct g.tgrelid) = 8 from pg_catalog.pg_trigger g
             where g.tgname = 'trg_05_private_case_row' and not g.tgisinternal and g.tgenabled in ('O', 'A')
               and g.tgfoid = to_regprocedure('public.private_case_row_no_firm()'))
       -- a card that changes space meets that space's limit
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.lawyer_clients') and g.tgname = 'trg_solo_lawyer_client_cap' and g.tgenabled in ('O', 'A')
               and pg_catalog.pg_get_triggerdef(g.oid) like '%owner_user_id, firm_id ON%')
       -- an office row is not moved out of it; the firm account's own cases are the office's
       and coalesce((select p.prosecdef and pg_catalog.strpos(p.prosrc, 'office_row_private_case') > 0 and pg_catalog.strpos(p.prosrc, 'firm_account_case(') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.private_case_row_no_firm()')), false)
       and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.firm_account_case(text,uuid)'), 'EXECUTE'), false)
       -- a session asks about itself only
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] and pg_catalog.strpos(p.prosrc, 'office_scope_capped(auth.uid(), p_firm)') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.my_office_scope_locked(uuid)')), false)
       and coalesce(has_function_privilege('authenticated', to_regprocedure('public.my_office_scope_locked(uuid)'), 'EXECUTE'), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.my_office_scope_locked(uuid)'), 'EXECUTE'), false)
       -- a note on a private card is not shared with an office
       and coalesce((select pg_catalog.strpos(p.prosrc, 'c.firm_id = p_firm') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.client_note_scope_ok(uuid,text,uuid)')), false) as ok;
-- <<< verify:20270121_30_member_private_space
-- >>> verify:20270121_31_consultations_management_read
-- verify:consultations_management_read (owner v10, 19 Dec 2026, R30 Q14). Read-only. Before 20270121_31: f. After it: t.
-- A later re-run of one of the files its header names puts an old body back: f again — run 20270121_31 again.
-- Docker: supabase/tests/rls/r32c_consultations_management_read.test.sql and r32c_consultation_children.test.sql
select 'consultations_management_read: the firm account and the managing partner read the firm''s consultations, and only a consultation''s own people change it (run 20270121_31)' as check,
       coalesce((select pg_catalog.strpos(p.prosrc, 'consultation_write_ok() holds the writes') > 0 and p.prosecdef
                        and pg_catalog.strpos(p.prosrc, 'am.status = ''active''') > 0
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_visible(text)')), false)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.consultation_write_ok(text)')), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.consultation_write_ok(text)'), 'EXECUTE'), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'sr.type <> ''consultation''') > 0 from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.can_manage_case_team(text)')), false)
       and (select count(*) = 2 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.can_restrict_case(text)'), to_regprocedure('public.can_supervise_case_records(text)'))
               and p.prosecdef and pg_catalog.strpos(p.prosrc, 'sr.type <> ''consultation''') > 0)
       and (select count(*) = 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'consultations' and cmd = 'UPDATE' and permissive = 'RESTRICTIVE'
               and qual like '%consultation_write_ok%' and with_check like '%consultation_write_ok%')
       and (select count(*) = 14 from pg_catalog.pg_policies
             where schemaname = 'public' and permissive = 'RESTRICTIVE' and with_check like '%consultation_write_ok%'
               and policyname in ('firm consultation: its people write (insert)', 'firm consultation: its people write (update)')
               and tablename in ('tasks', 'hearings', 'deadlines', 'case_stages', 'case_graphs', 'case_tracking_links', 'contracts'))
       and (select count(*) = 2 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.consultation_note_scope_ok(text,text)'), to_regprocedure('public.case_note_scope_ok(text,text,uuid)'))
               and p.prosecdef and pg_catalog.strpos(p.prosrc, 'consultation_write_ok(') > 0)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'firm_account_case(p_request, p_firm)') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.case_note_scope_ok(text,text,uuid)')), false)
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.consultations') and g.tgname = 'trg_00_consultation_firm' and not g.tgisinternal
               and g.tgenabled in ('O', 'A') and g.tgfoid = to_regprocedure('public.guard_consultation_firm()'))
       and (select count(*) = 4 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename in ('canvas_boards', 'case_free_boards')
               and cmd in ('INSERT', 'UPDATE') and permissive = 'PERMISSIVE' and with_check like '%consultation_write_ok%')
       -- what hangs on it through a contract, a deadline or its money
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.contract_write_ok(text)')), false)
       and coalesce(not has_function_privilege('anon', to_regprocedure('public.contract_write_ok(text)'), 'EXECUTE'), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'contract_scope_visible(') > 0 and pg_catalog.strpos(p.prosrc, 'contract_write_ok(') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.can_manage_contract(text)')), false)
       and (select count(*) = 3 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.case_row_scope_ok(text,uuid)'), to_regprocedure('public.trust_target_ok(uuid,text,uuid)'),
                             to_regprocedure('public.can_issue_tracking_link(text)'))
               and p.prosecdef and pg_catalog.strpos(p.prosrc, 'consultation_write_ok(') > 0)
       and (select count(*) = 3 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename in ('time_entries', 'lawyer_expenses', 'client_trust_ledger')
               and cmd = 'UPDATE' and qual like '%consultation_write_ok%' and with_check like '%consultation_write_ok%')
       and (select count(*) = 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'activity_events' and cmd = 'INSERT' and with_check like '%consultation_write_ok%')
       and (select count(*) = 2 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'notification_outbox' and cmd in ('INSERT', 'UPDATE')
               and with_check like '%consultation_write_ok%' and with_check like '%contract_write_ok%')
       and (select count(*) = 2 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'deadlines' and permissive = 'RESTRICTIVE' and with_check like '%contract_write_ok%')
       and (select count(*) = 1 from pg_catalog.pg_policies
             where schemaname = 'public' and tablename = 'deadlines' and policyname = 'firm deadline: no-case rows' and qual like '%contract_scope_visible%') as ok;
-- <<< verify:20270121_31_consultations_management_read
-- >>> verify:20270121_32_court_fees_paid_on_behalf
-- verify:court_fees_paid_on_behalf (owner v10, R30 Q18). Read-only. Before 20270121_32: f. After it: t.
-- Docker: supabase/tests/rls/r32c_court_fees_paid_on_behalf.test.sql
select 'court_fees_paid_on_behalf: court fees are paid in the client''s name by default when the category changes to them, and the default leaves with the category (run 20270121_32)' as check,
       exists (select 1 from pg_catalog.pg_trigger g
                where g.tgrelid = 'public.lawyer_expenses'::regclass and g.tgname = 'trg_01_lawyer_expenses_recharge' and g.tgenabled = 'O')
       and coalesce((select p.prosecdef and p.prosrc like '%R30 Q18%' and p.prosrc like '%expense_unclassified%' and p.prosrc like '%expense_classifier_only%'
                            and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                            and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p
                      where p.oid = to_regprocedure('public.lawyer_expense_recharge_guard()')), false) as ok;
-- <<< verify:20270121_32_court_fees_paid_on_behalf
-- >>> verify:20270121_40_team_member_names
-- read-only check for 20270121_40_team_member_names.sql (label, ok)
select 'r32 D1 (owner v10): no enabled member of the platform team is still named «مستخدم جديد» (run 20270121_40)' as check,
       not exists (select 1
                     from public.team_controls tc
                     join public.profiles p on p.id = tc.user_id
                    where tc.enabled and p.display_name = 'مستخدم جديد') as ok;
-- <<< verify:20270121_40_team_member_names
-- >>> verify:20270121_41_restore_phone_not_banned
-- read-only check for 20270121_41_restore_phone_not_banned.sql (label, ok)
select 'r32 D4 (owner v10): «فك الإيقاف وتوثيق الجوال معًا» refuses a permanently banned account; the team mark is still written; service role only, empty search_path (run 20270121_41)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'public.account_bans') > 0
                        and pg_catalog.strpos(p.prosrc, '{"nezamy_team":true}') > 0
                        and has_function_privilege('service_role', p.oid, 'EXECUTE')
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.team_control_change(uuid,uuid,text,jsonb)')), false) as ok;
-- <<< verify:20270121_41_restore_phone_not_banned
-- >>> verify:20270121_33_client_card_space
-- verify:client_card_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270121_33: f. After it: t.
-- Docker: supabase/tests/rls/r32c_client_card_space.test.sql
select 'client_card_space: the firm and the lawyer of a client card are changed by the server only (run 20270121_33)' as check,
       coalesce((select not p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'new.firm_id is distinct from old.firm_id') > 0
                        and pg_catalog.strpos(p.prosrc, 'new.owner_user_id is distinct from old.owner_user_id') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.guard_client_card_space()')), false)
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.lawyer_clients') and g.tgname = 'trg_00_client_card_space' and not g.tgisinternal
               and g.tgenabled in ('O', 'A') and g.tgfoid = to_regprocedure('public.guard_client_card_space()')
               -- before, for each row, on update, of these two columns
               and g.tgtype = 19
               and (select pg_catalog.array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
                     where a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[])) = array['firm_id', 'owner_user_id'])
       -- a removed firm clears the column as the table's owner
       and coalesce((select pg_catalog.pg_get_userbyid(c.relowner) in ('postgres', 'supabase_admin')
                       from pg_catalog.pg_class c where c.oid = to_regclass('public.lawyer_clients')), false)
       -- the hand-over of a member who leaves writes as its owner; it records a refused move and goes on, so it is asked here
       and coalesce((select p.prosecdef and pg_catalog.pg_get_userbyid(p.proowner) in ('postgres', 'supabase_admin')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.transfer_firm_assets(uuid,uuid,text,boolean)')), false) as ok;
-- <<< verify:20270121_33_client_card_space
-- >>> verify:20270122_10_founder_bank_renewal
-- verify r33_founder_bank_renewal (20270122_10): read-only. Every line must be t.
select '20270122_10 founder_bank_renewal exists, definer, empty search_path' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
                  where p.oid = to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)')), false) as ok
union all
select '20270122_10 founder_bank_renewal: service role only',
       to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)') is not null
       and not has_function_privilege('anon', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')
       and not has_function_privilege('authenticated', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')
       and has_function_privilege('service_role', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')
union all
select '20270122_10 payment_orders accepts source bank_transfer and keeps the old sources',
       exists (select 1 from pg_constraint c where c.conrelid = 'public.payment_orders'::regclass and c.conname = 'payment_orders_source_check'
                 and pg_get_constraintdef(c.oid) like '%bank_transfer%' and pg_get_constraintdef(c.oid) like '%payment_link%'
                 and pg_get_constraintdef(c.oid) like '%checkout%' and pg_get_constraintdef(c.oid) like '%renewal%')
union all
select '20270122_10 a bank reference records one renewal only',
       exists (select 1 from pg_indexes i where i.schemaname = 'public' and i.indexname = 'payment_orders_bank_reference_key'
                 and i.indexdef like 'CREATE UNIQUE INDEX%bank_reference%')
union all
select '20270122_10 the renewal keeps the founder status through founder_sync_continuity',
       to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)') is not null
       and pg_get_functiondef(to_regprocedure('public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)')) like '%founder_sync_continuity%';
-- <<< verify:20270122_10_founder_bank_renewal
-- >>> verify:20270122_11_library_seat_renewal
-- verify r33_seat_renewal (20270122_11): read-only. Every line must be t.
select '20270122_11 the four seat renewal functions are service role only with an empty search_path' as check,
       (select count(*) = 4 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']
                 and has_function_privilege('service_role', p.oid, 'EXECUTE')
                 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                 and not has_function_privilege('anon', p.oid, 'EXECUTE'))
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.library_seat_renewal_of(uuid)'), to_regprocedure('public.library_seat_renewals(text,uuid)'),
                         to_regprocedure('public.library_seat_reserve(uuid)'),
                         to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)'))) as ok
union all
select '20270122_11 one open renewal per library seat',
       exists (select 1 from pg_catalog.pg_indexes i where i.schemaname = 'public' and i.indexname = 'library_seats_renews_key'
                 and i.indexdef like 'CREATE UNIQUE INDEX%renews_seat_id%closed_at IS NULL%')
union all
select '20270122_11 checkout and fulfilment know a renewal (run it again after 20270119_60)',
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_reserve(uuid)')), 'not_renewable') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)')), 'v_renews') > 0), false);
-- <<< verify:20270122_11_library_seat_renewal
-- >>> verify:20270122_12_receipt_provider_share
-- verify r33_receipt_share (20270122_12): read-only. Every line must be t.
select '20270122_12 a receipt''s provider share exists, is never negative and never more than the receipt' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), 'provider_share <= amount') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), 'provider_share >= ') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = to_regclass('public.receipts') and c.conname = 'receipts_provider_share_check'), false) as ok
union all
select '20270122_12 no session reads the share; a client still reads the rest of his own receipt',
       coalesce((select not has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT')
                        and not has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')
                        and has_column_privilege('authenticated', 'public.receipts', 'amount', 'SELECT')
                   from pg_catalog.pg_attribute a
                  where a.attrelid = to_regclass('public.receipts') and a.attname = 'provider_share' and not a.attisdropped), false);
-- <<< verify:20270122_12_receipt_provider_share
-- >>> verify:20270122_13_provider_refund_reason_once
-- verify r33_refund_reason_once (20270122_13): read-only. Every line must be t.
select '20270122_13 a provider refund''s reason is recorded once' as check,
       exists (select 1 from pg_catalog.pg_indexes i where i.schemaname = 'public' and i.indexname = 'admin_audit_refund_reason_once'
                 and i.indexdef like 'CREATE UNIQUE INDEX%(target_id) WHERE %action = ''payment_refund_reason_recorded''%') as ok;
-- <<< verify:20270122_13_provider_refund_reason_once
-- >>> verify:library_export_log (owner v10, B 5.5 / R30 Q22: copies, prints and downloads of the library)
-- Run 20270122_30 any time after 20261031_10. Before it: f, f. After it: t, t. Read-only.
select 'library_export_log: the table exists with RLS on and no policy, service role only, no column that could hold a text, and its rows go with the account (run 20270122_30)' as check,
       coalesce((select c.relrowsecurity
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and pg_catalog.has_table_privilege('service_role', c.oid, 'INSERT')
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.contype = 'f'
                                     and k.confrelid = to_regclass('auth.users') and k.confdeltype = 'c')
                        and (select pg_catalog.array_agg(a.attname::text order by a.attname::text)
                               from pg_catalog.pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)
                            = array['chars', 'first_at', 'hour', 'id', 'items', 'kind', 'last_at', 'ref', 'source', 'times', 'user_id']
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.library_export_log')), false) as ok
union all
select 'library_export_log: library_export_record and library_export_top are security definer with an empty search_path, service role only (run 20270122_30)',
       (select pg_catalog.count(*) = 2
               and coalesce(pg_catalog.bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')), false)
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.library_export_record(uuid,text,text,text,integer,integer)'),
                         to_regprocedure('public.library_export_top(timestamptz,integer)')));
-- <<< verify:library_export_log
-- >>> verify:founder_notes (owner v10, A 2.16 + 2.27 / R30 Q7: «قناة ملاحظات المؤسسين»)
-- Run 20270122_31 any time after 20270119_10. Before it: f, f. After it: t, t. Read-only.
-- («uid()», not «auth.uid()»: production has auth on the search_path, and the policy prints without it.)
select 'founder_notes: both tables have RLS, a session may only read, and the single policy of each is a read of the owner''s own rows (run 20270122_31)' as check,
       (select pg_catalog.count(*) = 2
               and coalesce(pg_catalog.bool_and(c.relrowsecurity
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT')
                        and pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE')
                        and (select pg_catalog.count(*) = 1 and pg_catalog.bool_and(p.polcmd = 'r' and pg_catalog.pg_get_expr(p.polqual, p.polrelid) like '%uid()%')
                               from pg_catalog.pg_policy p where p.polrelid = c.oid)), false)
          from pg_catalog.pg_class c
         where c.oid in (to_regclass('public.founder_notes'), to_regclass('public.founder_note_replies'))) as ok
union all
select 'founder_notes: founder_note_add and founder_note_reply are security definer with an empty search_path, service role only (run 20270122_31)',
       (select pg_catalog.count(*) = 2
               and coalesce(pg_catalog.bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')), false)
          from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.founder_note_add(uuid,text)'), to_regprocedure('public.founder_note_reply(uuid,text)')));
-- <<< verify:founder_notes
-- >>> verify:20270122_40_card_record_space
-- verify:card_record_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270122_40: f. After it: t.
-- Docker: supabase/tests/rls/r33d_card_record_space.test.sql
select 'card_record_space: a case, a consultation, a contract and its parties name a client card of their own space (run 20270122_40)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'v_space is distinct from v_firm') > 0
                        and pg_catalog.strpos(p.prosrc, 'can_access_case_row(v_owner, v_space)') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.card_record_space()')), false)
       -- before, for each row, on insert and update, of the card (and of a party's contract)
       and (select count(*) = 4 from pg_catalog.pg_trigger g
             where g.tgname = 'trg_06_card_record_space' and not g.tgisinternal and g.tgenabled in ('O', 'A')
               and g.tgfoid = to_regprocedure('public.card_record_space()') and g.tgtype = 23
               and g.tgrelid in (to_regclass('public.service_requests'), to_regclass('public.consultations'),
                                 to_regclass('public.contracts'), to_regclass('public.contract_parties'))
               and (select pg_catalog.array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
                     where a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[]))
                   = case when g.tgrelid = to_regclass('public.contract_parties') then array['contract_id', 'lawyer_client_id'] else array['lawyer_client_id'] end) as ok;
-- <<< verify:20270122_40_card_record_space
-- >>> verify:20270122_41_member_rows_space
-- verify:member_rows_space (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270122_41: f. After it: t.
-- A later re-run of 20270121_30 puts the older bodies back: f again — run 20270122_41 again.
-- Docker: supabase/tests/rls/r33d_member_rows_space.test.sql
select 'member_rows_space: a private row takes the office''s firm only with the office''s case, and a removed firm leaves its cards (run 20270122_41)' as check,
       coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and pg_catalog.strpos(p.prosrc, 'private_row_office_space') > 0
                        and pg_catalog.strpos(p.prosrc, 'c.id = v_contract and c.firm_id is null') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and not has_function_privilege('anon', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.private_case_row_no_firm()')), false)
       and (select count(*) = 1 from pg_catalog.pg_trigger g
             where g.tgrelid = to_regclass('public.deadlines') and g.tgname = 'trg_05_private_case_row' and g.tgenabled in ('O', 'A')
               and g.tgfoid = to_regprocedure('public.private_case_row_no_firm()') and g.tgtype = 23
               and (select pg_catalog.array_agg(a.attname::text order by a.attname) from pg_catalog.pg_attribute a
                     where a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[])) = array['case_request_id', 'contract_id', 'firm_id'])
       and coalesce((select p.prosecdef
                        and pg_catalog.strpos(p.prosrc, 'f.id = (v_old ->> ''firm_id'')::uuid') > 0
                        and pg_catalog.strpos(p.prosrc, 'office_scope_capped(v_user, v_firm)') > 0
                        and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.solo_lawyer_client_cap()')), false) as ok;
-- <<< verify:20270122_41_member_rows_space
-- >>> verify:20270122_42_deadline_rules_firm
-- verify:deadline_rules_firm (owner v10, 19 Dec 2026, R30 Q17). Read-only. Before 20270122_42: f. After it: t.
-- Docker: supabase/tests/rls/r33d_deadline_rules_firm.test.sql
select 'deadline_rules_firm: the firm a deadline rule is filed under is the writer''s own (run 20270122_42)' as check,
       (select count(*) = 2 from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename = 'deadline_rules' and p.permissive = 'RESTRICTIVE'
           and p.policyname in ('firm_id is the writer''s firm (insert)', 'firm_id is the writer''s firm (update)')
           and p.cmd in ('INSERT', 'UPDATE') and p.with_check like '%can_write_firm_row(firm_id)%')
       and coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.deadline_rules')), false) as ok;
-- <<< verify:20270122_42_deadline_rules_firm
-- >>> verify:20270122_50_member_removal_returns_work
-- verify:member_removal_returns_work (owner v10, 19 Dec 2026). Read-only. Before 20270122_50: f. After it: t.
-- A later re-run of 20261030_12, 20261125_40, 20270121_30 or 20270122_41 puts older bodies back: f again — run 20270122_50 again.
-- Docker: supabase/tests/rls/r33e_member_removal_returns_work.test.sql
select 'member_removal_returns_work: a member who leaves gives his office work back to the office, whatever its plan (run 20270122_50)' as check,
       (select count(*) = 4 from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.solo_lawyer_case_cap()'), to_regprocedure('public.solo_lawyer_client_cap()'),
                         to_regprocedure('public.transfer_firm_assets(uuid,uuid,text,boolean)'), to_regprocedure('public.check_task_assignee_changes()'))
           and pg_catalog.strpos(p.prosrc, 'nzamy.firm_work_returns') > 0
           and (p.proname = 'check_task_assignee_changes'
                or (p.prosecdef and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE'))))
       and coalesce((select pg_catalog.strpos(p.prosrc, 'office_scope_capped(v_user, v_firm)') > 0
                        and pg_catalog.strpos(p.prosrc, 'f.id = (v_old ->> ''firm_id'')::uuid') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.solo_lawyer_client_cap()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, '''canvas_boards''') > 0 and pg_catalog.strpos(p.prosrc, '''contract_party_national_ids''') > 0
                        and pg_catalog.strpos(p.prosrc, '''payments''') > 0 and pg_catalog.strpos(p.prosrc, '''assignee_user_id'', ''t.firm_id''') > 0
                        and pg_catalog.strpos(p.prosrc, 'firm_court_rows_stay_with_member') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_asset_specs()')), false)
       and coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                        and has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_member_handover(uuid,uuid)')), false) as ok
union all
select 'member_removal_returns_work: the money and letters of an office are open to its people only, its reminders follow the date, and an invitation that ends moves nothing (run 20270122_50)',
       (select count(*) = 7 from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.tablename in ('time_entries', 'lawyer_expenses', 'client_trust_ledger', 'legal_ledger_entries')
           and p.policyname in ('office row: its people only (select)', 'office row: its people only (update)') and p.permissive = 'RESTRICTIVE'
           and pg_catalog.strpos(p.qual, 'is_active_firm_member(firm_id)') > 0)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'public.notification_outbox') > 0 and pg_catalog.strpos(p.prosrc, 'm.accepted_at is not null') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.transfer_firm_assets(uuid,uuid,text,boolean)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'old.accepted_at is not null') > 0 and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.firm_member_removed_transfer()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, '''suspended''') > 0 and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                            and not has_function_privilege('anon', p.oid, 'EXECUTE')
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.leave_firm(uuid)')), false);
-- <<< verify:20270122_50_member_removal_returns_work
-- >>> verify:20270122_51_account_deletion_keeps_records
-- verify:account_deletion_keeps_records (owner v10, 19 Dec 2026). Read-only. Before 20270122_51: f. After it: t.
-- A later re-run of 20261017_30, 20261026_70, 20261126_40 or 20270119_25 puts older bodies back: f again — run 20270122_51 again.
-- Docker: supabase/tests/rls/r33e_account_deletion_keeps_records.test.sql
select 'account_deletion_keeps_records: an account with money or activity records is deleted and the records stay (run 20270122_51)' as check,
       (select count(*) = 2 from pg_catalog.pg_proc p
         where p.oid in (to_regprocedure('public.finance_row_guard()'), to_regprocedure('public.business_delegations_guard_update()'))
           and pg_catalog.strpos(p.prosrc, 'public.row_link_gone(tg_relid, to_jsonb(old), to_jsonb(new))') > 0
           and pg_catalog.strpos(p.prosrc, 'nzamy.account_deletion') > 0)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'a voided row never changes') > 0
                        and pg_catalog.strpos(p.prosrc, 'a trust ledger entry cannot be edited') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.finance_row_guard()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'ACCOUNT_DELETE_ENTITY_OWNER') > 0 and pg_catalog.strpos(p.prosrc, 'ACCOUNT_DELETE_FIRM_ASSETS_LEFT') > 0
                        and pg_catalog.strpos(p.prosrc, '''lawyer_clients''') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_delete_keep_rules()')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'update public.service_requests sr') > 0 and pg_catalog.strpos(p.prosrc, '''businessRole''') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.account_keep_rules(uuid,text)')), false)
       and (select count(*) = 4 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.row_link_gone(oid,jsonb,jsonb)'), to_regprocedure('public.account_keep_rules(uuid,text)'),
                             to_regprocedure('public.account_delete_keep_rules()'), to_regprocedure('public.account_purge_storage_paths(uuid)'))
               and p.prosecdef and p.proconfig @> array['search_path=""']
               and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
               and has_function_privilege('service_role', p.oid, 'EXECUTE')) as ok;
-- <<< verify:20270122_51_account_deletion_keeps_records
-- >>> verify:20270122_52_public_entity_members
-- verify:public_entity_members (owner v10, 19 Dec 2026). Read-only. Before 20270122_52: f. After it: t.
-- Docker: supabase/tests/rls/r33e_public_entity_members.test.sql
select 'public_entity_members: government bodies and associations invite their members; the government plan holds the number of users (run 20270122_52)' as check,
       exists (select 1 from pg_catalog.pg_trigger g join pg_catalog.pg_proc p on p.oid = g.tgfoid
                where g.tgrelid = to_regclass('public.government_members') and g.tgname = 'trg_government_seat_cap' and not g.tgisinternal
                  and g.tgenabled <> 'D' and p.proname = 'government_seat_cap_guard')
       and (select count(*) = 2 from pg_catalog.pg_trigger g
             where g.tgrelid in (to_regclass('public.government_members'), to_regclass('public.ngo_members'))
               and g.tgname in ('trg_government_members_invitation_answer', 'trg_ngo_members_invitation_answer') and not g.tgisinternal and g.tgenabled <> 'D')
       and coalesce((select has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')
                        and p.prosecdef and p.proconfig @> array['search_path=""'] and pg_catalog.strpos(p.prosrc, '''suspended''') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.leave_public_entity(text,uuid)')), false)
       and coalesce((select pg_catalog.strpos(p.prosrc, 'l.starts_at <= now()') > 0
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.government_users_cap(uuid)')), false)
       and (select count(*) = 3 from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.government_users_cap(uuid)'), to_regprocedure('public.public_entity_member_status(text,uuid)'),
                             to_regprocedure('public.government_seat_cap_guard()'))
               and p.prosecdef and p.proconfig @> array['search_path=""']
               and not has_function_privilege('authenticated', p.oid, 'EXECUTE') and not has_function_privilege('anon', p.oid, 'EXECUTE')) as ok;
-- <<< verify:20270122_52_public_entity_members

-- >>> verify:contract_negotiations (owner v10, contracts.html «مفاوض العقود»)
-- Run 20270123_10 any time after 20261202_40. Before it: f, f. After it: t, t. Read-only.
select 'contract_negotiations: the table exists with RLS on and no policy, service role only, and its rows go with the account (run 20270123_10)' as check,
       coalesce((select c.relrowsecurity
                        and not pg_catalog.has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and not pg_catalog.has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE')
                        and pg_catalog.has_table_privilege('service_role', c.oid, 'UPDATE')
                        and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = c.oid)
                        and exists (select 1 from pg_catalog.pg_constraint k where k.conrelid = c.oid and k.contype = 'f'
                                     and k.confrelid = to_regclass('auth.users') and k.confdeltype = 'c')
                   from pg_catalog.pg_class c where c.oid = to_regclass('public.contract_negotiations')), false) as ok
union all
select 'contract_negotiations: the clean-up of old runs also removes a negotiation untouched for as long, service role only (run 20270123_10; again after any re-run of 20261202_40)',
       coalesce((select p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and pg_catalog.strpos(p.prosrc, 'delete from public.contract_negotiations') > 0
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.ai_runs_retention()')), false);
-- <<< verify:contract_negotiations
