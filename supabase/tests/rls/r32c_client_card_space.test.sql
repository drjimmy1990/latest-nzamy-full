-- r32c_client_card_space.test.sql — proves 20270121_33 (owner v10, 19 Dec 2026,
-- R30 Q17): the space a client card is filed in, and the lawyer it belongs to,
-- are set by the server. A signed-in account edits the card as before; the
-- hand-over of a member who leaves, the deletion of an account, the removal of
-- a firm and the service role work as before.
--
-- CHAIN: every file of supabase/migrations in name order (20270121_33 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270121_33 →
--   «FAIL L changes the firm of the office''s card: got …».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
-- every plan is open, so nothing but the rule itself answers
insert into public.subscriptions (user_id, plan_id, tier, status)
  select t.u(p), case p when 'O' then 'firm-basic' else 'lawyer-pro' end, 'pro', 'active' from unnest(array['O','PM','PA','SL','L','M','X']) p;
insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000000000d1', 'd1@r32c.test');
insert into public.profiles (id, user_type, display_name, email) values ('00000000-0000-4000-8000-0000000000d1', 'lawyer', 'D1', 'd1@r32c.test') on conflict (id) do update set user_type = 'lawyer';
insert into public.firm_members (firm_id, user_id, role, status, accepted_at) values (t.f(), '00000000-0000-4000-8000-0000000000d1', 'lawyer', 'active', now());
create or replace function t.card(n int) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9200-00000000000' || n)::uuid $$;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name) values
  (t.card(1), t.u('L'), t.f(), 'بطاقة المكتب'),
  (t.card(2), t.u('L'), null,  'بطاقة خاصة'),
  (t.card(3), t.u('O'), t.f(), 'بطاقة حساب المكتب'),
  (t.card(4), t.u('O'), null,  'بطاقة قديمة لحساب المكتب'),
  (t.card(5), t.u('X'), null,  'بطاقة محامٍ خارج المكتب'),
  (t.card(6), '00000000-0000-4000-8000-0000000000d1', t.f(), 'بطاقة المكتب عند عضو آخر'),
  (t.card(7), '00000000-0000-4000-8000-0000000000d1', null,  'بطاقته الخاصة');
set local session_replication_role = origin;
create or replace function t.where_is(n int) returns text language sql as $$
  select coalesce((select coalesce(firm_id::text, '-') || ' ' || owner_user_id from public.lawyer_clients where id = t.card(n)), 'none') $$;

-- ── 1. who must not ─────────────────────────────────────────────────────────
-- the office's card: out of the office, or into a colleague's name
select t.eq(p || ' changes the firm of the office''s card', t.rows(p, format('update public.lawyer_clients set firm_id = null where id = %L', t.card(1))), 'ERR 42501')
  from unnest(array['L','M','PM','O','PA','SL']) p;
select t.eq(p || ' gives the office''s card another owner', t.rows(p, format('update public.lawyer_clients set owner_user_id = %L where id = %L', t.u(case p when 'M' then 'M' else 'PM' end), t.card(1))), 'ERR 42501')
  from unnest(array['L','M','PM','O','PA','SL']) p;
select t.eq('M does both in one write', t.rows('M', format('update public.lawyer_clients set firm_id = null, owner_user_id = %L where id = %L', t.u('M'), t.card(1))), 'ERR 42501');
select t.eq('… beside an ordinary edit', t.rows('M', format('update public.lawyer_clients set name = ''x'', firm_id = null where id = %L', t.card(1))), 'ERR 42501');
-- a private card: into the office, or to somebody else
select t.eq('L files his private card in the office by hand', t.rows('L', format('update public.lawyer_clients set firm_id = %L where id = %L', t.f(), t.card(2))), 'ERR 42501');
select t.eq('… gives it away', t.rows('L', format('update public.lawyer_clients set owner_user_id = %L where id = %L', t.u('M'), t.card(2))), 'ERR 42501');
select t.eq('a lawyer in no office gives his card away', t.rows('X', format('update public.lawyer_clients set owner_user_id = %L where id = %L', t.u('C'), t.card(5))), 'ERR 42501');
select t.eq('the firm account changes the owner of its own card', t.rows('O', format('update public.lawyer_clients set owner_user_id = %L where id = %L', t.u('L'), t.card(3))), 'ERR 42501');
-- whoever does not reach the card reaches it no more than before
select t.eq(p || ' does not reach it at all', case when t.rows(p, format('update public.lawyer_clients set firm_id = null where id = %L', t.card(2))) in ('0', 'ERR 42501') then 'no' else 'YES' end, 'no')
  from unnest(array['O','PM','PA','SL','M','T','S','OA','HR','FM','CM','C','X']) p;
select t.eq(p || ' does not reach the office''s', case when t.rows(p, format('update public.lawyer_clients set firm_id = null where id = %L', t.card(1))) in ('0', 'ERR 42501') then 'no' else 'YES' end, 'no')
  from unnest(array['T','S','OA','HR','FM','CM','C','X','A']) p;

-- ── 2. what goes on as before ───────────────────────────────────────────────
\set EDIT 'update public.lawyer_clients set name = \'اسم جديد\', phone = \'0500000000\', city = \'الرياض\', status = \'archived\' where id = %L'
select t.eq(v.who || ' edits ' || v.what, t.rows(v.who, format(:'EDIT', t.card(v.n))), '1')
  from (values ('L', 'the office''s card he keeps', 1), ('M', 'a colleague''s card of the office', 1), ('O', 'it too', 1), ('L', 'his private card', 2),
               ('O', 'the firm account''s card', 3), ('O', 'its older card, which carries no firm', 4), ('X', 'his card, in no office', 5)) v(who, what, n);
select t.eq('a write that repeats both values passes', t.rows('L', format('update public.lawyer_clients set firm_id = %L, owner_user_id = %L, city = ''جدة'' where id = %L', t.f(), t.u('L'), t.card(1))), '1');
select t.eq('… on a private card', t.rows('L', format('update public.lawyer_clients set firm_id = null, owner_user_id = %L where id = %L', t.u('L'), t.card(2))), '1');
select t.eq('L adds a card in the office', t.rows('L', format('insert into public.lawyer_clients (owner_user_id, firm_id, name) values (%L, %L, ''جديد'')', t.u('L'), t.f())), '1');
select t.eq('… and one of his own', t.rows('L', format('insert into public.lawyer_clients (owner_user_id, firm_id, name) values (%L, null, ''جديد'')', t.u('L'))), '1');
select t.eq('L deletes his card', t.rows('L', format('delete from public.lawyer_clients where id = %L', t.card(2))), '1');

-- ── 3. the paths that do move a card ────────────────────────────────────────
-- the service role
savepoint s;
set local role service_role;
update public.lawyer_clients set firm_id = null, owner_user_id = t.u('M') where id = t.card(1);
reset role;
select t.eq('the service role moves a card', t.where_is(1), '- ' || t.u('M'));
rollback to s;

-- a member is removed, by the firm account in its own session as the members page does
select set_config('request.jwt.claims', json_build_object('sub', t.u('O'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
update public.firm_members set status = 'removed' where firm_id = t.f() and user_id = t.u('L');
reset role;
select set_config('request.jwt.claims', '', true);
select t.eq('removed: the office''s card goes to the office''s owner', t.where_is(1), t.f() || ' ' || t.u('O'));
select t.eq('… and is recorded', (select string_agg(column_name || ' ' || to_user_id, ',') from public.firm_asset_transfers where row_id = t.card(1)::text), 'owner_user_id ' || t.u('O'));
select t.eq('… his private card stays his', t.where_is(2), '- ' || t.u('L'));

-- an account is deleted (the auth service deletes the user; the hand-over and the keys do the rest)
grant usage on schema auth to supabase_auth_admin;
grant select, delete on auth.users to supabase_auth_admin;
set local role supabase_auth_admin;
delete from auth.users where id = '00000000-0000-4000-8000-0000000000d1';
reset role;
select t.eq('deleted: the office''s card goes to the office''s owner', t.where_is(6), t.f() || ' ' || t.u('O'));
select t.eq('… his private card goes with his account', t.where_is(7), 'none');

-- a firm is removed: its cards stay with their owners, in no firm
set local role service_role;
delete from public.firm_profiles where id = t.f();
reset role;
select t.eq('the firm is removed: card ' || n, t.where_is(n), '- ' || t.u('O')) from unnest(array[1, 3, 6]) n;
rollback;
