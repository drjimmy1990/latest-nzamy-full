-- r33e_member_removal_returns_work.test.sql — proves 20270122_50 (owner v10,
-- 19 Dec 2026): a member who is removed, or leaves, gives his office work back
-- to the office's account whether the office's plan runs or has ended; what he
-- keeps in his personal space stays his; the office reads how much came back.
--
-- CHAIN: every file of supabase/migrations in name order (20270122_50 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270122_50 →
--   «FAIL ended, O removes him: got ERR P0001 plan_limit:cases, want done».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
-- 1 = private (no firm), 2 = the office's
create temp table side (n int primary key, req text, firm uuid) on commit drop;
insert into side values (1, 'lv-1', null), (2, 'lv-2', t.f());
create or replace function t.id(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9300-00000000000' || n)::uuid $$;
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata)
  select req, t.u('L'), t.u('L'), 'business_case', 'x', '', '{}', 'lawyer', 'assigned', '{}', firm, '{}' from side
  -- the office filed it and gave it to L; a platform client's request in the office; L's draft of the office
  union all values ('lv-o', t.u('O'), t.u('L'), 'business_case', 'x', '', '{}'::jsonb, 'lawyer', 'assigned', '{}'::jsonb, t.f(), '{}'::jsonb),
                   ('lv-c', t.u('C'), t.u('L'), 'business_case', 'x', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
                   ('lv-d', t.u('L'), t.u('L'), 'business_case', 'x', '', '{}', 'lawyer', 'draft', '{}', t.f(), '{}');
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) select t.id(n), t.u('L'), firm, 'x' from side;
insert into public.lawyer_clients (owner_user_id, firm_id, name) select t.u('L'), t.f(), 'x' || g from generate_series(1, 4) g;
insert into public.contracts (id, title, owner_user_id, firm_id, request_id) select 'lv-k' || n, 'x', t.u('L'), firm, null from side;
insert into public.contract_party_national_ids (contract_id, author_user_id, id_hash) select 'lv-k' || n, t.u('L'), repeat(n::text, 64) from side;
insert into public.hearings (id, title, hearing_date, owner_user_id, firm_id, case_request_id) select t.id(n), 'x', current_date, t.u('L'), firm, req from side;
-- M's hearing of the office, which L is to attend
insert into public.hearings (id, title, hearing_date, owner_user_id, assignee_user_id, firm_id, case_request_id) values (t.id(3), 'x', current_date, t.u('M'), t.u('L'), t.f(), 'case-m');
insert into public.tasks (id, title, owner_user_id, assignee_user_id, firm_id, case_request_id) select t.id(n), 'x', t.u('L'), t.u('L'), firm, req from side;
insert into public.canvas_boards (id, case_request_id, firm_id, owner_user_id, name) select t.id(n), req, firm, t.u('L'), 'x' from side;
insert into public.case_notes (request_id, author_user_id, original_author_id, body, firm_id) select req, t.u('L'), t.u('L'), 'x', firm from side;
insert into public.tasks (id, title, owner_user_id, assignee_user_id, firm_id, case_request_id) values (t.id(3), 'x', t.u('M'), t.u('L'), t.f(), 'case-m');
insert into public.case_stages (owner_user_id, firm_id, case_request_id) select t.u('L'), firm, req from side;
insert into public.deadlines (title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) select 'x', current_date, current_date, t.u('L'), firm, req from side;
insert into public.case_graphs (owner_user_id, firm_id, case_request_id) select t.u('L'), firm, req from side;
insert into public.case_tracking_links (case_request_id, owner_user_id, firm_id, token_hash, expires_at) select req, t.u('L'), firm, repeat(n::text, 64), now() + interval '30 days' from side;
insert into public.activity_events (kind, summary, owner_user_id, actor_user_id, firm_id, case_request_id) select 'case.note', 'x', t.u('L'), t.u('L'), firm, req from side;
insert into public.deadline_rules (owner_user_id, firm_id, code, title_ar, period_days) select t.u('L'), firm, 'lv-' || n, 'x', 30 from side;
insert into public.lawyer_client_notes (client_id, author_user_id, original_author_id, body, firm_id, visibility) select t.id(n), t.u('L'), t.u('L'), 'x', firm, 'private' from side;
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode) select 'lv-c' || n, req, t.u('L'), t.u('L'), firm, 'requested', 'in-person' from side;
insert into public.consultation_notes (consultation_id, author_user_id, original_author_id, body) select 'lv-c' || n, t.u('L'), t.u('L'), 'x' from side;
insert into public.dashboard_notes (author_user_id, original_author_id, body, firm_id, case_request_id) select t.u('L'), t.u('L'), 'x', firm, req from side;
insert into public.attachments (id, request_id, owner_user_id, file_name, storage_path) overriding system value select 190000 + n, req, t.u('L'), 'f.pdf', t.u('L') || '/lv' || n || '.pdf' from side;
insert into public.time_entries (created_by, firm_id, case_request_id, duration_min, description) select t.u('L'), firm, req, 5, 'xxx' from side;
-- fee statements. All five carry the office he was in when he issued them.
insert into public.payments (id, owner_user_id, firm_id, request_id, contract_id, lawyer_client_id, provider, amount, status, metadata) values
  ('p-own-case', t.u('L'), t.f(), 'lv-1', null, null, 'manual', 100, 'requires_payment', '{"invoice":true}'),
  ('p-own-card', t.u('L'), t.f(), null, null, t.id(1), 'manual', 100, 'requires_payment', '{"invoice":true}'),
  ('p-case',     t.u('L'), t.f(), 'lv-2', null, null, 'manual', 100, 'requires_payment', '{"invoice":true}'),
  ('p-contract', t.u('L'), t.f(), null, 'lv-k2', null, 'manual', 100, 'requires_payment', '{"invoice":true}'),
  ('p-card',     t.u('L'), t.f(), null, null, t.id(2), 'manual', 100, 'requires_payment', '{"invoice":true}');
set local session_replication_role = origin;

create or replace function t.held(p_who text, p_private boolean) returns table (tbl text, n bigint) language plpgsql as $$
declare s record; v bigint;
begin
  for s in select * from public.firm_asset_specs() x where public.firm_asset_spec_ready(x.needs, x.tbl, x.col, x.pk) loop
    execute format('select count(*) from public.%I t where t.%I = $1 and (%s) %s', s.tbl, s.col, s.firm_expr, case when p_private then 'is null' else '= t.f()' end)
      into v using t.u(p_who);
    tbl := s.tbl || '.' || s.col; n := v; return next;
  end loop;
end $$;
create temp table own_before as select * from t.held('L', true);
select t.eq('he holds office work and his own work in every table the list names',
  (select string_agg(tbl, ' ') from own_before p join t.held('L', false) o using (tbl) where o.n = 0 or (p.n = 0 and tbl <> 'hearings.assignee_user_id')), null);
-- one person's write, kept; «done» or the error
create or replace function t.act(p_who text, p_sql text) returns text language plpgsql as $$
declare n int; out text := 'done';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', t.u(p_who), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin
    set local role authenticated;
    execute p_sql; get diagnostics n = row_count;
    if n <> 1 then out := n || ' rows'; end if;
  exception when others then out := 'ERR ' || sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return out;
end $$;
create or replace function t.remove_l() returns text language sql immutable as $$ select format('update public.firm_members set status = ''removed'' where firm_id = %L and user_id = %L', t.f(), t.u('L')) $$;

-- ── 1. every way out, with the plan running, ended, and never there ──────────
create or replace function t.way_out(p_plan text, p_who text) returns void language plpgsql as $$
declare v_label text := p_plan || ', ' || p_who || case p_who when 'L' then ' leaves' else ' removes him' end;
begin
  delete from public.subscriptions where user_id = t.u('O');
  if p_plan <> 'none' then
    insert into public.subscriptions (user_id, plan_id, tier, status, current_period_end)
      values (t.u('O'), 'firm-basic', 'pro', 'active', now() + case p_plan when 'ended' then interval '-1 day' else interval '30 days' end);
  end if;
  perform t.eq(v_label || ': the limit of the office', public.office_scope_capped(t.u('O'), t.f())::text, (p_plan <> 'running')::text);
  perform t.eq(v_label, case p_who when 'L' then t.act('L', format('select public.leave_firm(%L)', t.f())) else t.act(p_who, t.remove_l()) end, 'done');
  perform t.eq(v_label || ': he is out', (select status from public.firm_members where user_id = t.u('L')), 'removed');
  perform t.eq(v_label || ': no row of the office is left with him', (select string_agg(tbl || '=' || n, ' ') from t.held('L', false) where n <> 0), null);
  perform t.eq(v_label || ': his own rows stay his', (select string_agg(a.tbl || ' ' || b.n || '>' || a.n, ', ') from t.held('L', true) a join own_before b using (tbl) where a.n <> b.n), null);
  perform t.eq(v_label || ': nothing is deleted', (select string_agg(n::text, ' ') from (values
      ((select count(*) from public.service_requests where id like 'lv-%' or id like 'case-%')), ((select count(*) from public.lawyer_clients)),
      ((select count(*) from public.canvas_boards)), ((select count(*) from public.payments where id like 'p-%')), ((select count(*) from public.contract_party_national_ids))) v(n)), '9 6 2 5 2');
  perform t.eq(v_label || ': the office''s cases are with its account', (select string_agg(id || case requester_user_id when t.u('O') then '=O' when t.u('C') then '=C' when t.u('L') then '=L' end || case assigned_to when t.u('O') then 'O' when t.u('L') then 'L' end, ' ' order by id)
      from public.service_requests where id like 'lv-%'), 'lv-1=LL lv-2=OO lv-c=CO lv-d=OO lv-o=OO');
  perform t.eq(v_label || ': the fee statements of the office''s work, and not his own', (select string_agg(id || case owner_user_id when t.u('O') then '=O' when t.u('L') then '=L' end, ' ' order by id) from public.payments where id like 'p-%'),
      'p-card=O p-case=O p-contract=O p-own-card=L p-own-case=L');
  perform t.eq(v_label || ': M''s hearing has somebody to attend it', (select (owner_user_id = t.u('M') and assignee_user_id = t.u('O'))::text from public.hearings where id = t.id(3)), 'true');
  perform t.eq(v_label || ': … and M''s task', (select (owner_user_id = t.u('M') and assignee_user_id = t.u('O'))::text from public.tasks where id = t.id(3)), 'true');
  perform t.eq(v_label || ': the time he wrote keeps his name', (select count(*)::text from public.time_entries where created_by = t.u('L')), '2');
  perform t.eq(v_label || ': he reads no case of the office', t.one('L', $q$select string_agg(id, ' ' order by id) from public.service_requests where id like 'lv-%' or id like 'case-%'$q$), 'case-own lv-1');
  perform t.eq(v_label || ': the mark of the move is gone', coalesce(current_setting('nzamy.firm_work_returns', true), ''), '');
end $$;
do $$
declare p text; w text;
begin
  foreach p in array array['ended', 'running', 'none'] loop
    foreach w in array array['O', 'PM', 'HR', 'L'] loop
      begin
        perform t.way_out(p, w);
        raise exception using errcode = 'R30CC';
      exception when sqlstate 'R30CC' then null;
      end;
    end loop;
  end loop;
end $$;

-- owner ٣١٢: a consulting office leaves the court rows with him, and takes the rest
savepoint s;
update public.firm_profiles set firm_kind = 'consulting_office' where id = t.f();
select t.eq('a consulting office removes him', t.act('O', t.remove_l()), 'done');
select t.eq('… the hearings, stages and dates stay in his name, nothing else', (select string_agg(tbl || '=' || n, ' ' order by tbl) from t.held('L', false) where n <> 0),
  'case_stages.owner_user_id=1 deadlines.owner_user_id=1 hearings.assignee_user_id=1 hearings.owner_user_id=1');
rollback to s;

-- ── 2. an account that is deleted hands the same rows over ───────────────────
savepoint s;
select t.eq('his account is deleted: the same work returns under the same ended plan', (public.transfer_firm_assets(t.u('L'), null, 'account_deleted') ->> 'refused'), '{}');
select t.eq('… no row of the office is left with him', (select string_agg(tbl || '=' || n, ' ') from t.held('L', false) where n <> 0), null);
rollback to s;
select t.eq('a dry run moves nothing', (public.transfer_firm_assets(t.u('L'), null, 'account_deleted', true) ->> 'total') || ' ' || (select count(*) from public.firm_asset_transfers), '40 0');

-- ── 3. the two limits stand ──────────────────────────────────────────────────
select t.eq('an ended plan: the firm account takes no new case', t.act('O', format('insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values (''n'', %L, %L, ''business_case'', ''x'', '''', ''{}'', ''lawyer'', ''assigned'', ''{"status":"not_required"}'', %L, ''{}'')', t.u('O'), t.u('O'), t.f())), 'ERR P0001 plan_limit:cases');
select t.eq('… and no new card', t.act('O', format('insert into public.lawyer_clients (owner_user_id, firm_id, name) values (%L, %L, ''x'')', t.u('O'), t.f())), 'ERR P0001 plan_limit:clients');
do $$ begin
  update public.service_requests set requester_user_id = t.u('O'), assigned_to = t.u('O') where id = 'lv-2';
  raise exception 'FAIL a case given to the firm account by hand no longer meets the limit';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'plan_limit:cases' then raise; end if; raise notice 'ok   a case given to the firm account by hand meets the limit';
end $$;
do $$ begin
  perform set_config('nzamy.firm_work_returns', 'on', true);
  update public.lawyer_clients set owner_user_id = t.u('M') where id = t.id(2);
  raise exception 'FAIL the mark opens the limit for a colleague';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'plan_limit:clients' then raise; end if; raise notice 'ok   the mark opens nothing for a colleague';
end $$;
do $$ begin
  perform set_config('nzamy.firm_work_returns', 'on', true);
  update public.lawyer_clients set owner_user_id = t.u('O'), firm_id = t.f() where id = t.id(1);
  raise exception 'FAIL the mark brings a private card into the office';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'plan_limit:clients' then raise; end if; raise notice 'ok   the mark opens nothing for a card that changes space';
end $$;

-- ── 4. what the office sees ──────────────────────────────────────────────────
create or replace function t.saw(p_who text) returns text language sql as $$
  select t.one(p_who, format('select string_agg(kind || ''='' || moved || case when this_change then '''' else '' (older)'' end, '' '' order by kind) from public.firm_member_handover(%L)', t.f())) $$;
select t.eq('nobody was removed yet', t.saw('O'), null);
select t.eq('the HR manager removes him', t.act('HR', t.remove_l()), 'done');
select t.eq(p || ' reads how much came back', t.saw(p), 'activity_events=1 attachments=1 canvas_boards=1 case_graphs=1 case_notes=1 case_stages=1 case_tracking_links=1 consultation_notes=1 consultations=2 contract_party_national_ids=1 contracts=1 dashboard_notes=1 deadline_rules=1 deadlines=1 hearings=2 lawyer_client_notes=1 lawyer_clients=5 payments=3 service_requests=8 tasks=2')
  from unnest(array['O', 'PM', 'HR']) p;
select t.eq(p || ' does not', t.saw(p), null) from unnest(array['PA', 'M', 'OA', 'FM', 'L', 'X', 'C', 'A']) p;
-- he comes back with nothing and goes again: the numbers are the older ones, and say so
set local session_replication_role = replica;
update public.firm_members set updated_at = now() + interval '1 hour' where user_id = t.u('L');
set local session_replication_role = origin;
select t.eq('a later change of his membership is not the move', (t.saw('O') like '%(older)%')::text, 'true');
set local session_replication_role = replica;
update public.firm_members set status = 'active' where user_id = t.u('L');
set local session_replication_role = origin;
select t.eq('once he is a member again nothing is shown', t.saw('O'), null);
rollback;
