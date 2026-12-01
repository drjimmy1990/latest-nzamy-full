-- library_refers_to_article_l21.test.sql — proves 20261220_70 (batch l21,
-- library delivery 30-Nov-2026 §2.2): the owner's refers_to_article links
-- become CITES_ARTICLE (article → article); the source is pinned from
-- (from_doc, from_regulation_ref, from_article) — an article of the law / of a
-- merged block, else the system article carrying an inline regulation item
-- (its primary place) — and is never guessed or moved to the law.
--
-- CHAIN (pgvector; repo root, Git Bash) — the l12 chain, then this batch's file
-- TWICE, the l12 test (regression: its 17 statuses and 8 edges unchanged), the
-- l21 _verify block, this file:
--   R=supabase/tests/rls; M=supabase/migrations; T=$(mktemp -d)
--   sed -n '/^-- >>> verify:l21_owner_refers_to_article/,/^-- <<< verify:l21_owner_refers_to_article/p' $M/_verify.sql > "$T/v.sql"
--   PG_IMAGE=pgvector/pgvector:pg16 bash $R/run.sh <the l12 chain of library_links_l12.test.sql up to and
--     including 20261202_30> $M/20261220_70_l21_owner_refers_to_article.sql \
--     $M/20261220_70_l21_owner_refers_to_article.sql $R/library_links_l12.test.sql "$T/v.sql" \
--     $R/library_refers_to_article_l21.test.sql
-- NEGATIVE CONTROL (must FAIL): the same chain WITHOUT 20261220_70 → T2 FAIL
-- (refers_to_article stays type_not_merged).
-- Every assertion RAISES on failure (the harness fails closed on ERROR).

-- ── fixture (as the migration owner) ─────────────────────────────────────────
insert into library.laws (slug, title, type, description, status, instrument_id) values
  ('law-r', 'نظام ر', 'نظام', 'وصف', 'active', 'LAW-96-5059');
insert into library.chapters (id, law_slug, number, title, order_index, regulation_ref) values
  ('00000000-0000-5000-8000-0000000000b1', 'law-r', 1, 'الباب الأول', 1, null);
insert into library.articles (id, law_slug, chapter_id, number, text, regulation_ref, status) values
  ('law-r__art-1', 'law-r', '00000000-0000-5000-8000-0000000000b1', '1', 'المادة 1', null, 'active'),
  ('law-r__art-3', 'law-r', '00000000-0000-5000-8000-0000000000b1', '3', 'المادة 3', null, 'active'),
  ('law-r__art-5', 'law-r', '00000000-0000-5000-8000-0000000000b1', '5', 'المادة 5', null, 'active'),
  ('law-r__art-6', 'law-r', '00000000-0000-5000-8000-0000000000b1', '6', 'المادة 6', null, 'active');
insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, reg_num, text, status, is_secondary_display) values
  -- item 5: shown under art-5 (primary) and again under art-1 (secondary)
  ('a0000000-0000-4000-8000-000000000001', 'law-r__art-5', 'law-r', '5', 'اللائحة التنفيذية لنظام ر لعام 1442هـ', '5', 'مع مراعاة المادة (الثالثة) من النظام', 'active', false),
  ('a0000000-0000-4000-8000-000000000002', 'law-r__art-1', 'law-r', '1', 'اللائحة التنفيذية لنظام ر لعام 1442هـ', '5', 'مع مراعاة المادة (الثالثة) من النظام', 'active', true),
  -- item 7: primary under two articles → ambiguous
  ('a0000000-0000-4000-8000-000000000003', 'law-r__art-5', 'law-r', '5', 'اللائحة التنفيذية لنظام ر لعام 1442هـ', '7', 'بند', 'active', false),
  ('a0000000-0000-4000-8000-000000000004', 'law-r__art-6', 'law-r', '6', 'اللائحة التنفيذية لنظام ر لعام 1442هـ', '7', 'بند', 'active', false),
  -- item 1 under art-1, naming art-1 itself
  ('a0000000-0000-4000-8000-000000000005', 'law-r__art-1', 'law-r', '1', 'اللائحة التنفيذية لنظام ر لعام 1442هـ', '1', 'في المادة (الأولى)', 'active', false);
insert into library_graph.nodes (node_key, node_type, source_id, law_slug, collection_id, is_embeddable, title, url, display_text, content_sha256) values
  ('law:law-r', 'law', 'law-r', 'law-r', null, false, 'نظام ر', '/laws/law-r', 'نص', repeat('e', 64)),
  ('article:law-r__art-1', 'article', 'law-r__art-1', 'law-r', null, true, 'ر — 1', '', 'نص', repeat('f', 64)),
  ('article:law-r__art-3', 'article', 'law-r__art-3', 'law-r', null, true, 'ر — 3', '', 'نص', repeat('0', 64)),
  ('article:law-r__art-5', 'article', 'law-r__art-5', 'law-r', null, true, 'ر — 5', '', 'نص', repeat('9', 64)),
  ('article:law-r__art-6', 'article', 'law-r__art-6', 'law-r', null, true, 'ر — 6', '', 'نص', repeat('8', 64));

create or replace function pg_temp.st(p_edge text) returns text
language sql as $$ select resolve_status from library_graph.owner_edges where edge_id = p_edge $$;
create or replace function pg_temp.tgt(p_edge text) returns text
language sql as $$ select resolved_source_key || ' -> ' || resolved_target_key from library_graph.owner_edges where edge_id = p_edge $$;

-- ── T1 load his refers_to_article links and resolve ──────────────────────────
set role service_role;
select public.graph_rag_owner_edges_load($j$[
  {"edge_id":"00000000000000f1","type":"refers_to_article","from_doc":"LAW-96-5059","from_article":"5","from_regulation_ref":"اللائحة التنفيذية  لنظام ر لعام 1442هـ","to_doc":"LAW-96-5059","to_article":"3","quality":"ok","evidence":"مع مراعاة المادة (الثالثة) من النظام"},
  {"edge_id":"00000000000000f2","type":"refers_to_article","from_doc":"LAW-96-5059","from_article":"7","from_regulation_ref":"اللائحة التنفيذية لنظام ر لعام 1442هـ","to_doc":"LAW-96-5059","to_article":"3","quality":"ok"},
  {"edge_id":"00000000000000f3","type":"refers_to_article","from_doc":"LAW-96-5059","from_article":"9","from_regulation_ref":"اللائحة التنفيذية لنظام ر لعام 1442هـ","to_doc":"LAW-96-5059","to_article":"3","quality":"ok"},
  {"edge_id":"00000000000000f4","type":"refers_to_article","from_doc":"LAW-96-5059","from_article":"1","from_regulation_ref":"اللائحة التنفيذية لنظام ر لعام 1442هـ","to_doc":"LAW-96-5059","to_article":"1","quality":"ok"},
  {"edge_id":"00000000000000f5","type":"refers_to_article","from_doc":"LAW-00-0001","from_article":"1","from_regulation_ref":"لائحة التفتيش","to_doc":"LAW-96-5059","to_article":"99","quality":"flagged"},
  {"edge_id":"00000000000000f6","type":"refers_to_article","from_doc":"LAW-00-0001","from_article":"1","to_doc":"LAW-96-5059","to_article":"3","quality":"ok"},
  {"edge_id":"00000000000000f7","type":"refers_to_article","from_doc":"LAW-96-5059","to_doc":"LAW-96-5059","to_article":"3","quality":"ok"},
  {"edge_id":"00000000000000f8","type":"refers_to_article","from_doc":"LAW-77-7777","from_article":"1","to_doc":"LAW-96-5059","to_article":"3","quality":"ok"},
  {"edge_id":"00000000000000f9","type":"regulated_by","from_doc":"LAW-96-5059","to_doc":"LAW-00-0001","quality":"ok"}
]$j$::jsonb, repeat('c', 64));
select public.graph_rag_resolve_owner_edges() as l21_resolve;
reset role;

-- ── T2 statuses ──────────────────────────────────────────────────────────────
do $$
declare
  want text[][] := array[
    ['00000000000000f1', 'resolved', 'article:law-r__art-5 -> article:law-r__art-3'],
    ['00000000000000f2', 'source_article_ambiguous', null],
    ['00000000000000f3', 'source_article_not_found', null],
    ['00000000000000f4', 'self_link', null],
    ['00000000000000f5', 'resolved_doc', 'article:law-a__art-1__ch1_i0 -> law:law-r'],
    ['00000000000000f6', 'resolved', 'article:law-a__art-1 -> article:law-r__art-3'],
    ['00000000000000f7', 'source_article_missing', null],
    ['00000000000000f8', 'source_doc_unknown', null],
    ['00000000000000f9', 'type_not_merged', null]];
  i int;
begin
  for i in 1 .. array_length(want, 1) loop
    if pg_temp.st(want[i][1]) is distinct from want[i][2] or pg_temp.tgt(want[i][1]) is distinct from want[i][3] then
      raise exception 'T2 FAIL: % is % (%), expected % (%)', want[i][1], pg_temp.st(want[i][1]), pg_temp.tgt(want[i][1]), want[i][2], want[i][3];
    end if;
  end loop;
  raise notice 'T2 PASS: 9 statuses — an inline item pinned to its primary system article (spaces in the title ignored), a merged-block article, the law''s own article; ambiguous / not found / missing items stay out; a self reference is never written; regulated_by stays out';
end $$;

-- ── T3 the graph ─────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from library_graph.edges where source_key = 'article:law-r__art-5' and target_key = 'article:law-r__art-3'
                    and edge_type = 'CITES_ARTICLE' and origin = 'owner_curated' and metadata->>'source' = 'owner_edges'
                    and metadata->'owner_types' = '["refers_to_article"]'::jsonb)
     or not exists (select 1 from library_graph.edges where source_key = 'article:law-a__art-1__ch1_i0' and target_key = 'law:law-r'
                    and edge_type = 'CITES_ARTICLE' and (metadata->>'doc_level')::boolean)
     or not exists (select 1 from library_graph.edges where source_key = 'article:law-a__art-1' and target_key = 'article:law-r__art-3' and edge_type = 'CITES_ARTICLE') then
    raise exception 'T3 FAIL: a CITES_ARTICLE edge is missing';
  end if;
  if exists (select 1 from library_graph.edges where edge_type = 'CITES_ARTICLE' and (source_key like 'law:%' or source_key = target_key)) then
    raise exception 'T3 FAIL: a refers_to_article link was moved onto a law or onto itself';
  end if;
  if (select count(*) from library_graph.edges where origin = 'owner_curated' and metadata->>'source' = 'owner_edges') <> 11 then
    raise exception 'T3 FAIL: % owner edges, expected the l12 test''s 8 + 3',
      (select count(*) from library_graph.edges where origin = 'owner_curated' and metadata->>'source' = 'owner_edges');
  end if;
  raise notice 'T3 PASS: 3 CITES_ARTICLE edges article → article (one onto its law, Q132), the 8 earlier owner edges kept';
end $$;

-- ── T4 idempotent, and anon / authenticated still denied ─────────────────────
do $$
declare r jsonb; denied int := 0; ro text;
begin
  set local role service_role;
  r := public.graph_rag_resolve_owner_edges();
  reset role;
  if (r->>'upserted')::int <> 0 or (r->>'removed')::int <> 0 or (r->>'status_changed')::int <> 0 then
    raise exception 'T4 FAIL: second resolve %', r;
  end if;
  foreach ro in array array['anon', 'authenticated'] loop
    begin
      execute format('set local role %I', ro);
      perform public.graph_rag_resolve_owner_edges();
    exception when insufficient_privilege then denied := denied + 1;
    end;
    reset role;
  end loop;
  if denied <> 2 then raise exception 'T4 FAIL: the resolver ran for % of anon / authenticated', 2 - denied; end if;
  raise notice 'T4 PASS: a second resolve changes nothing (%); anon and authenticated denied', r->'by_status';
end $$;
