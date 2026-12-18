-- =============================================================================
-- Migration: 20270119_20_consultations_private.sql  (verify id: consultations_private)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026, rule ح٦): «استشاراته فقط ما لم توجد مشاركة
-- صريحة أو إسناد واضح». A consultation booked inside a firm (service_requests
-- type 'consultation' with a firm_id, and its consultations row) is read and
-- changed only by
--   * the person who filed it and the lawyer it is assigned to,
--   * a colleague they ADDED to its team (case_team_members), and
--   * a colleague one of them handed a task on it (tasks.assignee_user_id).
-- The rule names no manager, so the firm account and the managing partner are
-- in the same position until somebody shares it with them.
--
--   1. public.case_visible(): a firm consultation now answers like a restricted
--      case with that list. Every table that hangs a row on a request already
--      asks it (notes, hearings, deadlines, tasks, activity, contracts, time,
--      expenses, boards, consultations SELECT…). Every other request keeps the
--      rule of 20261206_12 word for word.
--   2. service_requests SELECT and consultations UPDATE get the same rule.
--   3. public.can_manage_case_team(): on a consultation, sharing is for its
--      filer and its lawyer (the firm account used to be able to add anyone,
--      itself included). Cases are unchanged.
--
-- A consultation without a firm (the market's own) is not touched: only its
-- client and its lawyer read it, as before.
--
-- RUN ORDER: any time after 20261206_12; before or after the deploy. Idempotent.
--
-- ROLLBACK: recreate case_visible() from 20261206_12 and can_manage_case_team()
--   from 20261017_41; drop policy "firm consultation: its people only" on
--   public.service_requests and public.consultations.
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.case_visible(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  -- NULL-safe on purpose: with no session auth.uid() is null, every "= auth.uid()"
  -- is null, and coalesce(..., false) keeps a hidden case hidden.
  select not exists (
    select 1
      from public.service_requests sr
     where sr.id = p_request
       and sr.firm_id is not null
       and (sr.is_restricted or sr.type = 'consultation' or public.firm_case_scoped_member(sr.firm_id))
       and not coalesce((
             sr.requester_user_id = auth.uid()
          or sr.assigned_to = auth.uid()
          or (sr.type <> 'consultation'
              and exists (select 1 from public.firm_profiles fp
                           where fp.id = sr.firm_id and fp.owner_user_id = auth.uid()))
          or (sr.type <> 'consultation'
              and exists (select 1 from public.firm_members m
                           where m.firm_id = sr.firm_id and m.user_id = auth.uid()
                             and m.status = 'active' and m.role = 'managing_partner'))
          or exists (select 1
                       from public.case_team_members t
                       join public.firm_members tm
                         on tm.firm_id = t.firm_id and tm.user_id = t.user_id and tm.status = 'active'
                      where t.request_id = sr.id and t.firm_id = sr.firm_id and t.user_id = auth.uid())
          or public.restricted_case_grant_active(sr.id)
          or (not sr.is_restricted and sr.type <> 'consultation' and (false
              or exists (select 1 from public.hearings h
                          where h.case_request_id = sr.id and h.assignee_user_id = auth.uid())
              or exists (select 1 from public.tasks tk
                          where tk.case_request_id = sr.id and tk.assignee_user_id = auth.uid())))
          -- ح٦: a task on a consultation counts only when its filer or its
          -- lawyer handed it over, and only while the colleague is a member.
          or (not sr.is_restricted and sr.type = 'consultation'
              and exists (select 1
                            from public.tasks tk
                            join public.firm_members am
                              on am.firm_id = sr.firm_id and am.user_id = tk.assignee_user_id and am.status = 'active'
                           where tk.case_request_id = sr.id
                             and tk.assignee_user_id = auth.uid()
                             and tk.owner_user_id in (sr.assigned_to, sr.requester_user_id)))
       ), false)
  );
$$;

create or replace function public.can_manage_case_team(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
      from public.service_requests sr
     where sr.id = p_request
       and sr.firm_id is not null
       and exists (select 1 from public.firm_members m
                    where m.firm_id = sr.firm_id
                      and m.user_id = auth.uid()
                      and m.status  = 'active')
       and (sr.assigned_to = auth.uid()
            or sr.requester_user_id = auth.uid()
            or (sr.type <> 'consultation'
                and exists (select 1 from public.firm_profiles fp
                             where fp.id = sr.firm_id and fp.owner_user_id = auth.uid())))
  );
$$;

drop policy if exists "firm consultation: its people only" on public.service_requests;
create policy "firm consultation: its people only" on public.service_requests
  as restrictive for select to authenticated
  using (firm_id is null or type <> 'consultation' or public.case_visible(id));

drop policy if exists "firm consultation: its people only" on public.consultations;
create policy "firm consultation: its people only" on public.consultations
  as restrictive for update to authenticated
  using (request_id is null or public.case_visible(request_id))
  with check (request_id is null or public.case_visible(request_id));

commit;
