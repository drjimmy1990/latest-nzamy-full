-- r30c_trainee_restricted_documents.test.sql — proves 20270119_22 (owner v9, rule ح٩).
-- CHAIN: every migration in name order (the r30c files twice), r30c_people.fixture.sql, this file.
-- NEGATIVE CONTROL (must FAIL): without 20270119_22 → «FAIL restricted: his own upload only».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
update public.service_requests set assigned_to = t.u('T') where id = 'case-l';
insert into public.attachments (request_id, owner_user_id, file_name, storage_path) values
  ('case-l', t.u('L'), 'أ', t.u('L')::text || '/a'), ('case-l', t.u('T'), 'ب', t.u('T')::text || '/b'),
  ('case-t', t.u('L'), 'ج', t.u('L')::text || '/c');
set local session_replication_role = origin;
\set DOCS 'select coalesce(string_agg(file_name, \',\' order by file_name), \'-\') from public.attachments'
select t.eq('a case assigned to him: its documents; a team case: none of a colleague''s', t.one('T', :'DOCS'), 'أ,ب');
set local session_replication_role = replica;
update public.service_requests set is_restricted = true where id = 'case-l';
set local session_replication_role = origin;
select t.eq('restricted: his own upload only', t.one('T', :'DOCS'), 'ب');
select t.eq('its lawyer still reads all of them', t.one('L', :'DOCS'), 'أ,ب,ج');
select t.eq('the trainee reads no other case', t.one('T', 'select string_agg(id, '','' order by id) from public.service_requests'), 'case-l,case-t');
rollback;
