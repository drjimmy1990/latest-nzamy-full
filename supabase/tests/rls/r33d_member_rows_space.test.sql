-- r33d_member_rows_space.test.sql — proves 20270122_41 (owner v10, 19 Dec 2026,
-- R30 Q17): a row of a member's own space takes the office's firm only with the
-- office's case it is put on, what hangs on a private contract is private, and
-- a firm that is removed leaves its cards whatever their number.
--
-- CHAIN: every file of supabase/migrations in name order (20270122_41 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270122_41 →
--   «FAIL a date L stamps with the firm on his private contract: got ffffffff…».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into public.subscriptions (user_id, plan_id, tier, status) values (t.u('O'), 'firm-basic', 'pro', 'active');
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('case-o', t.u('O'), t.u('O'), 'business_case', 'قضية حساب المكتب', '', '{}', 'lawyer', 'assigned', '{}', null, '{}');
insert into public.contracts (id, owner_user_id, firm_id, request_id, title) values
  ('ct-firm',  t.u('L'), t.f(), null, 'عقد المكتب'),
  ('ct-own',   t.u('L'), null,  null, 'عقد خاص'),
  ('ct-own-c', t.u('L'), null,  'case-own', 'عقد على قضيته الخاصة'),
  ('ct-o',     t.u('O'), null,  null, 'عقد قديم لحساب المكتب');
create or replace function t.row(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9400-00000000000' || n)::uuid $$;
-- 1: his own, on nothing · 2: the office's, on nothing · 3: on his private case · 4: the office's, on its case · 5: the firm account's, on nothing
insert into public.tasks (id, owner_user_id, firm_id, case_request_id, title) values
  (t.row(1), t.u('L'), null, null, 'x'), (t.row(2), t.u('L'), t.f(), null, 'x'), (t.row(3), t.u('L'), null, 'case-own', 'x'), (t.row(4), t.u('L'), t.f(), 'case-l', 'x'), (t.row(5), t.u('O'), null, null, 'x');
insert into public.hearings (id, owner_user_id, firm_id, case_request_id, title, hearing_date) values
  (t.row(1), t.u('L'), null, null, 'x', '2027-02-01'), (t.row(2), t.u('L'), t.f(), null, 'x', '2027-02-01'), (t.row(3), t.u('L'), null, 'case-own', 'x', '2027-02-01'), (t.row(4), t.u('L'), t.f(), 'case-l', 'x', '2027-02-01'), (t.row(5), t.u('O'), null, null, 'x', '2027-02-01');
insert into public.deadlines (id, owner_user_id, firm_id, case_request_id, contract_id, kind, title, trigger_date, due_date) values
  (t.row(1), t.u('L'), null, null, null, 'internal', 'x', '2027-02-01', '2027-02-02'), (t.row(2), t.u('L'), t.f(), null, null, 'internal', 'x', '2027-02-01', '2027-02-02'),
  (t.row(3), t.u('L'), null, 'case-own', null, 'internal', 'x', '2027-02-01', '2027-02-02'), (t.row(4), t.u('L'), t.f(), 'case-l', null, 'internal', 'x', '2027-02-01', '2027-02-02'),
  (t.row(5), t.u('O'), null, null, null, 'internal', 'x', '2027-02-01', '2027-02-02'),
  (t.row(6), t.u('L'), null, null, 'ct-own', 'contract', 'x', '2027-02-01', '2027-02-02'), (t.row(7), t.u('L'), t.f(), null, 'ct-firm', 'contract', 'x', '2027-02-01', '2027-02-02'),
  -- filed before this rule: the office's stamp on a private contract
  (t.row(8), t.u('L'), t.f(), null, 'ct-own', 'contract', 'x', '2027-02-01', '2027-02-02');
-- L keeps 60 cards in the office and has no plan of his own (his limit is 0)
insert into public.lawyer_clients (owner_user_id, firm_id, name) select t.u('L'), t.f(), 'بطاقة ' || g from generate_series(1, 60) g;
set local session_replication_role = origin;

-- The firm a write leaves on the row (or its error), always undone.
create or replace function t.firm_after(p_who text, p_sql text) returns text language plpgsql as $$
declare v uuid; out text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', t.u(p_who), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin
    set local role authenticated;
    execute p_sql || ' returning firm_id' into v;
    raise exception using errcode = 'R30CC', message = coalesce(v::text, 'private');
  exception when sqlstate 'R30CC' then out := sqlerrm;
            when others then out := 'ERR ' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return replace(out, t.f()::text, 'office');
end $$;
create or replace function t.date_sql(p_who text, p_contract text, p_case text default null) returns text language sql as $$
  select format('insert into public.deadlines (owner_user_id, firm_id, contract_id, case_request_id, kind, title, trigger_date, due_date) values (%L, %L, %L, %L, ''contract'', ''x'', ''2027-02-01'', ''2027-02-02'')', t.u(p_who), t.f(), p_contract, p_case) $$;

-- ── 1. a date on a contract is in the contract's space ──────────────────────
select t.eq('a date L stamps with the firm on his private contract', t.firm_after('L', t.date_sql('L', 'ct-own')), 'private');
select t.eq('… on the contract of his private case', t.firm_after('L', t.date_sql('L', 'ct-own-c')), 'private');
select t.eq('… on both the case and its contract', t.firm_after('L', t.date_sql('L', 'ct-own-c', 'case-own')), 'private');
select t.eq('… on his private contract beside a case of the office', t.firm_after('L', t.date_sql('L', 'ct-own', 'case-l')), 'private');
select t.eq('one on the office''s contract is the office''s', t.firm_after('L', t.date_sql('L', 'ct-firm')), 'office');
select t.eq('the firm account''s, on its older contract, stays as it wrote it', t.firm_after('O', t.date_sql('O', 'ct-o')), 'office');
select t.eq('his own date takes the firm on his private contract', t.firm_after('L', format('update public.deadlines set firm_id = %L where id = %L', t.f(), t.row(6))), 'private');
select t.eq('the office''s date is not moved onto his private contract', t.firm_after('L', format('update public.deadlines set contract_id = ''ct-own'' where id = %L', t.row(v.n))), 'ERR 42501')
  from (values (2), (4), (7)) v(n);
select t.eq('an older date is edited beside its stamp', t.firm_after('L', format('update public.deadlines set title = ''y'', status = ''done'' where id = %L', t.row(8))), 'office');

-- ── 2. a private row does not take the office's firm by itself ──────────────
select t.eq('L puts the firm on his own row in ' || tb, t.firm_after('L', format('update public.%I set firm_id = %L where id = %L', tb, t.f(), t.row(1))), 'ERR 42501')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb;
select t.eq('… beside an ordinary edit', t.firm_after('L', format('update public.tasks set title = ''y'', firm_id = %L where id = %L', t.f(), t.row(1))), 'ERR 42501');
select t.eq('… on his private case it stays private: ' || tb, t.firm_after('L', format('update public.%I set firm_id = %L where id = %L', tb, t.f(), t.row(3))), 'private')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb;
select t.eq('… taken off that case in the same write: ' || tb, t.firm_after('L', format('update public.%I set firm_id = %L, case_request_id = null where id = %L', tb, t.f(), t.row(3))), 'ERR 42501')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb;
select t.eq('his private contract: ' || v.what, t.firm_after('L', format('update public.contracts set firm_id = %L%s where id = %L', t.f(), v.also, v.id)), v.want)
  from (values ('the firm alone', '', 'ct-own', 'ERR 42501'), ('with a case of the office', ', request_id = ''case-l''', 'ct-own', 'ERR 42501'),
               ('on his private case', '', 'ct-own-c', 'private'), ('taken off it', ', request_id = null', 'ct-own-c', 'ERR 42501')) v(what, also, id, want);

-- ── 3. what goes on as before ───────────────────────────────────────────────
select t.eq('put on a case of the office it becomes the office''s, as the hearings page does: ' || tb || ' ' || n,
            t.firm_after('L', format('update public.%I set case_request_id = ''case-l'', firm_id = %L where id = %L', tb, t.f(), t.row(n))), 'office')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb, unnest(array[1, 3]) n;
select t.eq('L adds a row of the office on no case: ' || v.tb, t.firm_after('L', format('insert into public.%I (owner_user_id, firm_id, title%s) values (%L, %L, ''x''%s)', v.tb, v.c, t.u('L'), t.f(), v.x)), 'office')
  from (values ('tasks', '', ''), ('hearings', ', hearing_date', ', ''2027-02-01'''), ('deadlines', ', trigger_date, due_date', ', ''2027-02-01'', ''2027-02-02''')) v(tb, c, x);
select t.eq('L makes a contract of the office', t.firm_after('L', format('insert into public.contracts (id, owner_user_id, firm_id, title) values (''n'', %L, %L, ''x'')', t.u('L'), t.f())), 'office');
select t.eq('a write that repeats the firm passes: ' || tb, t.firm_after('L', format('update public.%I set firm_id = %L, title = ''y'' where id = %L', tb, t.f(), t.row(n))), 'office')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb, unnest(array[2, 4]) n;
select t.eq('… with none on his own: ' || tb, t.firm_after('L', format('update public.%I set firm_id = null, title = ''y'' where id = %L', tb, t.row(1))), 'private')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb;
select t.eq('… on both contracts', t.firm_after('L', format('update public.contracts set firm_id = %L, title = ''y'' where id = ''ct-firm''', t.f())) || ' ' || t.firm_after('L', 'update public.contracts set firm_id = null where id = ''ct-own'''), 'office private');
select t.eq('a row of the office still stays in it: ' || tb, t.firm_after('L', format('update public.%I set firm_id = null where id = %L', tb, t.row(2))), 'ERR 42501')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb;
select t.eq('the firm account has one space: ' || tb, t.firm_after('O', format('update public.%I set firm_id = %L where id = %L', tb, t.f(), t.row(5))), 'office')
  from unnest(array['tasks', 'hearings', 'deadlines']) tb;
select t.eq('… its older contract', t.firm_after('O', format('update public.contracts set firm_id = %L where id = ''ct-o''', t.f())), 'office');
select t.eq('… its hearing, on its own case', t.firm_after('O', format('update public.hearings set case_request_id = ''case-o'', firm_id = %L where id = %L', t.f(), t.row(5))), 'office');
-- the map and the boards are written again with the case's own firm
select t.eq('L saves the map of the office''s case again', t.firm_after('L', format('insert into public.case_graphs (case_request_id, owner_user_id, firm_id) values (''case-l'', %L, %L) on conflict (case_request_id) do update set firm_id = excluded.firm_id', t.u('L'), t.f())), 'office');
savepoint s;
set local role service_role;
update public.tasks set firm_id = t.f() where id = t.row(1);
reset role;
select t.eq('the server files a row in the office', (select (firm_id = t.f())::text from public.tasks where id = t.row(1)), 'true');
rollback to s;

-- ── 4. a firm removed by hand ───────────────────────────────────────────────
-- the limit itself stands: L's own space takes no card past it
savepoint s;
do $$ begin
  update public.lawyer_clients set firm_id = null where owner_user_id = t.u('L');
  raise exception 'FAIL the limit of his own space no longer counts the cards moved into it while the firm is there';
exception when others then
  if sqlerrm not like 'plan_limit:clients%' then raise; end if;
  raise notice 'ok   cards moved by the server into his own space still meet its limit';
end $$;
rollback to s;
delete from public.firm_profiles where id = t.f();
select t.eq('the firm is removed, its cards stay with their lawyer', (select count(*) || ' ' || count(firm_id) from public.lawyer_clients where owner_user_id = t.u('L')), '60 0');
select t.eq('… and what hangs on its cases', (select count(*) || ' ' || count(firm_id) from public.tasks where owner_user_id = t.u('L')), '4 0');
select t.eq('… a card he adds afterwards meets the limit', t.rows('L', format('insert into public.lawyer_clients (owner_user_id, name) values (%L, ''x'')', t.u('L'))), 'ERR P0001');
select t.eq('… and one he edits does not', t.rows('L', format('update public.lawyer_clients set name = ''y'' where owner_user_id = %L and name = ''بطاقة 1''', t.u('L'))), '1');
rollback;
