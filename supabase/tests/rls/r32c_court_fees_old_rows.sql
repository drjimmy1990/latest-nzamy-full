-- r32c_court_fees_old_rows.sql — the rows 20270121_32 finds. Run it BEFORE the migration and again between its two runs
-- (see r32c_court_fees_paid_on_behalf.test.sql): the first time it records the old expenses, the second time one that
-- its writer left to the accountant after the file had run.
\set ON_ERROR_STOP 1
set session_replication_role = replica;
insert into public.lawyer_clients (id, owner_user_id, firm_id, name, client_type) values
  ('cccccccc-0000-4000-8000-000000000001', t.u('X'), null, 'موكل خاص', 'individual') on conflict do nothing;
insert into public.payments (id, provider, amount, currency, status, metadata, owner_user_id)
  values ('old-statement', 'manual', 1, 'SAR', 'requires_payment', '{}', t.u('X')) on conflict do nothing;
insert into public.lawyer_expenses (id, created_by, firm_id, case_request_id, lawyer_client_id, category, description, amount_halalas, billable, recharge_kind, billed_payment_id, voided_at, voided_by, void_reason)
select ('eeeeeeee-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, t.u(who), case when who = 'L' then t.f() end, kase, card, cat, 'قديم', 100, billable, kind, bill, void, case when void is not null then t.u(who) end, case when void is not null then 'خطأ' end
from (values
  (1, 'X', null::text, 'cccccccc-0000-4000-8000-000000000001'::uuid, 'court_fees', true, null::text, null::text, null::timestamptz),
  (2, 'L', 'case-l', null, 'court_fees', true, null, null, null),
  (3, 'X', null, 'cccccccc-0000-4000-8000-000000000001', 'court_fees', true, 'supplier_recharge', null, null),
  (4, 'X', null, 'cccccccc-0000-4000-8000-000000000001', 'court_fees', true, null, 'old-statement', null),
  (5, 'X', null, 'cccccccc-0000-4000-8000-000000000001', 'court_fees', true, null, null, now()),
  (6, 'X', null, 'cccccccc-0000-4000-8000-000000000001', 'travel', true, null, null, null),
  (9, 'X', null, 'cccccccc-0000-4000-8000-000000000001', 'court_fees', true, null, null, null)
) r(n, who, kase, card, cat, billable, kind, bill, void)
where (n = 9) = (select p.prosrc like '%R30 Q18%' from pg_proc p where p.oid = 'public.lawyer_expense_recharge_guard()'::regprocedure)
on conflict do nothing;
set session_replication_role = origin;
