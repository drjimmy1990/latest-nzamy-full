-- ═══════════════════════════════════════════════════════════════════════════
-- 20270117_51_translation_price.sql — release 29, track E (owner v9, 16 Dec
-- 2026, decision 11 / QA13-16): the certified translation is priced
-- «يبدأ من ١٥٠ ر.س / صفحة» in every list.
--
-- The seed row (20260518) said 300 per page with a note that said 150. The
-- code catalogue now says 150; this writes the same number to the row the
-- admin price page shows and the order form reads once the row is enabled.
--
-- Only a row still at the seed's 300 changes: a price an admin typed later is
-- kept. The old note is cleared, because the price line itself now says «/ صفحة».
-- `enabled` is not touched. Safe to run twice (the second run changes nothing).
-- SAFE TO RUN BEFORE OR AFTER THE DEPLOY.
--
-- ROLLBACK:
--   update public.admin_pricing_catalog
--      set base_price = 300, updated_at = now()
--    where service_id = 'translation' and metadata ->> 'owner_v9' = '20270117_51';
-- ═══════════════════════════════════════════════════════════════════════════
begin;

update public.admin_pricing_catalog
   set base_price = 150,
       price_mode = 'per_page',
       metadata   = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('priceNote', '', 'owner_v9', '20270117_51'),
       updated_at = now()
 where service_id = 'translation'
   and base_price = 300;

-- The seed's own note under a price an admin typed: a second, different figure.
update public.admin_pricing_catalog
   set metadata   = metadata || jsonb_build_object('priceNote', ''),
       updated_at = now()
 where service_id = 'translation'
   and metadata ->> 'priceNote' = 'يبدأ من 150 ر.س / صفحة';

commit;
