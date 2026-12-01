-- 20261220_75_l21_regulation_sections.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Library delivery 30-Nov §2.3 (library plan «خطة ربط اللوائح 2026-11-23» §4
-- step 4): regulation items that name no article of their law («لائحة عامة»),
-- and the article an item names itself.
--
--   1. library.article_regulations.article_id accepts NULL — a «لائحة عامة»
--      row belongs to its law only (law_slug), and then has no
--      system_article_number either (check below).
--   2. link_basis text NULL — explicit_text | explicit_numbering |
--      parallel_documented (check below); NULL = no basis.
--   3. implements_article text NULL — the article number(s) the item names,
--      as the source writes them («17» or «17,18»).
--   + a partial index for the law page's «لائحة عامة» read.
--
-- WHEN: ONLY at the next FULL library reload, BEFORE loading rows seeded with
-- `--regulation-sections`. It is NOT part of the l21 deploy's run order: the
-- deployed code reads the general rows only when they exist, and the owner
-- loader requires these columns only when the rows carry them.
--
-- Additive and idempotent: nothing is dropped, no row is changed (the block
-- below compares a fingerprint of every existing row before and after), no
-- grant changes — the table stays server-only (20260929_01). Re-running it
-- is a no-op.
--
-- Run (server):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_75_l21_regulation_sections.sql
-- Expected: NOTICE «l21_regulation_sections verify: OK — …», then one row `t`.
-- ─────────────────────────────────────────────────────────────────────────────

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regclass('library.article_regulations') is null then
    raise exception '20261220_75: library.article_regulations is missing — apply 20260730_article_regulations.sql first';
  end if;
end
$pre$;

-- Fingerprint of every existing row, to prove nothing below changes one.
create temp table l21_75_before on commit drop as
select pg_catalog.count(*) as n,
       pg_catalog.md5(coalesce(pg_catalog.string_agg(
         r.id::text || '|' || coalesce(r.article_id, '∅') || '|' || r.law_slug || '|' ||
         coalesce(r.system_article_number, '∅') || '|' || r.ref || '|' || coalesce(r.reg_num, '∅') || '|' ||
         r.sort_key || '|' || pg_catalog.md5(r.text) || '|' || r.status || '|' || r.is_secondary_display::text,
         ',' order by r.id), '')) as fp
  from library.article_regulations r;

-- 1. A «لائحة عامة» row has no article.
alter table library.article_regulations alter column article_id drop not null;

-- 2 + 3. The item's own link to an article.
alter table library.article_regulations add column if not exists link_basis text;
alter table library.article_regulations add column if not exists implements_article text;

comment on column library.article_regulations.article_id is
  'The نظام article this item is shown under; NULL for a «لائحة عامة» item of the law (library delivery 30-Nov §2.3, 20261220_75).';
comment on column library.article_regulations.link_basis is
  'Why the item sits under its article: explicit_text | explicit_numbering | parallel_documented; NULL = by position only (library plan 2026-11-23 §2.1, 20261220_75).';
comment on column library.article_regulations.implements_article is
  'The article number(s) of the law the item names, as written («17» or «17,18»); the seeder has placed the item there when each names one article (20261220_75).';

do $checks$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'library.article_regulations'::regclass
                    and conname = 'article_regulations_link_basis_check') then
    alter table library.article_regulations
      add constraint article_regulations_link_basis_check
      check (link_basis is null or link_basis in ('explicit_text', 'explicit_numbering', 'parallel_documented')) not valid;
    alter table library.article_regulations validate constraint article_regulations_link_basis_check;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'library.article_regulations'::regclass
                    and conname = 'article_regulations_implements_article_len_check') then
    alter table library.article_regulations
      add constraint article_regulations_implements_article_len_check
      check (implements_article is null or pg_catalog.char_length(implements_article) between 1 and 100) not valid;
    alter table library.article_regulations validate constraint article_regulations_implements_article_len_check;
  end if;
  -- A row with no article names no system article either.
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'library.article_regulations'::regclass
                    and conname = 'article_regulations_general_no_article_number_check') then
    alter table library.article_regulations
      add constraint article_regulations_general_no_article_number_check
      check (article_id is not null or system_article_number is null) not valid;
    alter table library.article_regulations validate constraint article_regulations_general_no_article_number_check;
  end if;
end
$checks$;

-- The law page's «لائحة عامة» read: law_slug = … and article_id is null, by ref and sort_key.
create index if not exists idx_article_regulations_general
  on library.article_regulations (law_slug, ref, sort_key)
  where article_id is null;

do $verify$
declare
  v_before record;
  v_n bigint;
  v_fp text;
  v_problem text := '';
begin
  select * into v_before from pg_temp.l21_75_before;
  select pg_catalog.count(*),
         pg_catalog.md5(coalesce(pg_catalog.string_agg(
           r.id::text || '|' || coalesce(r.article_id, '∅') || '|' || r.law_slug || '|' ||
           coalesce(r.system_article_number, '∅') || '|' || r.ref || '|' || coalesce(r.reg_num, '∅') || '|' ||
           r.sort_key || '|' || pg_catalog.md5(r.text) || '|' || r.status || '|' || r.is_secondary_display::text,
           ',' order by r.id), ''))
    into v_n, v_fp
    from library.article_regulations r;
  if v_n <> v_before.n or v_fp <> v_before.fp then
    v_problem := v_problem || ' existing rows changed;';
  end if;
  if (select attnotnull from pg_catalog.pg_attribute
       where attrelid = 'library.article_regulations'::regclass and attname = 'article_id') then
    v_problem := v_problem || ' article_id is still NOT NULL;';
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_attribute
       where attrelid = 'library.article_regulations'::regclass and not attisdropped
         and attname in ('link_basis', 'implements_article')) <> 2 then
    v_problem := v_problem || ' link_basis / implements_article missing;';
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_constraint
       where conrelid = 'library.article_regulations'::regclass and convalidated
         and conname in ('article_regulations_link_basis_check', 'article_regulations_implements_article_len_check',
                         'article_regulations_general_no_article_number_check')) <> 3 then
    v_problem := v_problem || ' a check constraint is missing or not validated;';
  end if;
  if to_regclass('library.idx_article_regulations_general') is null then
    v_problem := v_problem || ' idx_article_regulations_general missing;';
  end if;
  if has_any_column_privilege('anon', 'library.article_regulations', 'SELECT')
     or has_any_column_privilege('authenticated', 'library.article_regulations', 'SELECT') then
    v_problem := v_problem || ' an API role can read article_regulations (must stay server-only);';
  end if;
  if v_problem <> '' then
    raise exception 'l21_regulation_sections verify:%', v_problem;
  end if;
  raise notice 'l21_regulation_sections verify: OK — article_id nullable, link_basis + implements_article with checks, general index; % existing row(s) unchanged', v_n;
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_75 article_regulations: «لائحة عامة» rows (article_id NULL) + link_basis + implements_article (library §2.3, reload only)' as migration,
       coalesce((select not attnotnull from pg_catalog.pg_attribute
                  where attrelid = 'library.article_regulations'::regclass and attname = 'article_id'), false)
       and (select pg_catalog.count(*) = 2 from pg_catalog.pg_attribute
             where attrelid = 'library.article_regulations'::regclass and not attisdropped
               and attname in ('link_basis', 'implements_article')) as ok;
