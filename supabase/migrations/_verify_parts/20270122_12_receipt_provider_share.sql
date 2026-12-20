-- verify r33_receipt_share (20270122_12): read-only. Every line must be t.
select '20270122_12 a receipt''s provider share exists, is never negative and never more than the receipt' as check,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), 'provider_share <= amount') > 0
                        and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), 'provider_share >= ') > 0
                   from pg_catalog.pg_constraint c
                  where c.conrelid = to_regclass('public.receipts') and c.conname = 'receipts_provider_share_check'), false) as ok
union all
select '20270122_12 no session reads the share; a client still reads the rest of his own receipt',
       coalesce((select not has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT')
                        and not has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')
                        and has_column_privilege('authenticated', 'public.receipts', 'amount', 'SELECT')
                   from pg_catalog.pg_attribute a
                  where a.attrelid = to_regclass('public.receipts') and a.attname = 'provider_share' and not a.attisdropped), false);
