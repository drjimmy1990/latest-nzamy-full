-- =============================================================================
-- Migration: 20261226_30_l26_amendment_unmerged.sql   (verify id: l26_amendment_unmerged)
-- =============================================================================
-- PURPOSE (library agent's reply to the owner package of 4 Dec 2026, item
--          2.7ب-3; batch l26, task 16)
--
--   The library writes an amendment it did NOT merge into the article's text
--   (an instrument newer than the text: «صدر القرار … المتضمن …») in a
--   `<details>` block titled «تعديلات المادة». Until now the parser read every
--   such block as prior wording, so the reader listed it under «الإصدارات
--   السابقة» as if it were the article's OLD text.
--
--   library.article_amendments gains one column:
--     unmerged  boolean not null default false
--               true = the card comes from a «تعديلات المادة» block: an
--               amendment issued but not merged into the article's text. The
--               reader shows it in its own fold «تعديلات المادة (N)», never
--               under «الإصدارات السابقة», and never compares its text with
--               today's. Every existing row is a prior wording: false.
--   The parser sets it (scripts/parsers/lib/article-history.ts), the seeder
--   writes it on every row (scripts/seed-library.ts), and the law route
--   (src/app/api/library/laws/[slug]/route.ts) passes it on; for a
--   non-subscriber the route also takes the instrument's number and date out
--   of the card's description and text (summaryForViewer, owner rule ٣١٩).
--
--   Adding a column with a constant default is a catalogue change on
--   PostgreSQL 11+ (no table rewrite). It still needs a short ACCESS
--   EXCLUSIVE lock: `lock_timeout = 5s` — a long read on the table stops the
--   file with "canceling statement due to lock timeout" (nothing changed —
--   re-run it) instead of freezing the library.
--
--   Idempotent: `add column if not exists`; a second run changes nothing.
--
-- WHO CAN DO WHAT
--   library.article_amendments is server-only (20260929_01): anon and
--   authenticated hold no privilege on it, the law route reads it with the
--   service role. This file grants nothing, and it refuses to run if either
--   API role can read the table (something changed that a person must look
--   at first).
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261226_30_l26_amendment_unmerged.sql
--   Expect: NOTICE  l26_amendment_unmerged verify: OK  and a row with `t`.
--
-- RUN ORDER: after 20261129_70 (live); BEFORE the next library load with the
--   l26 seeder.
--   * Code first is safe: the law route reads `article_amendments (*)`, so
--     without the column a card simply has no `unmerged` and shows as before;
--     a library load with the l26 seeder stops in its preflight before the
--     first write (the loader lists `unmerged` as a required column,
--     src/lib/library/ownerLoaderTables.ts) and names this file.
--   * SQL first with the old code: the old seeder never names the column;
--     every row keeps the default false.
--   The «تعديلات المادة» fold fills only after a library load with the l26
--   seeder.
--
-- Docker-tested 2026-12-05 on a stand-in table (roles anon / authenticated /
-- service_role, one existing row): two runs, the second a no-op; the existing
-- row reads false; the column is boolean, not null, default false; a stand-in
-- that grants SELECT to anon is refused before any change.
--
-- ROLLBACK (only after the seeder no longer writes the column):
--   alter table library.article_amendments drop column if exists unmerged;
-- =============================================================================

begin;
set local lock_timeout = '5s';

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('library.article_amendments') is null then
    raise exception '20261226_30: library.article_amendments is missing';
  end if;
  if has_table_privilege('anon', 'library.article_amendments', 'SELECT')
     or has_table_privilege('authenticated', 'library.article_amendments', 'SELECT') then
    raise exception '20261226_30: an API role (anon / authenticated) can read library.article_amendments — it must stay server-only (20260929_01); nothing was changed';
  end if;
end
$pre$;

-- ── 1. The column ────────────────────────────────────────────────────────────
alter table library.article_amendments
  add column if not exists unmerged boolean not null default false;

comment on column library.article_amendments.unmerged is
  'l26 (library 2.7ب-3): true = a card from a «تعديلات المادة» block — an amendment issued but not merged into the article''s text. The reader shows it in its own fold, never as a prior wording.';

-- ── 2. Verify ────────────────────────────────────────────────────────────────
do $verify$
declare
  r text;
begin
  if not exists (
    select 1
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
     where a.attrelid = 'library.article_amendments'::regclass
       and a.attname = 'unmerged'
       and not a.attisdropped
       and a.atttypid = 'boolean'::regtype
       and a.attnotnull
       and pg_catalog.pg_get_expr(d.adbin, d.adrelid) = 'false'
  ) then
    raise exception 'l26_amendment_unmerged verify: library.article_amendments.unmerged is not boolean not null default false';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'library.article_amendments', 'SELECT')
       or has_column_privilege(r, 'library.article_amendments', 'unmerged', 'SELECT') then
      raise exception 'l26_amendment_unmerged verify: % can read library.article_amendments', r;
    end if;
  end loop;
  raise notice 'l26_amendment_unmerged verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261226_30 article_amendments.unmerged (boolean not null default false; table still server-only)' as step,
       exists (select 1 from pg_catalog.pg_attribute
                where attrelid = 'library.article_amendments'::regclass
                  and attname = 'unmerged' and not attisdropped and attnotnull)
       and not has_table_privilege('anon', 'library.article_amendments', 'SELECT')
       and not has_table_privilege('authenticated', 'library.article_amendments', 'SELECT')
       as ok;
