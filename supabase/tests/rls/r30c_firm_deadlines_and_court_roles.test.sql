-- r30c_firm_deadlines_and_court_roles.test.sql — proves 20270119_23 (owner v9, rules ح٣ and ح٢٣).
-- CHAIN: every migration in name order (the r30c files twice), r30c_people.fixture.sql, this file.
-- NEGATIVE CONTROL (must FAIL): without 20270119_23 → «FAIL a colleague reads no deadline that is on no case».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into public.deadlines (owner_user_id, firm_id, case_request_id, title, kind, trigger_date, due_date) values
  (t.u('L'), t.f(), null,       'd-nocase', 'internal',  '2026-12-01', '2026-12-30'),
  (t.u('L'), t.f(), 'case-t',   'd-case-t', 'statutory', '2026-12-01', '2026-12-30'),
  (t.u('M'), t.f(), 'case-m',   'd-case-m', 'statutory', '2026-12-01', '2026-12-30'),
  (t.u('L'), null,  'case-own', 'd-own',    'statutory', '2026-12-01', '2026-12-30');
set local session_replication_role = origin;

\set LIST 'select coalesce(string_agg(title, \',\' order by title), \'-\') from public.deadlines'
\set MINE 'select coalesce(string_agg(title, \',\' order by title), \'-\') from public.my_deadlines()'
select t.eq('a colleague reads no deadline that is on no case', t.one('M', 'select count(*)::text from public.deadlines where title = ''d-nocase'''), '0');
select t.eq('its owner reads it', t.one('L', 'select count(*)::text from public.deadlines where title = ''d-nocase'''), '1');
select t.eq('managers read it (' || p || ')', t.one(p, 'select count(*)::text from public.deadlines where title = ''d-nocase'''), '1')
  from unnest(array['O', 'PM', 'PA', 'SL']) p;
select t.eq('other roles do not (' || p || ')', t.one(p, 'select count(*)::text from public.deadlines where title = ''d-nocase'''), '0')
  from unnest(array['T', 'S', 'OA', 'HR', 'FM', 'CM', 'X', 'C']) p;
select t.eq('my radar: L', t.one('L', :'MINE'), 'd-case-t,d-nocase,d-own');
select t.eq('my radar: M (his own only, though he opens the colleague''s case)', t.one('M', :'MINE'), 'd-case-m');
select t.eq('my radar: the trainee given the case', t.one('T', :'MINE'), 'd-case-t');
select t.eq('my radar: a manager''s own list holds no colleague''s deadline', t.one('PA', :'MINE'), '-');
select t.eq('the manager''s firm list holds the firm''s, not the private one', t.one('PA', :'LIST'), 'd-case-m,d-case-t,d-nocase');
select t.eq('my radar: a stranger', t.one('X', :'MINE'), '-');

select t.eq('done: the owner', t.rows('L', 'update public.deadlines set status = ''done'' where title = ''d-case-t'''), '1');
select t.eq('done: the trainee given the case', t.rows('T', 'update public.deadlines set status = ''done'' where title = ''d-case-t'''), '1');
select t.eq('done: a manager', t.rows('SL', 'update public.deadlines set status = ''done'' where title = ''d-case-t'''), '1');
select t.eq('done: a colleague who only opens the case is refused', t.rows('M', 'update public.deadlines set status = ''done'' where title = ''d-case-t'''), 'ERR 42501');
select t.eq('cancelled: the same colleague is refused', t.rows('M', 'update public.deadlines set status = ''cancelled'' where title = ''d-case-t'''), 'ERR 42501');
select t.eq('a private deadline is its owner''s alone', t.rows('O', 'update public.deadlines set status = ''done'' where title = ''d-own'''), '0');
-- the name on it: the one who did it, whatever he sends
select t.eq('the record names the person who closed it',
  t.one('SL', 'with u as (update public.deadlines set status = ''done'', metadata = jsonb_build_object(''status_by'', ''somebody else'') where title = ''d-case-m'' returning metadata) select metadata ->> ''status_by'' from u'), t.u('SL')::text);
select t.eq('and nobody rewrites it later',
  t.one('M', 'with u as (update public.deadlines set notes = ''x'', metadata = jsonb_build_object(''status_by'', ''somebody else'') where title = ''d-case-m'' returning metadata) select metadata ->> ''status_by'' from u'), t.u('SL')::text);

-- court rows by role
select t.eq('a hearing in the firm, role ' || p, t.rows(p, format('insert into public.hearings (owner_user_id, firm_id, kind, title, hearing_date) values (%L, %L, ''judicial'', ''x'', ''2026-12-25'')', t.u(p), t.f())), want)
  from (values ('L', '1'), ('T', '1'), ('S', '1'), ('CM', 'ERR 42501'), ('HR', 'ERR 42501'), ('FM', 'ERR 42501'), ('OA', 'ERR 42501')) v(p, want);
select t.eq('the same role on his own work, in no firm', t.rows('CM', format('insert into public.hearings (owner_user_id, firm_id, kind, title, hearing_date) values (%L, null, ''judicial'', ''x'', ''2026-12-25'')', t.u('CM'))), '1');
select t.eq('a court deadline in the firm, compliance role', t.rows('CM', format('insert into public.deadlines (owner_user_id, firm_id, title, kind, trigger_date, due_date) values (%L, %L, ''x'', ''statutory'', ''2026-12-01'', ''2026-12-30'')', t.u('CM'), t.f())), 'ERR 42501');
select t.eq('a contract deadline in the firm, the same role', t.rows('CM', format('insert into public.deadlines (owner_user_id, firm_id, title, kind, trigger_date, due_date) values (%L, %L, ''x'', ''contract'', ''2026-12-01'', ''2026-12-30'')', t.u('CM'), t.f())), '1');
select t.eq('nobody files a deadline into a firm he is not in', t.rows('X', format('insert into public.deadlines (owner_user_id, firm_id, title, kind, trigger_date, due_date) values (%L, %L, ''x'', ''statutory'', ''2026-12-01'', ''2026-12-30'')', t.u('X'), t.f())), 'ERR 42501');
rollback;
