-- r33d_card_record_space.test.sql — proves 20270122_40 (owner v10, 19 Dec 2026,
-- R30 Q17): a case, a consultation, a contract and a contract party name a
-- client card of their own space only, and one the writer can open. What the
-- server writes, and an older pair that nobody touches, stay as they are.
--
-- CHAIN: every file of supabase/migrations in name order (20270122_40 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270122_40 →
--   «FAIL L files a case of the office with his private card: got 1 …».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
-- every plan is open, so nothing but the rule itself answers
insert into public.subscriptions (user_id, plan_id, tier, status)
  select t.u(p), case p when 'O' then 'firm-basic' else 'lawyer-pro' end, 'pro', 'active' from unnest(array['O','PM','L','M','X']) p;
create or replace function t.card(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9200-00000000000' || n)::uuid $$;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) values
  (t.card(1), t.u('L'), t.f(), 'بطاقة المكتب'),
  (t.card(2), t.u('L'), null,  'بطاقة خاصة'),
  (t.card(3), t.u('O'), null,  'بطاقة قديمة لحساب المكتب'),
  (t.card(4), t.u('X'), null,  'بطاقة محامٍ خارج المكتب'),
  (t.card(5), t.u('M'), t.f(), 'بطاقة المكتب عند زميل'),
  (t.card(6), t.u('M'), null,  'بطاقة الزميل الخاصة'),
  (t.card(7), t.u('L'), null,  'بطاقة خاصة أخرى');
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, lawyer_client_id, metadata) values
  ('case-mkt',  t.u('C'), t.u('L'), 'business_case', 'قضية من المنصة', '', '{}', 'lawyer', 'assigned', '{}', null, null, '{}'),
  ('case-o',    t.u('O'), t.u('O'), 'business_case', 'قضية حساب المكتب', '', '{}', 'lawyer', 'assigned', '{}', null, null, '{}'),
  ('case-old',  t.u('L'), t.u('L'), 'business_case', 'قضية قديمة', '', '{}', 'lawyer', 'assigned', '{}', t.f(), t.card(2), '{}'),
  ('consult-own', t.u('L'), t.u('L'), 'consultation', 'استشارة خاصة', '', '{}', 'lawyer', 'assigned', '{}', null, null, '{}');
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode) values
  ('c-consult-own', 'consult-own', t.u('L'), t.u('L'), null, 'requested', 'in-person');
insert into public.contracts (id, owner_user_id, firm_id, lawyer_client_id, title) values
  ('ct-firm', t.u('L'), t.f(), null, 'عقد المكتب'),
  ('ct-own',  t.u('L'), null,  null, 'عقد خاص'),
  ('ct-o',    t.u('O'), null,  null, 'عقد قديم لحساب المكتب'),
  ('ct-x',    t.u('X'), null,  null, 'عقد محامٍ خارج المكتب'),
  ('ct-old',  t.u('L'), t.f(), t.card(2), 'عقد قديم ببطاقة خاصة');
insert into public.contract_parties (id, contract_id, name, lawyer_client_id) values
  ('00000000-0000-4000-9300-000000000001', 'ct-firm', 'طرف', null),
  ('00000000-0000-4000-9300-000000000002', 'ct-own',  'طرف', t.card(2)),
  ('00000000-0000-4000-9300-000000000003', 'ct-old',  'طرف', t.card(2));
set local session_replication_role = origin;

create or replace function t.case_sql(p_id text, p_who text, p_firm uuid, p_card uuid, p_type text default 'business_case') returns text language sql as $$
  select format('insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, lawyer_client_id, metadata)
    values (%L, %L, %L, %L, ''x'', '''', ''{}'', ''lawyer'', ''assigned'', ''{"amount":0,"status":"not_required"}'', %L, %L, ''{}'')', p_id, t.u(p_who), t.u(p_who), p_type, p_firm, p_card) $$;
create or replace function t.contract_sql(p_who text, p_firm uuid, p_card uuid, p_case text default null) returns text language sql as $$
  select format('insert into public.contracts (id, owner_user_id, firm_id, lawyer_client_id, request_id, title) values (''ct-new'', %L, %L, %L, %L, ''x'')', t.u(p_who), p_firm, p_card, p_case) $$;
create or replace function t.party_sql(p_contract text, p_card uuid) returns text language sql as $$
  select format('insert into public.contract_parties (contract_id, name, lawyer_client_id) values (%L, ''x'', %L)', p_contract, p_card) $$;
create or replace function t.link_sql(p_table text, p_id text, p_card uuid) returns text language sql as $$
  select format('update public.%I set lawyer_client_id = %L where id::text = %L', p_table, p_card, p_id) $$;

-- ── 1. the two spaces are not mixed, whichever way round ────────────────────
select t.eq('L files a case of the office with his private card', t.rows('L', t.case_sql('n1', 'L', t.f(), t.card(2))), 'ERR 42501');
select t.eq('… and a private case with the office''s card', t.rows('L', t.case_sql('n1', 'L', null, t.card(1))), 'ERR 42501');
select t.eq('L files a consultation of the office with his private card', t.rows('L', t.case_sql('n1', 'L', t.f(), t.card(2), 'consultation')), 'ERR 42501');
select t.eq('… and a private one with the office''s card', t.rows('L', t.case_sql('n1', 'L', null, t.card(1), 'consultation')), 'ERR 42501');
select t.eq('L makes a contract of the office with his private card', t.rows('L', t.contract_sql('L', t.f(), t.card(2))), 'ERR 42501');
select t.eq('… and a private one with the office''s card', t.rows('L', t.contract_sql('L', null, t.card(1))), 'ERR 42501');
select t.eq('… and one on his private case, whatever firm he writes on it', t.rows('L', t.contract_sql('L', t.f(), t.card(1), 'case-own')), 'ERR 42501');
select t.eq('L links ' || v.what, t.rows('L', t.link_sql(v.tbl, v.id, t.card(v.n))), 'ERR 42501')
  from (values ('the office''s case to his private card', 'service_requests', 'case-l', 2),
               ('his private case to the office''s card', 'service_requests', 'case-own', 1),
               ('a platform client''s case to the office''s card', 'service_requests', 'case-mkt', 1),
               ('the office''s consultation to his private card', 'consultations', 'c-consult-l', 2),
               ('his private consultation to the office''s card', 'consultations', 'c-consult-own', 1),
               ('the office''s contract to his private card', 'contracts', 'ct-firm', 2),
               ('his private contract to the office''s card', 'contracts', 'ct-own', 1),
               ('a party of the office''s contract to his private card', 'contract_parties', '00000000-0000-4000-9300-000000000001', 2),
               ('a party of his private contract to the office''s card', 'contract_parties', '00000000-0000-4000-9300-000000000002', 1)) v(what, tbl, id, n);
select t.eq('L adds his private card as a party of the office''s contract', t.rows('L', t.party_sql('ct-firm', t.card(2))), 'ERR 42501');
select t.eq('… and the office''s card on his private contract', t.rows('L', t.party_sql('ct-own', t.card(1))), 'ERR 42501');
select t.eq('… or moves a party, its private card with it, to the office''s contract', t.rows('L', 'update public.contract_parties set contract_id = ''ct-firm'' where id = ''00000000-0000-4000-9300-000000000002'''), 'ERR 42501');

-- ── 2. a private card is its lawyer's ───────────────────────────────────────
select t.eq(p || ' names L''s private card on a contract of his own', t.rows(p, t.contract_sql(p, null, t.card(2))), 'ERR 42501') from unnest(array['M','X','O']) p;
select t.eq('X names the office''s card', t.rows('X', t.link_sql('contracts', 'ct-x', t.card(1))), 'ERR 42501');
select t.eq('a card that does not exist gets the same answer', t.rows('X', t.link_sql('contracts', 'ct-x', t.card(9))), 'ERR 42501');

-- ── 3. what goes on as before ───────────────────────────────────────────────
select t.eq('L files a case of the office with its card', t.rows('L', t.case_sql('n1', 'L', t.f(), t.card(1))), '1');
select t.eq('… a private one with his own card', t.rows('L', t.case_sql('n1', 'L', null, t.card(2))), '1');
select t.eq('… one with no card, in each space', t.rows('L', t.case_sql('n1', 'L', t.f(), null)) || t.rows('L', t.case_sql('n1', 'L', null, null)), '11');
select t.eq('… a consultation in each space', t.rows('L', t.case_sql('n1', 'L', t.f(), t.card(1), 'consultation')) || t.rows('L', t.case_sql('n1', 'L', null, t.card(2), 'consultation')), '11');
select t.eq('… a contract in each space', t.rows('L', t.contract_sql('L', t.f(), t.card(1))) || t.rows('L', t.contract_sql('L', null, t.card(2))), '11');
select t.eq('… a party in each space', t.rows('L', t.party_sql('ct-firm', t.card(1))) || t.rows('L', t.party_sql('ct-own', t.card(7))), '11');
select t.eq('L links ' || v.what, t.rows('L', t.link_sql(v.tbl, v.id, t.card(v.n))), '1')
  from (values ('the office''s case to its card', 'service_requests', 'case-l', 1),
               ('his private case to his card', 'service_requests', 'case-own', 2),
               ('a platform client''s case to his card', 'service_requests', 'case-mkt', 2),
               ('the office''s consultation to its card', 'consultations', 'c-consult-l', 1),
               ('his private consultation to his card', 'consultations', 'c-consult-own', 2),
               ('the office''s contract to its card', 'contracts', 'ct-firm', 1),
               ('his private contract to his card', 'contracts', 'ct-own', 2)) v(what, tbl, id, n);
select t.eq('PM links a contract of the office to a colleague''s card of it', t.rows('PM', t.link_sql('contracts', 'ct-firm', t.card(5))), '1');
select t.eq('X, in no office, links his contract to his card', t.rows('X', t.link_sql('contracts', 'ct-x', t.card(4))), '1');
select t.eq('a card is taken off a record', t.rows('L', t.link_sql('contracts', 'ct-old', null)) || t.rows('L', t.link_sql('service_requests', 'case-old', null)), '11');
-- the firm's own account has one space, whatever its older rows carry
select t.eq('O files its case with no firm on the office''s card', t.rows('O', t.case_sql('n1', 'O', null, t.card(1))), '1');
select t.eq('O links ' || v.what, t.rows('O', t.link_sql(v.tbl, v.id, t.card(v.n))), '1')
  from (values ('its older case to the office''s card', 'service_requests', 'case-o', 1), ('its older contract to the office''s card', 'contracts', 'ct-o', 1),
               ('the office''s contract to its older card', 'contracts', 'ct-firm', 3)) v(what, tbl, id, n);

-- ── 4. an older pair stays as it is, and the rest of the row is edited ──────
select t.eq('an older contract is edited beside its card', t.rows('L', 'update public.contracts set title = ''y'' where id = ''ct-old'''), '1');
select t.eq('… and by a write that repeats the card', t.rows('L', format('update public.contracts set title = ''y'', lawyer_client_id = %L where id = ''ct-old''', t.card(2))), '1');
select t.eq('… an older case too', t.rows('L', format('update public.service_requests set updated_at = now(), lawyer_client_id = %L where id = ''case-old''', t.card(2))), '1');
select t.eq('… an older party too', t.rows('L', format('update public.contract_parties set name = ''y'', contract_id = ''ct-old'', lawyer_client_id = %L where id = ''00000000-0000-4000-9300-000000000003''', t.card(2))), '1');
select t.eq('… but it does not take another private card', t.rows('L', t.link_sql('contracts', 'ct-old', t.card(7))), 'ERR 42501');

-- ── 5. the server ───────────────────────────────────────────────────────────
savepoint s;
set local role service_role;
update public.contracts set lawyer_client_id = t.card(2) where id = 'ct-firm';
update public.service_requests set lawyer_client_id = t.card(1) where id = 'case-mkt';
reset role;
select t.eq('the service role links as it did', (select count(*)::text from public.contracts where id = 'ct-firm' and lawyer_client_id = t.card(2)), '1');
rollback to s;
delete from public.lawyer_clients where id = t.card(2);
select t.eq('a deleted card leaves its records', (select count(*)::text from public.contracts where id = 'ct-old' and lawyer_client_id is null)
  || (select count(*)::text from public.service_requests where id = 'case-old' and lawyer_client_id is null), '11');
select t.eq('nobody calls it', t.one(p, 'select public.card_record_space()::text'), 'ERR 42501') from unnest(array['L','O','C']) p;
rollback;
