-- Read-only check for 20270117_51_translation_price.sql. One row; ok = t expected.
select '20270117_51 translation price' as check_name,
       not exists (
         select 1 from public.admin_pricing_catalog
          where service_id = 'translation'
            and (base_price = 300
                 or coalesce(metadata ->> 'priceNote', '') ~ '[0-9٠-٩]')
       ) as ok,
       (select string_agg(base_price::text || ' / ' || price_mode || ' / enabled=' || enabled::text, ', ')
          from public.admin_pricing_catalog where service_id = 'translation') as row_now;
