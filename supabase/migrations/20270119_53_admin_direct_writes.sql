-- 20270119_53_admin_direct_writes.sql  (release 30, G3 / M4; owner v9 OWN16-02)
--
-- The team panel switches one member's permissions on and off; the admin pages ask
-- for them on the server. The row policies of the tables below asked only «is this
-- an administrator», so the database did not know the switches. From here on a
-- direct write by a signed-in session on them needs the super admin; every other
-- member works through the admin pages, which write with the server's own key after
-- the permission check.
--
--   money         case_disbursements, court_cost_notices (the administrator's arm
--                 only; the assigned lawyer's own arm is unchanged)
--   entitlements  entitlement_requests, invitations
--   licences      lawyer_profiles, provider_profiles
--   switches      broadcasts, articles, blog_sections, journal_entries,
--                 journal_issues, journal_issue_entries, support_tickets,
--                 community_reports, library_issue_reports, feature_requests,
--                 contact_messages
--
--   roles and settings (platform_staff, platform_settings, subscriptions,
--   points_ledger, coupons, payment_orders, membership rows) already take no write
--   from any session; the membership tables are 20270119_50.
--
-- READING is unchanged: an «ALL» policy is split into a SELECT one with the
-- condition it had, and the write one. Only the three journal tables keep their one
-- policy (the l13 journal check counts them): their direct read is the super admin's
-- too, and no page reads them with a session.
--
-- NOT NARROWED, on purpose (no money, no entitlement, no switch of the panel):
--   deadline_rules, court_holidays   the platform's legal reference, saved by their
--                                    page with the administrator's own session
--   document_shares                  the administrator's arm only lets him withdraw a
--                                    share; it opens nothing
--
-- Proof that no page depends on what is narrowed: src/lib/auth/adminDirectWrites.test.ts
-- (no admin route writes one of these tables with a session client).
-- RUN AFTER THE DEPLOY of release 30: the pages of the library error reports and of
-- the feature requests save with the server's key from that version on. Run after 20261220_30 and 20261203_70; a re-run
-- of the files that created these policies puts the older ones back: run this again.
-- Idempotent.
--
-- ROLLBACK
--   per table: drop policy "<t>_admin_read" where this file created it, and alter
--   the write policy back without «public.is_super_admin()».

set lock_timeout = '5s';

begin;

do $$
declare
  r    record;
  cond text;
  wr   text;
begin
  for r in
    select * from (values
      -- table, write policy as it is named today, its command, partner_ops left out, a read policy is needed
      ('entitlement_requests',  'entitlement_requests_admin_update',        'update', true,  false),
      ('invitations',           'invitations_admin_all',                    'all',    true,  true),
      ('lawyer_profiles',       'admins update all lawyer profiles',        'update', false, false),
      ('provider_profiles',     'admins update all provider profiles',      'update', false, false),
      ('broadcasts',            'broadcasts_admin_all',                     'all',    true,  true),
      ('articles',              'articles_admin_write',                     'all',    false, true),
      ('blog_sections',         'blog_sections_admin_write',                'all',    false, true),
      ('journal_entries',       'journal_entries_admin_all',                'all',    true,  false),
      ('journal_issues',        'journal_issues_admin_all',                 'all',    true,  false),
      ('journal_issue_entries', 'journal_issue_entries_admin_all',          'all',    true,  false),
      ('support_tickets',       'tickets_admin_all',                        'all',    false, true),
      ('community_reports',     'community reports admin update',           'update', false, false),
      ('library_issue_reports', 'issue reports admin',                      'update', true,  false),
      ('feature_requests',      'feature requests admin',                   'update', false, false),
      ('contact_messages',      'contact_admin_update',                     'update', false, false)
    ) as v(t, p, cmd, no_partner, needs_read)
  loop
    if to_regclass('public.' || r.t) is null then
      raise notice '20270119_53: public.% is not here - skipped', r.t;
      continue;
    end if;
    cond := 'public.is_admin()' || case when r.no_partner then ' and public.staff_role() is distinct from ''partner_ops''' else '' end;
    wr := cond || ' and public.is_super_admin()';
    if r.needs_read then
      execute format('drop policy if exists %I on public.%I', r.t || '_admin_read', r.t);
      execute format('create policy %I on public.%I for select to authenticated using (%s)', r.t || '_admin_read', r.t, cond);
    end if;
    execute format('drop policy if exists %I on public.%I', r.p, r.t);
    execute format('create policy %I on public.%I for %s to authenticated using (%s) with check (%s)', r.p, r.t, r.cmd, wr, wr);
  end loop;
end $$;

-- The two court-money tables: the administrator's arm only.
do $$
declare r record;
begin
  for r in
    select * from (values
      ('case_disbursements', 'assigned_lawyer_write_disbursements'),
      ('court_cost_notices', 'assigned_lawyer_write_court_cost_notices')
    ) as v(t, p)
  loop
    if to_regclass('public.' || r.t) is null then
      raise notice '20270119_53: public.% is not here - skipped', r.t;
      continue;
    end if;
    execute format('drop policy if exists %I on public.%I', r.p, r.t);
    execute format($p$create policy %I on public.%I for all
      using ((public.is_admin() and public.is_super_admin())
             or exists (select 1 from public.cases c where c.id = %I.case_id and c.assigned_user_id = auth.uid()))
      with check ((public.is_admin() and public.is_super_admin())
             or (created_by = auth.uid()
                 and exists (select 1 from public.cases c where c.id = %I.case_id and c.assigned_user_id = auth.uid())))$p$,
      r.p, r.t, r.t, r.t);
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';
