-- =============================================================================
-- Migration: 20261223_20_l23_journal_auto_publish.sql
-- =============================================================================
-- PURPOSE (batch l23-journal; owner replies of 1 Dec 2026 §٢ ENH-17)
--   «المجلة التشريعية» with no monthly manual step: on the 28th (27 Feb in a
--   common year) at 09:00 Riyadh the cron approves the month's clean drafts,
--   builds the issue as a draft and e-mails the super admins a preview; on
--   the 1st at 09:00 — never less than 48 hours after the preview — it
--   approves the issue and sends it, unless an admin pressed «إيقاف النشر
--   التلقائي لهذا العدد». The code is src/lib/journal/journalAuto*.ts and
--   POST /api/v1/cron/journal-issue; the switch journal_auto_publish lives in
--   platform_settings.feature_flags (default ON when absent — no row needed).
--
-- WHAT IT ADDS to public.journal_issues (idempotent; no row is changed):
--   preview_sent_at  timestamptz  when the preview e-mail was accepted (the
--                                 owner's 48 hours start here)
--   auto_publish_at  timestamptz  when the issue is approved and sent unless
--                                 vetoed
--   vetoed_at / vetoed_by         «إيقاف النشر التلقائي لهذا العدد» (who /
--                                 when); null again after «إلغاء الإيقاف»;
--                                 vetoed_by → auth.users ON DELETE SET NULL
--                                 (journal_issues_vetoed_by_fkey, added once)
--   CHECK journal_issues_auto_publish_window_check
--         auto_publish_at needs a preview and is at least 48 hours after it;
--   CHECK journal_issues_veto_stamp_check
--         vetoed_by only with vetoed_at (vetoed_by is ON DELETE SET NULL, so
--         the reverse is not required);
--   TRIGGER trg_journal_issues_auto_approve_guard (BEFORE UPDATE)
--         an issue leaving the draft state WITHOUT an admin (approved_by null
--         — the automation) must have been previewed, not be vetoed, and its
--         auto_publish_at and the 48 hours must have passed — otherwise the
--         update is refused (P0001). An admin's approval (approved_by set) is
--         not affected. No check reads approved_by (ON DELETE SET NULL would
--         otherwise make deleting an admin account fail).
--   No grant changes: anon still holds nothing; the admin policies of
--   20261203_70 cover the new columns.
--
-- HOW TO RUN — BEFORE the deploy (the code reads the new columns apart from
-- the public reads; without them the admin page says the automation is not
-- set up and the cron keeps the old build-on-the-1st):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261223_20_l23_journal_auto_publish.sql
--   Expect: NOTICE  l23_journal_auto verify: OK …  and a row with ok = t.
--
-- Docker: supabase/tests/rls/journal_auto_l23.test.sql (chain in its header).
--
-- UNDO (the automation then reads «not set up»; nothing else depends on it):
--   begin;
--   drop trigger if exists trg_journal_issues_auto_approve_guard on public.journal_issues;
--   drop function if exists public.journal_issue_auto_approve_guard();
--   alter table public.journal_issues
--     drop constraint if exists journal_issues_auto_publish_window_check,
--     drop constraint if exists journal_issues_veto_stamp_check,
--     drop constraint if exists journal_issues_vetoed_by_fkey,
--     drop column if exists preview_sent_at, drop column if exists auto_publish_at,
--     drop column if exists vetoed_at, drop column if exists vetoed_by;
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.journal_issues') is null then
    raise exception '20261223_20: run 20261203_70_legislative_journal.sql first';
  end if;
end $$;

-- ── 1. the columns ───────────────────────────────────────────────────────────
alter table public.journal_issues
  add column if not exists preview_sent_at timestamptz,
  add column if not exists auto_publish_at timestamptz,
  add column if not exists vetoed_at       timestamptz,
  add column if not exists vetoed_by       uuid;

-- The foreign key by name, once (ADD COLUMN IF NOT EXISTS … REFERENCES is not
-- relied on to skip its constraint on a re-run).
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_issues'::regclass and conname = 'journal_issues_vetoed_by_fkey') then
    alter table public.journal_issues
      add constraint journal_issues_vetoed_by_fkey foreign key (vetoed_by) references auth.users(id) on delete set null;
  end if;
end $$;

comment on column public.journal_issues.preview_sent_at is
  '20261223_20 (owner 1-Dec ENH-17): when the automatic preview e-mail to the super admins was accepted; the 48-hour veto window starts here.';
comment on column public.journal_issues.auto_publish_at is
  '20261223_20: when the automation approves and sends this draft unless vetoed (the 1st at 09:00 Riyadh, never less than 48 h after preview_sent_at).';
comment on column public.journal_issues.vetoed_at is
  '20261223_20: «إيقاف النشر التلقائي لهذا العدد» — the automation never approves this draft while set; null again after «إلغاء الإيقاف».';
comment on column public.journal_issues.vetoed_by is
  '20261223_20: the admin who stopped the automatic publication (null after an un-veto, or when that account is deleted).';

-- ── 2. checks (no existing row can fail them: the columns are new) ──────────
alter table public.journal_issues drop constraint if exists journal_issues_auto_publish_window_check;
alter table public.journal_issues add constraint journal_issues_auto_publish_window_check
  check (auto_publish_at is null
         or (preview_sent_at is not null and auto_publish_at >= preview_sent_at + interval '48 hours'));

alter table public.journal_issues drop constraint if exists journal_issues_veto_stamp_check;
alter table public.journal_issues add constraint journal_issues_veto_stamp_check
  check (vetoed_by is null or vetoed_at is not null);

-- ── 3. the guard on an approval without an admin ────────────────────────────
create or replace function public.journal_issue_auto_approve_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'draft' and new.status <> 'draft' and new.approved_by is null then
    if old.preview_sent_at is null or old.auto_publish_at is null then
      raise exception 'journal_issues: an issue approved without an admin must have been previewed first'
        using errcode = 'P0001';
    end if;
    if old.vetoed_at is not null or new.vetoed_at is not null then
      raise exception 'journal_issues: the automatic publication of this issue was stopped (vetoed)'
        using errcode = 'P0001';
    end if;
    if old.auto_publish_at > pg_catalog.now()
       or old.preview_sent_at > pg_catalog.now() - interval '48 hours' then
      raise exception 'journal_issues: the 48-hour window after the preview has not ended'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.journal_issue_auto_approve_guard() from public, anon, authenticated;

drop trigger if exists trg_journal_issues_auto_approve_guard on public.journal_issues;
create trigger trg_journal_issues_auto_approve_guard
  before update on public.journal_issues
  for each row execute function public.journal_issue_auto_approve_guard();

-- ── 4. self-check (reads no policy or expression text; the empty path keeps
--      it independent of the server's search_path all the same) ─────────────
set local search_path = '';
do $verify$
declare
  missing text := '';
  c text;
  p text;
begin
  foreach c in array array['preview_sent_at', 'auto_publish_at', 'vetoed_at', 'vetoed_by'] loop
    if not exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.journal_issues'::regclass and attname = c and not attisdropped) then
      missing := missing || format(' column %s is missing;', c);
    end if;
  end loop;
  foreach c in array array['journal_issues_auto_publish_window_check', 'journal_issues_veto_stamp_check'] loop
    if not exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.journal_issues'::regclass and conname = c and convalidated) then
      missing := missing || format(' constraint %s is missing;', c);
    end if;
  end loop;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.journal_issues'::regclass and contype = 'f'
         and conkey = array[(select attnum from pg_catalog.pg_attribute
                              where attrelid = 'public.journal_issues'::regclass and attname = 'vetoed_by')]::smallint[]) <> 1 then
    missing := missing || ' vetoed_by must carry exactly one foreign key;';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.journal_issues'::regclass
                    and t.tgname = 'trg_journal_issues_auto_approve_guard'
                    and t.tgenabled <> 'D'
                    and t.tgfoid = to_regprocedure('public.journal_issue_auto_approve_guard()')) then
    missing := missing || ' the approval guard trigger is missing or disabled;';
  end if;
  if not coalesce((select p2.proconfig @> array['search_path=""']
                     from pg_catalog.pg_proc p2 where p2.oid = to_regprocedure('public.journal_issue_auto_approve_guard()')), false) then
    missing := missing || ' the guard function has no empty search_path;';
  end if;
  foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'public.journal_issues', p) then
      missing := missing || format(' anon holds %s on journal_issues;', p);
    end if;
  end loop;
  if missing <> '' then
    raise exception 'l23_journal_auto verify:%', missing;
  end if;
  raise notice 'l23_journal_auto verify: OK — preview_sent_at / auto_publish_at / vetoed_at / vetoed_by, the 48-hour check, the veto check, the approval guard trigger; anon still holds nothing';
end
$verify$;

commit;

notify pgrst, 'reload schema';

-- The SQL editor hides NOTICEs — read this row: ok must be t.
select '20261223_20 journal automatic publication (preview / publish time / veto columns, 48-hour check, approval guard)' as migration,
       coalesce((select count(*) = 4 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.journal_issues')
                    and attname in ('preview_sent_at', 'auto_publish_at', 'vetoed_at', 'vetoed_by') and not attisdropped), false)
       and coalesce((select count(*) = 2 from pg_catalog.pg_constraint
                  where conrelid = to_regclass('public.journal_issues')
                    and conname in ('journal_issues_auto_publish_window_check', 'journal_issues_veto_stamp_check')), false)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = to_regclass('public.journal_issues') and tgname = 'trg_journal_issues_auto_approve_guard' and tgenabled <> 'D')
       as ok;
