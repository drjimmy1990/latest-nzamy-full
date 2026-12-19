-- r30c_firm_activity_by_role.test.sql — proves 20270119_21 (owner v9, rule ح٨).
-- CHAIN: as r30c_consultations_private.test.sql (20270119_20 then 20270119_21, each twice).
-- NEGATIVE CONTROL (must FAIL): without 20270119_21 → «FAIL the HR manager: only his own line».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into public.activity_events (kind, firm_id, owner_user_id, actor_user_id, case_request_id, payload) values
  ('hearing.created',  t.f(), t.u('L'), t.u('L'), 'case-l',    '{"title":"1"}'),
  ('task.created',     t.f(), t.u('L'), t.u('L'), null,        '{"title":"2"}'),
  ('task.created',     t.f(), t.u('HR'), t.u('HR'), null,      '{"title":"3"}'),
  ('hearing.created',  t.f(), t.u('L'), t.u('L'), 'case-t',    '{"title":"4"}'),
  ('task.created',     t.f(), t.u('L'), t.u('L'), 'consult-l', '{"title":"5"}'),
  ('hearing.created',  null,  t.u('L'), t.u('L'), 'case-own',  '{"title":"6"}');
set local session_replication_role = origin;
\set LOG 'select coalesce(string_agg(payload->>\'title\', \',\' order by id), \'-\') from public.activity_events'

select t.eq('the HR manager: only his own line', t.one('HR', :'LOG'), '3');
select t.eq('the office admin', t.one('OA', :'LOG'), '-');
select t.eq('the finance manager', t.one('FM', :'LOG'), '-');
select t.eq('the compliance manager', t.one('CM', :'LOG'), '-');
select t.eq('the secretary', t.one('S', :'LOG'), '-');
select t.eq('the trainee: his assigned case', t.one('T', :'LOG'), '4');
select t.eq('another lawyer: the firm cases, not the caseless work', t.one('M', :'LOG'), '1,4');
select t.eq('the partner: everything but a colleague''s consultation', t.one('PA', :'LOG'), '1,2,3,4');
-- R30 Q14 (19 Dec 2026, 20270121_31): these two read the firm's consultations.
select t.eq('the firm account', t.one('O', :'LOG'), '1,2,3,4,5');
select t.eq('the managing partner', t.one('PM', :'LOG'), '1,2,3,4,5');
select t.eq('the actor: all of his', t.one('L', :'LOG'), '1,2,4,5,6');
select t.eq('an outsider', t.one('X', :'LOG'), '-');
select t.eq('a member still writes his line', t.rows('HR', $$insert into public.activity_events (kind, firm_id, owner_user_id, actor_user_id) values ('task.created', t.f(), t.u('HR'), t.u('HR'))$$), '1');
rollback;
