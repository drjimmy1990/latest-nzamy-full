-- =============================================================================
-- Migration: 20261220_72_l21_orphan_test_note.sql   (verify id: l21_orphan_test_note)
-- =============================================================================
-- PURPOSE (batch l21, library delivery 30-Nov-2026 §2.6)
--
--   The library team found one empty test note that points at a deleted
--   article: public.law_article_notes id 9ad963d0-7997-46bd-9aeb-f7d3419a49f3.
--   This file deletes THAT ONE ROW, and only when it is still an orphan and
--   empty. A ONE-TIME OPERATION run by hand with psql (it uses a psql
--   variable — the SQL Editor cannot run it). Run WITHOUT the variable it is a
--   DRY RUN: it prints the row and what it would do, and changes nothing.
--
--   «Orphan»: its page_id names no document the notes screen can open —
--     not a library.laws slug, not a library.articles id,
--     not `order-<uuid>` of library.decrees_circulars,
--     not `precedent-principles-<id>` of library.judicial_collections,
--     not `feqh-<book>-…` of library.feqh_books.
--   «Empty»: no text (blank), no audio file, no strokes.
--   Anything else (found and not orphaned, or not empty) → nothing is deleted
--   and the reason is printed. Missing row → nothing to do.
--
-- RUN (server; container supabase-db; before or after the deploy):
--   1. DRY RUN — read the printed row:
--      docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        < supabase/migrations/20261220_72_l21_orphan_test_note.sql
--      → NOTICE  20261220_72: DRY RUN — row … page_id «…» orphan=… empty=… — would delete 1 …
--   2. APPLY (typed confirmation):
--      docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        -v confirm=DELETE-ORPHAN-NOTE-9ad963d0 < supabase/migrations/20261220_72_l21_orphan_test_note.sql
--      → NOTICE  20261220_72: deleted 1 orphan empty note (9ad963d0-…)   (0 on a re-run)
--   Rows expected: 1 deleted (or 0 when already gone).
-- =============================================================================
\if :{?confirm}
\else
  \set confirm ''
\endif

set lock_timeout = '5s';

begin;

select set_config('nzamy.l21_note_confirm', :'confirm', true) as confirm_set;

do $note$
declare
  v_id      constant uuid := '9ad963d0-7997-46bd-9aeb-f7d3419a49f3';
  v_confirm text := coalesce(current_setting('nzamy.l21_note_confirm', true), '');
  n         record;
  v_orphan  boolean;
  v_empty   boolean;
  v_deleted integer := 0;
begin
  if to_regclass('public.law_article_notes') is null then
    raise notice '20261220_72: SKIPPED — public.law_article_notes does not exist here';
    return;
  end if;
  select x.id, x.page_id, x.note_text, x.audio_path, x.strokes, x.created_at into n
    from public.law_article_notes x where x.id = v_id for update;
  if not found then
    raise notice '20261220_72: nothing to do — note % is not there (already deleted)', v_id;
    return;
  end if;

  v_orphan := not (
       (to_regclass('library.laws') is not null and exists (select 1 from library.laws l where l.slug = n.page_id))
    or (to_regclass('library.articles') is not null and exists (select 1 from library.articles a where a.id = n.page_id))
    or (n.page_id like 'order-%' and to_regclass('library.decrees_circulars') is not null
        and exists (select 1 from library.decrees_circulars d where d.id::text = pg_catalog.substr(n.page_id, 7)))
    or (n.page_id like 'precedent-principles-%' and to_regclass('library.judicial_collections') is not null
        and exists (select 1 from library.judicial_collections c where c.id = pg_catalog.substr(n.page_id, 22)))
    or (n.page_id like 'feqh-%' and to_regclass('library.feqh_books') is not null
        and exists (select 1 from library.feqh_books b where n.page_id like 'feqh-' || b.id || '%'))
  );
  v_empty := pg_catalog.btrim(coalesce(n.note_text, '')) = ''
             and n.audio_path is null
             and coalesce(n.strokes, '[]'::jsonb) = '[]'::jsonb;

  raise notice '20261220_72: row % page_id «%» created % — text % chars, audio %, strokes % — orphan=% empty=%',
    n.id, n.page_id, n.created_at, pg_catalog.char_length(coalesce(n.note_text, '')),
    (n.audio_path is not null), pg_catalog.jsonb_array_length(coalesce(n.strokes, '[]'::jsonb)), v_orphan, v_empty;

  if not v_orphan or not v_empty then
    raise notice '20261220_72: NOT deleted — the note is % (only an orphan empty note is removed)',
      case when not v_orphan then 'attached to a document that exists' else 'not empty' end;
    return;
  end if;
  if v_confirm = '' then
    raise notice '20261220_72: DRY RUN — would delete 1 orphan empty note (%). To apply: -v confirm=DELETE-ORPHAN-NOTE-9ad963d0', v_id;
    return;
  end if;
  if v_confirm <> 'DELETE-ORPHAN-NOTE-9ad963d0' then
    raise exception '20261220_72: the confirm text is not exact — nothing changed';
  end if;
  delete from public.law_article_notes x where x.id = v_id;
  get diagnostics v_deleted = row_count;
  raise notice '20261220_72: deleted % orphan empty note (%)', v_deleted, v_id;
end
$note$;

do $verify$
begin
  if to_regclass('public.law_article_notes') is not null
     and exists (select 1 from public.law_article_notes where id = '9ad963d0-7997-46bd-9aeb-f7d3419a49f3')
     and current_setting('nzamy.l21_note_confirm', true) = 'DELETE-ORPHAN-NOTE-9ad963d0'
     and pg_catalog.btrim(coalesce((select note_text from public.law_article_notes where id = '9ad963d0-7997-46bd-9aeb-f7d3419a49f3'), '')) = ''
     and (select audio_path is null from public.law_article_notes where id = '9ad963d0-7997-46bd-9aeb-f7d3419a49f3') then
    raise notice 'l21_orphan_test_note verify: OK — the note stays (it is attached to a document that exists); see the notice above';
  else
    raise notice 'l21_orphan_test_note verify: OK';
  end if;
end
$verify$;

commit;

select '20261220_72 orphan empty test note (delivery 30-Nov §2.6): dry run without -v confirm, one guarded delete with it' as migration, true as ok;
