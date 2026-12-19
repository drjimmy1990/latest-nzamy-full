-- r32c_member_private_space.test.sql — proves 20270121_30 (owner v10, 19 Dec
-- 2026, R30 Q17) and the rule it rests on: a case a firm member keeps in his
-- personal space (no firm_id) is read by nobody in the office, nor is anything
-- that hangs on it; and each space follows its own plan's limits.
--
-- CHAIN: every file of supabase/migrations in name order (20270121_30 and _33 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270121_30 →
--   «FAIL the task L stamps with the firm on his private case is private: got ffffffff…».
\set ON_ERROR_STOP 1
begin;
\set REQS 'select coalesce(string_agg(id, \',\' order by id), \'-\') from public.service_requests where id in (\'case-own\', \'consult-own\')'

set local session_replication_role = replica;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('O'), 'firm-basic', 'pro', 'active');
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('consult-own', t.u('L'), t.u('L'), 'consultation', 'استشارة خاصة', '', '{}', 'lawyer', 'assigned', '{}', null, '{}');
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode)
  values ('c-consult-own', 'consult-own', t.u('L'), t.u('L'), null, 'requested', 'in-person');
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) values
  ('00000000-0000-4000-9000-000000000001', t.u('L'), null, 'موكّل خاص'),
  ('00000000-0000-4000-9000-000000000002', t.u('L'), t.f(), 'موكّل المكتب');
set local session_replication_role = origin;

-- ── 1. whatever a session stamps, a row on a private case carries no firm ───
create temp table filed (what text, firm uuid) on commit drop;
grant all on filed to public;
create or replace function t.file(p_what text, p_sql text) returns void language plpgsql as $$
declare v uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', t.u('L'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  execute p_sql into v;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  insert into filed values (p_what, v);
end $$;
select t.file('task',     format($q$insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values ('مهمة', %L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('hearing',  format($q$insert into public.hearings (title, hearing_date, owner_user_id, firm_id, case_request_id) values ('جلسة', current_date, %L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('deadline', format($q$insert into public.deadlines (title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) values ('مهلة', current_date, current_date, %L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('stage',    format($q$insert into public.case_stages (owner_user_id, firm_id, case_request_id) values (%L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('graph',    format($q$insert into public.case_graphs (owner_user_id, firm_id, case_request_id) values (%L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('board',    format($q$insert into public.canvas_boards (name, owner_user_id, firm_id, case_request_id) values ('لوحة', %L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('contract', format($q$insert into public.contracts (id, title, owner_user_id, firm_id, request_id) values ('k-own', 'عقد خاص', %L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.f()));
select t.file('activity', format($q$insert into public.activity_events (kind, summary, owner_user_id, actor_user_id, firm_id, case_request_id) values ('case.note', 'سر', %L, %L, %L, 'case-own') returning firm_id$q$, t.u('L'), t.u('L'), t.f()));
select t.eq('the ' || what || ' L stamps with the firm on his private case is private', coalesce(firm::text, '-'), '-') from filed;
-- an office row does not leave the office: neither onto a private case …
insert into public.contracts (id, title, owner_user_id, firm_id) values ('k-office', 'عقد المكتب', t.u('L'), t.f());
insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values ('مهمة تُنقل', t.u('L'), t.f(), null);
insert into public.hearings (title, hearing_date, owner_user_id, firm_id, case_request_id) values ('جلسة تُنقل', current_date, t.u('L'), t.f(), 'case-l');
select t.eq('L moves the office''s contract onto his private case', t.rows('L', $$update public.contracts set request_id = 'case-own' where id = 'k-office'$$), 'ERR 42501');
select t.eq('L moves the office''s task onto it', t.rows('L', $$update public.tasks set case_request_id = 'case-own' where title = 'مهمة تُنقل'$$), 'ERR 42501');
select t.eq('L moves the office''s hearing onto it', t.rows('L', $$update public.hearings set case_request_id = 'case-own' where title = 'جلسة تُنقل'$$), 'ERR 42501');
select t.eq('… taking the firm off in the same write', t.rows('L', $$update public.hearings set case_request_id = 'case-own', firm_id = null where title = 'جلسة تُنقل'$$), 'ERR 42501');
-- … nor by taking its firm off …
select t.eq('L takes the firm off the office''s ' || x.t, t.rows('L', format('update public.%I set firm_id = null where %s', x.t, x.w)), 'ERR 42501')
  from (values ('contracts', $$id = 'k-office'$$), ('tasks', $$title = 'مهمة تُنقل'$$), ('hearings', $$title = 'جلسة تُنقل'$$)) x(t, w);
-- … and off its case it is the office's still; on another case of the office too
select t.eq('L takes the hearing off its case', t.one('L', $$update public.hearings set case_request_id = null where title = 'جلسة تُنقل' returning firm_id::text$$), t.f()::text);
select t.eq('L puts the task on a case of the office', t.one('L', $$update public.tasks set case_request_id = 'case-l' where title = 'مهمة تُنقل' returning firm_id::text$$), t.f()::text);
select t.eq('M reads the hearing as before', t.one('M', $$select count(*)::text from public.hearings where title = 'جلسة تُنقل'$$), '1');
-- a private row: taken off its case it stays private; its edits go on
select t.eq('L takes a private hearing off its case', t.one('L', $$update public.hearings set case_request_id = null where case_request_id = 'case-own' returning coalesce(firm_id::text, '-')$$), '-');
select t.eq('… nobody else reads it', t.one('O', $$select count(*)::text from public.hearings where owner_user_id = t.u('L') and firm_id is null$$), '0');
select t.eq('… and back on it', t.rows('L', $$update public.hearings set case_request_id = 'case-own' where owner_user_id = t.u('L') and firm_id is null$$), '1');
update public.hearings set case_request_id = 'case-own' where owner_user_id = t.u('L') and firm_id is null;
-- a row an older version stamped with the firm on a private case is put right by its next write
set local session_replication_role = replica;
update public.case_graphs set firm_id = t.f() where case_request_id = 'case-own';
set local session_replication_role = origin;
select t.eq('L saves a map an older version stamped', t.one('L', $$update public.case_graphs set nodes = '[]', firm_id = null where case_request_id = 'case-own' returning coalesce(firm_id::text, '-')$$), '-');
-- the firm's own case is untouched
insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values ('مهمة المكتب', t.u('L'), t.f(), 'case-l'), ('مهمة بلا قضية', t.u('L'), t.f(), null);
select t.eq('a task on the firm''s case keeps the firm', (select string_agg(firm_id::text, ',') from public.tasks where title = 'مهمة المكتب'), t.f()::text);
select t.eq('a task on no case keeps the firm', (select string_agg(firm_id::text, ',') from public.tasks where title = 'مهمة بلا قضية'), t.f()::text);

-- ── 2. who reads the private case, the private consultation and their rows ──
create or replace function t.sees(p_who text) returns text language sql as $$
  select t.one(p_who, $q$select concat_ws(' ',
    (select count(*) from public.service_requests where id in ('case-own', 'consult-own')),
    (select count(*) from public.consultations where id = 'c-consult-own'),
    (select count(*) from public.lawyer_clients where name = 'موكّل خاص'),
    (select count(*) from public.tasks where case_request_id = 'case-own'),
    (select count(*) from public.hearings where case_request_id = 'case-own'),
    (select count(*) from public.deadlines where case_request_id = 'case-own'),
    (select count(*) from public.case_stages where case_request_id = 'case-own'),
    (select count(*) from public.case_graphs where case_request_id = 'case-own'),
    (select count(*) from public.canvas_boards where case_request_id = 'case-own'),
    (select count(*) from public.contracts where request_id = 'case-own'),
    (select count(*) from public.activity_events where case_request_id = 'case-own'))$q$)
$$;
select t.eq('L reads all that is his', t.sees('L'), '2 1 1 1 1 1 1 1 1 1 1');
select t.eq(p || ' reads nothing of it', t.sees(p), '0 0 0 0 0 0 0 0 0 0 0')
  from unnest(array['O','PM','PA','SL','M','T','S','OA','HR','FM','CM','C','X']) p;
-- the office's card, for contrast
select t.eq('a colleague reads the office''s card', t.one('M', $$select count(*)::text from public.lawyer_clients where name = 'موكّل المكتب'$$), '1');
select t.eq('the firm account reads the office''s card', t.one('O', $$select count(*)::text from public.lawyer_clients where name = 'موكّل المكتب'$$), '1');

-- ── 2b. a note on a private card is its writer's alone ──────────────────────
\set NOTE 'insert into public.lawyer_client_notes (client_id, author_user_id, firm_id, body, visibility) values (%L, %L, %L, \'ملاحظة\', %L)'
set local session_replication_role = replica;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) values ('00000000-0000-4000-9000-000000000003', t.u('O'), null, 'موكّل حساب المكتب');
set local session_replication_role = origin;
select t.eq('L shares a note on his private card with the office', t.rows('L', format(:'NOTE', '00000000-0000-4000-9000-000000000001', t.u('L'), t.f(), 'firm')), 'ERR 42501');
select t.eq('… keeps it to himself', t.rows('L', format(:'NOTE', '00000000-0000-4000-9000-000000000001', t.u('L'), null, 'private')), '1');
select t.eq('… shares one on the office''s card', t.rows('L', format(:'NOTE', '00000000-0000-4000-9000-000000000002', t.u('L'), t.f(), 'firm')), '1');
select t.eq('… in the name of another firm', t.rows('L', format(:'NOTE', '00000000-0000-4000-9000-000000000002', t.u('L'), 'ffffffff-0000-4000-8000-0000000000f2', 'firm')), 'ERR 42501');
select t.eq('the firm account shares one on its own card, which carries no firm', t.rows('O', format(:'NOTE', '00000000-0000-4000-9000-000000000003', t.u('O'), t.f(), 'firm')), '1');

-- ── 2c. the firm account has one space: its cases from the platform carry no
--        firm, and what it files on them is the office's, as it was ────────
set local session_replication_role = replica;
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('case-mkt-o', t.u('C'), t.u('O'), 'service', 'طلب عميل إلى حساب المكتب', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('case-mkt-l', t.u('C'), t.u('L'), 'service', 'طلب عميل إلى ل', '', '{}', 'lawyer', 'assigned', '{}', null, '{}');
set local session_replication_role = origin;
create temp table kinds (what text, tbl text, col text, sql text) on commit drop;
grant select on kinds to public;
insert into kinds values
  ('task',     'tasks',         'case_request_id', 'insert into public.tasks (title, owner_user_id, firm_id, case_request_id) values (''م'', %1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('hearing',  'hearings',      'case_request_id', 'insert into public.hearings (title, hearing_date, owner_user_id, firm_id, case_request_id) values (''ج'', current_date, %1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('deadline', 'deadlines',     'case_request_id', 'insert into public.deadlines (title, trigger_date, due_date, owner_user_id, firm_id, case_request_id) values (''د'', current_date, current_date, %1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('stage',    'case_stages',   'case_request_id', 'insert into public.case_stages (owner_user_id, firm_id, case_request_id) values (%1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('graph',    'case_graphs',   'case_request_id', 'insert into public.case_graphs (owner_user_id, firm_id, case_request_id) values (%1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('board',    'canvas_boards', 'case_request_id', 'insert into public.canvas_boards (name, owner_user_id, firm_id, case_request_id) values (''ل'', %1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('contract', 'contracts',     'request_id',      'insert into public.contracts (id, title, owner_user_id, firm_id, request_id) values (gen_random_uuid()::text, ''ع'', %1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')'),
  ('activity', 'activity_events','case_request_id','insert into public.activity_events (kind, summary, owner_user_id, actor_user_id, firm_id, case_request_id) values (''case.note'', ''س'', %1$L, %1$L, %2$L, %3$L) returning coalesce(firm_id::text, ''-'')');
grant select on kinds to public;
select t.eq('the ' || what || ' the firm account files on a client''s request sent to it', t.one('O', format(sql, t.u('O'), t.f(), 'case-mkt-o')), t.f()::text) from kinds;
select t.eq('… the managing partner reads that ' || what, t.one('PM', format('select (count(*) > 0)::text from public.%I where %I = %L and firm_id = %L', tbl, col, 'case-mkt-o', t.f())), 'true') from kinds;
select t.eq('… the ' || what || ' a member files on a request sent to him', t.one('L', format(sql, t.u('L'), t.f(), 'case-mkt-l')), '-') from kinds;
select t.eq('… nobody in the office reads that ' || what, t.one(p, format('select count(*)::text from public.%I where %I = %L', tbl, col, 'case-mkt-l')), '0') from kinds, unnest(array['O','PM','M']) p;
select t.eq('the firm account moves the office''s hearing onto such a case', t.one('O', $$with h as (insert into public.hearings (title, hearing_date, owner_user_id, firm_id, case_request_id) values ('تُنقل', current_date, t.u('O'), t.f(), null) returning id) select count(*)::text from h$$)
  || t.one('O', $$update public.hearings set case_request_id = 'case-mkt-o' where title = 'تُنقل' returning firm_id::text$$), '1' || t.f()::text);
select t.eq('… a member does not', t.rows('L', $$update public.hearings set case_request_id = 'case-mkt-l' where title = 'جلسة تُنقل'$$), 'ERR 42501');

-- ── 2d. the question the routes and the forms ask before anything is written
-- (the office pays here; none of its members has a plan of his own)
select t.eq(p || ': his own space is closed', t.one(p, 'select public.my_office_scope_locked()::text'), 'true') from unnest(array['L','M','PM','T','S']) p;
select t.eq(p || ': the office''s is open', t.one(p, format('select public.my_office_scope_locked(%L)::text', t.f())), 'false') from unnest(array['L','M','PM','T','S']) p;
select t.eq('the firm account has one space', t.one('O', 'select public.my_office_scope_locked()::text') || t.one('O', format('select public.my_office_scope_locked(%L)::text', t.f())), 'falsefalse');
select t.eq('a lawyer of another office is told nothing of this one', t.one('X', format('select public.my_office_scope_locked(%L)::text', t.f())), 'true');
select t.eq('a client and the platform''s staff are not asked for a plan', t.one('C', 'select public.my_office_scope_locked()::text') || t.one('A', format('select public.my_office_scope_locked(%L)::text', t.f())), 'falsefalse');

-- ── 3. nobody opens it to the office ────────────────────────────────────────
select t.eq('the firm account adds itself to no private case', t.rows('O', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('case-own', t.u('O'), t.f(), t.u('O'))$$), 'ERR 42501');
select t.eq('the managing partner adds himself to no private case', t.rows('PM', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('case-own', t.u('PM'), t.f(), t.u('PM'))$$), 'ERR 42501');
select t.eq('a colleague writes no task on it', t.rows('M', $$update public.tasks set title = 'x' where case_request_id = 'case-own'$$), '0');
select t.eq('the firm account changes it', t.rows('O', $$update public.service_requests set title = 'x' where id = 'case-own'$$), '0');

-- ── 4. each space follows its own plan ──────────────────────────────────────
\set OWN_CASE 'insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values (gen_random_uuid()::text, %L, %L, \'business_case\', \'ق\', \'\', \'{}\', \'lawyer\', \'assigned\', \'{}\', %L, \'{}\')'
\set CARD 'insert into public.lawyer_clients (owner_user_id, name, firm_id) values (%L, \'م\', %L)'
create or replace function t.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql; raise exception using errcode = 'R30CC';
exception when sqlstate 'R30CC' then return 'ok'; when others then return sqlerrm;
end $$;
select t.eq('paid firm, no plan of his own: a case in the firm', t.try(format(:'OWN_CASE', t.u('L'), t.u('L'), t.f())), 'ok');
select t.eq('… a case in his personal space', t.try(format(:'OWN_CASE', t.u('L'), t.u('L'), null)), 'plan_limit:cases');
select t.eq('… a card in the firm', t.try(format(:'CARD', t.u('L'), t.f())), 'ok');
select t.eq('… a card in his personal space', t.try(format(:'CARD', t.u('L'), null)), 'plan_limit:clients');
-- the limit follows a card that changes space, not only a new one
select t.eq('… the office''s card moved to his personal space', t.try($$update public.lawyer_clients set firm_id = null where name = 'موكّل المكتب'$$), 'plan_limit:clients');
-- a session does not change the space of a card at all (20270121_33), so the limit above is the server's answer
select t.eq('… the same from his own session', t.rows('L', $$update public.lawyer_clients set firm_id = null where name = 'موكّل المكتب'$$), 'ERR 42501');
select t.eq('the limit is asked when a card changes space', (select string_agg(a.attname, ',' order by a.attname) from pg_trigger g
  join pg_attribute a on a.attrelid = g.tgrelid and a.attnum = any (g.tgattr::int2[]) where g.tgrelid = 'public.lawyer_clients'::regclass and g.tgname = 'trg_solo_lawyer_client_cap'), 'firm_id,owner_user_id,status');
select t.eq('… the office''s card merely edited', t.try($$update public.lawyer_clients set firm_id = firm_id, city = 'الرياض' where name = 'موكّل المكتب'$$), 'ok');
select t.eq('… the private card he has, edited', t.try($$update public.lawyer_clients set firm_id = null, city = 'الرياض' where name = 'موكّل خاص'$$), 'ok');
select t.eq('… and opened to the office, which has a plan', t.try(format('update public.lawyer_clients set firm_id = %L where name = %L', t.f(), 'موكّل خاص')), 'ok');
select t.eq('… an edit of the private case he has', t.try($$update public.service_requests set status = 'in_review' where id = 'case-own'$$), 'ok');
select t.eq('the firm account, no scope on the row', t.try(format(:'OWN_CASE', t.u('O'), t.u('O'), null)), 'ok');
select t.eq('a market case he takes is never counted', t.try(format(:'OWN_CASE', t.u('C'), t.u('L'), null)), 'ok');
set local session_replication_role = replica;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('L'), 'lawyer-pro', 'pro', 'active');
set local session_replication_role = origin;
select t.eq('his own plan: a case in his personal space', t.try(format(:'OWN_CASE', t.u('L'), t.u('L'), null)), 'ok');
select t.eq('… a card there', t.try(format(:'CARD', t.u('L'), null)), 'ok');
set local session_replication_role = replica;
update public.subscriptions set status = 'expired' where user_id = t.u('O');
set local session_replication_role = origin;
select t.eq('the firm''s plan ended, his own runs: the firm''s space is closed', t.try(format(:'OWN_CASE', t.u('L'), t.u('L'), t.f())), 'plan_limit:cases');
select t.eq('… his own is open', t.try(format(:'OWN_CASE', t.u('L'), t.u('L'), null)), 'ok');
select t.eq('… a colleague with no plan', t.try(format(:'OWN_CASE', t.u('M'), t.u('M'), null)), 'plan_limit:cases');
set local session_replication_role = replica;
insert into public.subscriptions (user_id, entity_type, entity_id, plan_id, tier, status) values (t.u('O'), 'firm', t.f(), 'firm-enterprise', 'pro', 'active');
delete from public.subscriptions where user_id = t.u('O') and entity_id is null;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('M'), 'lawyer-consultant', 'pro', 'active');
set local session_replication_role = origin;
select t.eq('a plan keyed on the firm opens the firm''s space', t.try(format(:'OWN_CASE', t.u('M'), t.u('M'), t.f())), 'ok');
select t.eq('a library plan is no office plan', t.try(format(:'OWN_CASE', t.u('M'), t.u('M'), null)), 'plan_limit:cases');
select t.eq('staff are not counted', t.try(format(:'OWN_CASE', t.u('A'), t.u('A'), null)), 'ok');
set local session_replication_role = replica;
update public.profiles set is_demo = true where id = t.u('SL');
set local session_replication_role = origin;
select t.eq('a demo account has its own caps, not this one', (select public.office_scope_capped(t.u('SL'), null)::text), 'false');
select t.eq('a free lawyer in no firm is capped as before', t.try(format(:'OWN_CASE', t.u('X'), t.u('X'), null)), 'plan_limit:cases');
select t.eq('a client is not counted', t.try(format(:'OWN_CASE', t.u('C'), t.u('C'), null)), 'ok');

-- ── 5. sessions do not call the helpers ─────────────────────────────────────
select t.eq('a session reads nobody''s plan through it', t.one('L', $$select public.office_scope_capped(t.u('M'), null)::text$$), 'ERR 42501');
rollback;
