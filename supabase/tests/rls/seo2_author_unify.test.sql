-- seo2_author_unify.test.sql — proves 20261211_10 (batch seo2, owner ٢٦٠):
-- every stored spelling of his byline becomes «أ.د. أشرف ويح» with the
-- owner's description and his page; another writer, the team fallback, an
-- empty byline and a look-alike name are untouched; the body, reviewer,
-- date_modified and updated_at do not move; a re-run changes 0 rows.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The fixture
-- rows go in BEFORE the migration, so this file inserts them through a
-- prelude. From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_seo2_author.sql
--   sed -n '/^-- >>> verify:seo2_author_unify/,/^-- <<< verify:seo2_author_unify/p' $M/_verify.sql > "$B"
--   bash $R/run.sh \
--     $M/20260706_content_and_ops.sql $R/prelude_storage_buckets_stub.sql $M/20260716_blog_seo_aeo_geo.sql \
--     $R/prelude_seo2_author_unify_fixture.sql \
--     $M/20261211_10_seo2_author_unify.sql $M/20261211_10_seo2_author_unify.sql \
--     "$B" $R/seo2_author_unify.test.sql
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20261211_10
-- files → "A1 FAIL: a stored spelling of his byline was not unified (8 row(s))"
-- (and the verify block's row answers ok = f).
--
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
declare
  n int;
begin
  -- A1: every one of his spellings carries the unified name, description and page
  select count(*) into n from public.articles
   where slug like 'w-%'
     and (author_name is distinct from 'أ.د. أشرف ويح'
       or author_credentials is distinct from 'محامٍ مصري بدرجة نقض وأستاذ جامعي'
       or author_url is distinct from 'https://nezamy.sa/team/ashraf-weeh');
  if n <> 0 then
    raise exception 'A1 FAIL: a stored spelling of his byline was not unified (% row(s))', n;
  end if;
  select count(*) into n from public.articles where slug like 'w-%';
  if n <> 9 then
    raise exception 'A1 FAIL: expected 9 rows of his in the fixture, found %', n;
  end if;

  -- A2: other writers, the team fallback, an empty byline and look-alikes are untouched
  if (select author_name from public.articles where slug = 'o-other') is distinct from 'د. سارة القحطاني'
     or (select author_credentials from public.articles where slug = 'o-other') is distinct from 'محامية'
     or (select author_url from public.articles where slug = 'o-other') is distinct from 'https://nezamy.sa/team/sara' then
    raise exception 'A2 FAIL: another writer''s row changed';
  end if;
  if (select author_name from public.articles where slug = 'o-team') is distinct from 'فريق نظامي القانوني'
     or (select author_name from public.articles where slug = 'o-null') is not null
     or (select author_name from public.articles where slug = 'o-blank') is distinct from '' then
    raise exception 'A2 FAIL: the team / empty bylines changed';
  end if;
  if (select author_name from public.articles where slug = 'o-ashraf-other') is distinct from 'أشرف محمود'
     or (select author_name from public.articles where slug = 'o-weeh-word') is distinct from 'محمد ويحيى' then
    raise exception 'A2 FAIL: a look-alike name was rewritten';
  end if;
  if (select author_credentials from public.articles where slug = 'o-ashraf-other') is distinct from 'كاتب' then
    raise exception 'A2 FAIL: a look-alike row''s credentials changed';
  end if;

  -- A3: nothing but the three byline columns moved
  if exists (select 1 from public.articles
              where slug like 'w-%'
                and (body is distinct from 'نص ' || slug
                  or reviewer is distinct from 'فريق [نظامي (nezamy.sa)](https://nezamy.sa) القانوني'
                  or date_modified is distinct from date '2026-01-02'
                  or updated_at is distinct from timestamptz '2026-01-03 00:00:00+00')) then
    raise exception 'A3 FAIL: the body, reviewer, date_modified or updated_at moved';
  end if;
  raise notice 'seo2_author_unify test: A1–A3 OK';
end
$$;
