-- read-only checks for 20270119_53_admin_direct_writes.sql (label, ok)
select 'r30 M4: no session policy on money, entitlements, licences or a panel switch lets an administrator write without public.is_super_admin() (run 20270119_53 again after any re-run of the files that created them)' as check,
       (select count(*) = 0 from pg_catalog.pg_policies p
         where p.schemaname = 'public'
           and p.tablename in ('entitlement_requests', 'invitations', 'lawyer_profiles', 'provider_profiles', 'broadcasts', 'articles',
                               'blog_sections', 'journal_entries', 'journal_issues', 'journal_issue_entries', 'support_tickets',
                               'community_reports', 'library_issue_reports', 'feature_requests', 'contact_messages', 'case_disbursements', 'court_cost_notices')
           and p.cmd in ('ALL', 'INSERT', 'UPDATE', 'DELETE')
           and coalesce(p.qual, '') || coalesce(p.with_check, '') like '%is_admin()%'
           and coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%is_super_admin()%') as ok
union all
select 'r30 M4: the administrators still read invitations, broadcasts, articles and support tickets',
       (select count(*) = 4 from pg_catalog.pg_policies p
         where p.schemaname = 'public' and p.cmd = 'SELECT'
           and p.policyname in ('invitations_admin_read', 'broadcasts_admin_read', 'articles_admin_read', 'support_tickets_admin_read'));
