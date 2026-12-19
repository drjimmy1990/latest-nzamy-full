-- r32c_consultations_management_read.test.sql — proves 20270121_31 (owner v10,
-- 19 Dec 2026, R30 Q14): the firm account and the managing partner READ the
-- firm's consultations; everybody else is answered as before; nobody but a
-- consultation's own people changes it; a member's personal consultation is
-- never the office's.
--
-- CHAIN: every file of supabase/migrations in name order (20270121_31 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROLS (both must FAIL):
--   * without 20270121_31 → «FAIL the firm account reads the firm's consultations: got -»;
--   * with its case_visible() alone (parts 1, 3 and 4 left out) →
--     «FAIL O reads the office's notes, never a private one, and no removed
--     note: got firm 2 …»; with every check printed instead of stopping, each
--     write of section 3 is let through for O and PM too.
\set ON_ERROR_STOP 1
begin;
\set CONS 'select coalesce(string_agg(id, \',\' order by id), \'-\') from public.consultations'
\set REQS 'select coalesce(string_agg(id, \',\' order by id), \'-\') from public.service_requests where type = \'consultation\''

set local session_replication_role = replica;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('O'), 'firm-basic', 'pro', 'active');
-- L's personal consultation; a consultation and a managing partner of another firm
insert into public.firm_profiles (id, owner_user_id, name_ar) values ('ffffffff-0000-4000-8000-0000000000f2', t.u('X'), 'مكتب آخر');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at) values
  ('ffffffff-0000-4000-8000-0000000000f2', t.u('X'), 'managing_partner', 'active', now());
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('consult-own', t.u('L'), t.u('L'), 'consultation', 'استشارة خاصة', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('consult-x',   t.u('X'), t.u('X'), 'consultation', 'استشارة مكتب آخر', '', '{}', 'lawyer', 'assigned', '{}', 'ffffffff-0000-4000-8000-0000000000f2', '{}');
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode) values
  ('c-consult-own', 'consult-own', t.u('L'), t.u('L'), null, 'requested', 'in-person'),
  ('c-consult-x', 'consult-x', t.u('X'), t.u('X'), 'ffffffff-0000-4000-8000-0000000000f2', 'requested', 'in-person');
insert into public.consultation_notes (consultation_id, author_user_id, original_author_id, body, visibility) values
  ('c-consult-l', t.u('L'), t.u('L'), 'للمكتب', 'firm'), ('c-consult-l', t.u('L'), t.u('L'), 'خاصة', 'private'),
  ('c-consult-own', t.u('L'), t.u('L'), 'خاصة', 'private');
insert into public.case_notes (id, request_id, author_user_id, original_author_id, firm_id, body, visibility, deleted_at, deleted_by) values
  ('00000000-0000-4000-9000-0000000000a1', 'consult-l', t.u('L'), t.u('L'), t.f(), 'ملاحظة', 'firm', null, null),
  ('00000000-0000-4000-9000-0000000000a2', 'consult-l', t.u('L'), t.u('L'), t.f(), 'محذوفة', 'firm', now(), t.u('L'));
insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values ('م', t.u('L'), t.f(), 'consult-l');
insert into public.hearings (title, hearing_date, owner_user_id, firm_id, case_request_id) values ('ج', current_date, t.u('L'), t.f(), 'consult-l'), ('ج', current_date, t.u('L'), t.f(), 'case-l');
insert into public.deadlines (title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) values ('د', current_date, current_date, t.u('L'), t.f(), 'consult-l'), ('د', current_date, current_date, t.u('L'), t.f(), 'case-l');
insert into public.case_stages (owner_user_id, firm_id, case_request_id) values (t.u('L'), t.f(), 'consult-l');
insert into public.case_graphs (owner_user_id, firm_id, case_request_id) values (t.u('L'), t.f(), 'consult-l'), (t.u('L'), t.f(), 'case-l');
insert into public.canvas_boards (name, owner_user_id, firm_id, case_request_id) values ('ل', t.u('L'), t.f(), 'consult-l'), ('ل', t.u('L'), t.f(), 'case-l');
insert into public.case_free_boards (case_request_id, created_by, updated_by) values ('consult-l', t.u('L'), t.u('L'));
insert into public.contracts (id, title, owner_user_id, firm_id, request_id) values ('k-consult', 'ع', t.u('L'), t.f(), 'consult-l'), ('k-case', 'ع', t.u('L'), t.f(), 'case-l');
set local session_replication_role = origin;

-- ── 1. who reads ────────────────────────────────────────────────────────────
select t.eq('the firm account reads the firm''s consultations', t.one('O', :'CONS'), 'c-consult-c,c-consult-l');
select t.eq('the managing partner reads them', t.one('PM', :'CONS'), 'c-consult-c,c-consult-l');
select t.eq(p || ': the requests behind them', t.one(p, :'REQS'), 'consult-c,consult-l') from unnest(array['O','PM']) p;
select t.eq('its lawyer reads his, the personal one too', t.one('L', :'CONS'), 'c-consult-c,c-consult-l,c-consult-own');
select t.eq('its client reads his', t.one('C', :'CONS'), 'c-consult-c,c-consult-mkt');
select t.eq(p || ' reads no consultation of a colleague', t.one(p, :'CONS'), '-') from unnest(array['PA','SL','T','S','OA','HR','FM','CM']) p;
select t.eq(p || ': nor its request', t.one(p, :'REQS'), '-') from unnest(array['PA','SL','T','S','OA','HR','FM','CM']) p;
select t.eq('a colleague reads his own market one only', t.one('M', :'CONS'), 'c-consult-mkt');
select t.eq('the managing partner of another firm reads his firm''s only', t.one('X', :'CONS'), 'c-consult-x');
select t.eq('a platform admin with no session grant', t.one('A', :'CONS'), '-');

-- what hangs on it
create or replace function t.hangs(p_who text) returns text language sql as $$
  select t.one(p_who, $q$select concat_ws(' ',
    (select string_agg(visibility, ',' order by visibility) from public.consultation_notes where consultation_id = 'c-consult-l'),
    (select count(*) from public.case_notes where request_id = 'consult-l'),
    (select count(*) from public.tasks where case_request_id = 'consult-l'),
    (select count(*) from public.hearings where case_request_id = 'consult-l'),
    (select count(*) from public.deadlines where case_request_id = 'consult-l'),
    (select count(*) from public.contracts where request_id = 'consult-l'))$q$)
$$;
select t.eq('its lawyer', t.hangs('L'), 'firm,private 2 1 1 1 1');
select t.eq(p || ' reads the office''s notes, never a private one, and no removed note', t.hangs(p), 'firm 1 1 1 1 1') from unnest(array['O','PM']) p;
select t.eq(p || ' reads nothing that hangs on it', t.hangs(p), '0 0 0 0 0') from unnest(array['PA','M','OA','HR','FM','X']) p;

-- ── 2. the personal consultation ────────────────────────────────────────────
select t.eq(p || ' does not see the personal consultation', t.one(p, $$select concat_ws(' ',
    (select count(*) from public.service_requests where id = 'consult-own'), (select count(*) from public.consultations where id = 'c-consult-own'),
    (select count(*) from public.consultation_notes where consultation_id = 'c-consult-own'))$$), '0 0 0')
  from unnest(array['O','PM','PA','SL','M','OA','HR','FM','C','X']) p;
select t.eq('its lawyer changes it', t.rows('L', $$update public.consultations set specialty = 'x' where id = 'c-consult-own'$$), '1');
select t.eq('and writes his note on it', t.rows('L', $$insert into public.consultation_notes (consultation_id, author_user_id, body, visibility) values ('c-consult-own', t.u('L'), 'x', 'private')$$), '1');

-- ── 3. reading is not changing ──────────────────────────────────────────────
-- %1$s = who. The same list is run by the managers (refused) and by its lawyer (let through).
create temp table act (n int, what text, sql text) on commit drop;
insert into act values
  (1,  'changes the consultation', $$update public.consultations set specialty = 'x' where id = 'c-consult-l'$$),
  (2,  'moves it to another lawyer', $$update public.service_requests set assigned_to = t.u('%1$s') where id = 'consult-l'$$),
  (3,  'writes a private note', $$insert into public.consultation_notes (consultation_id, author_user_id, body, visibility) values ('c-consult-l', t.u('%1$s'), 'x', 'private')$$),
  (4,  'writes an office note', $$insert into public.consultation_notes (consultation_id, author_user_id, body, visibility) values ('c-consult-l', t.u('%1$s'), 'x', 'firm')$$),
  (5,  'writes a case note', $$insert into public.case_notes (request_id, author_user_id, firm_id, body, visibility) values ('consult-l', t.u('%1$s'), t.f(), 'x', 'firm')$$),
  (6,  'writes a dashboard note', $$insert into public.dashboard_notes (author_user_id, case_request_id, body) values (t.u('%1$s'), 'consult-l', 'x')$$),
  (7,  'adds a task', $$insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values ('x', t.u('%1$s'), t.f(), 'consult-l')$$),
  (8,  'adds a hearing', $$insert into public.hearings (title, hearing_date, owner_user_id, firm_id, case_request_id) values ('x', current_date, t.u('%1$s'), t.f(), 'consult-l')$$),
  (9,  'adds a deadline', $$insert into public.deadlines (title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) values ('x', current_date, current_date, t.u('%1$s'), t.f(), 'consult-l')$$),
  (10, 'adds a stage', $$insert into public.case_stages (owner_user_id, firm_id, case_request_id) values (t.u('%1$s'), t.f(), 'consult-l')$$),
  (11, 'adds a board', $$insert into public.canvas_boards (name, owner_user_id, firm_id, case_request_id) values ('x', t.u('%1$s'), t.f(), 'consult-l')$$),
  (12, 'adds a contract', $$insert into public.contracts (id, title, owner_user_id, firm_id, request_id) values ('k-x', 'x', t.u('%1$s'), t.f(), 'consult-l')$$),
  (13, 'moves a hearing', $$update public.hearings set title = 'x' where case_request_id = 'consult-l'$$),
  (14, 'changes a deadline', $$update public.deadlines set title = 'x' where case_request_id = 'consult-l'$$),
  (15, 'changes a stage', $$update public.case_stages set updated_at = now() where case_request_id = 'consult-l'$$),
  (16, 'changes the map', $$update public.case_graphs set updated_at = now() where case_request_id = 'consult-l'$$),
  (17, 'changes a board', $$update public.canvas_boards set name = 'x' where case_request_id = 'consult-l'$$),
  (18, 'changes the free board', $$update public.case_free_boards set updated_by = t.u('%1$s') where case_request_id = 'consult-l'$$),
  (19, 'changes the contract', $$update public.contracts set title = 'x' where request_id = 'consult-l'$$),
  (20, 'adds himself to it', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('%1$s'), t.f(), t.u('%1$s'))$$);
grant select on act to public;
create or replace function t.act(p_who text) returns text language sql as $$
  select string_agg(n || ':' || t.rows(p_who, replace(sql, '%1$s', p_who)), ' ' order by n) from act where n <> 2
$$;
select t.eq('O changes the consultation', t.rows('O', (select sql from act where n = 1)), '0');
select t.eq(p || ' ' || what, t.rows(p, replace(sql, '%1$s', p)), case when sql like 'insert%' then 'ERR 42501' else '0' end)
  from act, unnest(array['O','PM','M','OA','X']) p order by n, p;
select t.eq('its lawyer is let through all of it', t.act('L'), '1:1 3:1 4:1 5:1 6:1 7:1 8:1 9:1 10:1 11:1 12:1 13:1 14:1 15:1 16:1 17:1 18:1 19:1 20:1');
select t.eq(p || ' closes the consultation to its other readers', t.one(p, $$select public.set_case_restricted('consult-l', true)::text$$), 'ERR 42501') from unnest(array['O','PM','M','X']) p;
select t.eq(p || ' brings back a removed note', t.one(p, $$select public.restore_case_note('00000000-0000-4000-9000-0000000000a2')::text$$), 'false') from unnest(array['O','PM','M']) p;
select t.eq(p || ' may hand the consultation to nobody', t.one(p, $$select public.can_manage_case_team('consult-l')::text$$), 'false') from unnest(array['O','PM','PA','M','OA','X']) p;
select t.eq('its lawyer may', t.one('L', $$select public.can_manage_case_team('consult-l')::text$$), 'true');
-- a note of his own does not travel to a consultation he only reads
select t.eq('a note moved onto it', t.rows('PM', $$with n as (select 1) update public.consultation_notes set consultation_id = 'c-consult-c' where author_user_id = t.u('PM')$$), '0');
set local session_replication_role = replica;
insert into public.consultation_notes (consultation_id, author_user_id, original_author_id, body, visibility) values ('c-consult-c', t.u('PM'), t.u('PM'), 'x', 'private');
set local session_replication_role = origin;
select t.eq('a note of his moved onto another consultation he only reads', t.rows('PM', $$update public.consultation_notes set consultation_id = 'c-consult-l' where author_user_id = t.u('PM')$$), 'ERR 42501');

-- ── 4. a case is untouched ──────────────────────────────────────────────────
select t.eq(p || ' still works on a case', t.rows(p, $$update public.hearings set title = 'x' where case_request_id = 'case-l'$$) || t.rows(p, $$update public.contracts set title = 'x' where id = 'k-case'$$)
    || t.rows(p, $$update public.case_graphs set updated_at = now() where case_request_id = 'case-l'$$) || t.rows(p, $$update public.canvas_boards set name = 'x' where case_request_id = 'case-l'$$)
    || t.rows(p, format($q$insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values ('x', %L, %L, 'case-l')$q$, t.u(p), t.f())), '11111') from unnest(array['O','PM']) p;
select t.eq(p || ' still restricts a case', t.one(p, $$select public.set_case_restricted('case-m', true)::text$$), 'true') from unnest(array['O','PM']) p;
select t.eq('a task and a note on no case', t.rows('M', $$insert into public.tasks (title, owner_user_id, firm_id) values ('x', t.u('M'), t.f())$$) || t.rows('M', $$insert into public.dashboard_notes (author_user_id, body) values (t.u('M'), 'x')$$), '11');
select t.eq('the firm account still manages a case team', t.rows('O', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('case-l', t.u('M'), t.f(), t.u('O'))$$), '1');

-- ── 4b. the firm of a consultation is the server's ──────────────────────────
select t.eq('its lawyer takes it out of the office', t.rows('L', $$update public.consultations set firm_id = null where id = 'c-consult-l'$$), 'ERR 42501');
select t.eq('… or into another', t.rows('L', $$update public.consultations set firm_id = 'ffffffff-0000-4000-8000-0000000000f2' where id = 'c-consult-l'$$), 'ERR 42501');
select t.eq('… or stamps his personal one', t.rows('L', format('update public.consultations set firm_id = %L where id = %L', t.f(), 'c-consult-own')), 'ERR 42501');
select t.eq('… and still works on both', t.rows('L', $$update public.consultations set specialty = 'x', firm_id = firm_id where id in ('c-consult-l', 'c-consult-own')$$), '2');
select t.eq('the firm account still reads it', t.one('O', :'CONS'), 'c-consult-c,c-consult-l');
-- the server's own writes go on. The request's status, from the lawyer's session, carries over …
select t.eq('L cancels the request behind it', t.one('L', $$with u as (update public.service_requests set status = 'cancelled' where id = 'consult-own' returning 1) select count(*)::text from u$$), '1');
select t.eq('… the consultation follows', (select status || ' ' || coalesce(firm_id::text, '-') from public.consultations where id = 'c-consult-own'), 'cancelled -');
-- … the request's firm, set by the server, reaches the consultation …
create or replace function t.server(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  begin execute p_sql into v; exception when others then v := 'ERR ' || sqlstate; end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
select t.eq('the server files a request in the office', t.server(format('update public.service_requests set firm_id = %L where id = %L returning id', t.f(), 'consult-mkt')), 'consult-mkt');
select t.eq('… the consultation follows', (select firm_id::text from public.consultations where request_id = 'consult-mkt'), t.f()::text);
select t.eq('the server sets it on the consultation itself', t.server($$update public.consultations set firm_id = null where request_id = 'consult-mkt' returning coalesce(firm_id::text, '-')$$), '-');
-- … and a conversion: the case from the server, the link from the lawyer's session (buildConsultationLinkPatch)
select t.eq('the server opens the case of a consultation', t.server(format($q$insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, source_consultation_id)
  values ('case-conv', %L, %L, 'service', 'ق', '', '{}', 'lawyer', 'assigned', '{"amount":0,"status":"not_required"}', %L, 'c-consult-l') returning firm_id::text$q$, t.u('L'), t.u('L'), t.f())), t.f()::text);
select t.eq('… and the lawyer''s session links it', t.one('L', $$update public.consultations set converted_case_request_id = 'case-conv', outcome = 'converted_to_case', status = 'completed', ended_at = now() where id = 'c-consult-l' returning firm_id::text$$), t.f()::text);

-- ── 4c. a note is shared with the office only on what is the office's ───────
set local session_replication_role = replica;
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('case-mkt-o', t.u('C'), t.u('O'), 'service', 'طلب عميل إلى حساب المكتب', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('case-mkt-l', t.u('C'), t.u('L'), 'service', 'طلب عميل إلى ل', '', '{}', 'lawyer', 'assigned', '{}', null, '{}');
set local session_replication_role = origin;
create temp table notes (tbl text, sql text) on commit drop;
grant select on notes to public;
insert into notes values
  ('case note', 'insert into public.case_notes (request_id, author_user_id, original_author_id, firm_id, body, visibility) values (%1$L, %2$L, %2$L, %3$L, ''س'', %4$L)'),
  ('dashboard note', 'insert into public.dashboard_notes (case_request_id, author_user_id, firm_id, body, visibility) values (%1$L, %2$L, %3$L, ''س'', %4$L)');
select t.eq('L shares a ' || tbl || ' on ' || c || ' (' || v || ')', t.rows('L', format(sql, c, t.u('L'), t.f(), v)), want)
  from notes, (values ('case-own', 'firm', 'ERR 42501'), ('case-own', 'case_team', 'ERR 42501'), ('consult-own', 'firm', 'ERR 42501'), ('case-mkt-l', 'firm', 'ERR 42501'),
                      ('case-l', 'firm', '1'), ('case-l', 'case_team', '1')) x(c, v, want);
select t.eq('L keeps a ' || tbl || ' on his private case', t.rows('L', format(sql, 'case-own', t.u('L'), null, 'private')), '1') from notes;
select t.eq('L shares a note on no case', t.rows('L', format((select sql from notes where tbl = 'dashboard note'), null, t.u('L'), t.f(), 'firm')), '1');
select t.eq('the firm account shares a ' || tbl || ' on a client''s request sent to it', t.rows('O', format(sql, 'case-mkt-o', t.u('O'), t.f(), 'firm')), '1') from notes;

-- ── 5. added, handed over, left ─────────────────────────────────────────────
select t.eq('its lawyer adds a colleague', t.rows('L', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('M'), t.f(), t.u('L'))$$), '1');
set local session_replication_role = replica;
insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('M'), t.f(), t.u('L')), ('consult-l', t.u('PM'), t.f(), t.u('L'));
insert into public.tasks (title, owner_user_id, assignee_user_id, firm_id, case_request_id) values ('من صاحبها', t.u('L'), t.u('SL'), t.f(), 'consult-c'), ('من المدير', t.u('PM'), t.u('PA'), t.f(), 'consult-c');
set local session_replication_role = origin;
select t.eq('the added colleague reads it and works on it', t.one('M', :'CONS') || ' ' || t.rows('M', (select sql from act where n = 1)), 'c-consult-l,c-consult-mkt 1');
select t.eq('the added managing partner works on it', t.rows('PM', replace((select sql from act where n = 4), '%1$s', 'PM')) || t.rows('PM', (select sql from act where n = 1)), '11');
select t.eq('… and still not on the other', t.rows('PM', $$update public.consultations set specialty = 'x' where id = 'c-consult-c'$$), '0');
select t.eq('a task its lawyer handed over opens it', t.one('SL', :'CONS') || ' ' || t.rows('SL', $$update public.consultations set specialty = 'x' where id = 'c-consult-c'$$), 'c-consult-c 1');
select t.eq('a task a manager made opens it to nobody', t.one('PA', :'CONS'), '-');
set local session_replication_role = replica;
update public.service_requests set is_restricted = true where id = 'consult-l';
update public.firm_members set status = 'suspended' where user_id in (t.u('M'), t.u('SL'));
set local session_replication_role = origin;
select t.eq('restricted: the managers read it, as a restricted case', t.one('O', :'CONS') || ' ' || t.one('PM', :'CONS'), 'c-consult-c,c-consult-l c-consult-c,c-consult-l');
select t.eq('a former member loses it', t.one('M', :'CONS') || ' ' || t.one('SL', :'CONS'), 'c-consult-mkt -');
set local session_replication_role = replica;
update public.firm_members set status = 'suspended' where user_id = t.u('PM');
set local session_replication_role = origin;
select t.eq('a former managing partner loses them', t.one('PM', :'CONS'), '-');
rollback;
