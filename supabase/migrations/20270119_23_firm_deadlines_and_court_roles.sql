-- =============================================================================
-- Migration: 20270119_23_firm_deadlines_and_court_roles.sql (verify id: firm_deadlines_and_court_roles)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026)
--   ح٣  «رادار المهل: يرى المسند إليه مهله وما يخصه، والمدير وفق صلاحياته، مع
--       تسجيل من علّم المهلة بالإتمام».
--   ح٢٣ «صلاحيات المكتب على قضايا المكتب فقط؛ والعمل الخاص يتبع استحقاقه الشخصي».
--
--   1. A firm deadline on NO case is read by its owner and the firm's managers
--      (firm account, managing partner, partner, senior lawyer); one kept for a
--      contract, by whoever opens that contract. A deadline on a case stays part
--      of the case: whoever opens the case reads it.
--   2. my_deadlines(): «مهلي» — the caller's own deadlines and those on the
--      cases given to him (firm_case_assigned). SECURITY INVOKER: RLS applies.
--   3. Marking a firm deadline done, cancelled or open again is for its owner,
--      the people given its case, and the managers; metadata.status_by and
--      status_at then always name the person who did it. The re-dating of a
--      stage's computed deadline is untouched.
--   4. Hearings, litigation stages and court deadlines OF A FIRM are written by
--      the firm roles that open «جلسات المكتب» (the list in
--      src/constants/entityRouteAccess.ts). A row of no firm asks nothing here:
--      the member's own licence and plan rule his own work. Contract deadlines
--      are not court rows.
--
-- RUN ORDER: after 20261122_31 and 20261202_80. Any time around the deploy: the
-- application falls back to «my own deadlines» while my_deadlines() is missing.
-- Idempotent. Live values: none read or assumed.
--
-- ROLLBACK
--   drop trigger if exists trg_10_firm_deadline_status on public.deadlines;
--   drop function if exists public.firm_deadline_status_guard();
--   drop policy if exists "firm deadline: no-case rows" on public.deadlines;
--   for each of hearings, case_stages, deadlines: drop policy if exists
--     "firm court rows by role (insert)" / "firm court rows by role (update)";
--   drop function if exists public.my_deadlines();
--   drop function if exists public.firm_court_role_ok(uuid);
--   drop function if exists public.firm_deadline_manager(uuid);
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── helpers ──────────────────────────────────────────────────────────────────
create or replace function public.firm_deadline_manager(p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_firm is not null and (
    exists (select 1 from public.firm_profiles f where f.id = p_firm and f.owner_user_id = auth.uid())
    or exists (select 1 from public.firm_members m
                where m.firm_id = p_firm and m.user_id = auth.uid() and m.status = 'active'
                  and m.role in ('managing_partner', 'partner', 'senior_lawyer')));
$$;
revoke all on function public.firm_deadline_manager(uuid) from public, anon;
grant execute on function public.firm_deadline_manager(uuid) to authenticated, service_role;

create or replace function public.firm_court_role_ok(p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_firm is null
      or exists (select 1 from public.firm_profiles f where f.id = p_firm and f.owner_user_id = auth.uid())
      or not exists (select 1 from public.firm_members m
                      where m.firm_id = p_firm and m.user_id = auth.uid() and m.status = 'active'
                        and m.role not in ('managing_partner', 'partner', 'senior_lawyer', 'lawyer', 'trainee', 'legal_secretary'));
$$;
revoke all on function public.firm_court_role_ok(uuid) from public, anon;
grant execute on function public.firm_court_role_ok(uuid) to authenticated, service_role;

-- ── «مهلي» ───────────────────────────────────────────────────────────────────
create or replace function public.my_deadlines()
returns setof public.deadlines
language sql
stable
security invoker
set search_path to ''
as $$
  select d.*
    from public.deadlines d
   where d.owner_user_id = auth.uid()
      or (d.case_request_id is not null and public.firm_case_assigned(d.case_request_id));
$$;
revoke all on function public.my_deadlines() from public, anon;
grant execute on function public.my_deadlines() to authenticated, service_role;

-- ── reading a firm deadline that is on no case ───────────────────────────────
drop policy if exists "firm deadline: no-case rows" on public.deadlines;
create policy "firm deadline: no-case rows" on public.deadlines
  as restrictive for select to authenticated
  using (
    firm_id is null
    or case_request_id is not null
    or owner_user_id = auth.uid()
    or public.firm_deadline_manager(firm_id)
    or (contract_id is not null and exists (select 1 from public.contracts c where c.id = deadlines.contract_id))
    or public.is_admin()
  );

-- ── who closes a firm deadline, and his name on it ───────────────────────────
create or replace function public.firm_deadline_status_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return new;   -- the reminder job and the service role
  end if;
  if new.status is not distinct from old.status then
    -- the record of who changed the status is written here only
    if (new.metadata -> 'status_by') is distinct from (old.metadata -> 'status_by')
       or (new.metadata -> 'status_at') is distinct from (old.metadata -> 'status_at') then
      new.metadata := (coalesce(new.metadata, '{}'::jsonb) - 'status_by' - 'status_at')
        || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
             'status_by', old.metadata -> 'status_by', 'status_at', old.metadata -> 'status_at'));
    end if;
    return new;
  end if;
  if old.firm_id is not null
     and old.kind is distinct from 'contract'
     and not (new.status = 'cancelled' and old.computed_by_rule and old.stage_id is not null)  -- a corrected stage withdraws its computed deadline
     and old.owner_user_id is distinct from v_uid
     and not public.firm_deadline_manager(old.firm_id)
     and not (old.case_request_id is not null and public.firm_case_assigned(old.case_request_id))
     and not public.is_admin() then
    raise exception using errcode = '42501',
      message = 'يغيّر حالة المهلة صاحبها أو من أُسندت إليه قضيتها أو مدير المكتب.';
  end if;
  new.metadata := coalesce(new.metadata, '{}'::jsonb)
    || pg_catalog.jsonb_build_object('status_by', v_uid, 'status_at', pg_catalog.now());
  return new;
end
$fn$;
revoke all on function public.firm_deadline_status_guard() from public, anon, authenticated;

drop trigger if exists trg_10_firm_deadline_status on public.deadlines;
create trigger trg_10_firm_deadline_status
  before update on public.deadlines
  for each row execute function public.firm_deadline_status_guard();

-- ── the firm's court rows, by role ───────────────────────────────────────────
do $$
declare
  t text;
  v_rule text;
begin
  foreach t in array array['hearings', 'case_stages', 'deadlines'] loop
    v_rule := case when t = 'deadlines' then '(kind = ''contract'' or public.firm_court_role_ok(firm_id))'
                   else 'public.firm_court_role_ok(firm_id)' end;
    execute pg_catalog.format('drop policy if exists "firm court rows by role (insert)" on public.%I', t);
    execute pg_catalog.format('drop policy if exists "firm court rows by role (update)" on public.%I', t);
    execute pg_catalog.format(
      'create policy "firm court rows by role (insert)" on public.%I as restrictive for insert to authenticated with check (%s and public.can_write_firm_row(firm_id))', t, v_rule);
    execute pg_catalog.format(
      'create policy "firm court rows by role (update)" on public.%I as restrictive for update to authenticated using (%s) with check (%s)', t, v_rule, v_rule);
  end loop;
end $$;

commit;
