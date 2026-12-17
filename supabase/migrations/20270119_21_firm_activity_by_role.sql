-- =============================================================================
-- Migration: 20270119_21_firm_activity_by_role.sql  (verify id: firm_activity_by_role)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026, rule ح٨): «تقييد التفاصيل حسب الدور (مدير
-- الموارد البشرية لا يطلع على أسرار القضايا أو المالية)».
--
-- A row of activity_events carries the detail (the title of a hearing, the
-- outcome of a stage, the reason of a change), and any active member of the
-- firm could read it. A restrictive SELECT policy now gives a firm's row to:
--   * its owner, its actor, the platform's admins (as before);
--   * the firm account, and the roles that distribute the cases
--     (managing_partner, partner, senior_lawyer);
--   * the firm's other lawyers and consultants, when the row is on a case (the
--     policy «restricted case rows: case team only» still hides a restricted
--     case and a colleague's consultation);
--   * any other role, when the case is assigned to it (firm_case_assigned).
-- The office log page shows everyone else the fact without the detail, from the
-- server (src/lib/activity/firmActivityDetail.ts, the same role lists).
--
-- RUN ORDER: after 20261129_10 (firm_case_assigned). Any time around the
-- deploy. Idempotent.
--
-- ROLLBACK: drop policy "firm activity: details by role" on
--   public.activity_events; drop function public.firm_activity_detail(uuid, uuid, uuid, text).
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.firm_activity_detail(p_firm uuid, p_owner uuid, p_actor uuid, p_case text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_firm is null
      or coalesce(p_owner = auth.uid(), false)
      or coalesce(p_actor = auth.uid(), false)
      or public.is_admin()
      or exists (select 1 from public.firm_profiles fp
                  where fp.id = p_firm and fp.owner_user_id = auth.uid())
      or exists (select 1 from public.firm_members m
                  where m.firm_id = p_firm and m.user_id = auth.uid() and m.status = 'active'
                    and (m.role = any (array['managing_partner', 'partner', 'senior_lawyer'])
                         or (p_case is not null
                             and m.role = any (array['lawyer', 'legal_consultant', 'in_house_counsel', 'external_of_counsel']))
                         or (p_case is not null and public.firm_case_assigned(p_case))));
$$;
revoke all on function public.firm_activity_detail(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.firm_activity_detail(uuid, uuid, uuid, text) to authenticated, service_role;

drop policy if exists "firm activity: details by role" on public.activity_events;
create policy "firm activity: details by role" on public.activity_events
  as restrictive for select to authenticated
  using (public.firm_activity_detail(firm_id, owner_user_id, actor_user_id, case_request_id));

commit;
