-- =============================================================================
-- Migration: 20261228_10_l27_business_case_map.sql   (verify id: l27_business_case_map)
-- =============================================================================
-- PURPOSE (owner, 6 Dec 2026, section ٦ item ٢ — batch l27)
--   «خريطة القضية» of ENH-15 (the strategic map and the «لوحة سريعة» quick
--   board) moves onto the company case file /dashboard/business/cases/[id];
--   the old map component is deleted. This gives a company its OWN saved map
--   and quick board of each of its cases.
--
-- WHY NEW TABLES, NOT A WIDER POLICY ON THE LAWYER'S
--   A company case is one public.service_requests row: the company filed it,
--   a lawyer (or a firm) works it, and BOTH open the same id. The lawyer's map
--   (public.case_graphs) and quick board (public.case_free_boards) are keyed
--   on that id — ONE row per case. Letting the company into those rows would
--   either hand it the lawyer's working map (it saved second), or take the
--   key from the lawyer for good (it saved first: the lawyer cannot see the
--   row and his insert is a duplicate key) — the very lockout 20261203_95
--   closed. So the company's map lives beside the lawyer's, in
--   public.business_case_graphs and public.business_case_free_boards, and
--   neither side reads the other's. NOTHING on case_graphs, case_free_boards
--   or canvas_boards (the named boards, not used on the company page) is
--   changed by this file, apart from the one-off move in step 5.
--
-- WHO — public.business_case_map_open(case_id), SECURITY INVOKER, true when:
--   1. the caller can read the case row under its own policies (the read is
--      the caller's: the requester arm, the company arm of 20261129_10, the
--      restricted-case layer — whatever narrows the case narrows the map), AND
--   2. public.business_case_side_ok(case_id) (SECURITY DEFINER): the caller's
--      account is a company account (profiles.user_type = 'corporate') and he
--      is the case's requester, or reads the cases of the case's company
--      (public.business_case_reader — its owner, or an ACTIVE owner /
--      legal_manager / legal_staff / compliance_officer / seconded member; the
--      same roles that open /dashboard/business/cases).
--   One map and one quick board per case, shared by those people. Never a
--   lawyer, a firm member, another company, a non-company requester or a
--   guest. Read, create and edit use that one rule; there is no DELETE grant;
--   created_by / updated_by are the session user; case_request_id and
--   created_by cannot be updated (column privileges).
--
-- STEP 5 — the old company maps. Before 20261203_95 the old canvas on the
--   company page inserted the case's ONE case_graphs row as the company
--   account. Such a row is invisible to everyone but that account, and it
--   blocks the case's lawyer from ever creating his own map. Rows owned by a
--   company account (firm_id null) whose owner is that case's requester or a
--   case reader of its company are MOVED into business_case_graphs (same
--   nodes / edges / viewport, same times) and removed from case_graphs — in
--   the same statement, and only the rows the insert really took (a company
--   map already there keeps its place; the old row then stays and is counted
--   in the NOTICE). Re-running moves nothing more.
--
-- HOW TO RUN (BEFORE the deploy that ships the company map; the old code never
--   reads these tables):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261228_10_l27_business_case_map.sql
--   Expect: NOTICE  l27_business_case_map: moved N old company map(s) …
--           NOTICE  l27_business_case_map verify: OK
--           and a `migration | ok` row with `t`. Idempotent: safe to run twice.
--
-- PREREQUISITES (all already on prod): 20260903_phase1 (case_graphs),
--   20260914 (service_requests.business_id), 20261125_40 (case_visible),
--   20261129_10 (business_case_reader).
--
-- ROLLBACK (drops the company maps; put the moved rows back first if wanted):
--   drop table if exists public.business_case_graphs, public.business_case_free_boards cascade;
--   drop function if exists public.business_case_map_open(text), public.business_case_side_ok(text);
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.service_requests') is null or to_regclass('public.case_graphs') is null then
    raise exception '20261228_10: run 20260903_phase1_case_tables.sql first';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'service_requests' and column_name = 'business_id') then
    raise exception '20261228_10: service_requests.business_id is missing — run 20260914 first';
  end if;
  if to_regprocedure('public.business_case_reader(uuid)') is null then
    raise exception '20261228_10: public.business_case_reader(uuid) is missing — run 20261129_10 first';
  end if;
  if to_regprocedure('public.case_visible(text)') is null then
    raise exception '20261228_10: public.case_visible(text) is missing — run 20261125_40 first';
  end if;
  if to_regprocedure('public.handle_updated_at()') is null then
    raise exception '20261228_10: public.handle_updated_at() is missing';
  end if;
end
$pre$;


-- ── 1. the access rule ───────────────────────────────────────────────────────
-- DEFINER half: who the caller is on the case (reads profiles and the company
-- roster, which have policies of their own).
create or replace function public.business_case_side_ok(p_request text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select p_request is not null and auth.uid() is not null and exists (
    select 1
      from public.service_requests sr
      join public.profiles p on p.id = auth.uid() and p.user_type = 'corporate'
     where sr.id = p_request
       and (sr.requester_user_id = auth.uid()
            or (sr.business_id is not null and public.business_case_reader(sr.business_id)))
  );
$fn$;

comment on function public.business_case_side_ok(text) is
  '20261228_10 (l27): the caller is a company account on case p_request''s requesting side — its requester, or a case reader of its company (business_case_reader). Used by business_case_map_open only.';

-- INVOKER half: the case row is read under the caller's own policies.
create or replace function public.business_case_map_open(p_request text)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $fn$
  select p_request is not null
     and exists (select 1 from public.service_requests sr where sr.id = p_request)
     and coalesce(public.business_case_side_ok(p_request), false);
$fn$;

comment on function public.business_case_map_open(text) is
  '20261228_10 (l27): the caller may open the company''s own map / quick board of case p_request — he can read the case row under its own policies (invoker) AND business_case_side_ok. Never the lawyer side.';

do $g$
declare
  r text;
  f text;
begin
  foreach f in array array['public.business_case_side_ok(text)', 'public.business_case_map_open(text)'] loop
    execute pg_catalog.format('revoke all on function %s from public', f);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
      execute pg_catalog.format('revoke all on function %s from anon', f);
    end if;
    foreach r in array array['authenticated', 'service_role'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r) then
        execute pg_catalog.format('grant execute on function %s to %I', f, r);
      end if;
    end loop;
  end loop;
end
$g$;


-- ── 2. the tables ────────────────────────────────────────────────────────────
create table if not exists public.business_case_graphs (
  case_request_id text primary key references public.service_requests(id) on delete cascade,
  nodes           jsonb not null default '[]'::jsonb,
  edges           jsonb not null default '[]'::jsonb,
  viewport        jsonb not null default '{}'::jsonb,
  created_by      uuid references auth.users(id) on delete set null,
  updated_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint business_case_graphs_shape check (jsonb_typeof(nodes) = 'array'
                                               and jsonb_typeof(edges) = 'array'
                                               and jsonb_typeof(viewport) = 'object')
);

comment on table public.business_case_graphs is
  '20261228_10 (l27): the company''s own «خريطة القضية» of one of its cases — beside the lawyer''s case_graphs row, never shared with it. Access: business_case_map_open(case_request_id).';

create table if not exists public.business_case_free_boards (
  case_request_id text primary key references public.service_requests(id) on delete cascade,
  cards           jsonb not null default '[]'::jsonb,
  links           jsonb not null default '[]'::jsonb,
  created_by      uuid references auth.users(id) on delete set null,
  updated_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint business_case_free_boards_cards_array check (jsonb_typeof(cards) = 'array' and jsonb_array_length(cards) <= 300),
  constraint business_case_free_boards_links_array check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 600),
  constraint business_case_free_boards_size check (pg_column_size(cards) + pg_column_size(links) <= 1048576)
);

comment on table public.business_case_free_boards is
  '20261228_10 (l27): the company''s own «لوحة سريعة» of one of its cases — beside the lawyer''s case_free_boards row, never shared with it. Same limits. Access: business_case_map_open(case_request_id).';

drop trigger if exists trg_business_case_graphs_updated_at on public.business_case_graphs;
create trigger trg_business_case_graphs_updated_at before update on public.business_case_graphs
  for each row execute function public.handle_updated_at();
drop trigger if exists trg_business_case_free_boards_updated_at on public.business_case_free_boards;
create trigger trg_business_case_free_boards_updated_at before update on public.business_case_free_boards
  for each row execute function public.handle_updated_at();


-- ── 3. privileges: read; insert and update the board's own columns only ──────
alter table public.business_case_graphs      enable row level security;
alter table public.business_case_free_boards enable row level security;

do $g$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.business_case_graphs from anon';
    execute 'revoke all on table public.business_case_free_boards from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.business_case_graphs from authenticated';
    execute 'grant select on table public.business_case_graphs to authenticated';
    execute 'grant insert (case_request_id, nodes, edges, viewport, created_by, updated_by) on table public.business_case_graphs to authenticated';
    execute 'grant update (nodes, edges, viewport, updated_by) on table public.business_case_graphs to authenticated';
    execute 'revoke all on table public.business_case_free_boards from authenticated';
    execute 'grant select on table public.business_case_free_boards to authenticated';
    execute 'grant insert (case_request_id, cards, links, created_by, updated_by) on table public.business_case_free_boards to authenticated';
    execute 'grant update (cards, links, updated_by) on table public.business_case_free_boards to authenticated';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.business_case_graphs to service_role';
    execute 'grant all on table public.business_case_free_boards to service_role';
  end if;
end
$g$;


-- ── 4. policies (the same three on both tables + the restricted-case layer) ──
drop policy if exists "company map: company reads" on public.business_case_graphs;
create policy "company map: company reads" on public.business_case_graphs
  for select to authenticated
  using (public.business_case_map_open(case_request_id));

drop policy if exists "company map: company creates" on public.business_case_graphs;
create policy "company map: company creates" on public.business_case_graphs
  for insert to authenticated
  with check (public.business_case_map_open(case_request_id)
              and created_by = auth.uid()
              and updated_by = auth.uid());

drop policy if exists "company map: company edits" on public.business_case_graphs;
create policy "company map: company edits" on public.business_case_graphs
  for update to authenticated
  using (public.business_case_map_open(case_request_id))
  with check (public.business_case_map_open(case_request_id) and updated_by = auth.uid());

drop policy if exists "restricted case rows: case team only" on public.business_case_graphs;
create policy "restricted case rows: case team only" on public.business_case_graphs
  as restrictive for select to authenticated
  using (public.case_visible(case_request_id));

drop policy if exists "company board: company reads" on public.business_case_free_boards;
create policy "company board: company reads" on public.business_case_free_boards
  for select to authenticated
  using (public.business_case_map_open(case_request_id));

drop policy if exists "company board: company creates" on public.business_case_free_boards;
create policy "company board: company creates" on public.business_case_free_boards
  for insert to authenticated
  with check (public.business_case_map_open(case_request_id)
              and created_by = auth.uid()
              and updated_by = auth.uid());

drop policy if exists "company board: company edits" on public.business_case_free_boards;
create policy "company board: company edits" on public.business_case_free_boards
  for update to authenticated
  using (public.business_case_map_open(case_request_id))
  with check (public.business_case_map_open(case_request_id) and updated_by = auth.uid());

drop policy if exists "restricted case rows: case team only" on public.business_case_free_boards;
create policy "restricted case rows: case team only" on public.business_case_free_boards
  as restrictive for select to authenticated
  using (public.case_visible(case_request_id));


-- ── 5. the old company maps: out of the lawyer's key, into the company's table ─
do $move$
declare
  v_moved int;
  v_left  int;
begin
  with old_company_maps as (
    select g.case_request_id, g.nodes, g.edges, g.viewport, g.owner_user_id, g.updated_by, g.created_at, g.updated_at
      from public.case_graphs g
      join public.profiles p on p.id = g.owner_user_id and p.user_type = 'corporate'
      join public.service_requests sr on sr.id = g.case_request_id
     where g.firm_id is null
       and (sr.requester_user_id = g.owner_user_id
            or (sr.business_id is not null and (
                  exists (select 1 from public.business_profiles bp
                           where bp.id = sr.business_id and bp.owner_user_id = g.owner_user_id)
                  or exists (select 1 from public.business_members m
                              where m.business_id = sr.business_id and m.user_id = g.owner_user_id and m.status = 'active'
                                and m.role in ('owner', 'legal_manager', 'legal_staff', 'compliance_officer', 'seconded')))))
  ), moved as (
    insert into public.business_case_graphs (case_request_id, nodes, edges, viewport, created_by, updated_by, created_at, updated_at)
    select o.case_request_id,
           case when jsonb_typeof(o.nodes) = 'array' then o.nodes else '[]'::jsonb end,
           case when jsonb_typeof(o.edges) = 'array' then o.edges else '[]'::jsonb end,
           case when jsonb_typeof(o.viewport) = 'object' then o.viewport else '{}'::jsonb end,
           o.owner_user_id, coalesce(o.updated_by, o.owner_user_id), o.created_at, o.updated_at
      from old_company_maps o
    on conflict (case_request_id) do nothing
    returning case_request_id
  ), gone as (
    delete from public.case_graphs g
     using moved m
     where g.case_request_id = m.case_request_id
    returning g.case_request_id
  )
  select pg_catalog.count(*) into v_moved from gone;

  select pg_catalog.count(*) into v_left
    from public.case_graphs g
    join public.profiles p on p.id = g.owner_user_id and p.user_type = 'corporate';

  raise notice 'l27_business_case_map: moved % old company map(s) from case_graphs; % case_graphs row(s) still owned by a company account (a company map already there, a firm row, or not the company''s own case — left as they are)', v_moved, v_left;
end
$move$;


-- ── 6. verify ────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  t text;
  pname text;
begin
  foreach t in array array['public.business_case_graphs', 'public.business_case_free_boards'] loop
    if to_regclass(t) is null then
      raise exception '20261228_10 verify: % missing', t;
    end if;
    if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass(t)), false) then
      missing := missing || pg_catalog.format(' RLS off on %s;', t);
    end if;
    if (select pg_catalog.count(*) from pg_catalog.pg_policy where polrelid = to_regclass(t)) <> 4 then
      missing := missing || pg_catalog.format(' %s: unexpected policy count;', t);
    end if;
    if exists (select 1 from pg_catalog.pg_policy
                where polrelid = to_regclass(t) and polpermissive
                  and coalesce(pg_catalog.pg_get_expr(polqual, polrelid), pg_catalog.pg_get_expr(polwithcheck, polrelid)) not like '%business_case_map_open(case_request_id)%') then
      missing := missing || pg_catalog.format(' %s: a permissive policy does not ask business_case_map_open;', t);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon')
       and (pg_catalog.has_table_privilege('anon', t, 'select') or pg_catalog.has_table_privilege('anon', t, 'insert')) then
      missing := missing || pg_catalog.format(' %s: anon has a grant;', t);
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
       and (pg_catalog.has_table_privilege('authenticated', t, 'delete')
            or pg_catalog.has_column_privilege('authenticated', t, 'case_request_id', 'update')
            or pg_catalog.has_column_privilege('authenticated', t, 'created_by', 'update')) then
      missing := missing || pg_catalog.format(' %s: authenticated can delete or move a row;', t);
    end if;
  end loop;

  foreach pname in array array[
    'company map: company reads', 'company map: company creates', 'company map: company edits', 'restricted case rows: case team only'
  ] loop
    if not exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.business_case_graphs'::regclass and polname = pname) then
      missing := missing || pg_catalog.format(' business_case_graphs policy «%s» missing;', pname);
    end if;
  end loop;
  foreach pname in array array[
    'company board: company reads', 'company board: company creates', 'company board: company edits', 'restricted case rows: case team only'
  ] loop
    if not exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.business_case_free_boards'::regclass and polname = pname) then
      missing := missing || pg_catalog.format(' business_case_free_boards policy «%s» missing;', pname);
    end if;
  end loop;

  -- the invoker half reads the case as the caller and asks the definer half
  if coalesce((select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.business_case_map_open(text)')), true)
     or coalesce(pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.business_case_map_open(text)')), 'business_case_side_ok') > 0, false) is not true then
    missing := missing || ' business_case_map_open wrong (must be invoker and call business_case_side_ok);';
  end if;
  -- the definer half: pinned search_path, a company account only, the company's case readers
  if not coalesce((select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.business_case_side_ok(text)')), false)
     or not coalesce((select p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                       where p.oid = to_regprocedure('public.business_case_side_ok(text)')), false)
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.business_case_side_ok(text)')), 'user_type = ''corporate''') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.business_case_side_ok(text)')), 'business_case_reader(') = 0 then
    missing := missing || ' business_case_side_ok wrong (definer, search_path pinned, corporate + business_case_reader);';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon')
     and (pg_catalog.has_function_privilege('anon', 'public.business_case_map_open(text)', 'execute')
          or pg_catalog.has_function_privilege('anon', 'public.business_case_side_ok(text)', 'execute')) then
    missing := missing || ' anon can run the rule;';
  end if;

  if missing <> '' then
    raise exception '20261228_10 verify:%', missing;
  end if;
  raise notice 'l27_business_case_map verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261228_10 business_case_graphs + business_case_free_boards: the company''s own case map, beside the lawyer''s' as migration, true as ok;
