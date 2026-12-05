-- =============================================================================
-- Migration: 20261226_20_l26_journal_gate.sql
-- =============================================================================
-- PURPOSE (batch l26; owner replies of 4 Dec 2026: «AI Multi-Filter Gate» and
-- q٤٢ «أي خبر يعيده مشرف لمسودة لا يُعاد اعتماده تلقائياً»)
--   A news item from the owner's agent is published automatically only after
--   two layers pass: strict rules at upload (src/lib/journal/journalGate.ts)
--   and two independent model checks in the hourly sweep
--   (journalAiReview.ts, journalGateServer.ts). Anything else is held for an
--   admin. An item an admin returned to draft is never approved again by the
--   system — only by an admin.
--
-- WHAT IT ADDS to public.journal_entries (idempotent):
--   auto_review_state  text  pending | approved | held (null: never gated —
--                            typed in, or uploaded before this migration)
--   auto_review_reason text  ≤ 300: the rule codes (l1:…) or the checks'
--                            reasons (ai_a:… / ai_b:…)
--   auto_checked_at    timestamptz  when the sweep decided (or alerted on an
--                            upload-time hold)
--   returned_at / returned_by  when / which admin returned the item to draft
--                            («إعادة إلى مسودة», or an edit of an approved
--                            item); never cleared; returned_by → auth.users
--                            ON DELETE SET NULL (journal_entries_returned_by_fkey,
--                            added once)
--   CHECK journal_entries_auto_review_state_check, _auto_review_reason_check,
--         _returned_stamp_check (returned_by only with returned_at)
--   TRIGGER trg_journal_entries_returned_guard (BEFORE UPDATE)
--         a draft leaving the draft state WITHOUT an admin (approved_by null
--         — the gate's sweep, the 28th's build) is refused (P0001) when it was
--         ever returned to draft — even when the same statement clears the
--         stamp; and returned_at, once set, is never cleared. An admin's
--         approval (approved_by set) is not affected.
--   ONE-TIME BACKFILL
--     returned_at / returned_by of every item the audit trail shows returned
--     to draft (journal_entry_unapprove; or journal_entry_update from
--     approved to draft) — the latest such row; returned_by only when that
--     account still exists. And auto_review_state = 'pending' for the agent's
--     drafts dated December 2026 on that were never gated (the sweep checks
--     them, both layers). Each backfilled row's updated_at moves (its touch
--     trigger) — no other column changes.
--   No grant changes: anon still holds nothing; the admin policies of
--   20261203_70 cover the new columns.
--
-- DEPLOY ORDER: the code may ship first. Without these columns the upload
-- answers gate «not_ready», the sweep does nothing, the 28th's build approves
-- nothing (it still builds the issue from the items already approved) and an
-- admin's «إعادة إلى مسودة» works without the stamp (its audit row carries
-- returned_to_draft). Nothing is approved automatically before this runs.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261226_20_l26_journal_gate.sql
--   Expect: NOTICE  l26_journal_gate verify: OK …  and a row with ok = t.
--
-- Docker: supabase/tests/rls/journal_gate_l26.test.sql (chain in its header).
--
-- UNDO (the gate then reads «not ready»: nothing is approved automatically):
--   begin;
--   drop trigger if exists trg_journal_entries_returned_guard on public.journal_entries;
--   drop function if exists public.journal_entry_returned_guard();
--   alter table public.journal_entries
--     drop constraint if exists journal_entries_auto_review_state_check,
--     drop constraint if exists journal_entries_auto_review_reason_check,
--     drop constraint if exists journal_entries_returned_stamp_check,
--     drop constraint if exists journal_entries_returned_by_fkey,
--     drop column if exists auto_review_state, drop column if exists auto_review_reason,
--     drop column if exists auto_checked_at, drop column if exists returned_at,
--     drop column if exists returned_by;
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.journal_entries') is null then
    raise exception '20261226_20: run 20261203_70_legislative_journal.sql first';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.journal_entries'::regclass and attname = 'source_key' and not attisdropped) then
    raise exception '20261226_20: run 20261220_60_journal_media_links.sql first (journal_entries.source_key is missing)';
  end if;
  if (select count(*) from pg_catalog.pg_attribute
       where attrelid = to_regclass('public.admin_audit_events')
         and attname in ('before_state', 'after_state') and not attisdropped) <> 2 then
    raise exception '20261226_20: public.admin_audit_events with before_state / after_state is missing';
  end if;
end $$;

-- ── 1. the columns ───────────────────────────────────────────────────────────
alter table public.journal_entries
  add column if not exists auto_review_state  text,
  add column if not exists auto_review_reason text,
  add column if not exists auto_checked_at    timestamptz,
  add column if not exists returned_at        timestamptz,
  add column if not exists returned_by        uuid;

-- The foreign key by name, once (ADD COLUMN IF NOT EXISTS … REFERENCES is not
-- relied on to skip its constraint on a re-run).
do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_entries'::regclass and conname = 'journal_entries_returned_by_fkey') then
    alter table public.journal_entries
      add constraint journal_entries_returned_by_fkey foreign key (returned_by) references auth.users(id) on delete set null;
  end if;
end $$;

comment on column public.journal_entries.auto_review_state is
  '20261226_20 (owner 4-Dec, AI Multi-Filter Gate): pending (passed the rules, the model checks follow) | approved (both layers passed) | held (an admin decides); null = never gated.';
comment on column public.journal_entries.auto_review_reason is
  '20261226_20: why the gate held it (l1:<rule codes> or ai_a / ai_b reasons), at most 300 characters.';
comment on column public.journal_entries.auto_checked_at is
  '20261226_20: when the hourly sweep decided, or alerted the super admins of an upload-time hold.';
comment on column public.journal_entries.returned_at is
  '20261226_20 (q42): when an admin returned this item to draft. Never cleared; the system never approves it again (trg_journal_entries_returned_guard).';
comment on column public.journal_entries.returned_by is
  '20261226_20: the admin who returned it to draft (null when that account is deleted).';

-- ── 2. checks (the columns are new or already obey them) ────────────────────
alter table public.journal_entries drop constraint if exists journal_entries_auto_review_state_check;
alter table public.journal_entries add constraint journal_entries_auto_review_state_check
  check (auto_review_state in ('pending','approved','held'));

alter table public.journal_entries drop constraint if exists journal_entries_auto_review_reason_check;
alter table public.journal_entries add constraint journal_entries_auto_review_reason_check
  check (char_length(auto_review_reason) <= 300);

alter table public.journal_entries drop constraint if exists journal_entries_returned_stamp_check;
alter table public.journal_entries add constraint journal_entries_returned_stamp_check
  check (returned_by is null or returned_at is not null);

-- ── 3. the guard on a system approval of a returned item ────────────────────
create or replace function public.journal_entry_returned_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.returned_at is not null and new.returned_at is null then
    raise exception 'journal_entries: returned_at is never cleared (q42)'
      using errcode = 'P0001';
  end if;
  if old.status = 'draft' and new.status <> 'draft' and new.approved_by is null then
    if old.returned_at is not null or new.returned_at is not null then
      raise exception 'journal_entries: an item an admin returned to draft is approved by an admin only (q42)'
        using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.journal_entry_returned_guard() from public, anon, authenticated;

drop trigger if exists trg_journal_entries_returned_guard on public.journal_entries;
create trigger trg_journal_entries_returned_guard
  before update on public.journal_entries
  for each row execute function public.journal_entry_returned_guard();

-- ── 4. one-time backfill ────────────────────────────────────────────────────
-- 4a. returned to draft, from the audit trail (the latest return of each
--     item). target_id is text and also holds journal_month keys: compared as
--     text, never cast.
with returns as (
  select distinct on (e.id) e.id, a.created_at, a.actor_id
    from public.journal_entries e
    join public.admin_audit_events a
      on a.target_type = 'journal_entry'
     and a.target_id = e.id::text
     and (a.action = 'journal_entry_unapprove'
          or (a.action = 'journal_entry_update'
              and a.before_state ->> 'status' = 'approved'
              and a.after_state ->> 'status' = 'draft'))
   where e.returned_at is null
   order by e.id, a.created_at desc
)
update public.journal_entries e
   set returned_at = r.created_at,
       returned_by = (select u.id from auth.users u where u.id = r.actor_id)
  from returns r
 where e.id = r.id
   and e.returned_at is null;

-- 4b. the agent's drafts of December 2026 on that were never gated → the
--     sweep checks them (both layers). November stays the operator's.
update public.journal_entries
   set auto_review_state = 'pending'
 where source_key is not null
   and status = 'draft'
   and published_on >= date '2026-12-01'
   and auto_review_state is null;

-- ── 5. self-check (catalog only; the empty path keeps it independent of the
--      server's search_path) ─────────────────────────────────────────────────
set local search_path = '';
do $verify$
declare
  missing text := '';
  c text;
  p text;
begin
  foreach c in array array['auto_review_state', 'auto_review_reason', 'auto_checked_at', 'returned_at', 'returned_by'] loop
    if not exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.journal_entries'::regclass and attname = c and not attisdropped) then
      missing := missing || format(' column %s is missing;', c);
    end if;
  end loop;
  foreach c in array array['journal_entries_auto_review_state_check', 'journal_entries_auto_review_reason_check',
                           'journal_entries_returned_stamp_check'] loop
    if not exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.journal_entries'::regclass and conname = c and convalidated) then
      missing := missing || format(' constraint %s is missing;', c);
    end if;
  end loop;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.journal_entries'::regclass and contype = 'f'
         and conkey = array[(select attnum from pg_catalog.pg_attribute
                              where attrelid = 'public.journal_entries'::regclass and attname = 'returned_by')]::smallint[]) <> 1 then
    missing := missing || ' returned_by must carry exactly one foreign key;';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.journal_entries'::regclass
                    and t.tgname = 'trg_journal_entries_returned_guard'
                    and t.tgenabled <> 'D'
                    and t.tgfoid = to_regprocedure('public.journal_entry_returned_guard()')) then
    missing := missing || ' the returned guard trigger is missing or disabled;';
  end if;
  if not coalesce((select p2.proconfig @> array['search_path=""']
                     from pg_catalog.pg_proc p2 where p2.oid = to_regprocedure('public.journal_entry_returned_guard()')), false) then
    missing := missing || ' the guard function has no empty search_path;';
  end if;
  foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'public.journal_entries', p) then
      missing := missing || format(' anon holds %s on journal_entries;', p);
    end if;
  end loop;
  if missing <> '' then
    raise exception 'l26_journal_gate verify:%', missing;
  end if;
  raise notice 'l26_journal_gate verify: OK — auto_review_state / auto_review_reason / auto_checked_at / returned_at / returned_by, three checks, one foreign key, the returned guard trigger; anon still holds nothing';
end
$verify$;

commit;

notify pgrst, 'reload schema';

-- The SQL editor hides NOTICEs — read this row: ok must be t.
select '20261226_20 journal gate (gate state / reason / checked-at, durable return stamp, the returned guard)' as migration,
       coalesce((select count(*) = 5 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.journal_entries')
                    and attname in ('auto_review_state', 'auto_review_reason', 'auto_checked_at', 'returned_at', 'returned_by')
                    and not attisdropped), false)
       and coalesce((select count(*) = 3 from pg_catalog.pg_constraint
                  where conrelid = to_regclass('public.journal_entries')
                    and conname in ('journal_entries_auto_review_state_check', 'journal_entries_auto_review_reason_check',
                                    'journal_entries_returned_stamp_check')), false)
       and exists (select 1 from pg_catalog.pg_trigger
                    where tgrelid = to_regclass('public.journal_entries') and tgname = 'trg_journal_entries_returned_guard' and tgenabled <> 'D')
       as ok;
