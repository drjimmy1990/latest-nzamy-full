-- verify r33_refund_reason_once (20270122_13): read-only. Every line must be t.
select '20270122_13 a provider refund''s reason is recorded once' as check,
       exists (select 1 from pg_catalog.pg_indexes i where i.schemaname = 'public' and i.indexname = 'admin_audit_refund_reason_once'
                 and i.indexdef like 'CREATE UNIQUE INDEX%(target_id) WHERE %action = ''payment_refund_reason_recorded''%') as ok;
