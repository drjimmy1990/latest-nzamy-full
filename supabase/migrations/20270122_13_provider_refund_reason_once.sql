-- =============================================================================
-- 20270122_13_provider_refund_reason_once.sql — release 33, track A (MONEY-review R7,
-- 19 Dec 2026)   verify id: r33_refund_reason_once
--
-- WHAT
--   The reason of a refund made on the payment provider's dashboard is written once
--   per refund. It is one row of admin_audit_events (action
--   payment_refund_reason_recorded, target_id = the order's or the link's id), and the
--   table now refuses a second one, so two saves at the same moment leave one row.
--   The audit log is append-only (20261019_30), so no row is changed or removed: if a
--   refund already has two reasons, the first is the reason and the ids of the later
--   ones are left out of the index.
--
-- ORDER: either order with the deploy. Idempotent: twice is the same as once.
--
-- ROLLBACK (by hand): drop index public.admin_audit_refund_reason_once;
-- =============================================================================

set lock_timeout = '5s';

begin;

-- no save between the count and the index
lock table public.admin_audit_events in share mode;

do $once$
declare
  v_later bigint[];
begin
  if to_regclass('public.admin_audit_refund_reason_once') is not null then return; end if;
  select pg_catalog.array_agg(a.id order by a.id) into v_later
    from public.admin_audit_events a
   where a.action = 'payment_refund_reason_recorded'
     and exists (select 1 from public.admin_audit_events b
                  where b.action = a.action and b.target_id = a.target_id and b.id < a.id);
  execute 'create unique index admin_audit_refund_reason_once on public.admin_audit_events (target_id)'
       || ' where action = ''payment_refund_reason_recorded'''
       || case when v_later is null then '' else pg_catalog.format(' and id <> all (%L::bigint[])', v_later) end;
  raise notice 'r33_refund_reason_once: OK, % later duplicate(s) left as they are', coalesce(pg_catalog.cardinality(v_later), 0);
end $once$;

commit;
