-- =============================================================================
-- Migration: 20270123_10_contract_negotiations.sql   (verify id: contract_negotiations)
-- =============================================================================
-- PURPOSE (owner v10, contracts.html «مفاوض العقود»): a negotiation lasts days,
-- so what the lawyer decided in it must outlive the browser tab.
--
--   public.contract_negotiations — one row a negotiation: its sheet (the parties,
--   the client's mandate, the issues with both positions and their state, the
--   concessions) and `rev`, which a write must name, so an old tab cannot
--   overwrite a newer one. The id is also the conversation_id of its rounds in
--   ai_runs. The sheet's shape is judged by the app on every write
--   (src/lib/contracts/negotiation.ts).
--
--   public.ai_runs_retention() — re-created with the same signature and the same
--   work (20261202_40), and one more: a sheet untouched for the admin's months
--   is deleted, as the words of the runs are.
--
-- WHO: service role only (RLS on, no policy). An account's deletion takes its rows.
--
-- RUN ORDER: any time after 20261202_40, before or after the deploy. Until it runs
--   the negotiation's page says it is not ready; nothing else changes. Idempotent.
--   A later re-run of 20261202_40 puts the older function back: run this again.
--
-- ROLLBACK (loses the negotiations): re-run section 2 of 20261202_40 FIRST, then
--   drop table if exists public.contract_negotiations;
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regprocedure('public.ai_runs_retention()') is null
     or not exists (select 1 from public.platform_settings where key = 'ai_runs_retention') then
    raise exception '20270123_10: run 20261202_40_l12_ai_history_draft_limits.sql first';
  end if;
end
$pre$;

create table if not exists public.contract_negotiations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  sheet      jsonb not null check (jsonb_typeof(sheet) = 'object' and octet_length(sheet::text) <= 500000),
  rev        integer not null default 1 check (rev > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists contract_negotiations_user on public.contract_negotiations (user_id, updated_at desc);
create index if not exists contract_negotiations_updated on public.contract_negotiations (updated_at);

comment on table public.contract_negotiations is
  'Owner v10 «مفاوض العقود» (20270123_10): one negotiation a row, written whole by the app at the rev it was read. Its id is the conversation_id of its rounds in ai_runs. Service role only.';

alter table public.contract_negotiations enable row level security;
revoke all on public.contract_negotiations from public, anon, authenticated;
grant select, insert, update, delete on public.contract_negotiations to service_role;

create or replace function public.ai_runs_retention()
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_raw    jsonb;
  v_months int := 12;
  v_n      int;
begin
  select s.value into v_raw from public.platform_settings s where s.key = 'ai_runs_retention';
  if v_raw is not null and jsonb_typeof(v_raw) = 'object' and jsonb_typeof(v_raw -> 'months') = 'number'
     and (v_raw ->> 'months') ~ '^[0-9]{1,2}$' then
    v_months := (v_raw ->> 'months')::int;
    if v_months < 1 or v_months > 60 then
      v_months := 12;
    end if;
  end if;

  with cleared as (
    update public.ai_runs a
       set input = null, output = null, citations = null, source_ids = null, error_message = null
     where a.created_at < now() - make_interval(months => v_months)
       and (a.input is not null or a.output is not null or a.citations is not null or a.source_ids is not null)
    returning 1)
  select count(*)::int into v_n from cleared;

  -- A negotiation nobody has touched for as long goes with its rounds: its sheet holds the client's contract.
  delete from public.contract_negotiations n
   where n.updated_at < now() - make_interval(months => v_months);
  return v_n;
end;
$$;

comment on function public.ai_runs_retention() is
  'Clears input / output / citations of AI runs older than platform_settings.ai_runs_retention months (default 12) and deletes contract negotiations untouched for as long (20270123_10, was 20261202_40), keeping price, charge, status and dates. Service role only.';

revoke all on function public.ai_runs_retention() from public, anon, authenticated;
grant execute on function public.ai_runs_retention() to service_role;

do $verify$
begin
  if has_table_privilege('authenticated', 'public.contract_negotiations', 'SELECT, INSERT, UPDATE, DELETE')
     or has_table_privilege('anon', 'public.contract_negotiations', 'SELECT, INSERT, UPDATE, DELETE')
     or not has_table_privilege('service_role', 'public.contract_negotiations', 'UPDATE')
     or not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.contract_negotiations'::regclass) then
    raise exception '20270123_10 verify: contract_negotiations is reachable outside the service role';
  end if;
  if has_function_privilege('authenticated', 'public.ai_runs_retention()', 'EXECUTE')
     or has_function_privilege('anon', 'public.ai_runs_retention()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.ai_runs_retention()', 'EXECUTE') then
    raise exception '20270123_10 verify: ai_runs_retention() must be service role only';
  end if;
  raise notice '20270123_10 verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';
