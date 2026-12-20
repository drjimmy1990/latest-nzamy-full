-- r33e_account_deletion_keeps_records.test.sql — proves 20270122_51 (owner v10,
-- 19 Dec 2026): an account with activity or money records is deleted, the records
-- stay as they were without the person, and nobody can use that path to edit one.
--
-- CHAIN: every file of supabase/migrations in name order (20270122_51 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270122_51 →
--   «FAIL the solo lawyer is deleted: got ERR 55000 …, want done».
\set ON_ERROR_STOP 1
begin;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin login; end if;
end $$;
grant usage on schema auth to supabase_auth_admin;
grant select, delete on auth.users to supabase_auth_admin;

set local session_replication_role = replica;
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('kr-x', t.u('X'), t.u('X'), 'business_case', 'x', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('kr-xc', t.u('C'), t.u('X'), 'business_case', 'x', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('kr-l', t.u('L'), t.u('L'), 'business_case', 'x', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('kr-o', t.u('O'), t.u('O'), 'business_case', 'x', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}');

-- what a person writes of himself on his requests: his order to the platform, his own case, a case with
-- his lawyer, a request of another's company, and a case of the office
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, business_id, metadata)
  select id, req, asg, typ, 'x', 'as written', '{"name":"his name","phone":"+966500000000","email":"h@r30c.test","userId":"u","role":"individual","tier":"free"}', rcv, 'assigned', '{}', f, b, '{}'
    from (values ('kw-order', t.u('C'), null::uuid, 'ai_draft', 'ai_workspace', null::uuid, null::uuid),
                 ('kw-own',   t.u('X'), t.u('X'), 'business_case', 'lawyer', null, null),
                 ('kw-led',   null,     t.u('X'), 'business_case', 'lawyer', null, null),
                 ('kw-with',  t.u('C'), t.u('M'), 'business_case', 'lawyer', null, null),
                 ('kw-firm',  t.u('C'), null,     'service',       'firm',   t.f(), null),
                 ('kw-co',    t.u('C'), null,     'service',       'business_legal', null, '00000000-0000-4000-9600-000000000001'),
                 ('kw-m',     t.u('M'), t.u('M'), 'business_case', 'lawyer', null, null)) v(id, req, asg, typ, rcv, f, b);
insert into public.business_profiles (id, owner_user_id, company_name_ar) values ('00000000-0000-4000-9600-000000000001', t.u('BM'), 'kw');

-- one full set of money and activity records of one person: p_tag names them
create or replace function t.money(p text, p_tag text, p_case text, p_firm uuid) returns void language plpgsql as $$
declare c uuid := gen_random_uuid(); o uuid := gen_random_uuid(); pid text := 'pay-' || p_tag; e bigint;
begin
  insert into public.lawyer_clients (id, owner_user_id, firm_id, name) values (c, t.u(p), p_firm, 'card ' || p_tag);
  insert into public.payments (id, owner_user_id, payer_user_id, firm_id, lawyer_client_id, request_id, provider, amount, status, metadata)
    values (pid, t.u(p), t.u(p), p_firm, c, p_case, 'manual', 100, 'paid', '{"invoice":true}');
  insert into public.invoice_collections (payment_id, amount, method, paid_before, paid_after, idempotency_key, collected_by)
    values (pid, 50, 'cash', 0, 50, 'key-12345' || pid, t.u(p));
  insert into public.receipts (request_id, issue_year, amount, amount_words, payer_name, method, issued_by)
    values (p_case, 2026, 50, 'x', p_tag, 'cash', t.u(p));
  insert into public.time_entries (created_by, firm_id, case_request_id, lawyer_client_id, duration_min, description, hourly_rate_halalas, billed_payment_id, billed_at)
    values (t.u(p), p_firm, p_case, c, 60, p_tag, 1000, null, null), (t.u(p), p_firm, p_case, c, 60, p_tag || ' billed', 1000, pid, now());
  insert into public.time_entries (created_by, firm_id, case_request_id, lawyer_client_id, duration_min, description, voided_at, voided_by, void_reason)
    values (t.u(p), p_firm, p_case, c, 60, p_tag || ' voided', now(), t.u(p), 'wrong entry');
  insert into public.lawyer_expenses (created_by, firm_id, case_request_id, lawyer_client_id, category, description, amount_halalas, billed_payment_id, billed_at, recharge_kind, recharge_by, recharge_at, receipt_path)
    values (t.u(p), p_firm, p_case, c, 'court_fees', p_tag, 5000, pid, now(), null, t.u(p), null, t.u(p) || '/r/' || p_tag || '.pdf');
  insert into public.lawyer_expenses (created_by, firm_id, case_request_id, lawyer_client_id, category, description, amount_halalas, voided_at, voided_by, void_reason)
    values (t.u(p), p_firm, p_case, c, 'travel', p_tag || ' voided', 5000, now(), t.u(p), 'wrong entry');
  insert into public.client_trust_ledger (created_by, firm_id, case_request_id, lawyer_client_id, kind, amount_halalas, description)
    values (t.u(p), p_firm, p_case, c, 'deposit', 10000, p_tag);
  insert into public.client_trust_ledger (created_by, firm_id, case_request_id, lawyer_client_id, kind, amount_halalas, description, voided_at, voided_by, void_reason)
    values (t.u(p), p_firm, p_case, c, 'deposit', 10000, p_tag || ' voided', now(), t.u(p), 'wrong entry');
  insert into public.legal_ledger_entries (case_request_id, firm_id, created_by, direction, channel, title) values (p_case, p_firm, t.u(p), 'in', 'email', p_tag);
  insert into public.activity_events (case_request_id, firm_id, owner_user_id, actor_user_id, actor_name, kind, summary)
    values (p_case, p_firm, t.u(p), t.u(p), 'name of ' || p, 'task_created', p_tag), (null, p_firm, t.u(p), t.u(p), 'name of ' || p, 'task_created', p_tag || ' no case');
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, live, receipt_number, paid_at)
    values (o, t.u(p), 'plan', p_tag, 'yearly', 100, 15, 115, 'exclusive', 'paid', true, 'R-' || p_tag, now());
  insert into public.payment_credit_notes (number, order_id, user_id, invoice_number, invoice_issued_at, item_id, method, net_halalas, vat_halalas, total_halalas, live)
    values ('CN-' || p_tag, o, t.u(p), 'R-' || p_tag, now(), p_tag, 'refund', 100, 15, 115, true);
  insert into public.admin_audit_events (actor_id, action, target_type, target_id) values (t.u(p), 'x', 'kr', p_tag);
end $$;
select t.money('X', 'x1', 'kr-x', null), t.money('L', 'l1', 'kr-l', t.f()), t.money('O', 'o1', 'kr-o', t.f());
-- on a case with his client: the client keeps who did what
insert into public.activity_events (case_request_id, owner_user_id, actor_user_id, actor_name, kind, summary) values ('kr-xc', t.u('X'), t.u('X'), 'name of X', 'task_created', 'shared');
insert into public.request_events (request_id, event, actor_user_id, actor_name) values ('kr-xc', 'shared', t.u('X'), 'name of X'), ('kr-x', 'own', t.u('X'), 'name of X'), ('kr-l', 'office', t.u('L'), 'name of L');
insert into public.business_profiles (owner_user_id, company_name_ar) values (t.u('B'), 'kr');
-- a delegation of B's company that X gave and took back
insert into public.business_delegations (business_id, delegate_user_id, granted_by, revoked_by, revoked_at)
  select b.id, t.u('C'), t.u('X'), t.u('X'), now() from public.business_profiles b where b.owner_user_id = t.u('B') limit 1;
insert into storage.objects (bucket_id, name) values
  ('documents', t.u('L') || '/r/l1.pdf'), ('documents', t.u('X') || '/r/x1.pdf'), ('documents', t.u('L') || '/r/loose.pdf');
set local session_replication_role = origin;

-- a record as it stands, without the links to people, offices and cards
create or replace function t.shape(p_tag text) returns jsonb language sql stable as $$
  select jsonb_object_agg(tbl, body) from (
    select 'time' as tbl, (select jsonb_agg(to_jsonb(x) - array['created_by','voided_by','firm_id','lawyer_client_id','updated_at'] order by id) from public.time_entries x where x.description like p_tag || '%') as body
    union all select 'expense', (select jsonb_agg(to_jsonb(x) - array['created_by','voided_by','recharge_by','firm_id','lawyer_client_id','updated_at'] order by id) from public.lawyer_expenses x where x.description like p_tag || '%')
    union all select 'trust', (select jsonb_agg(to_jsonb(x) - array['created_by','voided_by','firm_id','lawyer_client_id'] order by id) from public.client_trust_ledger x where x.description like p_tag || '%')
    union all select 'ledger', (select jsonb_agg(to_jsonb(x) - array['created_by','firm_id','updated_at'] order by id) from public.legal_ledger_entries x where x.title = p_tag)
    union all select 'activity', (select jsonb_agg(to_jsonb(x) - array['owner_user_id','actor_user_id','actor_name','firm_id'] order by id) from public.activity_events x where x.summary like p_tag || '%')
    union all select 'payment', (select jsonb_agg(to_jsonb(x) - array['owner_user_id','payer_user_id','firm_id','lawyer_client_id'] order by id) from public.payments x where x.id = 'pay-' || p_tag)
    union all select 'collection', (select jsonb_agg(to_jsonb(x) - 'collected_by' order by id) from public.invoice_collections x where x.payment_id = 'pay-' || p_tag)
    union all select 'receipt', (select jsonb_agg(to_jsonb(x) - 'issued_by' order by id) from public.receipts x where x.payer_name = p_tag)
    union all select 'invoice', (select jsonb_agg(to_jsonb(x) - array['user_id','metadata','updated_at'] order by id) from public.payment_orders x where x.item_id = p_tag)
    union all select 'credit', (select jsonb_agg(to_jsonb(x) - 'user_id' order by id) from public.payment_credit_notes x where x.item_id = p_tag)
    union all select 'audit', (select jsonb_agg(to_jsonb(x) - 'actor_id' order by id) from public.admin_audit_events x where x.target_type = 'kr' and x.target_id = p_tag)
  ) s $$;
-- how many of the kept records still name that account
create or replace function t.named(p text) returns bigint language plpgsql stable as $$
declare r record; n bigint; tot bigint := 0;
begin
  for r in select c.relname, a.attname from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
     where con.contype = 'f' and con.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass) and c.relnamespace = 'public'::regnamespace loop
    execute format('select count(*) from public.%I where %I = $1', r.relname, r.attname) into n using t.u(p);
    tot := tot + n;
  end loop;
  return tot;
end $$;
-- what each of those requests still says of who wrote it
create or replace function t.wrote() returns text language sql stable as $$
  select string_agg(substr(id, 4) || ':' || coalesce((select string_agg(k, ',' order by k) from jsonb_object_keys(requester) k), '-'), ' ' order by id)
         || case when bool_and(description = 'as written') then '' else ' text changed' end from public.service_requests where id like 'kw-%' $$;
-- the delete as the auth service does it. 'done', or the error.
create or replace function t.del(p text) returns text language plpgsql as $$
begin
  set local role supabase_auth_admin;
  delete from auth.users where id = t.u(p);
  reset role;
  return case when exists (select 1 from auth.users where id = t.u(p)) then 'still there' else 'done' end;
exception when others then
  reset role;
  return 'ERR ' || sqlstate || ' ' || left(sqlerrm, 90);
end $$;
-- an edit, as a role with a session. 'done', or the sqlstate.
create or replace function t.try(p_role text, p_who text, p_sql text) returns text language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', coalesce(t.u(p_who)::text, ''), true);
  perform set_config('request.jwt.claims', case when p_who is null then '' else json_build_object('sub', t.u(p_who), 'role', p_role)::text end, true);
  execute 'set local role ' || p_role;
  execute p_sql; get diagnostics n = row_count;
  reset role;
  return case when n = 0 then 'no row' else 'done' end;
exception when others then reset role; return sqlstate;
end $$;

create or replace function t.same(p_label text, p_got anyelement, p_want anyelement) returns void language plpgsql as $$ begin perform t.eq(p_label, p_got::text, p_want::text); end $$;

-- 1) nobody edits a record through this path -----------------------------------
do $$
declare q text; w record;
begin
  for w in select * from (values ('service_role', null), ('authenticated', 'L')) v(r, who) loop
    foreach q in array array[
      'update public.time_entries set created_by = null where description = ''l1 voided''',
      'update public.time_entries set voided_by = null where description = ''l1 voided''',
      'update public.lawyer_expenses set voided_by = null where description = ''l1 voided''',
      'update public.client_trust_ledger set created_by = null where description = ''l1''',
      'update public.client_trust_ledger set lawyer_client_id = null where description = ''l1''',
      'update public.client_trust_ledger set amount_halalas = 1 where description = ''l1'''
    ] loop
      perform set_config('nzamy.account_deletion', '', true);
      perform t.same(w.r || ' cannot: ' || q, t.try(w.r, w.who, q) in ('55000', '42501', case when w.r = 'authenticated' then 'no row' end), true);
      -- the mark alone opens nothing: the row it names is still there
      perform set_config('nzamy.account_deletion', 'on', true);
      perform t.same(w.r || ' cannot, even with the mark: ' || q, t.try(w.r, w.who, q) in ('55000', '42501', case when w.r = 'authenticated' then 'no row' end), true);
      perform set_config('nzamy.account_deletion', '', true);
    end loop;
  end loop;
  perform set_config('nzamy.account_deletion', 'on', true);
  perform t.same('a taken-back delegation stays final', t.try('service_role', null, 'update public.business_delegations set granted_by = null where granted_by = t.u(''X'')') in ('23514', '42501'), true);
  perform set_config('nzamy.account_deletion', '', true);
end $$;

-- 2) the solo lawyer ---------------------------------------------------------------
do $$
declare b jsonb := t.shape('x1'); p jsonb;
begin
  p := public.account_purge_prepare(t.u('X')) -> 'keep_preview' -> 'records_kept_without_name';
  perform t.same('the dry run wrote nothing', (select count(*) from public.activity_events where actor_name = 'name of X'), 3::bigint);
  perform t.same('the solo lawyer is deleted', t.del('X'), 'done');
  perform t.same('the report counts the records that stay', p ->> 'time_entries' || ' ' || (p ->> 'lawyer_expenses') || ' ' || (p ->> 'client_trust_ledger') || ' ' || (p ->> 'payments') || ' ' || (p ->> 'payment_orders'), '3 2 2 1 1');
  perform t.same('every record stays as it was', t.shape('x1'), b);
  perform t.same('no record names him', t.named('X'), 0::bigint);
  perform t.same('his client card is gone', (select count(*) from public.lawyer_clients where name = 'card x1'), 0::bigint);
  perform t.same('the invoice keeps its buyer', (select metadata -> 'buyer_snapshot' ->> 'user_id' from public.payment_orders where item_id = 'x1'), t.u('X')::text);
  perform t.same('his name leaves his own activity', (select string_agg(actor_name, ',') from public.activity_events where summary like 'x1%'), ',');
  perform t.same('the client still reads who did what', (select actor_name from public.activity_events where summary = 'shared'), 'name of X');
  perform t.same('the same for the events of the case', (select string_agg(event || ':' || actor_name, ' ' order by event) from public.request_events where event in ('own', 'shared')), 'own: shared:name of X');
  perform t.same('the company keeps the delegation he gave', (select count(*) from public.business_delegations d join public.business_profiles b on b.id = d.business_id where b.owner_user_id = t.u('B') and d.delegate_user_id = t.u('C') and d.granted_by is null and d.revoked_at is not null), 1::bigint);
  perform t.same('his own receipt file goes', public.account_purge_storage_paths(t.u('X'))::text like '%x1.pdf%', true);
  perform t.same('his name and contact leave his own cases, and nobody else''s', t.wrote(),
    'co:email,name,phone,role,tier,userId firm:email,name,phone,role,tier,userId led:role,tier m:email,name,phone,role,tier,userId order:email,name,phone,role,tier,userId own:role,tier with:email,name,phone,role,tier,userId');
end $$;

-- 3) a member of an office -----------------------------------------------------------
do $$
declare b jsonb := t.shape('l1'); paths text;
begin
  perform t.same('the member is deleted', t.del('L'), 'done');
  perform t.same('every record of the office stays as it was', t.shape('l1'), b);
  perform t.same('and stays the office''s', (select count(*) from public.time_entries where description like 'l1%' and firm_id = t.f()), 3::bigint);
  perform t.same('no record names him', t.named('L'), 0::bigint);
  perform t.same('the client card went to the office', (select owner_user_id from public.lawyer_clients where name = 'card l1'), t.u('O'));
  perform t.same('the trust line still names the card', (select count(*) from public.client_trust_ledger x join public.lawyer_clients c on c.id = x.lawyer_client_id where x.description like 'l1%'), 2::bigint);
  perform t.same('the office still reads who did what', (select count(*) from public.activity_events where summary like 'l1%' and actor_name = 'name of L'), 2::bigint);
  paths := public.account_purge_storage_paths(t.u('L'))::text;
  perform t.same('the receipt of the office''s expense stays, his loose file goes', (paths like '%/r/l1.pdf%')::text || ' ' || (paths like '%loose.pdf%'), 'false true');
end $$;

-- 3b) a client the office serves: undone, he is deleted again below ------------------
do $$
begin
  begin
    perform t.same('the client is deleted', t.del('C'), 'done');
    perform t.same('his order is nameless; his lawyer, the office and the company keep whom they served', t.wrote(),
      'co:email,name,phone,role,tier,userId firm:email,name,phone,role,tier,userId led:role,tier m:email,name,phone,role,tier,userId order:role,tier own:role,tier with:email,name,phone,role,tier,userId');
    raise exception using errcode = 'R30CC';
  exception when sqlstate 'R30CC' then null;
  end;
end $$;

-- 4) an office whose account is the last one in it ------------------------------------
do $$
declare b jsonb := t.shape('o1');
begin
  perform t.same('an office with members is not deleted', t.del('O') like 'ERR 42501 ACCOUNT_DELETE_ENTITY_OWNER%', true);
  set local session_replication_role = replica;
  delete from public.firm_members where user_id <> t.u('O');
  set local session_replication_role = origin;
  perform t.same('the office''s account is deleted', t.del('O'), 'done');
  perform t.same('every record stays as it was', t.shape('o1'), b);
  perform t.same('no record names it', t.named('O'), 0::bigint);
  perform t.same('the office is gone, its records stay', (select count(*) from public.firm_profiles where id = t.f())::text || ' ' || (select count(*) from public.time_entries where description like 'l1%' and firm_id is null), '0 3');
end $$;

-- 5) a client and a company -------------------------------------------------------------
do $$
begin
  perform t.same('the client is deleted', t.del('C'), 'done');
  perform t.same('no record names him', t.named('C'), 0::bigint);
  perform t.same('the office has gone, so nobody is left on what he asked of it', t.wrote(),
    'co:email,name,phone,role,tier,userId firm:role,tier led:role,tier m:email,name,phone,role,tier,userId order:role,tier own:role,tier with:email,name,phone,role,tier,userId');
  set local session_replication_role = replica;
  delete from public.business_members m using public.business_profiles b where b.id = m.business_id and b.owner_user_id = t.u('B') and m.user_id <> t.u('B');
  set local session_replication_role = origin;
  perform t.same('the company is deleted', t.del('B'), 'done');
end $$;

-- 6) what counts as a link whose row has gone ------------------------------------
do $$
declare o jsonb; g uuid := gen_random_uuid(); r oid := 'public.time_entries'::regclass;
begin
  select to_jsonb(x) || jsonb_build_object('created_by', t.u('M')) into o from public.time_entries x where description = 'l1 voided';
  perform t.same('a link to a person who is there', public.row_link_gone(r, o, o || '{"created_by":null}'), false);
  perform t.same('a link to a person who has gone', public.row_link_gone(r, o || jsonb_build_object('created_by', g), o || '{"created_by":null}'), true);
  perform t.same('and another column with it', public.row_link_gone(r, o || jsonb_build_object('created_by', g), o || '{"created_by":null,"duration_min":1}'), false);
  perform t.same('a link that changes hands', public.row_link_gone(r, o || jsonb_build_object('created_by', g), o), false);
  perform t.same('a column that links nothing', public.row_link_gone(r, o, o || '{"void_reason":null}'), false);
  perform t.same('no change', public.row_link_gone(r, o, o), false);
  perform t.same('a session cannot call it', has_function_privilege('authenticated', 'public.row_link_gone(oid, jsonb, jsonb)', 'execute'), false);
end $$;

-- 7) afterwards the records are as closed as before -----------------------------------------
do $$
begin
  perform t.same('a voided row still never changes', t.try('service_role', null, 'update public.time_entries set description = ''y'' where description = ''x1 voided'''), '55000');
  perform t.same('a trust line is still never edited', t.try('service_role', null, 'update public.client_trust_ledger set description = ''y'' where description = ''x1'''), '42501');
  perform t.same('the grants are as they were', has_function_privilege('authenticated', 'public.account_keep_rules(uuid, text)', 'execute')::text || has_function_privilege('anon', 'public.account_purge_storage_paths(uuid)', 'execute'), 'falsefalse');
end $$;
rollback;
