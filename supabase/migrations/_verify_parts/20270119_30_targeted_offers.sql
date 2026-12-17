-- >>> verify:targeted_offers (owner package v9, OWN16-04: an offer or a grant for chosen accounts)
-- Run 20270119_30 any time after 20261201_20. Before it: f. After it: t. Read-only.
select 'targeted_offers: an offer may be for chosen accounts only; offer_targets, offer_target_requests and both functions are server-only; the founder and guest rules still hold (run 20270119_30)' as check,
       coalesce((select pg_catalog.strpos(d, 'accounts') > 0 and pg_catalog.strpos(d, 'provider') > 0 and pg_catalog.strpos(d, 'guest') > 0
                   from (select pg_catalog.pg_get_constraintdef(c.oid) d from pg_catalog.pg_constraint c
                          where c.conrelid = to_regclass('public.offers') and c.conname = 'offers_audience_check') x), false)
       and (select pg_catalog.count(*) = 3 from pg_catalog.pg_constraint c where c.conrelid = to_regclass('public.offers')
             and c.conname in ('offers_accounts_audience_check', 'offers_guest_verification_check', 'offers_founder_audience_check'))
       and coalesce((select r.relrowsecurity from pg_catalog.pg_class r where r.oid = to_regclass('public.offer_targets')), false)
       and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = to_regclass('public.offer_targets'))
       and not coalesce(pg_catalog.has_table_privilege('authenticated', to_regclass('public.offer_targets'), 'SELECT'), true)
       and coalesce((select r.relrowsecurity from pg_catalog.pg_class r where r.oid = to_regclass('public.offer_target_requests')), false)
       and not exists (select 1 from pg_catalog.pg_policy p where p.polrelid = to_regclass('public.offer_target_requests'))
       and not coalesce(pg_catalog.has_table_privilege('authenticated', to_regclass('public.offer_target_requests'), 'SELECT'), true)
       and (select pg_catalog.count(*) = 2
                   and pg_catalog.bool_and(p.prosecdef and 'search_path=""' = any (p.proconfig)
                        and not pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE')
                        and not pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE')
                        and pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE'))
              from pg_catalog.pg_proc p
             where p.oid in (to_regprocedure('public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid)'),
                             to_regprocedure('public.offer_target_claim(uuid, uuid, timestamptz)'))) as ok;
-- <<< verify:targeted_offers
