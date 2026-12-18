-- manual_statement_paid_on_behalf.test.sql — proves 20270120_10 (owner v9, rule ح٢, the manual form).
-- CHAIN: every migration in name order (20270120_10 twice), r30c_people.fixture.sql, this file.
-- NEGATIVE CONTROL (must FAIL): without 20270120_10 → function create_lawyer_invoice_v5 does not exist.
\set ON_ERROR_STOP 1
begin;
create function t.card(n int) returns uuid language sql immutable as $$ select ('cccccccc-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
set local session_replication_role = replica; -- the plan's client limit is not what this proves
insert into public.lawyer_clients (id, owner_user_id, firm_id, name, client_type) values
  (t.card(1), t.u('X'), null, 'موكل خاص', 'individual'), (t.card(2), t.u('L'), t.f(), 'موكل المكتب', 'company');
set local session_replication_role = origin;
create function t.inv(p_who text, k text, amount bigint, paid bigint, card uuid, d text default null) returns jsonb language sql as $$
  select public.create_lawyer_invoice_v5(t.u(p_who), k, amount, null, null, card, null, null, d, 'full', null, null, paid) $$;
create function t.vat(j jsonb) returns text language sql as $$
  select concat_ws('|', v->>'rate_bp', v->>'subtotal_halalas', v->>'vat_halalas', v->>'paid_on_behalf_halalas', v->>'recharged_halalas', v->>'total_halalas', j#>>'{payment,amount}')
    from (select j#>'{payment,metadata,vat}' v) q $$;

-- what is refused, and that a refusal writes nothing
select t.eq('zero is not this function', t.inv('X', 'key-00000001', 1000, 0, t.card(1))->>'code', 'invalid');
select t.eq('nor a missing amount', t.inv('X', 'key-00000002', 1000, null, t.card(1))->>'code', 'invalid');
select t.eq('a negative amount', t.inv('X', 'key-00000003', 1000, -1, t.card(1))->>'code', 'invalid');
select t.eq('more than the whole', t.inv('X', 'key-00000004', 1000, 1001, t.card(1))->>'code', 'invalid');
select t.eq('another lawyer''s client', t.inv('X', 'key-00000005', 1000, 500, t.card(2))->>'code', 'forbidden');
select t.eq('nothing was written', (select count(*)::text from public.payments where owner_user_id = t.u('X')), '0');

-- an issuer with no tax number: the payment is still shown apart
select t.eq('no tax number', t.vat(t.inv('X', 'key-00000010', 150000, 50000, t.card(1))), '0|100000|0|50000|0|150000|1500.00');

-- an issuer with a tax number: 1000 fees + 500 in the client's name → 150 tax, not 225
insert into public.branding_vaults (lawyer_user_id, vat_number) values (t.u('X'), '310000000000003') on conflict (lawyer_user_id) do update set vat_number = excluded.vat_number;
create temp table r as select t.inv('X', 'key-00000011', 150000, 50000, t.card(1), 'مرافعة') j;
select t.eq('tax on the fee only', (select t.vat(j) from r), '1500|100000|15000|50000|0|165000|1650.00');
select t.eq('the same total in v3 is taxed whole (the fault)', (select (public.create_lawyer_invoice_v3(t.u('X'), 'key-00000012', 150000, null, null, t.card(1), null, null, null, 'full', null, null))#>>'{payment,metadata,vat,vat_halalas}'), '22500');
select t.eq('half a halala goes up, on the fee', t.vat(t.inv('X', 'key-00000013', 143, 33, t.card(1))), '1500|110|17|33|0|160|1.60');
create temp table o as select t.inv('X', 'key-00000014', 50000, 50000, t.card(1)) j;
select t.eq('such payments only: no tax', (select t.vat(j) from o), '1500|0|0|50000|0|50000|500.00');
select t.eq('and its own words', (select j#>>'{payment,metadata,description}' from o), 'مبالغ مدفوعة باسم الموكّل');
select t.eq('the words typed are kept', (select j#>>'{payment,metadata,description}' from r), 'مرافعة');
select t.eq('who stated it', (select (j#>>'{payment,metadata,issued_by}' = t.u('X')::text)::text from r), 'true');

-- one form, one statement
select t.eq('the same form again', (select (x->>'replay') || '|' || (x#>>'{payment,id}' = (select j#>>'{payment,id}' from r))::text
   from (select t.inv('X', 'key-00000011', 150000, 50000, t.card(1), 'مرافعة') x) q), 'true|true');
select t.eq('the same form with another split', t.inv('X', 'key-00000011', 150000, 40000, t.card(1), 'مرافعة')->>'code', 'key_reused');
select t.eq('a key v3 has used', t.inv('X', 'key-00000012', 150000, 50000, t.card(1))->>'code', 'key_reused');
select t.eq('five statements in all', (select count(*)::text from public.payments where owner_user_id = t.u('X')), '5');
select t.eq('and no case made up for them', (select count(*)::text from public.service_requests where assigned_to = t.u('X')), '0');

-- a firm: its number, its name, and the member who issued
update public.firm_profiles set metadata = jsonb_set(coalesce(metadata, '{}'), '{settings}', '{"vatNumber": "310123456789003"}') where id = t.f();
create temp table f as select t.inv('L', 'key-00000020', 300000, 100000, t.card(2)) j;
select t.eq('the firm''s tax', (select t.vat(j) from f), '1500|200000|30000|100000|0|330000|3300.00');
select t.eq('issued by the firm, stated by the member', (select concat_ws('|', j#>>'{payment,metadata,vat,scope}', j#>>'{payment,firm_id}' = t.f()::text, j#>>'{payment,metadata,issued_by}' = t.u('L')::text) from f), 'firm|t|t');
update public.firm_profiles set metadata = jsonb_set(metadata, '{settings}', '{"vatNumber": "123"}') where id = t.f();
select t.eq('a malformed number stops it', t.inv('L', 'key-00000021', 300000, 100000, t.card(2))->>'code', 'vat_number_invalid');

-- it is a statement like any other: it can be voided
select t.eq('void', public.void_lawyer_invoice((select j#>>'{payment,id}' from r), t.u('X'), 'خطأ في البيان')->>'code', 'ok');
select t.eq('closed to the browser', t.one('X', 'select public.create_lawyer_invoice_v5(auth.uid(), ''key-00000030'', 1000, null, null, null, null, null, null, null, null, null, 500)::text'), 'ERR 42501');
rollback;
