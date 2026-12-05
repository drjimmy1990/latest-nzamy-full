-- =============================================================================
-- Migration: 20261226_10_l26_entity_rows_backfill.sql   (verify id: l26_entity_rows)
-- =============================================================================
-- PURPOSE (owner package of 4 Dec 2026, items B6 / B7; batch l26, task 9)
--
--   The owner saw 403/404 on the company dashboard (/dashboard/business/team,
--   /delegations, /company) and on the firm dashboard. Cause: an admin who
--   changed an account's type to `firm` / `corporate` (PATCH
--   /api/v1/admin/users/[id]) wrote profiles.user_type alone, so the account
--   had no firm_profiles / business_profiles row, and every "the caller's
--   firm / company" lookup (resolveCallerFirm, resolveCallerBusinessScope)
--   answered «none». The l26 deploy makes the admin route create the row; this
--   file creates the rows that are already missing:
--
--     profiles.user_type = 'firm'      and no firm_profiles row     (owner_user_id)
--       → one firm_profiles row     (name_ar 'جهة جديدة', name_en 'New Entity')
--     profiles.user_type = 'corporate' and no business_profiles row (owner_user_id)
--       → one business_profiles row (company_name_ar 'شركة جديدة', company_name_en 'New Company')
--
--   The values are the application's own (src/lib/auth/accountTypeClaim.ts,
--   SECTOR_ROW_BY_USER_TYPE — the onboarding claim and the admin type change
--   insert exactly these; accountTypeClaim.test.ts pins that this file agrees).
--   Every other column takes its default (verification 'pending', firm size
--   'small', company service_model 'internal', …). The account fills in its
--   real name from its own settings page.
--
--   The inserts fire the tables' own triggers, as any insert does:
--     * trg_firm_profiles_owner_membership (20260903) — the owner becomes the
--       firm's active managing_partner (firm_members);
--     * trg_business_profiles_owner_membership (20260914) — the owner becomes
--       the company's active owner (business_members);
--     * trg_firm_profiles_kind_from_signup (20261126_50) — firm_kind from the
--       signup metadata ('law_firm' otherwise); kind_guard passes (not a
--       session role); the seat cap holds one seat of an empty firm.
--   Those member rows are what RLS and the dashboards read.
--
--   SKIPPED (fix round 1, controller ruling — data safety): an account that
--   owns no row but is an ACTIVE member of another firm (firm_members) /
--   company (business_members) gets nothing. resolveCallerFirm /
--   resolveCallerBusinessScope prefer an OWNED row, so an empty firm / company
--   made for it would switch its whole dashboard away from the one it works
--   in. The account-type converter refuses the same (20261206_80, blocker
--   `firm_membership`), and so does the admin PATCH from l26 on. Same kind
--   only: a firm account is checked against firm_members, a corporate account
--   against business_members. The NOTICE counts them (no ids); an admin
--   decides each by hand (end the membership, or change the type back).
--
--   Idempotent: `where not exists` per owner (neither table has a unique
--   index on owner_user_id, so an upsert would have nothing to conflict on).
--   A second run inserts 0; a database with nothing missing is a no-op. The
--   two entity tables and their two member tables are locked (SHARE ROW
--   EXCLUSIVE, 10 s timeout) for the few milliseconds of the two inserts, so a
--   signup, a claim or an invitation answer cannot add the same owner's row or
--   a membership between the check and the insert.
--   Prints the rows inserted and skipped per table, then verifies.
--
-- Task 0's Q2 counts these accounts. The file ships whatever the count: at 0
-- it inserts nothing.
--
-- RUN: any time (before or after the l26 deploy; after it, no new ones appear).
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261226_10_l26_entity_rows_backfill.sql
-- Expected:
--   NOTICE  20261226_10: firm_profiles inserted N, business_profiles inserted M; skipped as active members of another firm S1, of another company S2
--     (N + M + S1 + S2 = Q2's count; a re-run: «inserted 0, … inserted 0», the same S1 / S2)
--   NOTICE  l26_entity_rows 20261226_10 verify: OK — every firm / corporate profile has its entity row, except S active members elsewhere (skipped on purpose)
--   then one row (migration, ok = t).
--
-- Docker proof: supabase/tests/rls/l26_entity_rows_backfill.test.sql (chain in
-- its header: two runs, the second inserting 0; an active member of another
-- company skipped and counted; owner memberships; RLS reads as the owner;
-- other account types untouched; a negative control).
--
-- ROLLBACK: none. The rows are the accounts' normal rows (the ones signup
-- makes); deleting them brings the 403/404 back.
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.profiles') is null
     or to_regclass('public.firm_profiles') is null
     or to_regclass('public.business_profiles') is null
     or to_regclass('public.firm_members') is null
     or to_regclass('public.business_members') is null then
    raise exception '20261226_10: public.profiles, firm_profiles, business_profiles, firm_members or business_members is missing';
  end if;
end
$pre$;

lock table public.firm_profiles, public.business_profiles, public.firm_members, public.business_members
  in share row exclusive mode;

-- ── 1. The missing rows ──────────────────────────────────────────────────────
do $fill$
declare
  v_firms             int;
  v_companies         int;
  v_firms_skipped     int;
  v_companies_skipped int;
begin
  insert into public.firm_profiles (owner_user_id, name_ar, name_en)
  select p.id, 'جهة جديدة', 'New Entity'
    from public.profiles p
   where p.user_type = 'firm'
     and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
     and not exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active');
  get diagnostics v_firms = row_count;

  insert into public.business_profiles (owner_user_id, company_name_ar, company_name_en)
  select p.id, 'شركة جديدة', 'New Company'
    from public.profiles p
   where p.user_type = 'corporate'
     and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
     and not exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active');
  get diagnostics v_companies = row_count;

  -- what is left without a row after the inserts is exactly what was skipped
  select count(*) into v_firms_skipped
    from public.profiles p
   where p.user_type = 'firm'
     and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
     and exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active');
  select count(*) into v_companies_skipped
    from public.profiles p
   where p.user_type = 'corporate'
     and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
     and exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active');

  raise notice '20261226_10: firm_profiles inserted %, business_profiles inserted %; skipped as active members of another firm %, of another company %',
    v_firms, v_companies, v_firms_skipped, v_companies_skipped;
end
$fill$;

-- ── 2. Verify ────────────────────────────────────────────────────────────────
-- Every firm / corporate profile has its row, except the active members of
-- another firm / company skipped above on purpose.
do $verify$
declare
  v_left    int;
  v_skipped int;
begin
  select count(*) into v_left
    from public.profiles p
   where (p.user_type = 'firm'
          and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
          and not exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active'))
      or (p.user_type = 'corporate'
          and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
          and not exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active'));
  if v_left <> 0 then
    raise exception 'l26_entity_rows 20261226_10 verify: % firm / corporate profile(s) still without their entity row', v_left;
  end if;
  select count(*) into v_skipped
    from public.profiles p
   where (p.user_type = 'firm'
          and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id))
      or (p.user_type = 'corporate'
          and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id));
  raise notice 'l26_entity_rows 20261226_10 verify: OK — every firm / corporate profile has its entity row, except % active member(s) elsewhere (skipped on purpose)', v_skipped;
end
$verify$;

commit;

select '20261226_10 l26 entity rows: no firm / corporate profile without its firm_profiles / business_profiles row (active members of another firm / company excepted)' as migration,
       not exists (select 1 from public.profiles p
                    where (p.user_type = 'firm'
                           and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
                           and not exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active'))
                       or (p.user_type = 'corporate'
                           and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
                           and not exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active'))) as ok;
