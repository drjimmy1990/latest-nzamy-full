-- =============================================================================
-- Migration: 20261220_70_l21_owner_refers_to_article.sql   (verify id: l21_owner_refers_to_article)
-- =============================================================================
-- PURPOSE (batch l21, library delivery 30-Nov-2026 §2.2)
--
--   The owner's graph file LEGAL_GRAPH_EDGES_PLUS_remap_20261130.json carries
--   1,421 `refers_to_article` links: a regulation item (or an article) that
--   names an article — «… في المادة (الثالثة) من النظام». The importer
--   (scripts/library-owner-edges.mjs, ownerEdgesImport.ts) now loads them; this
--   file teaches the resolver to place them:
--
--     refers_to_article → CITES_ARTICLE («يحيل إلى مادة», article → article)
--       source  from_doc (law file id, else slug) + from_article
--               + from_regulation_ref:
--                 (1) library.articles of that law with that printed number
--                     and that regulation_ref (NULL = the law's own) — unique;
--                 (2) else an inline regulation item: library.article_regulations
--                     of that law, same regulation title (spaces ignored),
--                     reg_num = the number → the ONE system article carrying it;
--                 else source_article_not_found / source_article_ambiguous /
--                 source_article_missing (no number, or a decree). Nothing is
--                 guessed and the link is never moved onto the law.
--       target  exactly as cites_article (Q132: an article that cannot be
--               pinned → the law, resolved_doc).
--     An item hung under article X that names X itself resolves to X → X:
--     self_link, never written (expected for many «في هذه المادة» items).
--
--   Everything else of graph_rag_resolve_owner_edges() is the body of
--   20261202_30 (its latest version), unchanged: his edge_id, his stable ids
--   looked up (never built), a full reconcile each call, deleted ids leave,
--   an automatic edge on the same pair is taken over.
--
--   Not merged (decisions, scripts ownerEdgesImport.ts SKIPPED_TYPE_DECISIONS):
--   related_to, regulation_of, regulated_by, contains_merged_regulation,
--   scheduled_repeal_by, cites_precedent — the importer skips them, and a row
--   of one of them in the table stays type_not_merged here.
--
-- SECURITY: unchanged — SECURITY DEFINER, search_path = '', EXECUTE revoked
--   from public / anon / authenticated, granted to service_role only.
--
-- RUN ORDER: AFTER 20261130_40 and 20261202_30 (this file stops with an error
--   without them). Before or after the deploy: the resolver is called only by
--   the importer (--apply), the daily link check and the watchdog; its answer
--   keeps the same keys. Run it BEFORE the importer --apply of the 30-Nov file,
--   or the 1,421 links load as type_not_merged (the next resolve fixes them).
--
-- RUN
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_70_l21_owner_refers_to_article.sql
--   → NOTICE  l21_owner_refers_to_article verify: OK   and a final row with ok = t.
--   Rows changed by the file itself: none (functions and one constraint only).
--
-- ROLLBACK: re-run 20261202_30 (its resolver; refers_to_article rows go back to
--   type_not_merged and their CITES_ARTICLE edges leave on the next resolve).
-- =============================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('library_graph.owner_edges') is null
     or to_regprocedure('public.graph_rag_resolve_owner_edges()') is null then
    raise exception '20261220_70: library_graph.owner_edges missing — apply 20261130_40 first';
  end if;
  if to_regprocedure('public.graph_rag_link_check_run(integer)') is null then
    raise exception '20261220_70: apply 20261202_30 first (this file replaces its resolver)';
  end if;
  if to_regclass('library.article_regulations') is null then
    raise exception '20261220_70: library.article_regulations missing';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_constraint
     where conrelid = 'library_graph.edges'::regclass and conname = 'edges_edge_type_check'
       and pg_catalog.pg_get_constraintdef(oid) like '%CITES_ARTICLE%'
  ) then
    raise exception '20261220_70: library_graph.edges has no CITES_ARTICLE type';
  end if;
end $$;

alter table library_graph.owner_edges drop constraint if exists owner_edges_resolve_status_check;
alter table library_graph.owner_edges add constraint owner_edges_resolve_status_check check (resolve_status in (
  'pending', 'resolved', 'resolved_doc', 'held_flagged', 'deleted', 'type_not_merged', 'self_link',
  'source_doc_unknown', 'source_doc_ambiguous', 'source_principle_missing',
  'source_principle_ambiguous', 'source_principle_not_found',
  'target_doc_unknown', 'target_article_missing', 'target_article_ambiguous',
  'target_article_not_found', 'regulation_not_in_attached_block', 'node_missing',
  -- l21 (20261220_70): refers_to_article — the source regulation item / article
  'source_article_missing', 'source_article_not_found', 'source_article_ambiguous'));

comment on column library_graph.owner_edges.resolve_status is
  'resolved: on its article; resolved_doc: the article could not be pinned, the link is on the target law (Q132, 20261202_30); held_flagged is no longer used (his flagged links are ordinary links since 20261202_30); source_article_*: a refers_to_article whose regulation item / article could not be pinned (20261220_70 — never guessed, never moved to the law).';

create or replace function public.graph_rag_resolve_owner_edges()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_upserted integer := 0;
  v_removed  integer := 0;
  v_changed  integer := 0;
  v_status   jsonb;
begin
  drop table if exists pg_temp.owner_edge_resolution;
  create temporary table owner_edge_resolution on commit drop as
  select o.edge_id, o.type, o.quality, o.article_check, o.evidence,
         (d.edge_id is not null) as is_deleted,
         -- the graph's direction (filled below per type)
         null::text as edge_type,
         null::text as src_doc, null::text as from_principle,
         null::text as tgt_doc, null::text as tgt_article, null::text as tgt_regref,
         o.from_doc, o.from_principle as o_from_principle, o.from_article, o.from_regulation_ref,
         o.to_doc, o.to_article, o.to_regulation_ref,
         null::text as coll_id, null::text as principle_id,
         null::text as src_key, null::text as tgt_law, null::text as tgt_key, null::text as article_id,
         false as doc_level,
         -- l21 (20261220_70): the refers_to_article source
         null::text as src_law, null::text as src_article_id, false as src_ambiguous,
         null::text as status
    from library_graph.owner_edges o
    left join library_graph.owner_edges_deleted d on d.edge_id = o.edge_id;

  update pg_temp.owner_edge_resolution set status = 'deleted' where is_deleted;

  -- ── the type → the graph's edge and its two ends ──
  update pg_temp.owner_edge_resolution set
         edge_type = 'INTERPRETS_ARTICLE', src_doc = from_doc, from_principle = o_from_principle,
         tgt_doc = to_doc, tgt_article = to_article, tgt_regref = to_regulation_ref
   where status is null and type = 'cites_article';
  -- the instrument amends the law's article: instrument → article
  update pg_temp.owner_edge_resolution set
         edge_type = 'AMENDS_ARTICLE', src_doc = to_doc,
         tgt_doc = from_doc, tgt_article = from_article, tgt_regref = from_regulation_ref
   where status is null and type = 'amended_by';
  update pg_temp.owner_edge_resolution set
         edge_type = 'AMENDS_ARTICLE', src_doc = from_doc,
         tgt_doc = to_doc, tgt_article = to_article, tgt_regref = to_regulation_ref
   where status is null and type = 'amends';
  -- the new law replaces the old one: new → old (law level)
  update pg_temp.owner_edge_resolution set
         edge_type = 'SUPERSEDES_LAW', src_doc = to_doc, tgt_doc = from_doc
   where status is null and type in ('repealed_by', 'superseded_by');
  update pg_temp.owner_edge_resolution set
         edge_type = 'SUPERSEDES_LAW', src_doc = from_doc, tgt_doc = to_doc
   where status is null and type in ('repeals', 'supersedes', 'replaces');
  -- l21 (20261220_70, delivery 30-Nov §2.2): a regulation item (or an article)
  -- that names an article → CITES_ARTICLE, article → article. Its source is
  -- pinned below from (from_doc, from_regulation_ref, from_article).
  update pg_temp.owner_edge_resolution set
         edge_type = 'CITES_ARTICLE', src_doc = from_doc,
         tgt_doc = to_doc, tgt_article = to_article, tgt_regref = to_regulation_ref
   where status is null and type = 'refers_to_article';
  update pg_temp.owner_edge_resolution set status = 'type_not_merged' where status is null and edge_type is null;

  -- ── source, cites_article: the collection, by id, else by its frontmatter id (unique) ──
  update pg_temp.owner_edge_resolution r set coll_id = c.id
    from library.judicial_collections c
   where r.status is null and r.edge_type = 'INTERPRETS_ARTICLE' and c.id = r.src_doc;
  with by_meta as (
    select c.metadata->>'id' as mid, pg_catalog.min(c.id) as id, pg_catalog.count(*) as n
      from library.judicial_collections c
     where c.metadata ? 'id'
     group by 1
  )
  update pg_temp.owner_edge_resolution r
     set coll_id = case when m.n = 1 then m.id end,
         status  = case when m.n > 1 then 'source_doc_ambiguous' end
    from by_meta m
   where r.status is null and r.edge_type = 'INTERPRETS_ARTICLE' and r.coll_id is null and m.mid = r.src_doc;

  update pg_temp.owner_edge_resolution set status = 'source_principle_missing'
   where status is null and edge_type = 'INTERPRETS_ARTICLE' and coll_id is not null and from_principle is null;
  with by_num as (
    select p.collection_id, pg_catalog.btrim(p.principle_number) as num, pg_catalog.min(p.id) as id, pg_catalog.count(*) as n
      from library.principles p
     group by 1, 2
  )
  update pg_temp.owner_edge_resolution r
     set principle_id = case when b.n = 1 then b.id end,
         status       = case when b.n > 1 then 'source_principle_ambiguous' end
    from by_num b
   where r.status is null and r.edge_type = 'INTERPRETS_ARTICLE' and r.coll_id is not null
     and b.collection_id = r.coll_id and b.num = r.from_principle;
  update pg_temp.owner_edge_resolution r set principle_id = p.id
    from library.principles p
   where r.status is null and r.edge_type = 'INTERPRETS_ARTICLE' and r.coll_id is not null and r.principle_id is null
     and p.collection_id = r.coll_id and p.id = r.coll_id || '__pr-' || r.from_principle;
  update pg_temp.owner_edge_resolution set status = 'source_principle_not_found'
   where status is null and edge_type = 'INTERPRETS_ARTICLE' and coll_id is not null and principle_id is null;

  -- a standalone ruling: the principle row itself, by id, else by its frontmatter id (unique)
  update pg_temp.owner_edge_resolution r set principle_id = p.id
    from library.principles p
   where r.status is null and r.edge_type = 'INTERPRETS_ARTICLE' and r.coll_id is null and p.id = r.src_doc;
  with by_meta as (
    select p.metadata->>'id' as mid, pg_catalog.min(p.id) as id, pg_catalog.count(*) as n
      from library.principles p
     where p.metadata ? 'id'
     group by 1
  )
  update pg_temp.owner_edge_resolution r
     set principle_id = case when m.n = 1 then m.id end,
         status       = case when m.n > 1 then 'source_doc_ambiguous' end
    from by_meta m
   where r.status is null and r.edge_type = 'INTERPRETS_ARTICLE' and r.coll_id is null and r.principle_id is null
     and m.mid = r.src_doc;
  update pg_temp.owner_edge_resolution set src_key = 'principle:' || principle_id
   where status is null and edge_type = 'INTERPRETS_ARTICLE' and principle_id is not null;

  -- ── source, the other types: a document — a law (file id, else slug), else a decree (its id) ──
  with by_iid as (
    select l.instrument_id as iid, pg_catalog.min(l.slug) as slug, pg_catalog.count(*) as n
      from library.laws l where l.instrument_id is not null group by 1
  )
  update pg_temp.owner_edge_resolution r
     set src_key = case when b.n = 1 then 'law:' || b.slug end,
         status  = case when b.n > 1 then 'source_doc_ambiguous' end
    from by_iid b
   where r.status is null and r.edge_type <> 'INTERPRETS_ARTICLE' and b.iid = r.src_doc;
  update pg_temp.owner_edge_resolution r set src_key = 'law:' || l.slug
    from library.laws l
   where r.status is null and r.edge_type <> 'INTERPRETS_ARTICLE' and r.src_key is null and l.slug = r.src_doc;
  update pg_temp.owner_edge_resolution r set src_key = 'decree:' || d.id::text
    from library.decrees_circulars d
   where r.status is null and r.edge_type <> 'INTERPRETS_ARTICLE' and r.src_key is null and d.id::text = r.src_doc;
  update pg_temp.owner_edge_resolution set status = 'source_doc_unknown'
   where status is null and src_key is null;

  -- ── l21: the source of a refers_to_article is an ARTICLE, never the law ──
  -- (1) an article of the law (or of a merged regulation block, regulation_ref)
  --     with that printed number — unique;
  -- (2) else an inline regulation item (article_regulations: same law, same
  --     regulation title — spaces ignored —, reg_num = the number) → the
  --     system article that carries it — one article only (its primary place
  --     when the item is also shown under other articles);
  -- else source_article_not_found / _ambiguous. Nothing is guessed: an item
  -- that cannot be pinned stays out of the graph (it is not moved to the law).
  update pg_temp.owner_edge_resolution
     set status = 'source_article_missing'
   where status is null and edge_type = 'CITES_ARTICLE' and (from_article is null or src_key is null or src_key not like 'law:%');
  update pg_temp.owner_edge_resolution set src_law = pg_catalog.substr(src_key, 5)
   where status is null and edge_type = 'CITES_ARTICLE';
  with by_num as (
    select a.law_slug, coalesce(a.regulation_ref, '') as rr, a.number, pg_catalog.min(a.id) as id, pg_catalog.count(*) as n
      from library.articles a
     where a.law_slug in (select x.src_law from pg_temp.owner_edge_resolution x where x.status is null and x.src_law is not null)
     group by 1, 2, 3
  )
  update pg_temp.owner_edge_resolution r
     set src_article_id = case when b.n = 1 then b.id end,
         src_ambiguous  = (b.n > 1)
    from by_num b
   where r.status is null and r.src_law is not null
     and b.law_slug = r.src_law and b.rr = coalesce(r.from_regulation_ref, '') and b.number = r.from_article;
  with by_item as (
    select g.law_slug,
           pg_catalog.regexp_replace(coalesce(g.ref, ''), '[[:space:]]+', '', 'g') as rr,
           pg_catalog.btrim(g.reg_num) as num,
           pg_catalog.min(g.article_id) as article_id,
           pg_catalog.count(distinct g.article_id) as n,
           -- an item shown under several system articles: its first (primary) place
           pg_catalog.min(g.article_id) filter (where not g.is_secondary_display) as primary_id,
           pg_catalog.count(distinct g.article_id) filter (where not g.is_secondary_display) as n_primary
      from library.article_regulations g
     where g.law_slug in (select x.src_law from pg_temp.owner_edge_resolution x
                           where x.status is null and x.src_law is not null and x.src_article_id is null and x.from_regulation_ref is not null)
     group by 1, 2, 3
  )
  update pg_temp.owner_edge_resolution r
     set src_article_id = case when b.n_primary = 1 then b.primary_id when b.n = 1 then b.article_id end,
         src_ambiguous  = r.src_ambiguous or (b.n_primary <> 1 and b.n > 1)
    from by_item b
   where r.status is null and r.src_law is not null and r.src_article_id is null and r.from_regulation_ref is not null
     and b.law_slug = r.src_law
     and b.rr = pg_catalog.regexp_replace(r.from_regulation_ref, '[[:space:]]+', '', 'g')
     and b.num = r.from_article;
  update pg_temp.owner_edge_resolution
     set status  = case when src_article_id is not null then null
                        when src_ambiguous then 'source_article_ambiguous'
                        else 'source_article_not_found' end,
         src_key = case when src_article_id is not null then 'article:' || src_article_id end
   where status is null and edge_type = 'CITES_ARTICLE';

  -- ── target: the law by its file id (unique), else by slug; a decree for an amendment / replacement ──
  with by_iid as (
    select l.instrument_id as iid, pg_catalog.min(l.slug) as slug, pg_catalog.count(*) as n
      from library.laws l where l.instrument_id is not null group by 1
  )
  update pg_temp.owner_edge_resolution r
     set tgt_law = case when b.n = 1 then b.slug end,
         status  = case when b.n > 1 then 'target_doc_unknown' end
    from by_iid b
   where r.status is null and b.iid = r.tgt_doc;
  update pg_temp.owner_edge_resolution r set tgt_law = l.slug
    from library.laws l
   where r.status is null and r.tgt_law is null and l.slug = r.tgt_doc;
  update pg_temp.owner_edge_resolution r set tgt_key = 'decree:' || d.id::text
    from library.decrees_circulars d
   where r.status is null and r.tgt_law is null and r.edge_type <> 'INTERPRETS_ARTICLE' and d.id::text = r.tgt_doc;
  update pg_temp.owner_edge_resolution set status = 'target_doc_unknown'
   where status is null and tgt_law is null and tgt_key is null;

  -- the article by (law, merged regulation, printed number); never picked when ambiguous
  with by_num as (
    select a.law_slug, coalesce(a.regulation_ref, '') as rr, a.number, pg_catalog.min(a.id) as id, pg_catalog.count(*) as n
      from library.articles a
     where a.law_slug in (select x.tgt_law from pg_temp.owner_edge_resolution x where x.status is null and x.tgt_law is not null)
     group by 1, 2, 3
  )
  update pg_temp.owner_edge_resolution r
     set article_id = case when b.n = 1 then b.id end
    from by_num b
   where r.status is null and r.tgt_law is not null and r.tgt_article is not null
     and b.law_slug = r.tgt_law and b.rr = coalesce(r.tgt_regref, '') and b.number = r.tgt_article;
  -- Q132: an article that cannot be pinned → the law itself (the reader opens the document)
  update pg_temp.owner_edge_resolution
     set tgt_key = case when article_id is not null then 'article:' || article_id else 'law:' || tgt_law end,
         doc_level = (article_id is null and edge_type <> 'SUPERSEDES_LAW')
   where status is null and tgt_law is not null;

  update pg_temp.owner_edge_resolution set status = 'self_link'
   where status is null and src_key = tgt_key;

  -- ── both graph nodes must exist ──
  update pg_temp.owner_edge_resolution r set status = 'node_missing'
   where r.status is null
     and (not exists (select 1 from library_graph.nodes n where n.node_key = r.src_key)
          or not exists (select 1 from library_graph.nodes n where n.node_key = r.tgt_key));
  update pg_temp.owner_edge_resolution
     set status = case when doc_level then 'resolved_doc' else 'resolved' end
   where status is null;

  -- ── write the statuses back (only what changed) ──
  update library_graph.owner_edges o
     set resolve_status      = r.status,
         resolved_source_key = case when r.status in ('resolved', 'resolved_doc') then r.src_key end,
         resolved_target_key = case when r.status in ('resolved', 'resolved_doc') then r.tgt_key end,
         resolved_at         = pg_catalog.now()
    from pg_temp.owner_edge_resolution r
   where o.edge_id = r.edge_id
     and (o.resolve_status, o.resolved_source_key, o.resolved_target_key)
         is distinct from (r.status,
                           case when r.status in ('resolved', 'resolved_doc') then r.src_key end,
                           case when r.status in ('resolved', 'resolved_doc') then r.tgt_key end);
  get diagnostics v_changed = row_count;

  -- ── reconcile library_graph.edges: the desired set ──
  drop table if exists pg_temp.owner_edge_desired;
  create temporary table owner_edge_desired on commit drop as
  select r.src_key as source_key,
         r.tgt_key as target_key,
         r.edge_type,
         (pg_catalog.array_agg(r.evidence order by r.edge_id))[1] as evidence,
         pg_catalog.jsonb_build_object(
           'source', 'owner_edges',
           'edge_id', pg_catalog.min(r.edge_id),
           'edge_ids', pg_catalog.to_jsonb(pg_catalog.array_agg(r.edge_id order by r.edge_id)),
           'owner_types', pg_catalog.to_jsonb(pg_catalog.array_agg(distinct r.type)),
           -- for staff only: the reader never shows it (Q132)
           'quality', case when pg_catalog.bool_and(r.quality = 'ok') then 'ok' else 'flagged' end,
           'doc_level', pg_catalog.bool_or(r.doc_level),
           'article_check', (pg_catalog.array_agg(r.article_check order by r.edge_id))[1]
         ) as metadata
    from pg_temp.owner_edge_resolution r
   where r.status in ('resolved', 'resolved_doc')
   group by 1, 2, 3;

  delete from library_graph.edges e
   where e.origin = 'owner_curated'
     and e.metadata->>'source' = 'owner_edges'
     and not exists (select 1 from pg_temp.owner_edge_desired d
                      where d.source_key = e.source_key and d.target_key = e.target_key and d.edge_type = e.edge_type);
  get diagnostics v_removed = row_count;

  -- An automatic edge on the same pair is taken over (the watchdog never
  -- overwrites owner_curated); it is the same link, now his.
  insert into library_graph.edges as e (source_key, target_key, edge_type, origin, weight, evidence, metadata, updated_at)
  select d.source_key, d.target_key, d.edge_type, 'owner_curated', 1.0, d.evidence, d.metadata, pg_catalog.now()
    from pg_temp.owner_edge_desired d
  on conflict (source_key, target_key, edge_type) do update set
    origin     = 'owner_curated',
    weight     = excluded.weight,
    evidence   = excluded.evidence,
    metadata   = excluded.metadata,
    updated_at = excluded.updated_at
  where (e.origin, e.evidence, e.metadata) is distinct from ('owner_curated', excluded.evidence, excluded.metadata);
  get diagnostics v_upserted = row_count;

  select coalesce(pg_catalog.jsonb_object_agg(s.status, s.n), '{}'::jsonb)
    into v_status
    from (select r.status, pg_catalog.count(*) as n from pg_temp.owner_edge_resolution r group by 1) s;

  return pg_catalog.jsonb_build_object(
    'owner_edges', (select pg_catalog.count(*) from pg_temp.owner_edge_resolution),
    'by_status', v_status,
    'graph_edges', (select pg_catalog.count(*) from pg_temp.owner_edge_desired),
    'upserted', v_upserted,
    'removed', v_removed,
    'status_changed', v_changed
  );
end;
$$;

revoke all on function public.graph_rag_resolve_owner_edges() from public, anon, authenticated;
grant execute on function public.graph_rag_resolve_owner_edges() to service_role;

do $verify$
declare f constant text := 'public.graph_rag_resolve_owner_edges()';
begin
  if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p where p.oid = to_regprocedure(f)) then
    raise exception 'l21_owner_refers_to_article verify: % is not security definer with an empty search_path', f;
  end if;
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE')
     or not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'l21_owner_refers_to_article verify: % EXECUTE is not service_role only', f;
  end if;
  if pg_catalog.pg_get_functiondef(f::regprocedure) not like '%type = ''refers_to_article''%'
     or pg_catalog.pg_get_functiondef(f::regprocedure) not like '%library.article_regulations%'
     or pg_catalog.pg_get_functiondef(f::regprocedure) not like '%resolved_doc%' then
    raise exception 'l21_owner_refers_to_article verify: the resolver does not place refers_to_article (or lost the l12 document fallback)';
  end if;
  if pg_catalog.pg_get_functiondef(f::regprocedure) like '%''held_flagged'' where status is null%' then
    raise exception 'l21_owner_refers_to_article verify: the resolver holds flagged links again';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'library_graph.owner_edges'::regclass and conname = 'owner_edges_resolve_status_check'
                    and pg_catalog.pg_get_constraintdef(oid) like '%source_article_not_found%'
                    and pg_catalog.pg_get_constraintdef(oid) like '%resolved_doc%') then
    raise exception 'l21_owner_refers_to_article verify: owner_edges does not accept the source_article_* statuses';
  end if;
  raise notice 'l21_owner_refers_to_article verify: OK — refers_to_article → CITES_ARTICLE, source pinned by article / regulation item, service_role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_70 owner refers_to_article → CITES_ARTICLE (source: article or inline regulation item, never guessed)' as migration,
       to_regprocedure('public.graph_rag_resolve_owner_edges()') is not null
       and pg_catalog.pg_get_functiondef('public.graph_rag_resolve_owner_edges()'::regprocedure) like '%refers_to_article%'
       and not has_function_privilege('anon', 'public.graph_rag_resolve_owner_edges()', 'EXECUTE')
       as ok;
