-- Keep the existing ranked graph available after a library edit. The watchdog
-- updates nodes in place, so only the order of candidate IDs can be reused.
-- The 9-argument RPC already delegates to the scoped one. Preserve its grants,
-- search path, timeout, seeds and installed ranking implementation.
begin;
set local lock_timeout = '5s';

do $migration$
declare
  scoped regprocedure := 'public.graph_rag_retrieve_scoped(text[],text,text,text,integer,integer,integer,integer,boolean,text,text[])'::regprocedure;
  plain regprocedure := 'public.graph_rag_retrieve(text[],text,text,text,integer,integer,integer,integer,boolean)'::regprocedure;
  body text := pg_catalog.pg_get_functiondef(scoped);
  guard constant text := 's.last_synced_at is not null and s.dirty = false';
  hook constant text := 'return v_result;';
  refresh constant text := $refresh$
  -- dirty_candidates_v1: never publish stale bodies to direct RPC callers
  -- (including the admin explorer). Other sections use live keyword lookups.
  if exists (select 1 from library_graph.sync_state s where s.id = 1 and s.dirty) then
    return pg_catalog.jsonb_build_object(
      'ready', true, 'dirty', true,
      'model_id', v_result->'model_id', 'vector_used', v_result->'vector_used',
      'routing', v_result->'routing',
      'articles', coalesce((
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'kind', 'article', 'id', a.id, 'law_slug', a.law_slug,
          'article_number', h.item->'article_number', 'score', h.item->'score',
          'status', a.status, 'text', coalesce(nullif(a.text, ''), a.original_text),
          'title', pg_catalog.concat_ws(' — ', l.title, coalesce(nullif(a.number_text, ''), a.number::text)),
          'url', '/laws/' || a.law_slug || '#' || a.id
        ) order by h.pos)
        from pg_catalog.jsonb_array_elements(v_result->'articles') with ordinality h(item, pos)
        join library.articles a on a.id = h.item->>'id' and a.law_slug = h.item->>'law_slug'
        join library.laws l on l.slug = a.law_slug
        where nullif(pg_catalog.btrim(coalesce(nullif(a.text, ''), a.original_text)), '') is not null
      ), '[]'::jsonb),
      'principles', '[]'::jsonb, 'decrees', '[]'::jsonb, 'feqh', '[]'::jsonb
    );
  end if;
  return v_result;
$refresh$;
begin
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef(plain), 'public.graph_rag_retrieve_scoped(') = 0 then
    raise exception 'Unexpected unscoped graph RPC. Review the installed graph definitions.';
  end if;
  if pg_catalog.strpos(body, 'dirty_candidates_v1') > 0 then return; end if;
  -- Fail closed if the production definition differs at either edit point.
  if pg_catalog.array_length(pg_catalog.string_to_array(body, guard), 1) <> 2
     or pg_catalog.array_length(pg_catalog.string_to_array(body, hook), 1) <> 2 then
    raise exception 'Expected the readiness guard and return from 20261117_10 exactly once';
  end if;
  body := pg_catalog.replace(body, guard, 's.last_synced_at is not null');
  execute pg_catalog.replace(body, hook, refresh);
end;
$migration$;
commit;
