-- l26_entity_rows_backfill.test.sql — proves 20261226_10 (owner package of
-- 4 Dec 2026, B6 / B7; batch l26 task 9): a `firm` / `corporate` account
-- whose type an admin set by hand gets its firm_profiles / business_profiles
-- row, exactly once, with the owner membership the dashboards read.
--
--   T1  F1 has exactly one firm_profiles row ('جهة جديدة' / 'New Entity',
--       firm_kind law_firm) and C1 exactly one business_profiles row
--       ('شركة جديدة' / 'New Company') — after TWO runs (no duplicate);
--   T2  the owner memberships the triggers add: F1 active managing_partner of
--       its firm, C1 active owner of its company;
--   T3  F2 / C2 (rows from signup) still have exactly one row, unchanged;
--       L1 (lawyer) and I1 (individual) got no firm / company row;
--   T4  RLS, as the account itself (app_user, auth.uid() = owner): F1 reads its
--       firm and its membership, C1 its company and its membership — what
--       resolveCallerFirm / resolveCallerBusinessScope read;
--   T5  the _verify.sql predicate (l26_entity_rows) reads true, and its info
--       count of skipped members elsewhere is 2 (F3, C3);
--   T6  fix round 1: F3 (an ACTIVE member of F2's firm) and C3 (an ACTIVE
--       member of C2's company) got NO row of their own and keep their
--       membership; C4 (only INVITED to C2's company) got its row.
-- Run 1 prints «firm_profiles inserted 1, business_profiles inserted 2;
-- skipped as active members of another firm 1, of another company 1», run 2
-- «inserted 0, … inserted 0; … 1, … 1» (the log is the proof of the second).
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself) — the
-- business_delegations.test.sql chain up to 20261016_02, then:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_profiles_rls_chain.sql $T/prelude_entity_rls_chain.sql \
--     $M/20260603_phase1_001_profiles.sql $M/20260614_auto_create_role_profiles.sql \
--     $M/20260616_production_readiness_fixes.sql $M/20260616_entities_setup_and_rls_fix.sql \
--     $M/20260617_fix_remaining_rls.sql $M/20260625_fix_rls_recursion.sql \
--     $M/20260821_fix_provider_signup_sub_role.sql $M/20260826_corporate_identity_persisted.sql \
--     $M/20260903_phase2_clients_and_firm_membership.sql \
--     $M/20260906_court_costs_and_firm_profile_fields.sql $M/20260906_phase6_settings_out_of_browser.sql \
--     $M/20260907_phase7_profile_services_reviews.sql \
--     $M/20260914_entity_memberships_and_business_requests.sql \
--     $M/20260921_03_entity_rls_recursion_fix.sql $M/20260922_03_lawyer_provider_column_grants.sql \
--     $M/20261016_02_profiles_members_write_lock.sql \
--     $T/prelude_l26_entity_rows.sql \
--     $M/20261226_10_l26_entity_rows_backfill.sql $M/20261226_10_l26_entity_rows_backfill.sql \
--     <the verify:l26_entity_rows block of _verify.sql> \
--     $T/l26_entity_rows_backfill.test.sql
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20261226_10
-- lines → T1 «F1 has 0 firm_profiles rows».
-- Every assertion RAISES.

\set ON_ERROR_STOP on

-- T1
do $$
declare
  n int;
  r record;
begin
  select count(*) into n from public.firm_profiles where owner_user_id = 'f1000000-0000-0000-0000-0000000000f1';
  if n <> 1 then raise exception 'T1 FAIL: F1 has % firm_profiles rows (expected exactly 1)', n; end if;
  select name_ar, name_en, firm_kind, verification_status into r
    from public.firm_profiles where owner_user_id = 'f1000000-0000-0000-0000-0000000000f1';
  if r.name_ar <> 'جهة جديدة' or r.name_en <> 'New Entity' or r.firm_kind <> 'law_firm' or r.verification_status <> 'pending' then
    raise exception 'T1 FAIL: F1''s firm row is % / % / % / %', r.name_ar, r.name_en, r.firm_kind, r.verification_status;
  end if;
  select count(*) into n from public.business_profiles where owner_user_id = 'c1000000-0000-0000-0000-0000000000c1';
  if n <> 1 then raise exception 'T1 FAIL: C1 has % business_profiles rows (expected exactly 1)', n; end if;
  select company_name_ar, company_name_en, verification_status into r
    from public.business_profiles where owner_user_id = 'c1000000-0000-0000-0000-0000000000c1';
  if r.company_name_ar <> 'شركة جديدة' or r.company_name_en <> 'New Company' or r.verification_status <> 'pending' then
    raise exception 'T1 FAIL: C1''s company row is % / % / %', r.company_name_ar, r.company_name_en, r.verification_status;
  end if;
  raise notice 'T1 PASS: F1 and C1 each have exactly one entity row, with the application''s values, after two runs';
end $$;

-- T2
do $$
declare n int;
begin
  select count(*) into n
    from public.firm_members m join public.firm_profiles f on f.id = m.firm_id
   where f.owner_user_id = 'f1000000-0000-0000-0000-0000000000f1'
     and m.user_id = 'f1000000-0000-0000-0000-0000000000f1'
     and m.role = 'managing_partner' and m.status = 'active';
  if n <> 1 then raise exception 'T2 FAIL: F1 is not the active managing_partner of its firm (% rows)', n; end if;
  select count(*) into n
    from public.business_members m join public.business_profiles b on b.id = m.business_id
   where b.owner_user_id = 'c1000000-0000-0000-0000-0000000000c1'
     and m.user_id = 'c1000000-0000-0000-0000-0000000000c1'
     and m.role = 'owner' and m.status = 'active';
  if n <> 1 then raise exception 'T2 FAIL: C1 is not the active owner of its company (% rows)', n; end if;
  raise notice 'T2 PASS: the owner memberships exist (managing_partner / owner, active)';
end $$;

-- T3
do $$
declare n int;
begin
  select count(*) into n from public.firm_profiles where owner_user_id = 'f2000000-0000-0000-0000-0000000000f2';
  if n <> 1 then raise exception 'T3 FAIL: F2 has % firm rows (expected its 1 from signup)', n; end if;
  select count(*) into n from public.business_profiles where owner_user_id = 'c2000000-0000-0000-0000-0000000000c2';
  if n <> 1 then raise exception 'T3 FAIL: C2 has % company rows (expected its 1 from signup)', n; end if;
  if (select company_name_ar from public.business_profiles where owner_user_id = 'c2000000-0000-0000-0000-0000000000c2') = 'شركة جديدة' then
    raise exception 'T3 FAIL: C2''s signup row was overwritten';
  end if;
  select count(*) into n from public.firm_profiles
   where owner_user_id in ('11000000-0000-0000-0000-0000000000a1', '12000000-0000-0000-0000-0000000000a2');
  if n <> 0 then raise exception 'T3 FAIL: a lawyer / individual got % firm rows', n; end if;
  select count(*) into n from public.business_profiles
   where owner_user_id in ('11000000-0000-0000-0000-0000000000a1', '12000000-0000-0000-0000-0000000000a2');
  if n <> 0 then raise exception 'T3 FAIL: a lawyer / individual got % company rows', n; end if;
  raise notice 'T3 PASS: F2 / C2 keep their one signup row; L1 / I1 untouched';
end $$;

-- T4 — as the account itself, RLS enforced
revoke all on public.firm_profiles, public.firm_members, public.business_profiles, public.business_members from app_user;
grant select on public.firm_profiles, public.firm_members, public.business_profiles, public.business_members to authenticated;
set role app_user;
select set_config('test.uid', 'f1000000-0000-0000-0000-0000000000f1', false);
do $$
declare n int;
begin
  select count(*) into n from public.firm_profiles where owner_user_id = auth.uid();
  if n <> 1 then raise exception 'T4 FAIL: F1 reads % own firm rows under RLS', n; end if;
  select count(*) into n from public.firm_members where user_id = auth.uid() and status = 'active';
  if n <> 1 then raise exception 'T4 FAIL: F1 reads % own active memberships under RLS', n; end if;
  select count(*) into n from public.business_profiles;
  if n <> 0 then raise exception 'T4 FAIL: F1 reads % company rows (none are its own)', n; end if;
  raise notice 'T4 PASS (firm): F1 reads its firm and its membership, and no company';
end $$;
select set_config('test.uid', 'c1000000-0000-0000-0000-0000000000c1', false);
do $$
declare n int;
begin
  select count(*) into n from public.business_profiles where owner_user_id = auth.uid();
  if n <> 1 then raise exception 'T4 FAIL: C1 reads % own company rows under RLS', n; end if;
  select count(*) into n from public.business_members where user_id = auth.uid() and status = 'active';
  if n <> 1 then raise exception 'T4 FAIL: C1 reads % own active memberships under RLS', n; end if;
  select count(*) into n from public.firm_profiles;
  if n <> 0 then raise exception 'T4 FAIL: C1 reads % firm rows (none are its own)', n; end if;
  raise notice 'T4 PASS (company): C1 reads its company and its membership, and no firm';
end $$;
reset role;

-- T5 — the _verify.sql predicate (active members elsewhere excepted) and its info count
do $$
declare n int;
begin
  if not (not exists (select 1 from public.profiles p
                       where (p.user_type = 'firm'
                              and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
                              and not exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active'))
                          or (p.user_type = 'corporate'
                              and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
                              and not exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active')))) then
    raise exception 'T5 FAIL: the verify predicate reads false';
  end if;
  select count(*) into n from public.profiles p
   where (p.user_type = 'firm'
          and not exists (select 1 from public.firm_profiles f where f.owner_user_id = p.id)
          and exists (select 1 from public.firm_members m where m.user_id = p.id and m.status = 'active'))
      or (p.user_type = 'corporate'
          and not exists (select 1 from public.business_profiles b where b.owner_user_id = p.id)
          and exists (select 1 from public.business_members m where m.user_id = p.id and m.status = 'active'));
  if n <> 2 then raise exception 'T5 FAIL: the info row counts % skipped members elsewhere (expected 2: F3, C3)', n; end if;
  raise notice 'T5 PASS: every firm / corporate profile has its row except the 2 active members elsewhere, which the info row counts';
end $$;

-- T6 — fix round 1: never a second, empty firm / company for a member elsewhere
do $$
declare n int;
begin
  select count(*) into n from public.firm_profiles where owner_user_id = 'f3000000-0000-0000-0000-0000000000f3';
  if n <> 0 then raise exception 'T6 FAIL: F3, an active member of F2''s firm, got % firm row(s) of its own', n; end if;
  select count(*) into n
    from public.firm_members m join public.firm_profiles f on f.id = m.firm_id
   where m.user_id = 'f3000000-0000-0000-0000-0000000000f3' and m.status = 'active'
     and f.owner_user_id = 'f2000000-0000-0000-0000-0000000000f2';
  if n <> 1 then raise exception 'T6 FAIL: F3 lost its active membership of F2''s firm'; end if;
  select count(*) into n from public.business_profiles where owner_user_id = 'c3000000-0000-0000-0000-0000000000c3';
  if n <> 0 then raise exception 'T6 FAIL: C3, an active member of C2''s company, got % company row(s) of its own', n; end if;
  select count(*) into n
    from public.business_members m join public.business_profiles b on b.id = m.business_id
   where m.user_id = 'c3000000-0000-0000-0000-0000000000c3' and m.status = 'active'
     and b.owner_user_id = 'c2000000-0000-0000-0000-0000000000c2';
  if n <> 1 then raise exception 'T6 FAIL: C3 lost its active membership of C2''s company'; end if;
  select count(*) into n from public.business_profiles where owner_user_id = 'c4000000-0000-0000-0000-0000000000c4';
  if n <> 1 then raise exception 'T6 FAIL: C4 (only invited elsewhere) has % company rows (expected 1)', n; end if;
  raise notice 'T6 PASS: F3 / C3 (active members elsewhere) got no entity of their own and keep their membership; C4 (invited only) got its row';
end $$;
