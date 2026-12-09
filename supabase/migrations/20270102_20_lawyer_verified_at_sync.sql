-- =============================================================================
-- Migration: 20270102_20_lawyer_verified_at_sync.sql   (verify id: lawyer_verified_at_sync)
-- =============================================================================
-- PURPOSE (owner reply of 8 Dec 2026, note 1 item 2): a lawyer the team
-- approved (lawyer_profiles.verification_status = 'verified') could keep
-- profiles.verified_at empty — the approval route wrote only the lawyer row —
-- so the admin users list showed him «pending» while his tools were open.
--
-- THE RULING: one source decides. AI eligibility and every licence gate read
-- lawyer_profiles.verification_status only (src/lib/auth/verifiedProviderRead.ts;
-- libraryAiAccessCopy.test.ts pins that profiles.verified_at is never read
-- there). profiles.verified_at is kept in step: from this patch on, approving a
-- lawyer also stamps it when empty (src/lib/auth/profileVerifiedStamp.ts), and
-- this file stamps the lawyers approved before it.
--
--   * Only an EMPTY profiles.verified_at of a VERIFIED lawyer is set (to the
--     time this file runs — the approval time is not recorded anywhere else).
--   * Nothing is cleared: an account with profiles.verified_at set and a
--     lawyer row not verified (one on production, 2026-12-09) keeps it — that
--     column also carries the admin's own «verified» switch
--     (PATCH /api/v1/admin/users/[id]), a separate decision.
--
-- PRODUCTION FACTS (read-only, 2026-12-09): 4 verified lawyers, 2 of them with
-- an empty profiles.verified_at, 1 account the other way round. This file
-- updates the 2.
--
-- ORDER: any time; the code of the same patch stamps new approvals. An
-- approval made by the OLD code after this file ran leaves a new gap:
-- _verify.sql «verify:lawyer_verified_at_sync» turns f — run this file again.
-- Idempotent; safe to run twice.
--
-- ROLLBACK: none needed (it only fills an empty timestamp that the approval
-- should have written). To undo exactly, clear verified_at for the rows whose
-- verified_at equals this run's time.
--
-- Docker: supabase/tests/rls/lawyer_verified_at_sync.test.sql
-- =============================================================================

set lock_timeout = '5s';

begin;

do $$
begin
  if to_regclass('public.lawyer_profiles') is null then
    raise exception '20270102_20: public.lawyer_profiles missing';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.profiles') and attname = 'verified_at' and not attisdropped) then
    raise exception '20270102_20: profiles.verified_at missing';
  end if;
end
$$;

update public.profiles p
   set verified_at = pg_catalog.now()
  from public.lawyer_profiles lp
 where lp.user_id = p.id
   and lp.verification_status = 'verified'
   and p.verified_at is null;

do $verify$
declare
  n int;
begin
  select pg_catalog.count(*)::int into n
    from public.lawyer_profiles lp
    join public.profiles p on p.id = lp.user_id
   where lp.verification_status = 'verified'
     and p.verified_at is null;
  if n > 0 then
    raise exception '20270102_20 self-check failed: % verified lawyer(s) still have an empty profiles.verified_at', n;
  end if;
  raise notice '20270102_20 lawyer_verified_at_sync verify: OK';
end
$verify$;

commit;
