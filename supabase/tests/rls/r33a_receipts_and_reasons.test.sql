-- r33a_receipts_and_reasons.test.sql — the assertions of r33a_receipts_and_reasons.sh. Every check RAISES on failure.
\set ON_ERROR_STOP on
\o /dev/null
create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: % instead of %', label, coalesce(got, 'null'), want; end if;
  raise notice '% PASS', label;
end $$;
create or replace function pg_temp.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;

select pg_temp.expect('A1 a receipt from before is not classified, its amount is untouched', (select coalesce(provider_share::text, 'null') || ' ' || amount from public.receipts where id = 1), 'null 1150.00');
select pg_temp.expect('B1 a share of zero, a part, the whole', pg_temp.try('update public.receipts set provider_share = 0 where id = 1; update public.receipts set provider_share = 977.5 where id = 1; update public.receipts set provider_share = 1150 where id = 1'), 'ok');
select pg_temp.expect('C1 never more than the receipt', pg_temp.try('update public.receipts set provider_share = 1150.01 where id = 1'), '23514');
select pg_temp.expect('C2 never negative', pg_temp.try('update public.receipts set provider_share = -0.01 where id = 1'), '23514');
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000c0001', false);
select pg_temp.expect('C3 the client does not read the share', pg_temp.try('select provider_share from public.receipts'), '42501');
select pg_temp.expect('C4 … and still reads the rest of his receipt', (select string_agg(amount::text, ',') from public.receipts), '1150.00');
select set_config('test.uid', '00000000-0000-0000-0000-0000000c0002', false);
select pg_temp.expect('C5 a stranger reads nothing', (select count(*)::text from public.receipts), '0');
reset role;
select pg_temp.expect('D1 a second reason for one refund is refused', pg_temp.try($q$insert into public.admin_audit_events (actor_type, action, target_type, target_id) values ('admin', 'payment_refund_reason_recorded', 'payment_order', 'o-2')$q$), '23505');
select pg_temp.expect('D2 no audit row is changed or removed', (select string_agg(action || '=' || (metadata ->> 'reason'), ' ' order by id) from public.admin_audit_events where target_id = 'o-1' and metadata ? 'reason'), 'payment_refund_reason_recorded=first payment_refund_reason_recorded=second');
select pg_temp.expect('D2b a third one for the refund that had two is refused', pg_temp.try($q$insert into public.admin_audit_events (actor_type, action, target_type, target_id) values ('admin', 'payment_refund_reason_recorded', 'payment_order', 'o-1')$q$), '23505');
select pg_temp.expect('D3 every other event repeats freely', pg_temp.try($q$insert into public.admin_audit_events (actor_type, action, target_type, target_id) values ('admin', 'role_changed', 'user', 'o-1'), ('admin', 'role_changed', 'user', 'o-1')$q$), 'ok');
select pg_temp.expect('D4 four rows before, two after: nothing lost', (select count(*)::text from public.admin_audit_events), '6');
