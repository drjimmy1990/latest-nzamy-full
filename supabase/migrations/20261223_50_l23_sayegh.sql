-- =============================================================================
-- Migration: 20261223_50_l23_sayegh.sql   (verify id: l23_sayegh)
-- =============================================================================
-- PURPOSE (batch l23, owner file of 1 Dec 2026, §٦ س١٢ / س١٤)
--
--   1. «نصوص المراحل» from the admin panel (س١٢): the super_admin adds, activates
--      and retires the stage texts of Sayegh v2 (public.ai_prompts, 20261220_50)
--      from /dashboard/admin/sayegh. Two service-role functions do each write in
--      ONE transaction under a per-(tool, stage) advisory lock, so the partial
--      unique index ai_prompts_one_active_idx can never be hit by two clicks:
--        public.ai_prompt_add(tool, stage, body, note, model, actor, activate)
--          → the next version number; with activate = true the previous active
--            text of that stage is retired in the same transaction;
--        public.ai_prompt_set_status(id, 'active' | 'retired')
--          → 'active' retires the stage's other active text first.
--      The texts stay server-only (ai_prompts: RLS on, no policy, no grant).
--
--   2. «تعبئة الفراغات» (س١٤): public.ai_run_blank_fills — the lawyer's values for
--      the [....] / [يحتاج تحقق] blanks of ONE Sayegh v2 memo and the filled copy.
--      The original memo (ai_runs.output) is never changed. Server only (the
--      route checks the run's owner and writes with the service role); a
--      trigger refuses a row whose run is not that user's succeeded sayegh-v2
--      run, a change of run or user, and a court_ready that does not match
--      blanks_left = 0. Deleted with its run (and with the user).
--
-- NEEDS: 20261220_50 (ai_prompts) and 20261027_10 (ai_runs). Refuses with a
-- clear message otherwise. 20261220_51 is NOT needed (the owner's own test runs
-- exempt through ai_start_run, never through ai_start_run_with_credit).
--
-- RUN: BEFORE the deploy (the new screens answer «migrationMissing» until it
-- runs, so the other order is safe too). Idempotent: safe to re-run.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261223_50_l23_sayegh.sql 2>&1 | grep -E 'NOTICE|ERROR'
--   expected: NOTICE  l23_sayegh verify: OK — …
-- Rows changed: none (two functions, one empty table, one trigger).
--
-- Docker: supabase/tests/rls/sayegh_l23.test.sql (chain in its header).
--
-- UNDO (nothing else depends on them):
--   drop table if exists public.ai_run_blank_fills;
--   drop function if exists public.ai_run_blank_fills_guard();
--   drop function if exists public.ai_prompt_add(text, text, text, text, text, uuid, boolean);
--   drop function if exists public.ai_prompt_set_status(uuid, text);
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.ai_prompts') is null then
    raise exception '20261223_50: public.ai_prompts is missing — run 20261220_50_sayegh_v2_prompts_stages_flag.sql first';
  end if;
  if to_regclass('public.ai_runs') is null then
    raise exception '20261223_50: public.ai_runs is missing — run 20261027_10_ai_runs.sql first';
  end if;
end
$pre$;

-- ── 1a. add a version (optionally active at once) ───────────────────────────
create or replace function public.ai_prompt_add(
  p_tool     text,
  p_stage    text,
  p_body     text,
  p_note     text default null,
  p_model    text default null,
  p_actor    uuid default null,
  p_activate boolean default false)
returns table (id uuid, version int, status text, retired_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_version int;
  v_retired uuid;
  v_id      uuid;
  v_status  text;
begin
  if p_tool is null or p_tool !~ '^[a-z0-9-]{2,40}$' then
    raise exception 'invalid_tool' using errcode = 'P0001';
  end if;
  if p_stage is null or p_stage not in ('intake', 'draft', 'extraction', 'adversary', 'refine', 'najiz') then
    raise exception 'invalid_stage' using errcode = 'P0001';
  end if;
  if p_body is null or pg_catalog.length(pg_catalog.btrim(p_body)) = 0 or pg_catalog.length(p_body) > 400000 then
    raise exception 'invalid_body' using errcode = 'P0001';
  end if;
  if p_note is not null and pg_catalog.length(p_note) > 2000 then
    raise exception 'invalid_note' using errcode = 'P0001';
  end if;
  if p_model is not null and p_model !~ '^(models/)?[A-Za-z0-9][A-Za-z0-9._-]{1,60}$' then
    raise exception 'invalid_model' using errcode = 'P0001';
  end if;

  -- one writer per (tool, stage) at a time: the version number and the one active text
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ai_prompts:' || p_tool || ':' || p_stage));

  select coalesce(max(p.version), 0) + 1 into v_version
    from public.ai_prompts p where p.tool = p_tool and p.stage = p_stage;

  if coalesce(p_activate, false) then
    update public.ai_prompts p set status = 'retired', updated_at = pg_catalog.now()
     where p.tool = p_tool and p.stage = p_stage and p.status = 'active'
    returning p.id into v_retired;
  end if;

  v_status := case when coalesce(p_activate, false) then 'active' else 'draft' end;
  insert into public.ai_prompts (tool, stage, version, body, model, status, note, created_by)
  values (p_tool, p_stage, v_version, p_body, nullif(pg_catalog.btrim(p_model), ''), v_status,
          nullif(pg_catalog.btrim(p_note), ''), p_actor)
  returning ai_prompts.id into v_id;

  return query select v_id, v_version, v_status, v_retired;
end $$;

comment on function public.ai_prompt_add(text, text, text, text, text, uuid, boolean) is
  'l23 (owner س١٢, 20261223_50): adds the next version of a stage text of an AI tool (Sayegh v2) under a per-(tool, stage) advisory lock; p_activate retires the stage''s active text in the same transaction. P0001 invalid_tool | invalid_stage | invalid_body | invalid_note | invalid_model. Service role only (the super_admin''s /api/v1/admin/ai-prompts).';

-- ── 1b. activate / retire one version ───────────────────────────────────────
create or replace function public.ai_prompt_set_status(p_id uuid, p_status text)
returns table (id uuid, tool text, stage text, version int, status text, retired_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row     record;
  v_retired uuid;
begin
  if p_status is null or p_status not in ('active', 'retired') then
    raise exception 'invalid_status' using errcode = 'P0001';
  end if;
  select p.id, p.tool, p.stage, p.version, p.status into v_row from public.ai_prompts p where p.id = p_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('ai_prompts:' || v_row.tool || ':' || v_row.stage));
  -- read again under the lock (another click may have changed it)
  select p.id, p.tool, p.stage, p.version, p.status into v_row from public.ai_prompts p where p.id = p_id for update;

  if p_status = 'active' and v_row.status <> 'active' then
    update public.ai_prompts p set status = 'retired', updated_at = pg_catalog.now()
     where p.tool = v_row.tool and p.stage = v_row.stage and p.status = 'active' and p.id <> p_id
    returning p.id into v_retired;
    update public.ai_prompts p set status = 'active', updated_at = pg_catalog.now() where p.id = p_id;
  elsif p_status = 'retired' and v_row.status <> 'retired' then
    update public.ai_prompts p set status = 'retired', updated_at = pg_catalog.now() where p.id = p_id;
  end if;

  return query select v_row.id, v_row.tool, v_row.stage, v_row.version, p_status, v_retired;
end $$;

comment on function public.ai_prompt_set_status(uuid, text) is
  'l23 (owner س١٢, 20261223_50): activates one stage text (retiring the stage''s other active text in the same transaction) or retires it. Repeating a status is a no-op. P0001 invalid_status | not_found. Service role only.';

revoke all on function public.ai_prompt_add(text, text, text, text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.ai_prompt_set_status(uuid, text) from public, anon, authenticated;
grant execute on function public.ai_prompt_add(text, text, text, text, text, uuid, boolean) to service_role;
grant execute on function public.ai_prompt_set_status(uuid, text) to service_role;

-- ── 2. the blank fills of a Sayegh v2 memo ──────────────────────────────────
create table if not exists public.ai_run_blank_fills (
  run_id        uuid primary key references public.ai_runs(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  fill_values   jsonb not null
                constraint ai_run_blank_fills_values_check
                check (pg_catalog.jsonb_typeof(fill_values) = 'array'
                       and pg_catalog.jsonb_array_length(fill_values) <= 400
                       and pg_catalog.octet_length(fill_values::text) <= 400000),
  filled        jsonb not null
                constraint ai_run_blank_fills_filled_check
                check (pg_catalog.jsonb_typeof(filled) = 'object'
                       and pg_catalog.octet_length(filled::text) <= 1500000),
  blanks_total  int not null constraint ai_run_blank_fills_total_check check (blanks_total between 0 and 400),
  blanks_left   int not null,
  court_ready   boolean not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ai_run_blank_fills_left_check check (blanks_left between 0 and blanks_total),
  constraint ai_run_blank_fills_ready_check check (court_ready = (blanks_left = 0))
);

comment on table public.ai_run_blank_fills is
  'l23 (owner س١٤, 20261223_50): the lawyer''s values for the blanks of ONE Sayegh v2 memo and the filled copy; the original ai_runs.output is never changed. Server only (service role); the trigger ties the row to its own user''s succeeded sayegh-v2 run.';

alter table public.ai_run_blank_fills enable row level security;
revoke all on public.ai_run_blank_fills from public, anon, authenticated;
grant all on public.ai_run_blank_fills to service_role;

create or replace function public.ai_run_blank_fills_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.run_id is distinct from old.run_id or new.user_id is distinct from old.user_id) then
    raise exception 'blank_fill_owner_change' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.ai_runs r
                  where r.id = new.run_id and r.user_id = new.user_id
                    and r.tool = 'sayegh-v2' and r.status = 'succeeded') then
    raise exception 'blank_fill_not_owner_run' using errcode = 'P0001';
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end $$;

revoke all on function public.ai_run_blank_fills_guard() from public, anon, authenticated;

drop trigger if exists trg_ai_run_blank_fills_guard on public.ai_run_blank_fills;
create trigger trg_ai_run_blank_fills_guard
  before insert or update on public.ai_run_blank_fills
  for each row execute function public.ai_run_blank_fills_guard();

-- ── verify ───────────────────────────────────────────────────────────────────
set local search_path = '';
do $verify$
declare
  missing text := '';
  fn text;
  r text;
begin
  foreach fn in array array['public.ai_prompt_add(text, text, text, text, text, uuid, boolean)',
                            'public.ai_prompt_set_status(uuid, text)'] loop
    if pg_catalog.to_regprocedure(fn) is null then
      missing := missing || ' ' || fn || ' is missing;';
      continue;
    end if;
    if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = pg_catalog.to_regprocedure(fn)), false) then
      missing := missing || ' ' || fn || ' is not SECURITY DEFINER with search_path '''';';
    end if;
    if pg_catalog.has_function_privilege('anon', fn, 'EXECUTE') or pg_catalog.has_function_privilege('authenticated', fn, 'EXECUTE') then
      missing := missing || ' ' || fn || ' is callable by anon / authenticated;';
    end if;
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role')
       and not pg_catalog.has_function_privilege('service_role', fn, 'EXECUTE') then
      missing := missing || ' service_role cannot execute ' || fn || ';';
    end if;
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(fn)), 'pg_advisory_xact_lock') = 0 then
      missing := missing || ' ' || fn || ' takes no per-stage lock;';
    end if;
  end loop;

  if pg_catalog.to_regclass('public.ai_run_blank_fills') is null then
    missing := missing || ' public.ai_run_blank_fills is missing;';
  else
    if not coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = pg_catalog.to_regclass('public.ai_run_blank_fills')), false) then
      missing := missing || ' RLS is off on ai_run_blank_fills;';
    end if;
    if exists (select 1 from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'ai_run_blank_fills') then
      missing := missing || ' ai_run_blank_fills has a policy (it must be server only);';
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r)
         and (pg_catalog.has_table_privilege(r, 'public.ai_run_blank_fills', 'SELECT')
              or pg_catalog.has_table_privilege(r, 'public.ai_run_blank_fills', 'INSERT')
              or pg_catalog.has_table_privilege(r, 'public.ai_run_blank_fills', 'UPDATE')
              or pg_catalog.has_table_privilege(r, 'public.ai_run_blank_fills', 'DELETE')) then
        missing := missing || ' ' || r || ' holds a privilege on ai_run_blank_fills;';
      end if;
    end loop;
    if not exists (select 1 from pg_catalog.pg_trigger t
                    where t.tgrelid = pg_catalog.to_regclass('public.ai_run_blank_fills')
                      and t.tgname = 'trg_ai_run_blank_fills_guard' and not t.tgisinternal) then
      missing := missing || ' the owner-run trigger is missing;';
    end if;
    if not exists (select 1 from pg_catalog.pg_constraint c
                    where c.conrelid = pg_catalog.to_regclass('public.ai_run_blank_fills')
                      and c.conname = 'ai_run_blank_fills_ready_check') then
      missing := missing || ' court_ready is not tied to blanks_left;';
    end if;
  end if;
  if coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                where p.oid = pg_catalog.to_regprocedure('public.ai_run_blank_fills_guard()')), false) is not true then
    missing := missing || ' the trigger function is not definer with search_path '''';';
  end if;
  if pg_catalog.strpos(coalesce(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('public.ai_run_blank_fills_guard()')), ''), '''sayegh-v2''') = 0 then
    missing := missing || ' the trigger does not tie the row to a sayegh-v2 run;';
  end if;

  if missing <> '' then
    raise exception 'l23_sayegh verify:%', missing;
  end if;
  raise notice 'l23_sayegh verify: OK — ai_prompt_add + ai_prompt_set_status (definer, search_path '''', per-stage lock, service role only); ai_run_blank_fills (RLS, server only, owner-run trigger, court_ready = no blank left)';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261223_50 l23 sayegh: stage texts from the admin panel + blank fills of a v2 memo' as migration,
       pg_catalog.to_regprocedure('public.ai_prompt_add(text, text, text, text, text, uuid, boolean)') is not null
       and pg_catalog.to_regprocedure('public.ai_prompt_set_status(uuid, text)') is not null
       and pg_catalog.to_regclass('public.ai_run_blank_fills') is not null
       as ok, true;
