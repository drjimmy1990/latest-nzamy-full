-- r32c_consultation_children.test.sql — proves 20270121_31 on what hangs on a
-- firm consultation through its contract, its deadline or its money (owner v10,
-- 19 Dec 2026, R30 Q14): the firm account and the managing partner read it and
-- change none of it, no colleague writes there without reading it, the
-- consultation's own people work as before, and on a case nothing moved.
--
-- CHAIN: every file of supabase/migrations in name order (20270121_30 and _31
-- twice), then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same with 20270121_31 left out →
--   «FAIL FM activity_events insert on the consultation: got 1, want refused».
-- CONTROL INSIDE THE FILE: every statement refused to the managers is let
-- through for L (or, for the fee schedule, for a managing partner on a
-- consultation of his own); section 4 compares a case with what the database
-- answered before 20270121_31.
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('O'), 'firm-basic', 'pro', 'active');
insert into public.firm_profiles (id, owner_user_id, name_ar) values ('ffffffff-0000-4000-8000-0000000000f2', t.u('X'), 'مكتب آخر');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at) values ('ffffffff-0000-4000-8000-0000000000f2', t.u('X'), 'managing_partner', 'active', now());
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('consult-pm', t.u('PM'), t.u('PM'), 'consultation', 'استشارة المدير', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}');
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode)
  values ('c-consult-pm', 'consult-pm', t.u('PM'), t.u('PM'), t.f(), 'requested', 'in-person');

-- one full set of rows on each parent, written by its lawyer. The rows of a
-- parent carry its number, so a statement names them without reading them.
create temp table parent (n int, req text, owner text) on commit drop;
insert into parent values (1, 'consult-l', 'L'), (2, 'consult-pm', 'PM'), (3, 'case-l', 'L');
create or replace function t.id(p_kind int, p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-b000-' || lpad(p_kind::text, 6, '0') || lpad(p_n::text, 6, '0'))::uuid $$;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) select t.id(1, n), t.u(owner), t.f(), 'موكّل ' || n from parent;
insert into public.contracts (id, title, owner_user_id, firm_id, request_id) select 'k-' || n, 'عقد ' || n, t.u(owner), t.f(), req from parent;
insert into public.contract_parties (id, contract_id, name) select t.id(2, n), 'k-' || n, 'طرف' from parent;
insert into public.contract_obligations (id, contract_id, title, due_on) select t.id(3, n), 'k-' || n, 'التزام', current_date from parent;
insert into public.contract_payments (id, contract_id, label, amount_sar) select t.id(4, n), 'k-' || n, 'دفعة', 10 from parent;
insert into public.contract_versions (id, contract_id, version_no, file_name, storage_path, uploaded_by) select t.id(5, n), 'k-' || n, 1, 'f.pdf', t.u(owner) || '/contracts/f.pdf', t.u(owner) from parent;
insert into public.deadlines (id, title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) select t.id(6, n), 'مهلة', current_date, current_date, t.u(owner), t.f(), req from parent;
-- the date of a contract's obligation names its contract and no case
insert into public.deadlines (id, title, kind, trigger_date, due_date, owner_user_id, firm_id, contract_id) select t.id(7, n), 'التزام عقد', 'contract', current_date, current_date, t.u(owner), t.f(), 'k-' || n from parent;
insert into public.notification_outbox (id, deadline_id, recipient_user_id, channel, kind, scheduled_for) select t.id(8, n), t.id(6, n), t.u(owner), 'in_app', 'due', now() from parent;
insert into public.notification_outbox (id, deadline_id, recipient_user_id, channel, kind, scheduled_for) select t.id(9, n), t.id(7, n), t.u(owner), 'in_app', 'due', now() from parent;
insert into public.time_entries (id, created_by, firm_id, case_request_id, duration_min, description) select t.id(10, n), t.u(owner), t.f(), req, 30, 'x' from parent;
insert into public.lawyer_expenses (id, created_by, firm_id, case_request_id, category, description, amount_halalas) select t.id(11, n), t.u(owner), t.f(), req, 'other', 'xxx', 100 from parent;
insert into public.client_trust_ledger (id, created_by, firm_id, lawyer_client_id, case_request_id, kind, amount_halalas, description) select t.id(12, n), t.u(owner), t.f(), t.id(1, n), req, 'deposit', 100, 'xxx' from parent;
insert into public.legal_ledger_entries (id, created_by, firm_id, case_request_id, direction, channel, title) select t.id(13, n), t.u(owner), t.f(), req, 'out', 'email', 'x' from parent;
insert into public.case_tracking_links (id, case_request_id, owner_user_id, firm_id, token_hash, expires_at) select t.id(14, n), req, t.u(owner), t.f(), repeat(n::text, 64), now() + interval '30 days' from parent;
insert into public.tasks (id, title, owner_user_id, firm_id, case_request_id) select t.id(15, n), 'م', t.u(owner), t.f(), req from parent;
insert into public.task_steps (id, task_id, title) select t.id(16, n), t.id(15, n), 'خ' from parent;
insert into public.attachments (id, request_id, owner_user_id, file_name, storage_path) overriding system value select 170000 + n, req, t.u(owner), 'f.pdf', t.u(owner) || '/f.pdf' from parent;
set local session_replication_role = origin;

-- %W = who, %R = the request, %K = its contract, %N = its number
create temp table op (tbl text, op text, sql text) on commit drop;
insert into op values
  ('contract_parties', 'insert', $$insert into public.contract_parties (contract_id, name) values ('%K', 'x')$$),
  ('contract_parties', 'update', $$update public.contract_parties set name = 'x' where id = t.id(2, %N)$$),
  ('contract_parties', 'delete', $$delete from public.contract_parties where id = t.id(2, %N)$$),
  ('contract_obligations', 'insert', $$insert into public.contract_obligations (contract_id, title, due_on) values ('%K', 'x', current_date)$$),
  ('contract_obligations', 'update', $$update public.contract_obligations set title = 'x' where id = t.id(3, %N)$$),
  ('contract_obligations', 'delete', $$delete from public.contract_obligations where id = t.id(3, %N)$$),
  ('contract_payments', 'insert', $$insert into public.contract_payments (contract_id, label, amount_sar) values ('%K', 'x', 5)$$),
  ('contract_payments', 'update', $$update public.contract_payments set label = 'x' where id = t.id(4, %N)$$),
  ('contract_payments', 'delete', $$delete from public.contract_payments where id = t.id(4, %N)$$),
  ('contract_versions', 'insert', $$insert into public.contract_versions (contract_id, version_no, file_name, storage_path, uploaded_by) values ('%K', 2, 'g.pdf', t.u('%W') || '/contracts/g.pdf', t.u('%W'))$$),
  ('contract_versions', 'delete', $$delete from public.contract_versions where id = t.id(5, %N)$$),
  ('deadlines', 'insert', $$insert into public.deadlines (title, kind, trigger_date, due_date, owner_user_id, firm_id, contract_id) values ('x', 'contract', current_date, current_date, t.u('%W'), t.f(), '%K')$$),
  ('deadlines', 'update', $$update public.deadlines set title = 'x' where id = t.id(7, %N)$$),
  ('notification_outbox', 'insert', $$insert into public.notification_outbox (deadline_id, recipient_user_id, channel, kind, scheduled_for) values (t.id(6, %N), t.u('%W'), 'in_app', 'reminder', now())$$),
  ('notification_outbox', 'insert (contract date)', $$insert into public.notification_outbox (deadline_id, recipient_user_id, channel, kind, scheduled_for) values (t.id(7, %N), t.u('%W'), 'in_app', 'reminder', now())$$),
  ('notification_outbox', 'update', $$update public.notification_outbox set status = 'cancelled' where id = t.id(8, %N)$$),
  ('notification_outbox', 'update (contract date)', $$update public.notification_outbox set status = 'cancelled' where id = t.id(9, %N)$$),
  ('legal_ledger_entries', 'insert', $$insert into public.legal_ledger_entries (created_by, firm_id, case_request_id, direction, channel, title) values (t.u('%W'), t.f(), '%R', 'out', 'email', 'x')$$),
  ('legal_ledger_entries', 'update', $$update public.legal_ledger_entries set title = 'y' where id = t.id(13, %N)$$),
  ('time_entries', 'insert', $$insert into public.time_entries (created_by, firm_id, case_request_id, duration_min, description) values (t.u('%W'), t.f(), '%R', 5, 'xxx')$$),
  ('time_entries', 'update', $$update public.time_entries set voided_at = now(), void_reason = 'xxx' where id = t.id(10, %N)$$),
  ('lawyer_expenses', 'insert', $$insert into public.lawyer_expenses (created_by, firm_id, case_request_id, category, description, amount_halalas) values (t.u('%W'), t.f(), '%R', 'other', 'xxx', 5)$$),
  ('lawyer_expenses', 'update', $$update public.lawyer_expenses set voided_at = now(), void_reason = 'xxx' where id = t.id(11, %N)$$),
  ('client_trust_ledger', 'insert', $$insert into public.client_trust_ledger (created_by, firm_id, lawyer_client_id, case_request_id, kind, amount_halalas, description) values (t.u('%W'), t.f(), t.id(1, %N), '%R', 'deposit', 5, 'xxx')$$),
  ('client_trust_ledger', 'update', $$update public.client_trust_ledger set voided_at = now(), void_reason = 'xxx' where id = t.id(12, %N)$$),
  ('activity_events', 'insert', $$insert into public.activity_events (kind, summary, owner_user_id, actor_user_id, firm_id, case_request_id) values ('case.note', 'x', t.u('%W'), t.u('%W'), t.f(), '%R')$$),
  ('case_tracking_links', 'insert', $$insert into public.case_tracking_links (case_request_id, owner_user_id, firm_id, token_hash) values ('%R', t.u('%W'), t.f(), repeat('a', 64))$$),
  ('task_steps', 'insert', $$insert into public.task_steps (task_id, title) values (t.id(15, %N), 'x')$$),
  ('task_steps', 'update', $$update public.task_steps set title = 'x' where id = t.id(16, %N)$$),
  ('task_steps', 'delete', $$delete from public.task_steps where id = t.id(16, %N)$$),
  ('attachments', 'insert', $$insert into public.attachments (request_id, owner_user_id, file_name, storage_path) values ('%R', t.u('%W'), 'g.pdf', t.u('%W') || '/g.pdf')$$),
  ('attachments', 'update', $$update public.attachments set deleted_at = now(), deleted_by = t.u('%W') where id = 170000 + %N$$),
  ('messages', 'insert', $$insert into public.messages (request_id, sender_user_id, body) values ('%R', t.u('%W'), 'x')$$),
  ('request_events', 'insert', $$insert into public.request_events (request_id, event) values ('%R', 'x')$$),
  ('case_tracking_links', 'update', $$update public.case_tracking_links set revoked_at = now() where id = t.id(14, %N)$$);
-- nobody deletes a row of these by hand, its own writer included
insert into op select t, 'delete', format('delete from public.%I where case_request_id = ''%%R''', t)
  from unnest(array['legal_ledger_entries', 'time_entries', 'lawyer_expenses', 'client_trust_ledger', 'case_tracking_links', 'activity_events']) t;
insert into op values ('notification_outbox', 'delete', $$delete from public.notification_outbox where id = t.id(8, %N)$$),
                      ('contract_versions', 'update', $$update public.contract_versions set notes = 'y' where id = t.id(5, %N)$$);
grant select on op, parent to public;
create or replace function t.op(p_who text, p_req text, p_sql text) returns text language sql as $$
  select t.rows(p_who, replace(replace(replace(replace(p_sql, '%W', p_who), '%R', req), '%K', 'k-' || n), '%N', n::text)) from parent where req = p_req
$$;
\if :{?PRINT}
select format('%s|%s', req, p), string_agg(t.op(p, req, sql), ',' order by tbl, op)
  from op, unnest(array['O','PM','PA','M','OA','FM','X','L']) p, parent group by req, p order by req, p;
\endif

-- ── 1. L's consultation: read by O and PM, changed by its people only ───────
select t.eq(format('%s %s %s on the consultation', p, tbl, op),
            case when t.op(p, 'consult-l', sql) in ('0', 'ERR 42501') then 'refused' else t.op(p, 'consult-l', sql) end, 'refused')
  from op, unnest(array['O','PM','PA','M','OA','FM','X']) p order by tbl, op, p;
select t.eq(format('its lawyer: %s %s', tbl, op), t.op('L', 'consult-l', sql), '1')
  from op where tbl <> 'contract_payments' and (op not like 'delete%' or tbl in ('contract_parties', 'contract_obligations', 'contract_versions', 'task_steps')) and (tbl, op) <> ('contract_versions', 'update') order by tbl, op;
-- an insert is refused, never half done
select t.eq(format('%s %s insert says 42501', p, tbl), t.op(p, 'consult-l', sql), 'ERR 42501')
  from op, unnest(array['O','PM','PA','M','OA','FM','X']) p where op like 'insert%' order by tbl, p;

-- ── 2. a managing partner on his own consultation works on all of it ────────
select t.eq(format('PM on his own consultation: %s %s', tbl, op), t.op('PM', 'consult-pm', sql), '1')
  from op where (op not like 'delete%' or tbl in ('contract_parties', 'contract_obligations', 'contract_payments', 'contract_versions', 'task_steps')) and (tbl, op) <> ('contract_versions', 'update') order by tbl, op;
select t.eq(format('O on it: %s %s', tbl, op), case when t.op('O', 'consult-pm', sql) in ('0', 'ERR 42501') then 'refused' else 'let through' end, 'refused')
  from op order by tbl, op;

-- ── 3. the date of a consultation's contract is not a colleague's to read ───
select t.eq(p || ' reads the contract''s date', t.one(p, $$select count(*)::text from public.deadlines where id = t.id(7, 1)$$), want)
  from (values ('O', '1'), ('PM', '1'), ('L', '1'), ('PA', '0'), ('SL', '0'), ('M', '0'), ('OA', '0'), ('FM', '0'), ('X', '0')) v(p, want);

-- ── 3b. the functions that run past the policies ask the same ───────────────
insert into public.case_notes (id, request_id, author_user_id, original_author_id, firm_id, body, visibility, deleted_at, deleted_by)
  select t.id(18, n), req, t.u(owner), t.u(owner), t.f(), 'x', 'firm', now(), t.u(owner) from parent;
select t.eq(format('%s, link and archived note of request %s', p, n),
            t.one(p, format('select public.tracking_link_pause(t.id(14, %s))', n)) || ' ' || t.one(p, format('select public.restore_case_note(t.id(18, %s))::text', n)), want)
  from (values ('O', 1, 'not_found false'), ('PM', 1, 'not_found false'), ('PA', 1, 'not_found false'), ('M', 1, 'not_found false'), ('O', 2, 'not_found false'),
               ('L', 1, 'ok true'), ('PM', 2, 'ok true'), ('O', 3, 'ok true')) w(p, n, want);

-- ── 4. on a case nothing moved ──────────────────────────────────────────────
-- Printed from the database before 20270121_31 (in the order of the table and
-- the operation, x = refused), but for one line: OA, who does not read the
-- contract, added a party, an obligation and a version to it unseen. He no
-- longer does.
select t.eq('on a case: ' || p, (select string_agg(replace(t.op(p, 'case-l', sql), 'ERR 42501', 'x'), ',' order by tbl, op) from op), want) from (values
  ('FM', '0,1,x,0,x,x,0,x,1,1,1,1,1,1,1,1,1,1,1,1,1,0,1,1,x,1,1,x,1,0,x,0,1,1,1,1,x,0,x,0,x,1,1'),
  ('L', '0,1,1,1,x,1,1,x,1,1,1,1,1,1,1,1,0,x,0,1,1,0,1,1,x,1,1,x,1,1,1,0,1,1,1,1,1,1,1,1,x,1,1'),
  ('M', '0,1,x,0,x,1,1,x,x,0,1,1,1,1,1,1,0,x,0,1,1,0,1,1,x,1,0,x,1,0,x,0,1,1,1,1,x,0,x,0,x,1,0'),
  ('O', '0,1,x,0,x,1,1,x,1,1,1,1,1,1,1,1,1,1,1,1,1,0,1,1,x,1,1,x,1,0,x,0,1,1,1,1,x,0,x,0,x,1,1'),
  ('OA', '0,1,x,0,x,x,0,x,x,0,0,x,0,0,x,0,0,x,0,0,x,0,1,0,x,1,0,x,1,0,x,0,x,x,0,0,x,0,x,0,x,1,0'),
  ('PA', '0,1,x,0,x,1,1,x,1,1,1,1,1,1,1,1,0,x,0,1,1,0,1,1,x,1,1,x,1,0,x,0,1,1,1,1,x,0,x,0,x,1,1'),
  ('PM', '0,1,x,0,x,1,1,x,1,1,1,1,1,1,1,1,1,1,1,1,1,0,1,1,x,1,1,x,1,0,x,0,1,1,1,1,x,0,x,0,x,1,1'),
  ('X', '0,x,x,0,x,x,0,x,x,0,0,x,0,0,x,0,0,x,0,0,x,0,x,0,x,x,0,x,x,0,x,0,x,x,0,0,x,0,x,0,x,x,0')) v(p, want);
rollback;
