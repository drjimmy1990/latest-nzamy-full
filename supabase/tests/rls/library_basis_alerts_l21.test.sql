-- library_basis_alerts_l21.test.sql — proves 20261220_71 (batch l21, library
-- delivery 30-Nov-2026 §2.2): the owner's «تغيّر السند النظامي بعد صدور الحكم»
-- alerts load into their OWN server-only table, resolve to our principle and
-- changing instrument by his stable ids (never guessed), and the reader's read
-- gives (principle, instrument kind, key, title) only — no date, no effect.
--
-- CHAIN (pgvector; repo root, Git Bash) — after library_refers_to_article_l21's
-- chain (or any chain up to 20261130_40), then the _verify block BEFORE the file
-- (must answer false, not fail), 20261220_71 TWICE, the block again, this file:
--   sed -n '/^-- >>> verify:l21_basis_alerts/,/^-- <<< verify:l21_basis_alerts/p' $M/_verify.sql > "$T/v71.sql"
--   … "$T/v71.sql" $M/20261220_71_l21_basis_alerts.sql $M/20261220_71_l21_basis_alerts.sql "$T/v71.sql" \
--     $R/library_basis_alerts_l21.test.sql
-- NEGATIVE CONTROL (must FAIL): the chain without 20261220_71 → T1 FAIL
-- (function public.library_basis_alerts_load does not exist).
-- Every assertion RAISES on failure (the harness fails closed on ERROR).

-- ── fixture (as the migration owner; independent of the other test files) ───
insert into library.laws (slug, title, type, description, status, instrument_id) values
  ('law-old', 'نظام قديم', 'نظام', 'وصف', 'repealed', 'LAW-20-0236'),
  ('law-new', 'نظام جديد', 'نظام', 'وصف', 'active', 'LAW-20-0234');
insert into library.decrees_circulars (id, title, type) values
  ('22222222-2222-4222-8222-222222222222', 'مرسوم ملكي رقم م/99', 'royal');
insert into library.judicial_collections (id, title, metadata) values
  ('coll-ba', 'مجموعة التنبيهات', '{"id": "FILE-50130905"}'::jsonb);
insert into library.principles (id, collection_id, principle_number, text, metadata) values
  ('coll-ba__pr-7', 'coll-ba', '7', 'مبدأ 7', '{}'::jsonb),
  ('coll-ba__pr-8', 'coll-ba', '8', 'مبدأ 8', '{}'::jsonb);

-- ── T1 anon / authenticated: nothing; service_role: load, resolve ────────────
do $$
declare r text; f text; denied int;
begin
  foreach r in array array['anon', 'authenticated'] loop
    denied := 0;
    foreach f in array array[
      'select public.library_basis_alerts_load(''[]''::jsonb, repeat(''a'', 64))',
      'select public.library_basis_alerts_retire(repeat(''a'', 64))',
      'select public.library_basis_alerts_resolve()',
      'select * from public.library_principle_basis_alerts(array[''coll-ba__pr-7''])',
      'select 1 from library_graph.basis_alerts limit 1'] loop
      begin
        execute format('set local role %I', r);
        execute f;
      exception when insufficient_privilege then denied := denied + 1;
      end;
      reset role;
    end loop;
    if denied <> 5 then raise exception 'T1 FAIL: % was denied % of 5', r, denied; end if;
  end loop;
  raise notice 'T1 PASS: anon and authenticated denied the load, retire, resolve, read and the table';
end $$;

set role service_role;
select public.library_basis_alerts_load($j$[
  {"edge_id":"eec4425940568ea9","from_doc":"FILE-50130905","from_principle":"7","to_doc":"LAW-20-0236","to_article":"3","changing_instrument":"LAW-20-0234","effect_code":"instrument_superseded","confidence":"medium"},
  {"edge_id":"eec4425940568eaa","from_doc":"coll-ba","from_principle":"8","to_doc":"LAW-20-0236","to_article":"4","changing_instrument":"22222222-2222-4222-8222-222222222222","effect_code":"instrument_repealed"},
  {"edge_id":"eec4425940568eab","from_doc":"FILE-50130905","from_principle":"7","to_doc":"LAW-20-0236","to_article":"5","changing_instrument":"LAW-20-0234","effect_code":"instrument_superseded"},
  {"edge_id":"eec4425940568eac","from_doc":"FILE-50130905","from_principle":"99","changing_instrument":"LAW-20-0234"},
  {"edge_id":"eec4425940568eae","from_doc":"FILE-50130905","from_principle":"7","changing_instrument":"LAW-00-0000"}
]$j$::jsonb, repeat('b', 64)) as loaded;
select public.library_basis_alerts_resolve() as first_resolve;
reset role;

-- ── T2 statuses ──────────────────────────────────────────────────────────────
do $$
declare
  want text[][] := array[
    ['eec4425940568ea9', 'resolved', 'coll-ba__pr-7', 'law-new'],
    ['eec4425940568eaa', 'resolved', 'coll-ba__pr-8', '22222222-2222-4222-8222-222222222222'],
    ['eec4425940568eab', 'resolved', 'coll-ba__pr-7', 'law-new'],
    ['eec4425940568eac', 'principle_unknown', null, null],
    ['eec4425940568eae', 'instrument_unknown', null, null]];
  i int; s text; p text; k text;
begin
  for i in 1 .. array_length(want, 1) loop
    select resolve_status, principle_id, instrument_key into s, p, k from library_graph.basis_alerts where edge_id = want[i][1];
    if s is distinct from want[i][2] or p is distinct from want[i][3] or k is distinct from want[i][4] then
      raise exception 'T2 FAIL: % is % / % / %, expected % / % / %', want[i][1], s, p, k, want[i][2], want[i][3], want[i][4];
    end if;
  end loop;
  raise notice 'T2 PASS: 5 statuses — principle by the collection''s frontmatter id + number, a decree and a law instrument, an unknown principle / instrument never picked (laws.instrument_id is unique, so a file id never names two laws here)';
end $$;

-- ── T3 the reader's read: one row per (principle, instrument), no date ───────
do $$
declare n int; t text; cols text;
begin
  set local role service_role;
  select count(*) into n from public.library_principle_basis_alerts(array['coll-ba__pr-7', 'coll-ba__pr-8', 'nope']);
  select string_agg(instrument_title, ' | ' order by principle_id) into t
    from public.library_principle_basis_alerts(array['coll-ba__pr-7', 'coll-ba__pr-8']);
  reset role;
  if n <> 2 then raise exception 'T3 FAIL: % rows, expected 2 (pr-7 once for its two alerts on law-new, pr-8 once)', n; end if;
  if t <> 'نظام جديد | مرسوم ملكي رقم م/99' then raise exception 'T3 FAIL: titles %', t; end if;
  select array_to_string(p.proargnames, ',') into cols
    from pg_catalog.pg_proc p where p.oid = 'public.library_principle_basis_alerts(text[])'::regprocedure;
  if cols ~ '(date|effect|evidence|confidence)' then raise exception 'T3 FAIL: the read returns %', cols; end if;
  begin
    set local role service_role;
    perform * from public.library_principle_basis_alerts(array_fill('x'::text, array[201]));
    reset role;
    raise exception 'T3 FAIL: 201 ids accepted';
  exception when raise_exception then
    reset role;
    if sqlerrm like 'T3 FAIL%' then raise; end if;
  end;
  raise notice 'T3 PASS: the read gives each principle its changing instrument once with its title — no date, no effect, at most 200 ids';
end $$;

-- ── T4 idempotent load / resolve; retire keeps the current file only ─────────
do $$
declare r jsonb; n int;
begin
  set local role service_role;
  r := public.library_basis_alerts_resolve();
  if (r->>'status_changed')::int <> 0 then raise exception 'T4 FAIL: second resolve %', r; end if;
  perform public.library_basis_alerts_load('[{"edge_id":"0000000000000aaa","from_doc":"coll-ba","from_principle":"8","changing_instrument":"LAW-20-0234"}]'::jsonb, repeat('c', 64));
  begin
    perform public.library_basis_alerts_retire(repeat('d', 64));
    raise exception 'T4 FAIL: a retire for a file never loaded ran';
  exception when raise_exception then
    if sqlerrm like 'T4 FAIL%' then raise; end if;
  end;
  n := public.library_basis_alerts_retire(repeat('c', 64));
  reset role;
  if n <> 5 or (select count(*) from library_graph.basis_alerts) <> 1 then
    raise exception 'T4 FAIL: retire removed %, % left', n, (select count(*) from library_graph.basis_alerts);
  end if;
  raise notice 'T4 PASS: a second resolve changes nothing; a retire for an unloaded file is refused; the older file''s 5 rows leave';
end $$;
