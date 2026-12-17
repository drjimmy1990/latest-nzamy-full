-- read-only checks for 20270119_50_member_consent_all_entities.sql (label, ok)
select 'r30 G1: the consent guard runs BEFORE INSERT OR UPDATE on the four membership tables (run 20270119_50 again after any re-run of 20260921_03 / 20260922_02)' as check,
       (select count(*) = 4 from pg_catalog.pg_trigger g
         where not g.tgisinternal and g.tgname like 'trg\_%\_members\_invitation\_answer'
           and g.tgtype::int & 4 = 4 and g.tgtype::int & 16 = 16 and g.tgtype::int & 2 = 2) as ok
union all
select 'r30 G1: government_members and ngo_members carry accepted_at',
       (select count(*) = 2 from information_schema.columns
         where table_schema = 'public' and table_name in ('government_members', 'ngo_members') and column_name = 'accepted_at')
union all
select 'r30 G1: no insert / update policy on a membership table admits an administrator''s session',
       (select count(*) = 0 from pg_catalog.pg_policies
         where schemaname = 'public' and tablename in ('firm_members', 'business_members', 'government_members', 'ngo_members')
           and cmd in ('INSERT', 'UPDATE', 'ALL')
           and coalesce(qual, '') || coalesce(with_check, '') like '%is_admin()%')
union all
select 'r30 G1: information - active firm / company members without an acceptance date: '
         || (select count(*) from (select 1 from public.firm_members where status = 'active' and accepted_at is null
                                   union all
                                   select 1 from public.business_members where status = 'active' and accepted_at is null) q)
         || ' (they stay members; always true)',
       true;
