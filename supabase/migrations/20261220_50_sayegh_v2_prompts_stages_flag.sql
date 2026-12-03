-- =============================================================================
-- Migration: 20261220_50_sayegh_v2_prompts_stages_flag.sql   (verify id: l21_sayegh_v2_tables)
-- =============================================================================
-- Written in batch l21 (staging/sayegh-v2); merged to main in batch l23 «sayegh» — RUN IT (the l23 sayegh report, SQL step 1).
--
-- PURPOSE (owner package v4.5, 1 Dec 2026 — file 05 §٢ «المرحلة د», file 00 §٥.٤;
-- docs/plans/2026-11-21-sayegh-pipeline-v2-plan.md «للمبرمج» ١ و٢)
--
--   1. public.ai_prompts — the owner's stage texts of an AI tool (today only
--      'sayegh-v2'), one row per (tool, stage, version); at most ONE 'active'
--      row per (tool, stage). The app reads the active rows with the service
--      role and sends them inside the run's package (`prompts.<stage>`, and
--      an optional per-stage model `models.<stage>`). They are never stored on
--      the run (ai_runs.input) nor in the n8n workflow.
--      Stages: intake, draft (the write stage), extraction, adversary, refine,
--      najiz — the names the workflow reads (n8n/ai/legalDrafterV2.mjs).
--
--   2. public.ai_run_stages — each finished stage of a Sayegh v2 run, as n8n
--      posts it (`stage_done` on POST /api/v1/ai/callback). It is the memo
--      BEFORE the purity gate, so it is server-only; deleted with its run.
--
--   3. platform_settings.sayegh_v2_enabled = false (inserted only when absent;
--      an existing value is never changed). While false, the free memo stays
--      manual (service_requests); see 20261220_51 for the credit side.
--
--   All tables: RLS on, NO policy, no anon / authenticated grant — the server
--   reads and writes them with the service role.
--
-- RUN: before or after the deploy of the staging branch — the code reads all
-- three best-effort (missing → no prompts sent, no stage stored, flag false).
-- Idempotent: safe to re-run. Order-tolerant: needs public.ai_runs (20261027_10)
-- and public.platform_settings (20260627); refuses with a clear message otherwise.
--
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_50_sayegh_v2_prompts_stages_flag.sql
--   expected: NOTICE  l21_sayegh_v2_tables verify: OK — …
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.ai_runs') is null then
    raise exception '20261220_50: public.ai_runs is missing — run 20261027_10_ai_runs.sql first';
  end if;
  if to_regclass('public.platform_settings') is null then
    raise exception '20261220_50: public.platform_settings is missing — run 20260627_platform_settings.sql first';
  end if;
end
$pre$;

-- ── 1. ai_prompts ────────────────────────────────────────────────────────────
create table if not exists public.ai_prompts (
  id          uuid primary key default gen_random_uuid(),
  tool        text not null constraint ai_prompts_tool_check check (tool ~ '^[a-z0-9-]{2,40}$'),
  stage       text not null constraint ai_prompts_stage_check
              check (stage in ('intake', 'draft', 'extraction', 'adversary', 'refine', 'najiz')),
  version     int  not null constraint ai_prompts_version_check check (version > 0),
  body        text not null constraint ai_prompts_body_check check (pg_catalog.length(body) between 1 and 400000),
  model       text constraint ai_prompts_model_check check (model is null or model ~ '^(models/)?[A-Za-z0-9][A-Za-z0-9._-]{1,60}$'),
  status      text not null default 'draft' constraint ai_prompts_status_check check (status in ('draft', 'active', 'retired')),
  note        text constraint ai_prompts_note_check check (note is null or pg_catalog.length(note) <= 2000),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint ai_prompts_tool_stage_version_key unique (tool, stage, version)
);

create unique index if not exists ai_prompts_one_active_idx
  on public.ai_prompts (tool, stage) where status = 'active';

comment on table public.ai_prompts is
  'The owner''s stage texts of an AI tool (20261220_50, Sayegh v2 stage D): one active row per (tool, stage), sent inside the run''s package, never stored on the run or in n8n. Server only (service role).';

alter table public.ai_prompts enable row level security;
revoke all on public.ai_prompts from public, anon, authenticated;
grant all on public.ai_prompts to service_role;

-- ── 2. ai_run_stages ─────────────────────────────────────────────────────────
create table if not exists public.ai_run_stages (
  run_id       uuid not null references public.ai_runs(id) on delete cascade,
  stage        text not null constraint ai_run_stages_stage_check
               check (stage in ('intake', 'write', 'extraction', 'adversary', 'refine', 'najiz')),
  skipped      boolean not null default false,
  output       jsonb constraint ai_run_stages_output_check check (output is null or pg_catalog.octet_length(output::text) <= 400000),
  received_at  timestamptz not null default now(),
  constraint ai_run_stages_pkey primary key (run_id, stage)
);

comment on table public.ai_run_stages is
  'Each finished stage of a Sayegh v2 run as n8n posts it (stage_done, 20261220_50). The memo before the purity gate: server only (service role), deleted with its run.';

alter table public.ai_run_stages enable row level security;
revoke all on public.ai_run_stages from public, anon, authenticated;
grant all on public.ai_run_stages to service_role;

-- ── 3. the flag (default off; an existing value is kept) ────────────────────
insert into public.platform_settings (key, value, description)
values ('sayegh_v2_enabled', 'false'::jsonb,
        'Sayegh v2 (staging): when true AND the stage texts are loaded, a drafting-work credit (founder / LAWYER30 free memo) runs the v2 pipeline instead of the manual path. Default false.')
on conflict (key) do nothing;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  t text;
  r text;
begin
  foreach t in array array['public.ai_prompts', 'public.ai_run_stages'] loop
    if to_regclass(t) is null then
      missing := missing || ' ' || t || ' is missing;';
      continue;
    end if;
    if not coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass(t)), false) then
      missing := missing || ' RLS is off on ' || t || ';';
    end if;
    if exists (select 1 from pg_catalog.pg_policies p where p.schemaname = 'public' and ('public.' || p.tablename) = t) then
      missing := missing || ' ' || t || ' has a policy (it must be server only);';
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if exists (select 1 from pg_catalog.pg_roles where rolname = r)
         and (has_table_privilege(r, t, 'SELECT') or has_table_privilege(r, t, 'INSERT')
              or has_table_privilege(r, t, 'UPDATE') or has_table_privilege(r, t, 'DELETE')) then
        missing := missing || ' ' || r || ' holds a privilege on ' || t || ';';
      end if;
    end loop;
  end loop;
  if to_regclass('public.ai_prompts_one_active_idx') is null then
    missing := missing || ' the one-active-text-per-stage index is missing;';
  end if;
  if not exists (select 1 from public.platform_settings where key = 'sayegh_v2_enabled') then
    missing := missing || ' platform_settings has no sayegh_v2_enabled row;';
  end if;
  if missing <> '' then
    raise exception 'l21_sayegh_v2_tables verify:%', missing;
  end if;
  raise notice 'l21_sayegh_v2_tables verify: OK — ai_prompts + ai_run_stages (RLS, server only), sayegh_v2_enabled = %',
    (select value::text from public.platform_settings where key = 'sayegh_v2_enabled');
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_50 Sayegh v2: ai_prompts + ai_run_stages + sayegh_v2_enabled (staging)' as migration,
       to_regclass('public.ai_prompts') is not null
       and to_regclass('public.ai_run_stages') is not null
       and exists (select 1 from public.platform_settings where key = 'sayegh_v2_enabled')
       as ok, true;
