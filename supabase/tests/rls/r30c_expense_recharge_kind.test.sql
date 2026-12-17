-- r30c_expense_recharge_kind.test.sql — proves 20270119_25 (owner v9, rule ح٢).
-- CHAIN: every migration in name order (the r30c files twice), r30c_people.fixture.sql, this file.
-- NEGATIVE CONTROL (must FAIL): without 20270119_25 → column "recharge_kind" does not exist.
\set ON_ERROR_STOP 1
begin;
create function t.e(n int) returns uuid language sql immutable as $$ select ('eeeeeeee-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.card(n int) returns uuid language sql immutable as $$ select ('cccccccc-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name, client_type) values
  (t.card(1), t.u('X'), null, 'موكل خاص', 'individual'), (t.card(2), t.u('L'), t.f(), 'موكل المكتب', 'company');
insert into public.lawyer_expenses (id, created_by, firm_id, case_request_id, lawyer_client_id, category, description, amount_halalas, billable) values
  (t.e(1), t.u('X'), null, null, t.card(1), 'court_fees', 'رسوم', 10000, true),
  (t.e(2), t.u('X'), null, null, t.card(1), 'translation', 'ترجمة', 20000, true),
  (t.e(3), t.u('X'), null, null, t.card(1), 'other', 'على المكتب', 5000, false),
  (t.e(4), t.u('L'), t.f(), 'case-l', null, 'court_fees', 'رسوم المكتب', 30000, true),
  (t.e(5), t.u('M'), t.f(), 'case-m', null, 'travel', 'سفر', 7000, true);
set local session_replication_role = origin;
create function t.kind(p_who text, n int, k text) returns text language sql as $$
  select t.one(p_who, format('with u as (update public.lawyer_expenses set recharge_kind = %L where id = %L returning id) select count(*)::text from u', k, t.e(n))) $$;
create function t.inv(p_who text, k text, amount bigint, card uuid, c text, ids uuid[]) returns jsonb language sql as $$
  select public.create_lawyer_invoice_v4(t.u(p_who), k, amount, null, null, card, c, null, null, 'full', null, null, ids) $$;

select t.eq('what exists is not classified', (select count(*)::text from public.lawyer_expenses where recharge_kind is not null), '0');
-- who classifies
select t.eq('the solo writer may', t.one('X', format('select e.expense_can_classify::text from public.lawyer_expenses e where id = %L', t.e(1))), 'true');
select t.eq('a firm writer may not, afterwards', t.one('L', format('select e.expense_can_classify::text from public.lawyer_expenses e where id = %L', t.e(4))), 'false');
select t.eq('a firm writer is refused by the server', t.kind('L', 4, 'paid_on_behalf'), 'ERR 42501');
select t.eq('an update of any other kind by a colleague touches nothing', t.one('M', format('with u as (update public.lawyer_expenses set description = ''س'' where id = %L returning id) select count(*)::text from u', t.e(4))), '0');
select t.eq('a colleague sees no row', t.kind('M', 4, 'paid_on_behalf'), '0');
select t.eq('the accountant may', t.one('FM', format('select e.expense_can_classify::text from public.lawyer_expenses e where id = %L', t.e(4))), 'true');
select t.eq('an invalid kind is refused', t.kind('FM', 4, 'tax_free'), 'ERR 23514');
select t.eq('the accountant classifies', t.kind('FM', 4, 'paid_on_behalf'), '1');
select t.eq('his name and time are kept', (select (recharge_by = t.u('FM') and recharge_at is not null)::text from public.lawyer_expenses where id = t.e(4)), 'true');
select t.one('FM', format('with u as (update public.lawyer_expenses set recharge_by = %L where id = %L returning id) select count(*)::text from u', t.u('M'), t.e(4)));
select t.eq('and cannot be rewritten', (select (recharge_by = t.u('FM'))::text from public.lawyer_expenses where id = t.e(4)), 'true');
select t.eq('the accountant still edits no other field', t.one('FM', format('with u as (update public.lawyer_expenses set description = ''س'' where id = %L returning id) select count(*)::text from u', t.e(4))), 'ERR 42501');
select t.eq('nor the amount', t.one('FM', format('with u as (update public.lawyer_expenses set amount_halalas = 1 where id = %L returning id) select count(*)::text from u', t.e(4))), 'ERR 42501');
select t.eq('the writer edits the amount before billing', t.one('L', format('with u as (update public.lawyer_expenses set amount_halalas = 30000 where id = %L returning id) select count(*)::text from u', t.e(4))), '1');
-- a kind given when the expense is recorded
insert into public.lawyer_expenses (id, created_by, lawyer_client_id, category, description, amount_halalas, recharge_kind, recharge_by) values (t.e(6), t.u('X'), t.card(1), 'notary', 'توثيق', 100, 'supplier_recharge', t.u('X'));
select t.eq('stated when recorded', (select (recharge_at is not null)::text from public.lawyer_expenses where id = t.e(6)), 'true');

-- the statement
select t.eq('an unclassified expense blocks it', t.inv('X', 'key-00000001', 130000, t.card(1), null, array[t.e(1), t.e(2)])->>'code', 'expenses_unclassified');
do $$ begin
  update public.lawyer_expenses set billed_payment_id = 'nope' where id = t.e(1);
  raise exception 'FAIL: an unclassified expense was billed';
exception when sqlstate '55000' then raise notice 'ok   an unclassified expense is not billed by any writer'; end $$;
select t.eq('classified by the solo writer (1)', t.kind('X', 1, 'paid_on_behalf'), '1');
select t.eq('classified by the solo writer (2)', t.kind('X', 2, 'supplier_recharge'), '1');
select t.eq('not a billable one', t.inv('X', 'key-00000002', 130000, t.card(1), null, array[t.e(1), t.e(3)])->>'code', 'expenses_changed');
select t.eq('not another client''s', t.inv('X', 'key-00000003', 130000, t.card(1), null, array[t.e(1), t.e(4)])->>'code', 'expenses_changed');
select t.eq('not under the parts'' own sum', t.inv('X', 'key-00000004', 29999, t.card(1), null, array[t.e(1), t.e(2)])->>'code', 'invalid');
select t.eq('no expenses: this is not the function', t.inv('X', 'key-00000005', 100, t.card(1), null, '{}')->>'code', 'invalid');
select t.eq('nothing was written by the refusals', (select count(*)::text from public.payments where owner_user_id = t.u('X')), '0');

-- an issuer with a tax number: 1000 fees + 200 supplier + 100 in the client's name
insert into public.branding_vaults (lawyer_user_id, vat_number) values (t.u('X'), '310000000000003') on conflict (lawyer_user_id) do update set vat_number = excluded.vat_number;
create temp table r as select t.inv('X', 'key-00000010', 130000, t.card(1), null, array[t.e(2), t.e(1)]) j;
select t.eq('issued', (select j->>'code' from r), 'ok');
select t.eq('tax on 1200 only', (select concat_ws('|', v->>'subtotal_halalas', v->>'recharged_halalas', v->>'paid_on_behalf_halalas', v->>'vat_halalas', v->>'total_halalas')
   from (select j#>'{payment,metadata,vat}' v from r) q), '120000|20000|10000|18000|148000');
select t.eq('the amount owed', (select j#>>'{payment,amount}' from r), '1480.00');
select t.eq('the two expenses left the next statement', (select count(*)::text from public.lawyer_expenses where billed_payment_id = (select j#>>'{payment,id}' from r)), '2');
select t.eq('the same form again: the same statement', (select (x->>'replay') || '|' || (x#>>'{payment,id}' = (select j#>>'{payment,id}' from r))::text
   from (select t.inv('X', 'key-00000010', 130000, t.card(1), null, array[t.e(1), t.e(2)]) x) q), 'true|true');
select t.eq('another form with a billed expense', t.inv('X', 'key-00000011', 130000, t.card(1), null, array[t.e(1), t.e(2)])->>'code', 'expenses_changed');
select t.eq('a billed expense keeps its classification', t.kind('X', 1, 'supplier_recharge'), 'ERR 42501');
select t.eq('and its amount', t.one('X', format('with u as (update public.lawyer_expenses set amount_halalas = 1 where id = %L returning id) select count(*)::text from u', t.e(1))), 'ERR 42501');
-- voiding the statement frees them
update public.payments set status = 'void', voided_at = now(), void_reason = 'خطأ في البيان', voided_by = t.u('X') where id = (select j#>>'{payment,id}' from r);
select t.eq('a void frees both', (select count(*)::text from public.lawyer_expenses where id in (t.e(1), t.e(2)) and billed_payment_id is null and recharge_kind is not null), '2');
-- no tax number: no tax on anything
update public.branding_vaults set vat_number = null where lawyer_user_id = t.u('X');
select t.eq('an issuer with no tax number', (select concat_ws('|', v->>'rate_bp', v->>'subtotal_halalas', v->>'vat_halalas', v->>'total_halalas')
   from (select t.inv('X', 'key-00000012', 10000, t.card(1), null, array[t.e(1)])#>'{payment,metadata,vat}' v) q), '0|0|0|10000');
-- the firm: by case, his own expense, the case is his
select t.eq('another lawyer''s case is refused', t.inv('M', 'key-00000013', 30000, null, 'case-l', array[t.e(4)])->>'code', 'forbidden');
select t.eq('his case, the expense of another case', t.inv('L', 'key-00000014', 30000, t.card(2), 'case-l', array[t.e(5)])->>'code', 'expenses_changed');
select t.eq('his case, his expense', t.inv('L', 'key-00000015', 30000, t.card(2), 'case-l', array[t.e(4)])->>'code', 'ok');
select t.eq('closed to the browser', t.one('L', 'select public.create_lawyer_invoice_v4(auth.uid(), ''key-00000016'', 1, null, null, null, null, null, null, null, null, null, ''{}'')::text'), 'ERR 42501');
rollback;
