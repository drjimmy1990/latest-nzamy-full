-- prelude_l21_library_issue_reports.sql — public.library_issue_reports as
-- 20260906_phase6_settings_out_of_browser.sql §7 leaves it on live (table,
-- RLS and its three policies, verbatim), plus one report by the client c1,
-- so l21_partner_ops_role.test.sql can prove 20261220_30 narrows the admin
-- policies for partner_ops only. Loads after the platform_staff chain.
create table if not exists public.library_issue_reports (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references auth.users(id) on delete set null,
  law_slug     text not null,
  article_ref  text not null default '',
  kind         text not null default 'other'
                 check (kind in ('typo','wrong_text','missing_article','outdated','other')),
  description  text not null check (length(btrim(description)) between 5 and 2000),
  status       text not null default 'new' check (status in ('new','reviewed','fixed','rejected')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.library_issue_reports enable row level security;
drop policy if exists "issue reports own read"   on public.library_issue_reports;
drop policy if exists "issue reports own insert" on public.library_issue_reports;
drop policy if exists "issue reports admin"      on public.library_issue_reports;
create policy "issue reports own read" on public.library_issue_reports for select
  using (user_id = auth.uid() or public.is_admin());
create policy "issue reports own insert" on public.library_issue_reports for insert
  with check (user_id = auth.uid());
create policy "issue reports admin" on public.library_issue_reports for update
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update on public.library_issue_reports to authenticated;

insert into public.library_issue_reports (id, user_id, law_slug, description)
values ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-0000000000c1', 'نظام-تجريبي', 'خطأ مطبعي في المادة');
