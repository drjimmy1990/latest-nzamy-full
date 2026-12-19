-- r32c_court_fees_paid_on_behalf.test.sql — proves 20270121_32 (owner v10, R30 Q18).
-- CHAIN: every migration in name order before 20270121_32, r30c_people.fixture.sql, r32c_court_fees_old_rows.sql,
--        20270121_32, r32c_court_fees_old_rows.sql, 20270121_32 again, this file.
-- NEGATIVE CONTROL (must FAIL): without 20270121_32 → «FAIL an old court fee is classified».
\set ON_ERROR_STOP 1
begin;
create function t.old(n int) returns uuid language sql immutable as $$ select ('eeeeeeee-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid $$;
create function t.e(n int) returns uuid language sql immutable as $$ select ('eeeeeeee-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function t.kind_of(p_id uuid) returns text language sql as $$
  select coalesce(recharge_kind, '-') || '|' || coalesce((select 'chosen' where recharge_by is not null), 'nobody') from public.lawyer_expenses where id = p_id $$;
create function t.set_(p_who text, p_id uuid, p_set text) returns text language sql as $$
  select t.one(p_who, format('with u as (update public.lawyer_expenses set %s where id = %L returning id) select count(*)::text from u', p_set, p_id)) $$;

-- the rows that existed
select t.eq('an old court fee is classified', t.kind_of(t.old(1)), 'paid_on_behalf|nobody');
select t.eq('a firm''s too', t.kind_of(t.old(2)), 'paid_on_behalf|nobody');
select t.eq('a choice already made stays', (select recharge_kind from public.lawyer_expenses where id = t.old(3)), 'supplier_recharge');
select t.eq('a billed one is not touched', t.kind_of(t.old(4)), '-|nobody');
select t.eq('a void one is not touched', t.kind_of(t.old(5)), '-|nobody');
select t.eq('another category still waits for the accountant', t.kind_of(t.old(6)), '-|nobody');
select t.eq('one left to the accountant after the first run stays his', t.kind_of(t.old(9)), '-|nobody');

-- the accountant changes the default until it is billed; the firm's writer does not
select t.eq('the firm writer is refused', t.set_('L', t.old(2), 'recharge_kind = ''supplier_recharge'''), 'ERR 42501');
select t.eq('the accountant changes it', t.set_('FM', t.old(2), 'recharge_kind = ''supplier_recharge'''), '1');
select t.eq('and it is his choice', t.kind_of(t.old(2)), 'supplier_recharge|chosen');
select t.eq('the solo writer changes his own', t.set_('X', t.old(1), 'recharge_kind = ''supplier_recharge'''), '1');

-- a category that changes
set local session_replication_role = replica;
insert into public.lawyer_expenses (id, created_by, firm_id, case_request_id, lawyer_client_id, category, description, amount_halalas, billable, recharge_kind, recharge_by) values
  (t.e(1), t.u('L'), t.f(), 'case-l', null, 'travel', 'سفر', 100, true, null, null),
  (t.e(2), t.u('L'), t.f(), 'case-l', null, 'travel', 'سفر', 100, true, 'supplier_recharge', t.u('FM')),
  (t.e(3), t.u('L'), t.f(), 'case-l', null, 'court_fees', 'رسوم', 100, true, 'paid_on_behalf', t.u('L')),
  (t.e(4), t.u('L'), t.f(), 'case-l', null, 'court_fees', 'رسوم', 100, true, 'paid_on_behalf', t.u('FM')),
  (t.e(5), t.u('X'), null, null, 'cccccccc-0000-4000-8000-000000000001', 'travel', 'سفر', 100, true, null, null);
set local session_replication_role = origin;
select t.eq('the writer corrects the category to court fees', t.set_('L', t.e(1), 'category = ''court_fees'''), '1');
select t.eq('nobody chose: the default', t.kind_of(t.e(1)), 'paid_on_behalf|nobody');
select t.eq('its time is kept', (select (recharge_at is not null)::text from public.lawyer_expenses where id = t.e(1)), 'true');
select t.eq('an edit of the description changes nothing', t.set_('L', t.e(1), 'description = ''رسوم الاستئناف''') || t.kind_of(t.e(1)), '1paid_on_behalf|nobody');
select t.eq('the category corrected again', t.set_('L', t.e(1), 'category = ''translation'''), '1');
select t.eq('the default leaves with it', t.kind_of(t.e(1)), '-|nobody');
do $$ begin
  update public.lawyer_expenses set billed_payment_id = 'old-statement' where id = t.e(1);
  raise exception 'FAIL: an unclassified expense was billed';
exception when sqlstate '55000' then raise notice 'ok   and it is not billed until the accountant classifies it'; end $$;
select t.eq('the accountant''s choice survives a category change', t.set_('L', t.e(2), 'category = ''court_fees''') || t.kind_of(t.e(2)), '1supplier_recharge|chosen');
select t.eq('the writer''s own class goes when the fee becomes travel', t.set_('L', t.e(3), 'category = ''travel''') || t.kind_of(t.e(3)), '1-|nobody');
select t.eq('the accountant''s stays', t.set_('L', t.e(4), 'category = ''travel''') || t.kind_of(t.e(4)), '1paid_on_behalf|chosen');
select t.eq('a writer cannot carry a class in with the category', t.set_('L', t.e(3), 'category = ''court_fees'', recharge_kind = ''supplier_recharge'''), 'ERR 42501');
select t.eq('the solo writer may', t.set_('X', t.e(5), 'category = ''court_fees'', recharge_kind = ''supplier_recharge''') || t.kind_of(t.e(5)), '1supplier_recharge|chosen');
select t.eq('the accountant changes no category', t.set_('FM', t.e(3), 'category = ''court_fees'''), 'ERR 42501');
select t.eq('a colleague reaches no row', t.set_('M', t.e(3), 'category = ''court_fees'''), '0');
select t.eq('nor an outsider', t.set_('X', t.e(3), 'category = ''court_fees'''), '0');

-- recording and billing
insert into public.lawyer_expenses (id, created_by, lawyer_client_id, category, description, amount_halalas) values (t.e(6), t.u('X'), 'cccccccc-0000-4000-8000-000000000001', 'court_fees', 'رسوم', 100);
select t.eq('a new one with no class is left to the accountant', t.kind_of(t.e(6)), '-|nobody');
select t.eq('classified', t.set_('X', t.e(6), 'recharge_kind = ''paid_on_behalf'''), '1');
update public.lawyer_expenses set billed_payment_id = 'old-statement' where id = t.e(6);
select t.eq('a billed court fee keeps its class', t.set_('X', t.e(6), 'recharge_kind = ''supplier_recharge'''), 'ERR 42501');
select t.eq('and its category', t.set_('X', t.e(6), 'category = ''travel'''), 'ERR 42501');
select t.eq('so the class is still there', t.kind_of(t.e(6)), 'paid_on_behalf|chosen');
rollback;
