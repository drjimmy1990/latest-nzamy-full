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
--      and the two board tables. Rows of these are deleted by their own writer
--      only, as before.
--      What hangs on it through another row asks (2) of the consultation
--      behind that row: a contract's parties, obligations, payments and
--      versions (through can_manage_contract: insert, update and delete, and
--      only by somebody who reads the contract), a contract's date on the
--      radar, and the reminders of a deadline.
--      So do its money and its correspondence: time, expenses, trust money and
--      ledger entries, and an activity line. On a case the firm's finance
--      roles keep every rule they had.
--   4. public.can_restrict_case() and public.can_supervise_case_records(): the
--      firm account (and, for the first, the managing partner) keep them on a
--      case and do not have them on a consultation.
--   5. public.case_note_scope_ok(): a note on a case with no firm is not shared
--      with an office (R30 Q17). Needs public.firm_account_case (20270121_30).
--   6. A session does not change the firm of a consultation, as it does not
--      change the firm of a request: the server sets it.
--
-- Not touched: public.can_manage_case_team() (sharing is for its filer and its
-- lawyer) and a consultation without a firm: a member's personal consultation
-- is read by its client and its lawyer only.
--
-- RUN ORDER: THE CODE FIRST, then 20270121_30, then this file. The code that
-- was live before release 32 checks an assignment by whether the row can be
-- read, and this file makes the managers read: it must not run under that code.
-- Until this file runs, the new code shows the managers what they saw before.
-- Idempotent.
-- A later re-run of an older file puts its own body back: 20260905 phase 3,
-- 20261017_41, 20261025_30, _31, _32 and _51, 20261125_40, 20261126_40,
-- 20261206_13, 20270119_20 and 20270119_23. Run this file again after any.
--
-- ROLLBACK: re-run 20270119_20 FIRST (case_visible and the consultations
--   policy; from then on the managers no longer read). Then, if wanted:
--   can_restrict_case() from 20261125_40, can_supervise_case_records() from
--   20261025_51, the two note scope rules from 20261017_41 and the four board
--   policies from 20261126_70 and 20261203_60; drop the policies named "firm
--   consultation: its people write (insert)" / "(update)"; from section 5, put
--   back can_manage_contract() (20260905 phase 3), case_row_scope_ok()
--   (20261025_31), trust_target_ok() and the three money UPDATE policies
--   (20261126_40), can_issue_tracking_link() (20261025_32), the two outbox
--   policies (20260904 phase 5, 20261025_30), "activity insertable by actor"
--   (20261206_13) and "firm deadline: no-case rows" (20270119_23); drop trigger
--   trg_00_consultation_firm on public.consultations and function
--   public.guard_consultation_firm(); last, drop functions
--   public.contract_write_ok(text), public.consultation_write_ok(text).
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
      -- R30 Q17: a note on no case is its writer's to share; one on a case is
      -- shared with the case's own firm only, and a case with none has none
      -- (the firm account's own cases are the office's).
      and (p_request is null
           or exists (select 1 from public.service_requests sr where sr.id = p_request and sr.firm_id = p_firm)
           or public.firm_account_case(p_request, p_firm))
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
      ('tasks', 'case_request_id'), ('hearings', 'case_request_id'),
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

-- ---------------------------------------------------------------------------
-- 5. What hangs on it through another row
-- ---------------------------------------------------------------------------
-- A contract with no request, or on a case, is nothing to protect here.
create or replace function public.contract_write_ok(p_contract text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce((select c.request_id is null or public.consultation_write_ok(c.request_id)
                     from public.contracts c where c.id = p_contract), true);
$$;
revoke all on function public.contract_write_ok(text) from public, anon;
grant execute on function public.contract_write_ok(text) to authenticated, service_role;

-- Every write policy of contract_parties, contract_obligations,
-- contract_payments and contract_versions asks this one. Its first rule is
-- 20260905's; the second keeps a member from writing into a contract he does
-- not read, the third is the consultation's.
create or replace function public.can_manage_contract(p_contract text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.contracts c
     where c.id = p_contract
       and public.can_access_case_row(c.owner_user_id, c.firm_id))
     and public.contract_scope_visible(p_contract)
     and public.contract_write_ok(p_contract);
$$;

-- legal_ledger_entries, time_entries, lawyer_expenses (through
-- finance_target_ok) and the tracking links ask this one on insert, and on an
-- edit by the row's writer.
create or replace function public.case_row_scope_ok(p_request text, p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.case_worker_ok(p_request, auth.uid())
     and public.consultation_write_ok(p_request)
     and exists (select 1 from public.service_requests sr
                  where sr.id = p_request
                    and sr.firm_id is not distinct from p_firm);
$$;

create or replace function public.trust_target_ok(p_client uuid, p_case text, p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select auth.uid() is not null and p_client is not null
     and (p_case is null or public.consultation_write_ok(p_case))
     and exists (
       select 1 from public.lawyer_clients c
        where c.id = p_client
          and c.firm_id is not distinct from p_firm
          and (c.owner_user_id = auth.uid() or public.can_read_firm_finance(c.firm_id)))
     and (p_case is null or exists (
       select 1 from public.service_requests sr
        where sr.id = p_case
          and sr.firm_id is not distinct from p_firm
          and (public.case_worker_ok(p_case, auth.uid()) or public.can_read_firm_finance(p_firm))));
$$;

-- tracking_link_pause() and tracking_link_resume() run past the table's
-- policies and ask only this.
create or replace function public.can_issue_tracking_link(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.tracking_link_maker_ok(p_request, auth.uid())
     and public.consultation_write_ok(p_request);
$$;

-- The firm's finance roles cancel an entry of a case; on a consultation its
-- own people do. Each policy is 20261126_40's with the last line added.
alter policy "time entries updatable by writer or firm finance" on public.time_entries
  using ((created_by = auth.uid() or public.can_read_firm_finance(firm_id))
         and (case_request_id is null or public.consultation_write_ok(case_request_id)))
  with check (((created_by = auth.uid() and public.finance_target_ok(case_request_id, lawyer_client_id, firm_id))
               or public.can_read_firm_finance(firm_id))
              and (case_request_id is null or public.consultation_write_ok(case_request_id)));
alter policy "expenses updatable by writer or firm finance" on public.lawyer_expenses
  using ((created_by = auth.uid() or public.can_read_firm_finance(firm_id))
         and (case_request_id is null or public.consultation_write_ok(case_request_id)))
  with check (((created_by = auth.uid() and public.finance_target_ok(case_request_id, lawyer_client_id, firm_id))
               or public.can_read_firm_finance(firm_id))
              and (case_request_id is null or public.consultation_write_ok(case_request_id)));
alter policy "trust rows voidable by writer, card owner or firm finance" on public.client_trust_ledger
  using ((created_by = auth.uid() or public.trust_reader_ok(lawyer_client_id, firm_id))
         and (case_request_id is null or public.consultation_write_ok(case_request_id)))
  with check ((created_by = auth.uid() or public.trust_reader_ok(lawyer_client_id, firm_id))
              and (case_request_id is null or public.consultation_write_ok(case_request_id)));

-- 20261206_13's, with the last line added.
alter policy "activity insertable by actor" on public.activity_events
  with check ((actor_user_id = auth.uid() or owner_user_id = auth.uid())
              and (firm_id is null
                   or public.can_access_case_row(null::uuid, firm_id)
                   or exists (select 1 from public.firm_profiles fp
                               where fp.id = activity_events.firm_id and fp.owner_user_id = auth.uid()))
              and (case_request_id is null or public.consultation_write_ok(case_request_id)));

-- A deadline names its case, or the contract whose date it is, and no case.
drop policy if exists "firm consultation: its people write (insert)" on public.deadlines;
create policy "firm consultation: its people write (insert)" on public.deadlines
  as restrictive for insert to authenticated
  with check ((case_request_id is null or public.consultation_write_ok(case_request_id))
              and (contract_id is null or public.contract_write_ok(contract_id)));
drop policy if exists "firm consultation: its people write (update)" on public.deadlines;
create policy "firm consultation: its people write (update)" on public.deadlines
  as restrictive for update to authenticated
  using ((case_request_id is null or public.consultation_write_ok(case_request_id))
         and (contract_id is null or public.contract_write_ok(contract_id)))
  with check ((case_request_id is null or public.consultation_write_ok(case_request_id))
              and (contract_id is null or public.contract_write_ok(contract_id)));
-- 20270119_23's, and the partner or senior lawyer who follows the firm's
-- no-case dates reads a contract's date only when he reads the contract.
alter policy "firm deadline: no-case rows" on public.deadlines
  using (firm_id is null or case_request_id is not null or owner_user_id = auth.uid()
         or (public.firm_deadline_manager(firm_id) and (contract_id is null or public.contract_scope_visible(contract_id)))
         or (contract_id is not null and exists (select 1 from public.contracts c where c.id = deadlines.contract_id))
         or public.is_admin());

alter policy "outbox insertable for an accessible deadline" on public.notification_outbox
  with check (exists (
    select 1 from public.deadlines d
     where d.id = notification_outbox.deadline_id
       and public.can_access_case_row(d.owner_user_id, d.firm_id)
       and (d.case_request_id is null or public.consultation_write_ok(d.case_request_id))
       and (d.contract_id is null or public.contract_write_ok(d.contract_id))));
alter policy "outbox cancellable by deadline owner" on public.notification_outbox
  using (exists (
    select 1 from public.deadlines d
     where d.id = notification_outbox.deadline_id
       and public.can_access_case_row(d.owner_user_id, d.firm_id)
       and (d.case_request_id is null or public.consultation_write_ok(d.case_request_id))
       and (d.contract_id is null or public.contract_write_ok(d.contract_id))))
  with check (
    status in ('pending', 'cancelled')
    and hearing_id is null
    and exists (
      select 1 from public.deadlines d
       where d.id = notification_outbox.deadline_id
         and public.can_access_case_row(d.owner_user_id, d.firm_id)
         and (d.case_request_id is null or public.consultation_write_ok(d.case_request_id))
         and (d.contract_id is null or public.contract_write_ok(d.contract_id))));

-- ---------------------------------------------------------------------------
-- 6. The firm of a consultation is set by the server
-- ---------------------------------------------------------------------------
-- A request already refuses it to a session (guard_service_request_session_writes).
-- The server's own functions and the service role go on setting it
-- (consultation_follow_service_request).
create or replace function public.guard_consultation_firm()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.firm_id is distinct from old.firm_id
     and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    raise exception using errcode = '42501',
      message = 'consultations: the firm of a consultation is set by the server';
  end if;
  return new;
end
$$;

revoke all on function public.guard_consultation_firm() from public, anon, authenticated;
grant execute on function public.guard_consultation_firm() to service_role;

drop trigger if exists trg_00_consultation_firm on public.consultations;
create trigger trg_00_consultation_firm before update of firm_id on public.consultations
  for each row execute function public.guard_consultation_firm();

commit;
