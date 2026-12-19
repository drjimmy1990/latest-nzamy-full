-- =============================================================================
-- Migration: 20270121_31_consultations_management_read.sql
--            (verify id: consultations_management_read)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q14): «حساب المكتب والشريك المدير يريان
-- كل استشارات المكتب للإشراف (وتبقى محجوبة بين المحامين الزملاء إلا بإسناد أو
-- إضافة)». This replaces the half of the owner's v9 rule (16 Dec 2026) that
-- kept a firm consultation from the firm account and the managing partner.
--
-- They READ it, with everything recorded on it, as they read a case. Changing
-- it stays with its people: who filed it, its lawyer, a colleague they added,
-- a colleague one of them handed a task on it.
--
--   1. public.case_visible(): the firm account and the active managing partners
--      of the consultation's OWN firm see it. Every other line of 20270119_20
--      is kept word for word; a partner, a colleague, the office roles and
--      another firm are answered as before.
--   2. public.consultation_write_ok(): the people of a firm consultation (the
--      list of 20270119_20). True for anything that is not a firm consultation,
--      so the rules already on a case decide there.
--   3. Every write a reader of the request was let through to now asks (2):
--      consultations UPDATE, the notes (through their two scope rules), tasks,
--      hearings, deadlines, case_stages, case_graphs, tracking links, contracts
--      and the two board tables. The money tables keep the firm's finance
--      rule; rows are deleted by their own writer only, as before.
--   4. public.can_restrict_case() and public.can_supervise_case_records(): the
--      firm account (and, for the first, the managing partner) keep them on a
--      case and do not have them on a consultation.
--
-- Not touched: public.can_manage_case_team() (sharing is for its filer and its
-- lawyer) and a consultation without a firm: a member's personal consultation
-- is read by its client and its lawyer only.
--
-- RUN ORDER: after 20270119_20. Before or after the deploy: without this file
-- the app shows the managers what it showed before. Idempotent.
-- A later re-run of 20270119_20 puts its case_visible() and its consultations
-- policy back; 20261125_40, 20261025_51 and 20261017_41 theirs:
-- run this file again after any of them.
--
-- ROLLBACK: re-run 20270119_20 FIRST (case_visible and the consultations
--   policy; from then on the managers no longer read). Then, if wanted:
--   can_restrict_case() from 20261125_40, can_supervise_case_records() from
--   20261025_51, the two note scope rules from 20261017_41 and the four board
--   policies from 20261126_70 and 20261203_60; drop the policies named "firm
--   consultation: its people write (insert)" / "(update)"; last, drop function
--   public.consultation_write_ok(text).
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ---------------------------------------------------------------------------
-- 1. Who changes a firm consultation
-- ---------------------------------------------------------------------------
create or replace function public.consultation_write_ok(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  -- NULL-safe: with no session every "= auth.uid()" is null and the inner
  -- coalesce answers false for a firm consultation. No such request (or no
  -- request at all) = nothing to protect here: the other rules decide.
  select coalesce((
    select sr.firm_id is null
        or sr.type <> 'consultation'
        or coalesce((
             sr.requester_user_id = auth.uid()
          or sr.assigned_to = auth.uid()
          or exists (select 1
                       from public.case_team_members t
                       join public.firm_members tm
                         on tm.firm_id = t.firm_id and tm.user_id = t.user_id and tm.status = 'active'
                      where t.request_id = sr.id and t.firm_id = sr.firm_id and t.user_id = auth.uid())
          or (not sr.is_restricted
              and exists (select 1
                            from public.tasks tk
                            join public.firm_members am
                              on am.firm_id = sr.firm_id and am.user_id = tk.assignee_user_id and am.status = 'active'
                           where tk.case_request_id = sr.id
                             and tk.assignee_user_id = auth.uid()
                             and tk.owner_user_id in (sr.assigned_to, sr.requester_user_id)))
        ), false)
      from public.service_requests sr
     where sr.id = p_request
  ), true);
$$;

-- A policy calls it as the signed-in caller, and it answers about him alone.
revoke all on function public.consultation_write_ok(text) from public, anon;
grant execute on function public.consultation_write_ok(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Who reads it
-- ---------------------------------------------------------------------------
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
          -- R30 Q14 (19 Dec 2026): the firm account and its managing partners
          -- read a consultation too; consultation_write_ok() holds the writes.
          or exists (select 1 from public.firm_profiles fp
                      where fp.id = sr.firm_id and fp.owner_user_id = auth.uid())
          or exists (select 1 from public.firm_members m
                      where m.firm_id = sr.firm_id and m.user_id = auth.uid()
                        and m.status = 'active' and m.role = 'managing_partner')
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

-- ---------------------------------------------------------------------------
-- 3. The writes
-- ---------------------------------------------------------------------------
drop policy if exists "firm consultation: its people only" on public.consultations;
create policy "firm consultation: its people only" on public.consultations
  as restrictive for update to authenticated
  using (request_id is null or public.consultation_write_ok(request_id))
  with check (request_id is null or public.consultation_write_ok(request_id));

-- The notes: their two scope rules already stand on every write policy of
-- consultation_notes, case_notes and dashboard_notes, so the rule joins them
-- there. Each body below is the one of 20261017_41 with its first line added.
create or replace function public.consultation_note_scope_ok(p_consultation text, p_visibility text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((select c.request_id is null or public.consultation_write_ok(c.request_id)
                     from public.consultations c where c.id = p_consultation), true)
     and case p_visibility
    when 'private' then true
    when 'firm' then
      exists (select 1 from public.consultations c
               where c.id = p_consultation
                 and c.firm_id is not null
                 and exists (select 1 from public.firm_members m
                              where m.firm_id = c.firm_id and m.user_id = auth.uid() and m.status = 'active'))
    else false
  end;
$$;

create or replace function public.case_note_scope_ok(p_request text, p_visibility text, p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.consultation_write_ok(p_request)
     and case p_visibility
    when 'private' then true
    when 'firm' then
      p_firm is not null
      and exists (select 1 from public.firm_members m
                   where m.firm_id = p_firm and m.user_id = auth.uid() and m.status = 'active')
      and coalesce((select sr.firm_id from public.service_requests sr where sr.id = p_request), p_firm) = p_firm
    when 'case_team' then
      exists (select 1 from public.service_requests sr
               where sr.id = p_request
                 and sr.firm_id is not null
                 and sr.firm_id = p_firm
                 and exists (select 1 from public.firm_members m
                              where m.firm_id = sr.firm_id and m.user_id = auth.uid() and m.status = 'active'))
    else false
  end;
$$;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('tasks', 'case_request_id'), ('hearings', 'case_request_id'), ('deadlines', 'case_request_id'),
      ('case_stages', 'case_request_id'), ('case_graphs', 'case_request_id'),
      ('case_tracking_links', 'case_request_id'), ('contracts', 'request_id')
    ) as x(tbl, col)
  loop
    execute pg_catalog.format('drop policy if exists "firm consultation: its people write (insert)" on public.%I', t.tbl);
    execute pg_catalog.format(
      'create policy "firm consultation: its people write (insert)" on public.%I as restrictive for insert to authenticated '
      || 'with check (%I is null or public.consultation_write_ok(%I))', t.tbl, t.col, t.col);
    execute pg_catalog.format('drop policy if exists "firm consultation: its people write (update)" on public.%I', t.tbl);
    execute pg_catalog.format(
      'create policy "firm consultation: its people write (update)" on public.%I as restrictive for update to authenticated '
      || 'using (%I is null or public.consultation_write_ok(%I)) with check (%I is null or public.consultation_write_ok(%I))',
      t.tbl, t.col, t.col, t.col, t.col);
  end loop;
end $$;

-- The two board tables are checked by an exact number of policies, so their own
-- write policies carry the rule instead of a new one beside them.
alter policy "canvas board insertable by owner" on public.canvas_boards
  with check (owner_user_id = auth.uid()
              and (case_request_id is null or public.consultation_write_ok(case_request_id)));
alter policy "canvas board updatable by owner or firm" on public.canvas_boards
  using (public.can_access_case_row(owner_user_id, firm_id)
         and (case_request_id is null or public.consultation_write_ok(case_request_id)))
  with check (public.can_access_case_row(owner_user_id, firm_id)
              and (case_request_id is null or public.consultation_write_ok(case_request_id)));
alter policy "free board: case workers create" on public.case_free_boards
  with check (public.case_board_open(case_request_id) and public.consultation_write_ok(case_request_id)
              and created_by = auth.uid() and updated_by = auth.uid());
alter policy "free board: case workers edit" on public.case_free_boards
  using (public.case_board_open(case_request_id) and public.consultation_write_ok(case_request_id))
  with check (public.case_board_open(case_request_id) and public.consultation_write_ok(case_request_id)
              and updated_by = auth.uid());

-- ---------------------------------------------------------------------------
-- 4. «قضية مقيّدة», and bringing back what was removed
-- ---------------------------------------------------------------------------
create or replace function public.can_restrict_case(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((
    select (sr.type <> 'consultation'
            and exists (select 1 from public.firm_profiles fp
                         where fp.id = sr.firm_id and fp.owner_user_id = auth.uid()))
        or exists (select 1 from public.firm_members m
                    where m.firm_id = sr.firm_id and m.user_id = auth.uid()
                      and m.status = 'active'
                      and ((m.role = 'managing_partner' and sr.type <> 'consultation')
                           or sr.assigned_to = auth.uid()
                           or sr.requester_user_id = auth.uid()))
      from public.service_requests sr
     where sr.id = p_request and sr.firm_id is not null
  ), false);
$$;

create or replace function public.can_supervise_case_records(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_request is not null and auth.uid() is not null and exists (
    select 1
      from public.service_requests sr
     where sr.id = p_request
       and case
             when sr.firm_id is not null then
               (sr.type <> 'consultation'
                and exists (select 1 from public.firm_profiles fp
                             where fp.id = sr.firm_id and fp.owner_user_id = auth.uid()))
               or (sr.assigned_to = auth.uid()
                   and exists (select 1 from public.firm_members m
                                where m.firm_id = sr.firm_id and m.user_id = auth.uid() and m.status = 'active'))
             else
               sr.assigned_to = auth.uid()
               or (sr.requester_user_id = auth.uid()
                   and exists (select 1 from public.profiles p
                                where p.id = auth.uid() and p.user_type in ('lawyer', 'firm')))
           end
  );
$$;

commit;
