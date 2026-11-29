-- live29_laws_hub_order.test.sql (batch l20, LIVE-29-03)
-- RUN (twice):
--   supabase/tests/rls/run.sh supabase/tests/rls/live29_laws_hub_order.fixture.sql \
--     supabase/migrations/20261215_72_live29_laws_hub_order.sql supabase/tests/rls/live29_laws_hub_order.test.sql
-- Negative control: the old hub order (`order by title, slug` on library.laws)
-- fails T1 — «05 نظام …» and the English checklists come first.
\set ON_ERROR_STOP on

do $$
declare
  got text[];
  old text[];
  page1 text[];
  page2 text[];
begin
  -- T1: Arabic first (the file index ignored), the rest last, the slug breaking ties
  select array_agg(slug order by hub_group, hub_title, slug) into got from library.laws_hub_order;
  if got[1:9] && array['g1','g2','g3','y1','d1'] then
    raise exception 'FAIL T1: a non-Arabic title is among the first nine: %', got;
  end if;
  if not (got[10:14] @> array['g1','g2','g3','y1','d1'] and array['g1','g2','g3','y1','d1'] @> got[10:14]) then
    raise exception 'FAIL T1b: the last five are not the non-Arabic titles: %', got;
  end if;
  if array_position(got, 'a1') + 1 <> array_position(got, 'a4') then
    raise exception 'FAIL T1c: the slug does not break the tie between two equal titles: %', got;
  end if;
  -- the file-numbered titles sit among the Arabic ones by their own words
  if (select hub_title from library.laws_hub_order where slug = 'f05') <> 'نظام مزاولة المهن الهندسية'
     or (select hub_group from library.laws_hub_order where slug = 'f05') <> 0 then
    raise exception 'FAIL T1d: the file index was not dropped';
  end if;
  if (select hub_title from library.laws_hub_order where slug = 'y1') <> '2030 رؤية'
     or (select hub_title from library.laws_hub_order where slug = 'd1') <> '1446/02/08 قرار' then
    raise exception 'FAIL T1e: a year or an instrument date was cut';
  end if;
  -- the old order (the screenshot): an English checklist or a numbered title first
  select array_agg(slug order by title, slug) into old from library.laws;
  if old[1] not in ('f05', 'd1', 'y1', 'g1') then
    raise exception 'the fixture no longer reproduces the screenshot (old first = %)', old[1];
  end if;
  -- T2: pages of 5 in the hub's order neither repeat nor skip a row
  select array_agg(slug) into page1 from (select slug from library.laws_hub_order order by hub_group, hub_title, slug limit 5 offset 0) p;
  select array_agg(slug) into page2 from (select slug from library.laws_hub_order order by hub_group, hub_title, slug limit 5 offset 5) p;
  if page1 && page2 or page1 || page2 <> got[1:10] then
    raise exception 'FAIL T2: pages repeat or skip: % / %', page1, page2;
  end if;
  -- T3: the same rows as library.laws
  if (select count(*) from library.laws_hub_order) <> (select count(*) from library.laws) then
    raise exception 'FAIL T3: the view has a different row set';
  end if;
  -- T4: only the service role reads it (the schema's default grant was revoked)
  if has_table_privilege('anon', 'library.laws_hub_order', 'SELECT')
     or has_table_privilege('authenticated', 'library.laws_hub_order', 'SELECT')
     or has_table_privilege('app_user', 'library.laws_hub_order', 'SELECT')
     or not has_table_privilege('service_role', 'library.laws_hub_order', 'SELECT') then
    raise exception 'FAIL T4: grants';
  end if;
  raise notice 'PASS T1-T4: Arabic first with the file index ignored, English last, slug tie-break, pages neither repeat nor skip, same rows, service role only';
end $$;

-- T5: anon is really refused
set role anon;
do $$ begin
  perform 1 from library.laws_hub_order limit 1;
  raise exception 'FAIL T5: anon could read the view';
exception when insufficient_privilege then
  raise notice 'PASS T5: anon → permission denied';
end $$;
reset role;
