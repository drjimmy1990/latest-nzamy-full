-- r30c_consultations_private.test.sql — proves 20270119_20 (owner v9, rule ح٦).
--
-- The firm account and the managing partner read them since 20270121_31 (owner
-- v10, 19 Dec 2026, R30 Q14); r32c_consultations_management_read.test.sql holds
-- that half. Changing and sharing are refused to them here as before.
--
-- CHAIN: every file of supabase/migrations in name order (the new file twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270119_20 →
--   «FAIL a colleague reads no consultation of another: got …».
\set ON_ERROR_STOP 1
begin;
\set CONS 'select coalesce(string_agg(id, \',\' order by id), \'-\') from public.consultations'
\set REQS 'select coalesce(string_agg(id, \',\' order by id), \'-\') from public.service_requests'

select t.eq('a colleague reads no consultation of another', t.one('M', :'CONS'), 'c-consult-mkt');
select t.eq('its lawyer reads his', t.one('L', :'CONS'), 'c-consult-c,c-consult-l');
select t.eq('its client reads his', t.one('C', :'CONS'), 'c-consult-c,c-consult-mkt');
select t.eq('the firm account reads the firm''s', t.one('O', :'CONS'), 'c-consult-c,c-consult-l');
select t.eq('the managing partner too', t.one('PM', :'CONS'), 'c-consult-c,c-consult-l');
select t.eq('a partner, not added', t.one('PA', :'CONS'), '-');
select t.eq('an outside lawyer', t.one('X', :'CONS'), '-');
select t.eq('a colleague: the requests', t.one('M', :'REQS'), 'case-l,case-m,case-t,consult-mkt');
select t.eq('the firm account: no private one', t.one('O', :'REQS'), 'case-l,case-m,case-t,consult-c,consult-l');
select t.eq('the lawyer: everything of his', t.one('L', :'REQS'), 'case-l,case-m,case-own,case-t,consult-c,consult-l');
select t.eq('the trainee: his case only', t.one('T', :'REQS'), 'case-t');

-- changing it
select t.eq('a colleague changes nothing', t.rows('M', $$update public.consultations set opinion_text = 'x' where id = 'c-consult-l'$$), '0');
select t.eq(p || ' changes nothing', t.rows(p, $$update public.consultations set specialty = 'x' where id = 'c-consult-l'$$), '0') from unnest(array['O','PM']) p;
select t.eq('its lawyer changes it', t.rows('L', $$update public.consultations set specialty = 'x' where id = 'c-consult-l'$$), '1');
select t.eq('the market lawyer changes his', t.rows('M', $$update public.consultations set specialty = 'x' where id = 'c-consult-mkt'$$), '1');

-- notes: «للمكتب» reaches only who reads the consultation
set local session_replication_role = replica;
insert into public.consultation_notes (consultation_id, author_user_id, original_author_id, body, visibility) values
  ('c-consult-l', t.u('L'), t.u('L'), 'ملاحظة', 'firm');
set local session_replication_role = origin;
select t.eq('a colleague reads no note', t.one('M', 'select count(*)::text from public.consultation_notes'), '0');
select t.eq('a colleague writes no note', t.rows('M', $$insert into public.consultation_notes (consultation_id, author_user_id, body, visibility) values ('c-consult-l', t.u('M'), 'x', 'private')$$), 'ERR 42501');

-- a colleague cannot open it for himself
select t.eq('nor by a task of his own on it', t.rows('M', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('M'), t.f(), t.u('M'))$$), 'ERR 42501');
select t.eq('nor does the firm account add itself', t.rows('O', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('O'), t.f(), t.u('O'))$$), 'ERR 42501');
select t.eq('the firm account still manages a case team', t.rows('O', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('case-l', t.u('M'), t.f(), t.u('O'))$$), '1');
set local session_replication_role = replica;
insert into public.tasks (title, owner_user_id, assignee_user_id, firm_id, case_request_id) values ('مهمة م لنفسه', t.u('M'), t.u('M'), t.f(), 'consult-l');
set local session_replication_role = origin;
select t.eq('a task he made himself opens nothing', t.one('M', :'CONS'), 'c-consult-mkt');

-- the explicit share, and a clear assignment
select t.eq('its lawyer adds a colleague', t.rows('L', $$insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('M'), t.f(), t.u('L'))$$), '1');
set local session_replication_role = replica;
insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('consult-l', t.u('M'), t.f(), t.u('L'));
insert into public.tasks (title, owner_user_id, assignee_user_id, firm_id, case_request_id) values ('مهمة من صاحبها', t.u('L'), t.u('SL'), t.f(), 'consult-c');
set local session_replication_role = origin;
select t.eq('the added colleague reads it', t.one('M', :'CONS'), 'c-consult-l,c-consult-mkt');
select t.eq('and its office note', t.one('M', 'select count(*)::text from public.consultation_notes'), '1');
select t.eq('a task its lawyer handed over opens it', t.one('SL', :'CONS'), 'c-consult-c');
set local session_replication_role = replica;
update public.firm_members set status = 'suspended' where user_id in (t.u('M'), t.u('SL'));
set local session_replication_role = origin;
select t.eq('a former member loses it', t.one('SL', :'CONS'), '-');
select t.eq('a former member added to it loses it', t.one('M', :'CONS'), 'c-consult-mkt');
rollback;
