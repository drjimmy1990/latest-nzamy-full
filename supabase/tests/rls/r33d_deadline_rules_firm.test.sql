-- r33d_deadline_rules_firm.test.sql — proves 20270122_42 (owner v10, 19 Dec
-- 2026, R30 Q17): the firm a deadline rule is filed under is the writer's own.
--
-- CHAIN: every file of supabase/migrations in name order (20270122_42 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270122_42 →
--   «FAIL X files a rule under a firm he is not in: got 1 …».
\set ON_ERROR_STOP 1
begin;
create or replace function t.rule(p_who text, p_firm uuid) returns text language sql as $$
  select format('insert into public.deadline_rules (owner_user_id, firm_id, code, title_ar, period_days) values (%L, %L, ''zz'', ''x'', 10)', t.u(p_who), p_firm) $$;
insert into public.deadline_rules (id, owner_user_id, firm_id, code, title_ar, period_days) values
  ('00000000-0000-4000-9600-000000000001', t.u('X'), null,  'x1', 'x', 10),
  ('00000000-0000-4000-9600-000000000002', t.u('L'), t.f(), 'l1', 'x', 10);

select t.eq(p || ' files a rule under a firm he is not in', t.rows(p, t.rule(p, t.f())), 'ERR 42501') from unnest(array['X', 'C']) p;
select t.eq('X moves his rule under it', t.rows('X', format('update public.deadline_rules set firm_id = %L where code = ''x1''', t.f())), 'ERR 42501');

select t.eq('X files a rule of his own', t.rows('X', t.rule('X', null)), '1');
select t.eq('X edits it', t.rows('X', 'update public.deadline_rules set period_days = 20 where code = ''x1'''), '1');
select t.eq(p || ' files one in his office', t.rows(p, t.rule(p, t.f())), '1') from unnest(array['L', 'O']) p;
select t.eq('M edits one of the office', t.rows('M', 'update public.deadline_rules set period_days = 20 where code = ''l1'''), '1');
select t.eq('the platform''s staff edits one of an office', t.rows('A', 'update public.deadline_rules set verified_by_owner = true where code = ''l1'''), '1');
rollback;
