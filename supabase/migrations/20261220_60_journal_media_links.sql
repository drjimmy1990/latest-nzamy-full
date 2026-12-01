-- =============================================================================
-- Migration: 20261220_60_journal_media_links.sql
-- =============================================================================
-- PURPOSE (batch l21-journal; library/journal delivery of 30 Nov §1.1, owner
-- v4.5 file 06 §2)
--   «المجلة التشريعية» gets what the approved November issue needs: a picture
--   per news item, links into the library (the law and its articles), the
--   library section (00–29) and a stable load key; the issue gets its cover,
--   web banner and share card, and the date until which every REGISTERED
--   account reads it in full (owner 11-29: the first issue is open to every
--   registered account for one month from its sending).
--   Adapted from the delivery's journal_load_migration.sql: same columns,
--   tighter checks (named, so _verify can find them):
--     * a picture / cover / banner / card is a file the site hosts itself
--       under public/journal/<YYYY-MM>/ — never a remote address;
--     * a library link is a site path under /laws/ (the code turns
--       https://nezamy.sa/laws/… into /laws/…), with a label of 1–300
--       characters (one delivered label is 216) — never another host, never
--       javascript:.
--
-- WHAT IT CHANGES (idempotent; order-tolerant after 20261203_70)
--   public.journal_entries  + source_key (UNIQUE, non-partial: the loader's
--                             ON CONFLICT needs it), section_code, image_path,
--                             library_links (jsonb array, ≤ 30, default []),
--                             is_featured («أبرز العدد»: the three large items
--                             of the approved mock-up; default false).
--   public.journal_issues   + cover_path, banner_path, social_path,
--                             open_to_registered_until.
--   No row is changed; no privilege is granted (the tables stay admin-only
--   through RLS, the server reads them with the service role).
--
-- HOW TO RUN — BEFORE the deploy (the new code selects these columns; without
-- them every journal read fails as «tables missing»):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_60_journal_media_links.sql
--   Expect: NOTICE  l21_journal_media verify: OK …  and a row with ok = t.
--
-- Docker: supabase/tests/rls/journal_media_load_l21.test.sql (chain in its header).
--
-- ROLLBACK (drops the new columns and what they hold):
--   begin;
--   alter table public.journal_entries drop column if exists is_featured, drop column if exists library_links, drop column if exists image_path,
--     drop column if exists section_code, drop column if exists source_key;
--   alter table public.journal_issues drop column if exists open_to_registered_until, drop column if exists social_path,
--     drop column if exists banner_path, drop column if exists cover_path;
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. precondition ──────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.journal_entries') is null or to_regclass('public.journal_issues') is null then
    raise exception '20261220_60: run 20261203_70_legislative_journal.sql first (the journal tables are missing)';
  end if;
end $$;

-- ── 1. columns ───────────────────────────────────────────────────────────────
alter table public.journal_entries
  add column if not exists source_key    text,
  add column if not exists section_code  text,
  add column if not exists image_path    text,
  add column if not exists library_links jsonb not null default '[]'::jsonb,
  add column if not exists is_featured   boolean not null default false;

alter table public.journal_issues
  add column if not exists cover_path               text,
  add column if not exists banner_path              text,
  add column if not exists social_path              text,
  add column if not exists open_to_registered_until timestamptz;

-- ── 2. named checks (added once) ─────────────────────────────────────────────
do $$
declare
  media constant text := '^/journal/[0-9]{4}-[0-9]{2}/[a-z0-9_]{1,80}\.(webp|png|jpg)$';
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_entries'::regclass and conname = 'journal_entries_source_key_check') then
    alter table public.journal_entries add constraint journal_entries_source_key_check
      check (source_key is null or source_key ~ '^[a-z0-9][a-z0-9_./-]{0,119}$');
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_entries'::regclass and conname = 'journal_entries_section_code_check') then
    alter table public.journal_entries add constraint journal_entries_section_code_check
      check (section_code is null or section_code ~ '^(0[0-9]|1[0-9]|2[0-9])$');
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_entries'::regclass and conname = 'journal_entries_image_path_check') then
    execute format('alter table public.journal_entries add constraint journal_entries_image_path_check
      check (image_path is null or image_path ~ %L)', media);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_entries'::regclass and conname = 'journal_entries_library_links_check') then
    -- Every element: an object whose url is a /laws/ path without spaces (≤ 500
    -- after the prefix) and whose label is 1–300 characters; `article`
    -- (optional) a boolean. (A regex repeat count is at most 255, hence the
    -- two halves.)
    alter table public.journal_entries add constraint journal_entries_library_links_check
      check (
        jsonb_typeof(library_links) = 'array'
        and jsonb_array_length(library_links) <= 30
        and not jsonb_path_exists(library_links,
          '$[*] ? (@.type() != "object"
                   || !exists(@.url ? (@.type() == "string" && @ like_regex "^/laws/[^ ]{1,250}[^ ]{0,250}$"))
                   || !exists(@.label ? (@.type() == "string" && @ like_regex "^.{1,150}.{0,150}$" flag "s"))
                   || (exists(@.article) && !exists(@.article ? (@.type() == "boolean"))))')
      );
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_issues'::regclass and conname = 'journal_issues_media_paths_check') then
    execute format('alter table public.journal_issues add constraint journal_issues_media_paths_check
      check ((cover_path is null or cover_path ~ %1$L)
         and (banner_path is null or banner_path ~ %1$L)
         and (social_path is null or social_path ~ %1$L))', media);
  end if;
end $$;

-- The loader's stable key: one row per key (NULLs — typed-in entries — are many).
create unique index if not exists journal_entries_source_key_uq on public.journal_entries (source_key);

comment on column public.journal_entries.library_links is
  '20261220_60: links into the library, [{label, url:/laws/…, article?:bool}] (≤ 30). Subscriber view only.';
comment on column public.journal_entries.image_path is
  '20261220_60: the news picture, a site file /journal/<YYYY-MM>/<name>.webp|png|jpg. Shown to every viewer (owner 11-29).';
comment on column public.journal_issues.open_to_registered_until is
  '20261220_60: until then every registered account reads this issue in full (owner 11-29: the first issue, one month from its sending).';

-- ── 3. verify (raises → the whole file rolls back) ───────────────────────────
do $verify$
declare
  missing text := '';
  c text;
  t text;
  p text;
begin
  foreach c in array array['source_key', 'section_code', 'image_path', 'library_links', 'is_featured'] loop
    if not exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.journal_entries'::regclass and attname = c and not attisdropped) then
      missing := missing || format(' journal_entries.%s is missing;', c);
    end if;
  end loop;
  foreach c in array array['cover_path', 'banner_path', 'social_path', 'open_to_registered_until'] loop
    if not exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.journal_issues'::regclass and attname = c and not attisdropped) then
      missing := missing || format(' journal_issues.%s is missing;', c);
    end if;
  end loop;
  foreach c in array array['journal_entries_source_key_check', 'journal_entries_section_code_check',
                           'journal_entries_image_path_check', 'journal_entries_library_links_check'] loop
    if not exists (select 1 from pg_catalog.pg_constraint
                    where conrelid = 'public.journal_entries'::regclass and conname = c) then
      missing := missing || format(' %s is missing;', c);
    end if;
  end loop;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.journal_issues'::regclass and conname = 'journal_issues_media_paths_check') then
    missing := missing || ' journal_issues_media_paths_check is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_index i
                  where i.indexrelid = to_regclass('public.journal_entries_source_key_uq')
                    and i.indisunique and i.indpred is null) then
    missing := missing || ' the source_key unique index is missing or partial;';
  end if;
  foreach t in array array['journal_entries', 'journal_issues'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('anon', 'public.' || t, p) then
        missing := missing || format(' anon holds %s on %s;', p, t);
      end if;
    end loop;
    if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass('public.' || t)), false) then
      missing := missing || format(' RLS is off on %s;', t);
    end if;
  end loop;
  if missing <> '' then
    raise exception 'l21_journal_media verify:%', missing;
  end if;
  raise notice 'l21_journal_media verify: OK — 5 entry columns, 4 issue columns, 5 named checks, unique source_key, no anon privilege';
end
$verify$;

commit;

notify pgrst, 'reload schema';

-- The SQL editor hides NOTICEs — read this row: ok must be t.
select '20261220_60 journal media + library links + open_to_registered_until (l21-journal)' as migration,
       coalesce((select count(*) = 5 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.journal_entries')
                    and attname in ('source_key', 'section_code', 'image_path', 'library_links', 'is_featured') and not attisdropped), false)
       and coalesce((select count(*) = 4 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.journal_issues')
                    and attname in ('cover_path', 'banner_path', 'social_path', 'open_to_registered_until') and not attisdropped), false)
       and not coalesce(has_table_privilege('anon', 'public.journal_entries', 'SELECT'), true)
       as ok;
