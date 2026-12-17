-- 20270119_40_letterhead_pdf_margins.sql — read-only; every row must be t.
select '20270119_40 margins: both columns are there (integer, nullable)' as label,
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name = 'branding_assets'
           and column_name in ('margin_top_mm', 'margin_bottom_mm')
           and data_type = 'integer' and is_nullable = 'YES') as ok
union all
select '20270119_40 margins: the limits are enforced by the table',
       exists (select 1 from pg_constraint
                where conrelid = 'public.branding_assets'::regclass and conname = 'branding_assets_pdf_margins' and convalidated)
union all
select '20270119_40 margins: sessions cannot write them, guests cannot read them',
       not has_column_privilege('authenticated', 'public.branding_assets', 'margin_top_mm', 'UPDATE')
   and not has_column_privilege('authenticated', 'public.branding_assets', 'margin_bottom_mm', 'UPDATE')
   and not has_column_privilege('anon', 'public.branding_assets', 'margin_top_mm', 'SELECT')
union all
select '20270119_40 margins: RLS is on for branding_assets',
       (select relrowsecurity from pg_class where oid = 'public.branding_assets'::regclass);
