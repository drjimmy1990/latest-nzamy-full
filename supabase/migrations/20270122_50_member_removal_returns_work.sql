-- =============================================================================
-- Migration: 20270122_50_member_removal_returns_work.sql   (verify id: member_removal_returns_work)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026): a firm can make its team smaller at any
-- time, whether its plan is running or has ended. When a member is removed (by
-- the owner, a managing partner or the HR manager) or leaves by himself:
--
--   1. HIS WORK IN THE OFFICE GOES BACK TO THE OFFICE'S ACCOUNT, and nothing is
--      deleted. transfer_firm_assets() (20261026_70, 20261030_12) already moved
--      it. The limits on cases and client cards (20261126_50, 20270121_30,
--      20270122_41) counted each row as a new one of the firm account, so with
--      an ended plan the removal was refused as a whole. A row that returns to
--      the account of its own office is not a new one: inside that function
--      only, an unchanged case or card of the office that goes to the office's
--      own account passes. Every other rule of the two limits stays: a case
--      given to the firm account by hand still meets them. A member who leaves
--      by himself also hands over the tasks he was given: the rule that the
--      person a task is given to changes only its status
--      (check_task_assignee_changes) reads the same mark.
--   2. FOUR MORE COLUMNS FOLLOW (public.firm_asset_specs): the hearings he was
--      to attend, the boards of the office's cases, the identity number kept
--      with a contract of the office, and the fee statements of the office's
--      cases, contracts and clients (so that the office can collect them). A
--      consulting office keeps its exception (owner ٣١٢) for hearings. The
--      same list serves an account that is deleted.
--   3. THE OFFICE SEES WHAT MOVED: public.firm_member_handover(firm, member),
--      for the firm account, a managing partner and the HR manager: how many
--      rows of each kind came back from a removed member, the last time he was
--      removed. Numbers only: whoever manages the team may not read every case.
--   4. THE OFFICE'S MONEY AND LETTERS ARE FOR ITS PEOPLE: time, expenses, trust
--      lines and correspondence keep the name of who wrote them and stay with
--      the office. A row of an office is open to its account and its active
--      members; a row of his own stays his.
--   5. THE REMINDERS THAT WAIT FOLLOW THE DATE to whoever holds it now; one he
--      and the new holder both have is sent once.
--   6. WHO NEVER WAS A MEMBER HANDS NOTHING OVER: an invitation taken back or
--      declined moves no row of the person it was sent to.
--   7. A SUSPENDED MEMBER MAY LEAVE by himself, as an active one does.
-- What he kept in his personal space (no firm on it) is never touched.
--
-- RUN ORDER: after 20261030_12, 20261125_40, 20270121_30 and 20270122_41; before
-- or after the code of release 33 (without this file the page does not show the
-- numbers). Running one of those four files again puts older bodies back: run
-- this file again after it. Idempotent.
--
-- ROLLBACK: put back transfer_firm_assets() from 20261026_70, firm_asset_specs()
--   from 20261030_12, solo_lawyer_case_cap() from 20270121_30 and
--   solo_lawyer_client_cap() from 20270122_41; drop function
--   public.firm_member_handover(uuid, uuid); drop index
--   public.idx_firm_asset_transfers_firm_member; put back
--   firm_member_removed_transfer() from 20261030_12 and leave_firm() from
--   20261125_40; drop the policies
--   "office row: its people only" of the four tables.
-- =============================================================================

set lock_timeout = '5s';

begin;

-- 1) the two limits: the live bodies, and the work that returns ----------------

create or replace function public.solo_lawyer_case_cap()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_new  jsonb := pg_catalog.to_jsonb(new);
  v_old  jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) end;
  v_user uuid;
  v_firm uuid := nullif(v_new ->> 'firm_id', '')::uuid;
  v_cap  int;
  v_n    int;
begin
  if not public.solo_lawyer_case_counts(v_new) then
    return new;
  end if;
  v_user := (v_new ->> 'assigned_to')::uuid;
  -- already one of his counted cases: an ordinary edit, never refused
  if tg_op = 'UPDATE'
     and public.solo_lawyer_case_counts(v_old)
     and (v_old ->> 'assigned_to') = (v_new ->> 'assigned_to') then
    return new;
  end if;
  -- 20270122_50: a case its member leaves returns to the office's own account
  if tg_op = 'UPDATE' and v_firm is not null
     and pg_catalog.current_setting('nzamy.firm_work_returns', true) = 'on'
     and (v_old ->> 'firm_id') = (v_new ->> 'firm_id')
     and (v_old ->> 'status') is not distinct from (v_new ->> 'status')
     and exists (select 1 from public.firm_profiles f where f.id = v_firm and f.owner_user_id = v_user) then
    return new;
  end if;
  if not public.office_scope_capped(v_user, v_firm) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('solo_cap:cases:' || v_user::text));
  select l.cases into v_cap from public.solo_lawyer_limits() l;
  select count(*) into v_n
    from public.service_requests sr
   where sr.assigned_to = v_user
     and sr.id is distinct from new.id
     and sr.firm_id is not distinct from v_firm
     and public.solo_lawyer_case_counts(pg_catalog.to_jsonb(sr));
  if v_n >= v_cap then
    raise exception 'plan_limit:cases' using errcode = 'P0001', detail = 'service_requests';
  end if;
  return new;
end
$$;

create or replace function public.solo_lawyer_client_cap()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_new  jsonb := pg_catalog.to_jsonb(new);
  v_old  jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) end;
  v_user uuid  := nullif(v_new ->> 'owner_user_id', '')::uuid;
  v_firm uuid  := nullif(v_new ->> 'firm_id', '')::uuid;
  v_cap  int;
  v_n    int;
begin
  if v_user is null or coalesce(v_new ->> 'status', 'active') = 'archived' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and coalesce(v_old ->> 'status', 'active') <> 'archived'
     and (v_old ->> 'owner_user_id') = (v_new ->> 'owner_user_id')
     and (v_old ->> 'firm_id') is not distinct from (v_new ->> 'firm_id') then
    return new;
  end if;
  -- the firm is removed and the foreign key clears the column: nobody filed it here
  if tg_op = 'UPDATE' and v_firm is null and (v_old ->> 'firm_id') is not null
     and coalesce(v_old ->> 'status', 'active') <> 'archived'
     and (v_old ->> 'owner_user_id') = (v_new ->> 'owner_user_id')
     and not exists (select 1 from public.firm_profiles f where f.id = (v_old ->> 'firm_id')::uuid) then
    return new;
  end if;
  -- 20270122_50: a card its member leaves returns to the office's own account
  if tg_op = 'UPDATE' and v_firm is not null
     and pg_catalog.current_setting('nzamy.firm_work_returns', true) = 'on'
     and (v_old ->> 'firm_id') = (v_new ->> 'firm_id')
     and (v_old ->> 'status') is not distinct from (v_new ->> 'status')
     and exists (select 1 from public.firm_profiles f where f.id = v_firm and f.owner_user_id = v_user) then
    return new;
  end if;
  if not public.office_scope_capped(v_user, v_firm) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('solo_cap:clients:' || v_user::text));
  select l.clients into v_cap from public.solo_lawyer_limits() l;
  select count(*) into v_n
    from public.lawyer_clients lc
   where lc.owner_user_id = v_user
     and lc.id is distinct from new.id
     and lc.firm_id is not distinct from v_firm
     and coalesce(pg_catalog.to_jsonb(lc) ->> 'status', 'active') <> 'archived';
  if v_n >= v_cap then
    raise exception 'plan_limit:clients' using errcode = 'P0001', detail = 'lawyer_clients';
  end if;
  return new;
end
$$;

-- the body of the live rule (an ordinary trigger: current_user is the writer)
create or replace function public.check_task_assignee_changes()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  -- 20270122_50: the office's task returns to it; nothing else of it changes
  if pg_catalog.current_setting('nzamy.firm_work_returns', true) = 'on'
     and current_user not in ('anon', 'authenticated')
     and (to_jsonb(new) - array['owner_user_id','assignee_user_id','updated_at'])
         is not distinct from (to_jsonb(old) - array['owner_user_id','assignee_user_id','updated_at']) then
    return new;
  end if;
  if auth.uid() is not null and old.owner_user_id is distinct from auth.uid()
     and old.assignee_user_id = auth.uid() then
    if (to_jsonb(new) - array['status','completed_at','updated_at'])
       is distinct from (to_jsonb(old) - array['status','completed_at','updated_at']) then
      raise exception 'Task details are changed by the owner only' using errcode = '42501';
    end if;
    if new.status is distinct from old.status then
      new.completed_at := case when new.status = 'done' then now() else null end;
    else
      new.completed_at := old.completed_at;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

-- 2) what a member's leaving moves: the list of 20261030_12 and four columns ----

create or replace function public.firm_asset_specs()
returns table (tbl text, pk text, col text, firm_expr text, needs text[], extra text, guarded boolean)
language sql
immutable
set search_path = ''
as $$
  select * from (values
    ('service_requests', 'id', 'requester_user_id', 't.firm_id', array['service_requests.firm_id'], '', true),
    ('service_requests', 'id', 'assigned_to',       't.firm_id', array['service_requests.firm_id'], '', true),
    -- ٣١٢
    ('case_stages',  'id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['case_stages.firm_id', 'case_stages.case_request_id'],
       'and not public.firm_court_rows_stay_with_member(fp.id)', true),
    -- ٣١٢: hearings of every kind (a judicial hearing or an appointment)
    ('hearings',     'id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['hearings.firm_id', 'hearings.case_request_id'],
       'and not public.firm_court_rows_stay_with_member(fp.id)', true),
    -- ٣١٢: a contract obligation's date is not a court row — it moves
    ('deadlines',    'id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['deadlines.firm_id', 'deadlines.case_request_id'],
       'and (t.kind = ''contract'' or not public.firm_court_rows_stay_with_member(fp.id))', true),
    ('case_graphs',  'case_request_id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['case_graphs.firm_id', 'case_graphs.case_request_id'], '', true),
    ('case_tracking_links', 'id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['case_tracking_links.firm_id', 'case_tracking_links.case_request_id'], '', true),
    ('activity_events', 'id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['activity_events.firm_id', 'activity_events.case_request_id'], '', true),
    ('tasks',        'id', 'owner_user_id',    'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['tasks.firm_id', 'tasks.case_request_id'], '', true),
    ('tasks',        'id', 'assignee_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['tasks.firm_id', 'tasks.case_request_id'], '', true),
    ('deadline_rules', 'id', 'owner_user_id', 't.firm_id', array['deadline_rules.firm_id', 'deadline_rules.code'],
       'and not exists (select 1 from public.deadline_rules d2 where d2.owner_user_id = fp.owner_user_id and d2.code = t.code)', false),
    ('lawyer_clients',      'id', 'owner_user_id',  't.firm_id', array['lawyer_clients.firm_id'], '', true),
    ('lawyer_client_notes', 'id', 'author_user_id', 't.firm_id', array['lawyer_client_notes.firm_id'], '', true),
    ('consultations', 'id', 'lawyer_user_id',    'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.request_id))', array['consultations.firm_id', 'consultations.request_id'], '', true),
    ('consultations', 'id', 'requester_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.request_id))', array['consultations.firm_id', 'consultations.request_id'], '', true),
    ('consultation_notes', 'id', 'author_user_id', '(select c.firm_id from public.consultations c where c.id = t.consultation_id)', array['consultation_notes.consultation_id', 'consultations.firm_id'], '', true),
    ('contracts', 'id', 'owner_user_id',    'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.request_id))', array['contracts.firm_id', 'contracts.request_id'], '', true),
    ('contracts', 'id', 'assigned_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.request_id))', array['contracts.firm_id', 'contracts.request_id'], '', true),
    ('case_notes', 'id', 'author_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.request_id))', array['case_notes.firm_id', 'case_notes.request_id'], '', true),
    ('attachments', 'id', 'owner_user_id', '(select sr.firm_id from public.service_requests sr where sr.id = t.request_id)', array['attachments.request_id'], '', true),
    ('dashboard_notes', 'id', 'author_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['dashboard_notes.firm_id', 'dashboard_notes.case_request_id', 'dashboard_notes.visibility'],
       'and (t.visibility <> ''private'' or (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id) is not null)', true),
    -- 20270122_50: the hearings he was to attend (the firm account holds a
    -- roster row, which hearing_assignee_member_check asks for)
    ('hearings', 'id', 'assignee_user_id', 't.firm_id', array['hearings.firm_id'],
       'and not public.firm_court_rows_stay_with_member(fp.id)
        and exists (select 1 from public.firm_members om where om.firm_id = fp.id and om.user_id = fp.owner_user_id and om.status = ''active'')', false),
    -- 20270122_50: the boards drawn on the office's cases
    ('canvas_boards', 'id', 'owner_user_id', 'coalesce(t.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = t.case_request_id))', array['canvas_boards.firm_id', 'canvas_boards.case_request_id'], '', true),
    -- 20270122_50: a party's identity number goes with the office's contract
    ('contract_party_national_ids', 'contract_id', 'author_user_id',
       '(select coalesce(c.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = c.request_id)) from public.contracts c where c.id = t.contract_id)',
       array['contracts.firm_id', 'contracts.request_id'], '', true),
    -- 20270122_50: a fee statement follows the case, the contract or the client
    -- it is for. payments.firm_id is the office its issuer was in that day, also
    -- on a case of his own, so it decides nothing by itself.
    ('payments', 'id', 'owner_user_id',
       'case when t.request_id is not null then (select sr.firm_id from public.service_requests sr where sr.id = t.request_id)
             when t.contract_id is not null then (select c.firm_id from public.contracts c where c.id = t.contract_id)
             else (select lc.firm_id from public.lawyer_clients lc where lc.id = t.lawyer_client_id) end',
       array['payments.request_id', 'payments.contract_id', 'payments.lawyer_client_id', 'payments.firm_id'], 'and t.firm_id = fp.id', false)
  ) as s(tbl, pk, col, firm_expr, needs, extra, guarded);
$$;

-- 3) the move itself: the body of 20261026_70, marked for the rules above --------

create or replace function public.transfer_firm_assets(p_user uuid, p_firm uuid, p_reason text, p_dry boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  spec   record;
  n      int;
  total  int := 0;
  counts jsonb := '{}'::jsonb;
  refused jsonb := '{}'::jsonb;
  o      record;
begin
  if p_user is null then
    return jsonb_build_object('total', 0);
  end if;
  if p_reason not in ('member_removed', 'account_deleted') then
    raise exception 'transfer_firm_assets: unknown reason %', p_reason;
  end if;

  -- 20270122_50: while this runs, the caps of the office's plan know that the
  -- rows return to the office (solo_lawyer_case_cap, solo_lawyer_client_cap)
  if not p_dry then
    perform set_config('nzamy.firm_work_returns', 'on', true);
  end if;

  for spec in select * from public.firm_asset_specs() loop
    if not public.firm_asset_spec_ready(spec.needs, spec.tbl, spec.col, spec.pk) then
      continue;
    end if;
    if p_dry then
      if not spec.guarded then continue; end if;
      execute format(
        'select count(*) from public.%1$I t join public.firm_profiles fp on fp.id = %3$s
          where t.%2$I = $1 and fp.owner_user_id is distinct from $1 and ($2::uuid is null or fp.id = $2)
            and exists (select 1 from public.firm_members m where m.firm_id = fp.id and m.user_id = $1 and (m.accepted_at is not null or m.status = ''active'' or $2 is not null)) %4$s',
        spec.tbl, spec.col, spec.firm_expr, spec.extra)
        into n using p_user, p_firm;
    else
      -- A guard trigger may refuse a move on a SESSION's path (the firm
      -- owner's member-removal PATCH): 20261019_21 refuses court rows whose
      -- new owner is a consultant. The removal must not fail over it; the row
      -- stays where it was and is reported as refused. On the purge path the
      -- writer is service_role / GoTrue and those guards let the move through.
      begin
      execute format(
        'with moved as (
           update public.%1$I t set %2$I = fp.owner_user_id
             from public.firm_profiles fp
            where t.%2$I = $1 and fp.id = %3$s
              and fp.owner_user_id is distinct from $1
              and ($2::uuid is null or fp.id = $2)
              and exists (select 1 from public.firm_members m where m.firm_id = fp.id and m.user_id = $1 and (m.accepted_at is not null or m.status = ''active'' or $2 is not null)) %4$s
           returning t.%5$I::text as row_id, fp.id as firm_id, fp.owner_user_id as to_user)
         insert into public.firm_asset_transfers (firm_id, from_user_id, to_user_id, table_name, row_id, column_name, reason)
         select firm_id, $1, to_user, %6$L, row_id, %7$L, $3 from moved',
        spec.tbl, spec.col, spec.firm_expr, spec.extra, spec.pk, spec.tbl, spec.col)
        using p_user, p_firm, p_reason;
      get diagnostics n = row_count;
      exception when insufficient_privilege or unique_violation then
        -- unique_violation: a unique key over the moved column that the owner
        -- already holds (none in the repo today besides deadline_rules' code,
        -- which the spec skips; lawyer_clients' keys are firm_id IS NULL only).
        -- Refused like a guard: the removal still succeeds, the delete refuses.
        refused := refused || jsonb_build_object(spec.tbl || '.' || spec.col, sqlerrm);
        n := 0;
      end;
    end if;
    if n > 0 then
      counts := counts || jsonb_build_object(spec.tbl || '.' || spec.col, n);
      total := total + n;
    end if;
  end loop;

  -- His VAULT rows (request_id null) on a firm file: a member may register a
  -- personal row on the path of his own case document or contract version
  -- (POST /api/v1/documents checks only that the path is in his folder), and
  -- the service-role routes serve a vault row (copy, share). Left with him,
  -- that row would hand a removed member the firm file 71 withholds. It goes
  -- with the file, to the same owner — never deleted. Not counted by the dry
  -- run: on a purge the duplicate cascading away loses nothing (the firm row
  -- keeps the bytes, 8: account_purge_storage_paths).
  if not p_dry and public.firm_asset_spec_ready(array['attachments.storage_path', 'service_requests.firm_id'],
                                                 'attachments', 'owner_user_id', 'id') then
    begin
      execute format(
        'with dup as (
           select distinct on (v.id) v.id, fp.id as firm_id, fp.owner_user_id as to_user
             from public.attachments v
             join public.firm_profiles fp
               on fp.owner_user_id is distinct from $1
              and ($2::uuid is null or fp.id = $2)
              and exists (select 1 from public.firm_members m where m.firm_id = fp.id and m.user_id = $1 and (m.accepted_at is not null or m.status = ''active'' or $2 is not null))
            where v.owner_user_id = $1 and v.request_id is null
              and (exists (select 1 from public.attachments o
                             join public.service_requests sr on sr.id = o.request_id
                            where o.storage_path = v.storage_path and o.id <> v.id
                              and sr.firm_id = fp.id and o.owner_user_id = fp.owner_user_id)%s)
            order by v.id, fp.id),
         moved as (
           update public.attachments t set owner_user_id = dup.to_user
             from dup where t.id = dup.id
           returning t.id::text as row_id, dup.firm_id, dup.to_user)
         insert into public.firm_asset_transfers (firm_id, from_user_id, to_user_id, table_name, row_id, column_name, reason)
         select firm_id, $1, to_user, ''attachments'', row_id, ''owner_user_id'', $3 from moved',
        case when public.firm_asset_spec_ready(array['contracts.firm_id', 'contracts.request_id', 'contract_versions.contract_id'],
                                               'contract_versions', 'storage_path', 'id')
             then ' or exists (select 1 from public.contract_versions cv join public.contracts c on c.id = cv.contract_id
                              where cv.storage_path = v.storage_path
                                and coalesce(c.firm_id, (select sr.firm_id from public.service_requests sr where sr.id = c.request_id)) = fp.id)'
             else '' end)
        using p_user, p_firm, p_reason;
      get diagnostics n = row_count;
    exception when insufficient_privilege or unique_violation then
      refused := refused || jsonb_build_object('attachments.owner_user_id (vault copies of firm files)', sqlerrm);
      n := 0;
    end;
    if n > 0 then
      counts := counts || jsonb_build_object('attachments.owner_user_id (vault copies of firm files)', n);
      total := total + n;
    end if;
  end if;

  -- 20270122_50: the reminders that wait for him on the office's dates go to who
  -- holds the date now. A kind the new holder has already is cancelled for him.
  if not p_dry and to_regclass('public.notification_outbox') is not null then
    with waits as (
      select bell.id as bell_id, dl.owner_user_id as holder,
             exists (select 1 from public.notification_outbox his
                      where his.deadline_id = bell.deadline_id and his.recipient_user_id = dl.owner_user_id
                        and his.channel = bell.channel and his.kind = bell.kind) as has_it
        from public.notification_outbox bell
        join public.deadlines dl on dl.id = bell.deadline_id and dl.owner_user_id <> p_user
        join public.firm_profiles office
          on office.id = coalesce(dl.firm_id, (select req.firm_id from public.service_requests req where req.id = dl.case_request_id))
       where bell.recipient_user_id = p_user and bell.status = 'pending' and (p_firm is null or office.id = p_firm))
    update public.notification_outbox bell
       set recipient_user_id = case when waits.has_it then bell.recipient_user_id else waits.holder end,
           status = case when waits.has_it then 'cancelled' else bell.status end
      from waits where waits.bell_id = bell.id;
  end if;

  if not p_dry then
    perform set_config('nzamy.firm_work_returns', '', true);
  end if;

  -- One notification per receiving owner, with a count and never the content.
  if not p_dry and total > 0 and to_regclass('public.notifications') is not null then
    for o in
      select t.to_user_id, count(*) as n
        from public.firm_asset_transfers t
       where t.from_user_id = p_user and t.reason = p_reason and t.created_at = now()
       group by t.to_user_id
    loop
      if public.account_column_exists('notifications', 'href') then
        insert into public.notifications (user_id, title, body, href)
        values (o.to_user_id,
                case when p_reason = 'member_removed' then 'انتقلت إليك ملفات عضو أُخرج من المكتب'
                     else 'انتقلت إليك ملفات عضو حُذف حسابه' end,
                format('انتقل إليك %s سجلاً من قضايا المكتب وملاحظاته ومستنداته، وبقيت محفوظة ضمن أصول المكتب.', o.n),
                '/dashboard/firm/team');
      else
        insert into public.notifications (user_id, title, body)
        values (o.to_user_id,
                case when p_reason = 'member_removed' then 'انتقلت إليك ملفات عضو أُخرج من المكتب'
                     else 'انتقلت إليك ملفات عضو حُذف حسابه' end,
                format('انتقل إليك %s سجلاً من قضايا المكتب وملاحظاته ومستنداته، وبقيت محفوظة ضمن أصول المكتب.', o.n));
      end if;
    end loop;
  end if;

  return jsonb_build_object('total', total, 'by_column', counts, 'refused', refused);
end;
$$;

-- the trigger of the removal: the body of 20261030_12, and an invitation that
-- ends is no removal

create or replace function public.firm_member_removed_transfer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'removed' and old.status <> 'removed' and (old.accepted_at is not null or old.status = 'active') then
    -- ٣١٢: tells firm_asset_specs this is a removal, not an account deletion
    perform set_config('nzamy.firm_transfer_reason', 'member_removed', true);
    perform public.transfer_firm_assets(new.user_id, new.firm_id, 'member_removed');
    perform set_config('nzamy.firm_transfer_reason', '', true);
  end if;
  return null;
end;
$$;

-- the member's own way out: the body of 20261125_40, open to a suspended member too

create or replace function public.leave_firm(p_firm uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'leave_firm: sign in' using errcode = '42501';
  end if;
  if exists (select 1 from public.firm_profiles fp where fp.id = p_firm and fp.owner_user_id = v_uid) then
    raise exception 'leave_firm: the firm owner cannot leave his own firm' using errcode = '42501';
  end if;
  update public.firm_members
     set status = 'removed'
   where firm_id = p_firm and user_id = v_uid and status in ('active', 'suspended');
  if not found then
    raise exception 'leave_firm: no membership in this firm' using errcode = 'P0002';
  end if;
  return true;
end;
$$;

-- the office's money and letters: its account and its active members, beside every
-- rule these tables have. A letter's UPDATE rule asks for the case's people already
-- (case_row_scope_ok, 20261025_33).
do $do$
declare
  t text;
  c text;
begin
  foreach t in array array['time_entries', 'lawyer_expenses', 'client_trust_ledger', 'legal_ledger_entries'] loop
    foreach c in array array['select', 'update'] loop
      execute format('drop policy if exists %I on public.%I', 'office row: its people only (' || c || ')', t);
      continue when t = 'legal_ledger_entries' and c = 'update';
      execute format('create policy %I on public.%I as restrictive for %s to authenticated
                        using (firm_id is null or public.is_firm_owner(firm_id) or public.is_active_firm_member(firm_id))',
                     'office row: its people only (' || c || ')', t, c);
    end loop;
  end loop;
end
$do$;

-- 4) what came back from a removed member --------------------------------------

create index if not exists idx_firm_asset_transfers_firm_member
  on public.firm_asset_transfers (firm_id, from_user_id, created_at desc);

create or replace function public.firm_member_handover(p_firm uuid, p_member uuid default null)
returns table (member_user_id uuid, kind text, moved bigint, moved_at timestamptz, this_change boolean)
language sql
stable
security definer
set search_path to ''
as $$
  with allowed as (
    select 1
     where auth.uid() is not null
       and (exists (select 1 from public.firm_profiles f where f.id = p_firm and f.owner_user_id = auth.uid())
            or public.firm_team_manager(p_firm))
  ), gone as (
    -- updated_at is the moment of the last change of the membership row: equal
    -- to the moment of the move when that change was the removal itself
    select m.user_id, m.updated_at,
           (select max(x.created_at) from public.firm_asset_transfers x
             where x.firm_id = p_firm and x.from_user_id = m.user_id and x.reason = 'member_removed') as last_move
      from public.firm_members m
     where m.firm_id = p_firm and m.status = 'removed' and (p_member is null or m.user_id = p_member)
       and exists (select 1 from allowed)
  )
  select g.user_id, t.table_name, count(distinct t.row_id), g.last_move, g.last_move = g.updated_at
    from gone g
    join public.firm_asset_transfers t
      on t.firm_id = p_firm and t.from_user_id = g.user_id and t.reason = 'member_removed' and t.created_at = g.last_move
   group by g.user_id, t.table_name, g.last_move, g.updated_at;
$$;

comment on function public.firm_member_handover(uuid, uuid) is
  '20270122_50: how many rows of each kind came back to the office from a removed member, the last time he was removed (this_change = in the very change his membership row last had). Firm account, managing partner, HR manager.';

revoke all on function public.firm_member_handover(uuid, uuid) from public, anon;
grant execute on function public.firm_member_handover(uuid, uuid) to authenticated, service_role;

do $do$
declare
  f text;
begin
  foreach f in array array['public.solo_lawyer_case_cap()', 'public.solo_lawyer_client_cap()', 'public.firm_asset_specs()',
                           'public.transfer_firm_assets(uuid, uuid, text, boolean)', 'public.firm_member_removed_transfer()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$do$;

notify pgrst, 'reload schema';

commit;
