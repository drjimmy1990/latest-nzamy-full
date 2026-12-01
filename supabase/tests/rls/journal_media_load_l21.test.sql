-- journal_media_load_l21.test.sql — proves 20261220_60 (journal pictures,
-- library links, sections, load key, open_to_registered_until) and
-- 20261220_61 (the November 2026 issue loaded as drafts), batch l21-journal.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). Both files
-- run twice (idempotent); the test then re-runs the loader itself (\i of the
-- 4th migration) after approving one row, so the ORDER BELOW IS REQUIRED.
-- From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $M/20261203_70_legislative_journal.sql \
--     $M/20261220_60_journal_media_links.sql \
--     $M/20261220_60_journal_media_links.sql \
--     $M/20261220_61_journal_load_2026_11.sql \
--     $M/20261220_61_journal_load_2026_11.sql \
--     $R/journal_media_load_l21.test.sql
-- NEGATIVE CONTROLS:
--   (1) the same chain without the two 20261220_60 files fails at the loader's
--       precondition («run 20261220_60 … first»);
--   (2) the loader with its `e.status = 'draft'` guard removed fails at T4
--       (an approved row was rewritten).
-- Every assertion RAISES on failure.

-- T0 the columns, checks and the unique key exist
do $$
begin
  if to_regclass('public.journal_entries_source_key_uq') is null then
    raise exception 'T0 FAIL: the source_key unique index is missing';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.journal_issues'::regclass and attname = 'open_to_registered_until') then
    raise exception 'T0 FAIL: journal_issues.open_to_registered_until is missing';
  end if;
end $$;

-- T1 the checks refuse what the site must never show
do $$
declare
  long_label text := repeat('ن', 216);
begin
  -- accepted: a 216-character label (the delivery has one), an article link, a hosted picture
  insert into public.journal_entries (title, published_on, image_path, section_code, library_links)
  values ('خبر بتسمية طويلة', '2026-11-01', '/journal/2026-11/news_test.webp', '24',
          jsonb_build_array(jsonb_build_object('label', long_label, 'url', '/laws/some-law'),
                            jsonb_build_object('label', 'المادة 3', 'url', '/laws/some-law#some-law__art-3', 'article', true)));
  begin
    insert into public.journal_entries (title, published_on, image_path) values ('صورة من موقع آخر', '2026-11-01', 'https://evil.example/x.webp');
    raise exception 'T1 FAIL: a remote picture address was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, image_path) values ('صورة خارج المجلد', '2026-11-01', '/journal/2026-11/../../x.webp');
    raise exception 'T1 FAIL: a path that leaves the journal folder was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, section_code) values ('قسم غير موجود', '2026-11-01', '30');
    raise exception 'T1 FAIL: section 30 was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, library_links)
    values ('رابط لموقع آخر', '2026-11-01', '[{"label":"x","url":"https://evil.example/laws/a"}]');
    raise exception 'T1 FAIL: a link to another host was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, library_links)
    values ('رابط جافاسكربت', '2026-11-01', '[{"label":"x","url":"javascript:alert(1)"}]');
    raise exception 'T1 FAIL: a javascript: link was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, library_links)
    values ('رابط بلا تسمية', '2026-11-01', '[{"url":"/laws/a"}]');
    raise exception 'T1 FAIL: a link without a label was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, library_links)
    values ('تسمية أطول من 300', '2026-11-01', jsonb_build_array(jsonb_build_object('label', repeat('ن', 301), 'url', '/laws/a')));
    raise exception 'T1 FAIL: a 301-character label was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, library_links)
    values ('article ليس منطقياً', '2026-11-01', '[{"label":"x","url":"/laws/a","article":"yes"}]');
    raise exception 'T1 FAIL: a non-boolean article flag was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (title, published_on, library_links) values ('ليس مصفوفة', '2026-11-01', '{"label":"x"}');
    raise exception 'T1 FAIL: an object instead of an array was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_issues (period_month, title, cover_path) values ('2027-01-01', 'عدد بغلاف بعيد', 'http://x/cover.webp');
    raise exception 'T1 FAIL: a remote cover was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.journal_entries (source_key, title, published_on) values ('Bad Key!', 'مفتاح غير صالح', '2026-11-01');
    raise exception 'T1 FAIL: a load key with spaces and capitals was accepted';
  exception when check_violation then null;
  end;
  delete from public.journal_entries where title = 'خبر بتسمية طويلة';
end $$;

-- T2 the loader (run twice by the chain): 12 drafts, pictures, links, one draft issue
do $$
declare
  n int; d int; p int; l int; a int;
  iss record;
begin
  select count(*), count(*) filter (where status = 'draft'), count(*) filter (where image_path like '/journal/2026-11/%.webp'),
         count(*) filter (where jsonb_array_length(library_links) > 0),
         count(*) filter (where library_links::text like '%"article": true%')
    into n, d, p, l, a
    from public.journal_entries where source_key like '2026-11/%';
  if n <> 12 then raise exception 'T2 FAIL: % loaded rows, expected 12 (a second run must not double them)', n; end if;
  if d <> 12 then raise exception 'T2 FAIL: % drafts, expected 12', d; end if;
  if p <> 12 then raise exception 'T2 FAIL: % rows with a hosted picture, expected 12', p; end if;
  if l <> 12 then raise exception 'T2 FAIL: % rows with library links, expected 12', l; end if;
  if a < 3 then raise exception 'T2 FAIL: the article links were lost (% rows carry one)', a; end if;
  if (select count(*) from public.journal_entries where source_key like '2026-11/%' and is_featured) <> 3 then
    raise exception 'T2 FAIL: «أبرز العدد» is not the mock-up''s three items';
  end if;
  if exists (select 1 from public.journal_entries, jsonb_array_elements(library_links) x
              where source_key like '2026-11/%' and x->>'url' not like '/laws/%') then
    raise exception 'T2 FAIL: a link was not turned into a /laws/ site path';
  end if;
  select status, title, cover_path, banner_path, social_path into iss from public.journal_issues where period_month = '2026-11-01';
  if not found then raise exception 'T2 FAIL: the 2026-11 issue is missing'; end if;
  if iss.status <> 'draft' then raise exception 'T2 FAIL: the issue is %, expected draft', iss.status; end if;
  if iss.cover_path <> '/journal/2026-11/cover_a4.webp' or iss.banner_path <> '/journal/2026-11/banner_16x9.webp'
     or iss.social_path <> '/journal/2026-11/social_card_4x5.png' then
    raise exception 'T2 FAIL: the issue pictures are wrong (%, %, %)', iss.cover_path, iss.banner_path, iss.social_path;
  end if;
  if iss.title <> 'مجلة نظامي التشريعية — عدد نوفمبر ٢٠٢٦ م' then
    raise exception 'T2 FAIL: the issue title is not the site''s format: %', iss.title;
  end if;
end $$;

-- T3 set up the re-run: approve one row (and change it), spoil one draft,
-- and stand a typed-in twin in for a third
insert into auth.users values ('00000000-0000-0000-0000-00000000b701') on conflict do nothing;
update public.journal_entries
   set status = 'approved', approved_at = now(), approved_by = '00000000-0000-0000-0000-00000000b701',
       title = 'معتمد — لا يتغير', image_path = null
 where source_key = '2026-11/news_commercial';
update public.journal_entries set title = 'مسودة عُبث بها', section_code = '29' where source_key = '2026-11/news_consumer';
create temp table t3_twin as
  select title, published_on from public.journal_entries where source_key = '2026-11/news_waste';
delete from public.journal_entries where source_key = '2026-11/news_waste';
insert into public.journal_entries (title, published_on) select title, published_on from t3_twin;

\i /tmp/mig4.sql

-- T4 the re-run left the approved row alone, restored the draft, skipped the twin
do $$
declare r record; n int;
begin
  select status, title, image_path into r from public.journal_entries where source_key = '2026-11/news_commercial';
  if r.status <> 'approved' or r.title <> 'معتمد — لا يتغير' or r.image_path is not null then
    raise exception 'T4 FAIL: the loader rewrote an approved row (%, %, %)', r.status, r.title, r.image_path;
  end if;
  select title, section_code into r from public.journal_entries where source_key = '2026-11/news_consumer';
  if r.title = 'مسودة عُبث بها' or r.section_code <> '04' then
    raise exception 'T4 FAIL: a draft was not refreshed from the file (%, %)', r.title, r.section_code;
  end if;
  select count(*) into n from public.journal_entries where source_key = '2026-11/news_waste';
  if n <> 0 then raise exception 'T4 FAIL: the loader doubled a news item an admin had typed in'; end if;
  select count(*) into n from public.journal_entries e join t3_twin t on t.title = e.title and t.published_on = e.published_on;
  if n <> 1 then raise exception 'T4 FAIL: % rows carry the twin''s title and date, expected 1', n; end if;
end $$;

-- T5 privileges did not move: anon holds nothing, the tables stay admin-only
do $$
declare t text; p text;
begin
  foreach t in array array['journal_entries', 'journal_issues'] loop
    foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('anon', 'public.' || t, p) then
        raise exception 'T5 FAIL: anon holds % on %', p, t;
      end if;
    end loop;
  end loop;
  if exists (select 1 from pg_catalog.pg_policies
              where schemaname = 'public' and tablename in ('journal_entries', 'journal_issues')
                and coalesce(qual, '') not ilike '%is_admin()%') then
    raise exception 'T5 FAIL: a journal policy that is not admin-only appeared';
  end if;
end $$;

-- T6 the visitor (anon) still reads nothing, the new columns included
set role anon;
do $$
begin
  perform set_config('test.uid', '', true);
  begin
    perform image_path, library_links from public.journal_entries limit 1;
    raise exception 'T6 FAIL: a visitor read the journal entries';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'journal_media_load_l21: ALL PASS' as result;
