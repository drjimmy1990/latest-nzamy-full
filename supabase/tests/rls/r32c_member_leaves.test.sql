-- r32c_member_leaves.test.sql — owner v10 (19 Dec 2026), R30 Q17: «مساحتي
-- الشخصية» «تظل خاصة». When a member leaves, transfer_firm_assets hands the
-- office's rows to its owner; what he kept in his personal space stays his, and
-- goes neither to the office nor to a colleague.
--
-- CHAIN: every file of supabase/migrations in name order (20270121_30/_31
-- twice), then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- CONTROL, inside the file: the same row filed in the office moves, in every table.
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('O'), 'firm-basic', 'pro', 'active');
-- 1 = private (no firm), 2 = the office's. L holds both; on «case-mkt-l» he is a platform client's lawyer.
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('lv-1', t.u('L'), t.u('L'), 'consultation', 'خاصة', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('lv-2', t.u('L'), t.u('L'), 'consultation', 'المكتب', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('lv-3', t.u('C'), t.u('L'), 'service', 'طلب عميل', '', '{}', 'lawyer', 'assigned', '{}', null, '{}');
create temp table side (n int primary key, req text, firm uuid) on commit drop;
insert into side values (1, 'lv-1', null), (2, 'lv-2', t.f());
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode) select 'lv-c' || n, req, t.u('L'), t.u('L'), firm, 'requested', 'in-person' from side;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) select ('00000000-0000-4000-9100-00000000000' || n)::uuid, t.u('L'), firm, 'موكّل ' || n from side;
insert into public.contracts (id, title, owner_user_id, firm_id, request_id) select 'lv-k' || n, 'عقد', t.u('L'), firm, req from side;
insert into public.contracts (id, title, owner_user_id, firm_id, request_id) select 'lv-k' || n || 'b', 'عقد بلا قضية', t.u('L'), firm, null from side;
insert into public.case_stages (owner_user_id, firm_id, case_request_id) select t.u('L'), firm, req from side;
insert into public.hearings (title, hearing_date, owner_user_id, assignee_user_id, firm_id, case_request_id) select 'ج', current_date, t.u('L'), t.u('L'), firm, r from side, lateral (values (req), (null)) v(r);
insert into public.deadlines (title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) select 'د', current_date, current_date, t.u('L'), firm, r from side, lateral (values (req), (null)) v(r);
insert into public.case_graphs (owner_user_id, firm_id, case_request_id) select t.u('L'), firm, req from side;
insert into public.case_tracking_links (case_request_id, owner_user_id, firm_id, token_hash, expires_at) select req, t.u('L'), firm, repeat(n::text, 64), now() + interval '30 days' from side;
insert into public.activity_events (kind, summary, owner_user_id, actor_user_id, firm_id, case_request_id) select 'case.note', 'x', t.u('L'), t.u('L'), firm, req from side;
insert into public.tasks (title, owner_user_id, assignee_user_id, firm_id, case_request_id) select 'م', t.u('L'), t.u('L'), firm, r from side, lateral (values (req), (null)) v(r);
insert into public.deadline_rules (owner_user_id, firm_id, code, title_ar, period_days) select t.u('L'), firm, 'lv-' || n, 'قاعدة', 30 from side;
insert into public.lawyer_client_notes (client_id, author_user_id, original_author_id, body, firm_id, visibility) select ('00000000-0000-4000-9100-00000000000' || n)::uuid, t.u('L'), t.u('L'), 'x', firm, 'private' from side;
insert into public.consultation_notes (consultation_id, author_user_id, original_author_id, body) select 'lv-c' || n, t.u('L'), t.u('L'), 'x' from side;
insert into public.case_notes (request_id, author_user_id, original_author_id, body, firm_id) select req, t.u('L'), t.u('L'), 'x', firm from side;
insert into public.dashboard_notes (author_user_id, original_author_id, body, firm_id, case_request_id) select t.u('L'), t.u('L'), 'x', firm, req from side;
insert into public.time_entries (created_by, firm_id, case_request_id, duration_min, description) select t.u('L'), firm, req, 5, 'xxx' from side;
insert into public.lawyer_expenses (created_by, firm_id, case_request_id, category, description, amount_halalas) select t.u('L'), firm, req, 'other', 'xxx', 100 from side;
-- the four columns 20270122_50 added to the hand-over
insert into public.canvas_boards (owner_user_id, firm_id, case_request_id, name) select t.u('L'), firm, req, 'x' from side;
insert into public.contract_party_national_ids (contract_id, author_user_id, id_hash) select 'lv-k' || n, t.u('L'), repeat(n::text, 64) from side;
insert into public.payments (owner_user_id, firm_id, request_id, provider, amount, status, metadata) select t.u('L'), t.f(), req, 'manual', 100, 'requires_payment', '{"invoice":true}' from side;
-- a file on each case, and his own copy of the same file in his vault
insert into public.attachments (id, request_id, owner_user_id, file_name, storage_path) overriding system value
  select 190000 + n, req, t.u('L'), 'f.pdf', t.u('L') || '/lv' || n || '.pdf' from side
  union all select 190010 + n, null, t.u('L'), 'f.pdf', t.u('L') || '/lv' || n || '.pdf' from side
  union all select 190020 + n, null, t.u('L'), 'v.pdf', t.u('L') || '/lvk' || n || '.pdf' from side;
insert into public.contract_versions (contract_id, version_no, file_name, storage_path, uploaded_by) select 'lv-k' || n || 'b', 1, 'v.pdf', t.u('L') || '/lvk' || n || '.pdf', t.u('L') from side;
set local session_replication_role = origin;

-- what he holds, table by table: his own side, then the office's
create or replace function t.held(p_who text, p_private boolean) returns table (tbl text, n bigint) language plpgsql as $$
declare s record; v bigint;
begin
  for s in select * from public.firm_asset_specs() x where public.firm_asset_spec_ready(x.needs, x.tbl, x.col, x.pk) loop
    execute format('select count(*) from public.%I t where t.%I = $1 and (%s) %s', s.tbl, s.col, s.firm_expr, case when p_private then 'is null' else '= t.f()' end)
      into v using t.u(p_who);
    tbl := s.tbl || '.' || s.col; n := v; return next;
  end loop;
end $$;
create temp table before_private as select * from t.held('L', true);
create temp table before_office as select * from t.held('L', false);
select t.eq('he keeps private rows in every table the hand-over reads, and office rows beside them',
  (select string_agg(p.tbl, ',') from before_private p join before_office o using (tbl) where p.n = 0 or o.n = 0), null);
select t.eq('… and his private copies of files', (select count(*)::text from public.attachments where owner_user_id = t.u('L') and request_id is null), '4');

-- ── 1. he is removed from the office: the trigger hands the office's rows over
update public.firm_members set status = 'removed' where firm_id = t.f() and user_id = t.u('L');
-- his two vault copies of the OFFICE's files name no case, and go with those files
update before_private set n = n - 2 where tbl = 'attachments.owner_user_id';
select t.eq('removed: ' || a.tbl || ' — his private rows stay his', a.n::text, b.n::text)
  from t.held('L', true) a join before_private b using (tbl);
select t.eq('removed: ' || a.tbl || ' — the office''s rows go to its owner', a.n::text, '0') from t.held('L', false) a;
select t.eq('no private row of his was handed to anybody', (select count(*)::text from public.firm_asset_transfers x
  where x.from_user_id = t.u('L') and (x.row_id in ('lv-1', 'lv-3', 'lv-c1', 'lv-k1', 'lv-k1b', '190001', '190011', '190021', '00000000-0000-4000-9100-000000000001'))), '0');
select t.eq('the private copy of a private file stays; the copy of the office''s goes with it',
  (select string_agg(id || case owner_user_id when t.u('L') then '=L' when t.u('O') then '=O' else '=?' end, ',' order by id) from public.attachments where id between 190000 and 190099),
  '190001=L,190002=O,190011=L,190012=O,190021=L,190022=O');
select t.eq('his private rows still carry no firm', (select count(*)::text from public.service_requests where id in ('lv-1', 'lv-3') and firm_id is null and assigned_to = t.u('L')), '2');
select t.eq('the private time and expense rows stay his', (select count(*)::text from public.time_entries where case_request_id = 'lv-1' and created_by = t.u('L') and firm_id is null)
  || (select count(*)::text from public.lawyer_expenses where case_request_id = 'lv-1' and created_by = t.u('L') and firm_id is null), '11');

-- who reads them afterwards
select t.eq(p || ' reads nothing of what he kept', t.one(p, $$select (select count(*) from public.service_requests where id in ('lv-1', 'lv-3')) || '/' || (select count(*) from public.contracts where id like 'lv-k1%')
  || '/' || (select count(*) from public.lawyer_clients where id = '00000000-0000-4000-9100-000000000001') || '/' || (select count(*) from public.tasks where case_request_id = 'lv-1')
  || '/' || (select count(*) from public.case_notes where request_id = 'lv-1') || '/' || (select count(*) from public.attachments where id in (190001, 190011, 190021))$$), '0/0/0/0/0/0')
  from unnest(array['O','PM','PA','SL','M','FM','CM','S']) p;
select t.eq('he reads his own, and no office case', t.one('L', $$select string_agg(id, ',' order by id) from public.service_requests where id like 'lv-%'$$), 'lv-1,lv-3');

-- ── 2. his account is deleted: the same, asked for every office he was in ─────
select t.eq('deleted: nothing more is handed over', (public.transfer_firm_assets(t.u('L'), null, 'account_deleted') ->> 'total'), '0');
select t.eq('deleted: ' || a.tbl || ' — his private rows are not given to the office', a.n::text, b.n::text)
  from t.held('L', true) a join before_private b using (tbl);
rollback;
