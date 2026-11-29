-- =============================================================================
-- Migration: 20261211_10_seo2_author_unify.sql   (verify id: seo2_author_unify)
-- =============================================================================
-- PURPOSE (batch seo2, owner decision ٢٦٠)
--
--   One byline for the blog's writer. Every row of public.articles whose
--   author_name is one of his stored spellings («أ.د/ أشرف عبدالرازق
--   إبراهيم ويح», the slip «… ويدح», any title in front, Latin
--   «Ashraf Weeh / Wih») gets:
--     author_name        = «أ.د. أشرف ويح»
--     author_credentials = «محامٍ مصري بدرجة نقض وأستاذ جامعي»  (the owner's words)
--     author_url         = https://nezamy.sa/team/ashraf-weeh   (his page)
--   Nothing else changes: not the body, not the reviewer, not date_modified
--   or updated_at (they are the article's dates, read by the sitemap and the
--   JSON-LD). Other writers' rows and rows with no author are untouched.
--
--   The name pattern is the one in src/constants/authors.ts
--   (ASHRAF_WEEH_NAME_PATTERN); keep the two alike.
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261211_10_seo2_author_unify.sql
--   Expect: NOTICE  20261211_10: N article(s) brought to the unified byline (0 on a re-run)
--           NOTICE  seo2_author_unify verify: OK …   and a row with `t`.
--
-- RUN ORDER: right after the deploy, in the same window. The new pages print
-- the unified byline for every stored spelling (src/constants/authors.ts), but
-- the address it stores, /team/ashraf-weeh, exists only from the deploy on —
-- run before it, the pages still live would link to a missing page. Until it
-- runs, the stored author fields are mapped to the profile by the blog API
-- (withUnifiedAuthor). Re-run it after any bulk article import (the seeder
-- blog-toolkit/seed-blog.mjs already writes the unified byline). Requires
-- 20260706_content_and_ops and 20260716_blog_seo_aeo_geo (both on prod).
-- Safe to re-run.
--
-- ROLLBACK: none kept — the old spellings were a slip and a mismatch.
-- =============================================================================

begin;

create or replace function pg_temp.seo2_is_weeh(p_name text) returns boolean
language sql immutable as $fn$
  select coalesce(
           btrim(regexp_replace(regexp_replace(p_name, '[ـًٌٍَُِّْ]', '', 'g'), '\s+', ' ', 'g'))
             ~ '^((الأستاذ\s+الدكتور|أ\s*\.?\s*د|د|أ)\s*[./]?\s*/?\s*)?[أا]شرف(\s+عبد\s*الرازق)?(\s+إبراهيم)?\s+ويد?ح$'
           or btrim(regexp_replace(p_name, '\s+', ' ', 'g'))
             ~* '^((prof|dr)\.?\s+)*ashraf\s+(abdelrazek\s+)?(ibrahim\s+)?(weeh|wih|weih)$',
           false)
$fn$;

do $unify$
declare
  n int := 0;
begin
  update public.articles a
     set author_name        = 'أ.د. أشرف ويح',
         author_credentials = 'محامٍ مصري بدرجة نقض وأستاذ جامعي',
         author_url         = 'https://nezamy.sa/team/ashraf-weeh'
   where pg_temp.seo2_is_weeh(a.author_name)
     and (a.author_name        is distinct from 'أ.د. أشرف ويح'
       or a.author_credentials is distinct from 'محامٍ مصري بدرجة نقض وأستاذ جامعي'
       or a.author_url         is distinct from 'https://nezamy.sa/team/ashraf-weeh');
  get diagnostics n = row_count;
  raise notice '20261211_10: % article(s) brought to the unified byline (0 on a re-run)', n;
end
$unify$;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  left_over int;
begin
  select count(*) into left_over
    from public.articles a
   where pg_temp.seo2_is_weeh(a.author_name)
     and (a.author_name        is distinct from 'أ.د. أشرف ويح'
       or a.author_credentials is distinct from 'محامٍ مصري بدرجة نقض وأستاذ جامعي'
       or a.author_url         is distinct from 'https://nezamy.sa/team/ashraf-weeh');
  if left_over > 0 then
    raise exception 'seo2_author_unify verify: % row(s) of his still carry another byline', left_over;
  end if;
  raise notice 'seo2_author_unify verify: OK — every article of his carries the unified name, description and page';
end
$verify$;

commit;

select '20261211_10 seo2 author unify (owner ٢٦٠)' as migration,
       not exists (select 1 from public.articles a
                    where a.author_name ~ 'ويد?ح'
                      and a.author_name ~ '[أا]شرف'
                      and (a.author_name is distinct from 'أ.د. أشرف ويح'
                        or a.author_credentials is distinct from 'محامٍ مصري بدرجة نقض وأستاذ جامعي'
                        or a.author_url is distinct from 'https://nezamy.sa/team/ashraf-weeh')) as ok;
