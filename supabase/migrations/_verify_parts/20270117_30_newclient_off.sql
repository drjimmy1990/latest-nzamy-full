-- >>> verify:newclient_off (owner package v9: the coupon NEWCLIENT stops)
-- Run 20270117_30 any time. Before it: f. After it: t. An admin who switches the coupon on again turns it f: that is the report.
select 'newclient_off: the coupon NEWCLIENT is not active (run 20270117_30)' as check,
       not exists (select 1 from public.coupons c where pg_catalog.upper(c.code) = 'NEWCLIENT' and c.active is distinct from false) as ok;
-- <<< verify:newclient_off
