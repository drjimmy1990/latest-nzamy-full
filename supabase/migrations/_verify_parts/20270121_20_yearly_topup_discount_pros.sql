-- verify r32_yearly_topup_pros (20270121_20): read-only. Every row must be t. The percents are the admin's to change: only the plans are asked for, and an empty map means he switched the discount off.
select '20270121_20 the yearly discount names the smart plan and the six professional holders, or is switched off' as check,
       coalesce((select pg_catalog.jsonb_typeof(s.value) = 'object'
                    and (s.value = '{}'::jsonb or s.value ?& array['ind-ai', 'lawyer-pro', 'firm-basic', 'lawyer-bundle', 'firm-enterprise', 'lib-annual', 'lawyer-founder-2026'])
                   from public.platform_settings s where s.key = 'annual_topup_discount_pct'), false) as ok
union all
select '20270121_20 every yearly percent is a whole number from 0 to 50',
       coalesce((select pg_catalog.bool_and(pg_catalog.jsonb_typeof(p.value) = 'number' and p.value::text ~ '^[0-9]+$' and p.value::text::numeric <= 50)
                   from public.platform_settings s, pg_catalog.jsonb_each(s.value) plan, pg_catalog.jsonb_each(plan.value) p
                  where s.key = 'annual_topup_discount_pct'), false)
       or exists (select 1 from public.platform_settings s where s.key = 'annual_topup_discount_pct' and s.value = '{}'::jsonb);
