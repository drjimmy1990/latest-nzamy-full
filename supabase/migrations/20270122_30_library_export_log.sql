-- =============================================================================
-- Migration: 20270122_30_library_export_log.sql   (verify id: library_export_log)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, B 5.5 / R30 Q22: «سجل التصدير والتنزيل» in
-- the library activity monitor).
--
--   public.library_export_log — who took what out of the library, when and how
--   much: copy buttons, text selected and copied in a reader, Word files, prints
--   and shared images. One row per (account, clock hour, kind, document) with a
--   count, the items in it and the number of characters. THE TEXT ITSELF IS
--   NEVER HERE: no column can hold it (the reference is a document's address
--   name, at most 200 characters, no line breaks).
--
--   public.library_export_record(...) — the one way in: adds one action to its
--   row. Past 500 different documents in one Riyadh day an account's further
--   actions are still counted, under an empty reference, so one account cannot
--   grow the table without limit. Each call drops rows older than
--   library_monitor_settings.retention_days (the monitor's own setting).
--
--   public.library_export_top(since, limit) — the monitor page's totals per account.
--
--   It records only. No threshold, label, alert, slow-down or lock reads it:
--   the owner has not set a number yet.
--
--   user_id has no foreign key, as library_activity_hourly: the rows age out by
--   themselves with the retention setting.
--
-- WHO: service role only, table and functions (RLS on, no policy).
--
-- RUN ORDER: any time after 20261031_10. Before it runs nothing is recorded,
--   every copy / print / download works as today, and the monitor page says the
--   log is not ready. Idempotent.
--
-- ROLLBACK (loses the log):
--   drop function if exists public.library_export_top(timestamptz, integer);
--   drop function if exists public.library_export_record(uuid, text, text, text, integer, integer);
--   drop table if exists public.library_export_log;
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regclass('public.library_monitor_settings') is null then
    raise exception '20270122_30: run 20261031_10_library_activity_monitor.sql first';
  end if;
end
$pre$;

create table if not exists public.library_export_log (
  id       bigint generated always as identity primary key,
  user_id  uuid not null references auth.users (id) on delete cascade,   -- a deleted account leaves no reading list
  hour     timestamptz not null,
  kind     text not null check (kind in ('copy', 'selection', 'word', 'pdf', 'print', 'image')),
  source   text not null check (source in ('law', 'order', 'book', 'precedent', 'draft', 'research', 'library')),
  ref      text not null default '' check (length(ref) <= 200 and ref !~ '[[:cntrl:]]'),
  times    integer not null default 1 check (times > 0),
  items    integer not null default 0 check (items >= 0),
  chars    bigint not null default 0 check (chars >= 0),
  first_at timestamptz not null default now(),
  last_at  timestamptz not null default now(),
  constraint library_export_log_one_row unique (user_id, hour, kind, source, ref)
);

create index if not exists library_export_log_last_at on public.library_export_log (last_at desc);

comment on table public.library_export_log is
  'Owner v10 B 5.5 (20270122_30): copies, prints, downloads and shared images of the library, per account, clock hour, kind and document, with counts only. Never the text. Kept library_monitor_settings.retention_days. Service role only.';

alter table public.library_export_log enable row level security;
revoke all on public.library_export_log from public, anon, authenticated;
grant all on public.library_export_log to service_role;

create or replace function public.library_export_record(
  p_user   uuid,
  p_kind   text,
  p_source text,
  p_ref    text,
  p_items  integer,
  p_chars  integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_ref  text := coalesce(p_ref, '');
  v_hour timestamptz := pg_catalog.date_trunc('hour', pg_catalog.now());
  v_day  timestamptz := pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
  v_keep integer;
begin
  if p_user is null or p_kind is null or p_source is null
     or pg_catalog.length(v_ref) > 200 or v_ref ~ '[[:cntrl:]]' then
    raise exception 'library_export_record: invalid arguments' using errcode = '22023';
  end if;

  if v_ref <> '' and (select pg_catalog.count(*) from public.library_export_log l
                       where l.user_id = p_user and l.hour >= v_day) >= 500 then
    v_ref := '';
  end if;

  insert into public.library_export_log as l (user_id, hour, kind, source, ref, items, chars)
  values (p_user, v_hour, p_kind, p_source, v_ref,
          least(greatest(coalesce(p_items, 0), 0), 10000),
          least(greatest(coalesce(p_chars, 0), 0), 20000000))
  on conflict on constraint library_export_log_one_row do update
    set times   = l.times + 1,
        items   = least(l.items::bigint + excluded.items, 1000000000)::integer,
        chars   = l.chars + excluded.chars,
        last_at = pg_catalog.now();

  select ms.retention_days into v_keep from public.library_monitor_settings ms where ms.id;
  delete from public.library_export_log l
   where l.last_at < pg_catalog.now() - pg_catalog.make_interval(days => coalesce(v_keep, 30));
end
$fn$;

comment on function public.library_export_record(uuid, text, text, text, integer, integer) is
  'Owner v10 B 5.5 (20270122_30): adds one copy / print / download to library_export_log and drops rows past the retention setting. Counts only. Service role only.';

revoke all on function public.library_export_record(uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.library_export_record(uuid, text, text, text, integer, integer) to service_role;

create or replace function public.library_export_top(p_since timestamptz, p_limit integer)
returns table (
  user_id    uuid,
  copies     bigint,
  selections bigint,
  files      bigint,
  prints     bigint,
  images     bigint,
  documents  bigint,
  chars      bigint,
  last_at    timestamptz)
language sql
stable
security definer
set search_path = ''
as $fn$
  select l.user_id,
         coalesce(pg_catalog.sum(l.times) filter (where l.kind = 'copy'), 0)::bigint,
         coalesce(pg_catalog.sum(l.times) filter (where l.kind = 'selection'), 0)::bigint,
         coalesce(pg_catalog.sum(l.times) filter (where l.kind in ('word', 'pdf')), 0)::bigint,
         coalesce(pg_catalog.sum(l.times) filter (where l.kind = 'print'), 0)::bigint,
         coalesce(pg_catalog.sum(l.times) filter (where l.kind = 'image'), 0)::bigint,
         pg_catalog.count(distinct (l.source, l.ref)) filter (where l.ref <> ''),
         pg_catalog.sum(l.chars)::bigint,
         pg_catalog.max(l.last_at)
    from public.library_export_log l
   where l.last_at >= p_since
   group by l.user_id
   order by pg_catalog.sum(l.chars) desc, pg_catalog.sum(l.times) desc, l.user_id
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$fn$;

comment on function public.library_export_top(timestamptz, integer) is
  'Owner v10 B 5.5 (20270122_30): library_export_log totals per account since a moment, for the monitor page. Read-only. Service role only.';

revoke all on function public.library_export_top(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.library_export_top(timestamptz, integer) to service_role;

do $verify$
declare f text;
begin
  if has_table_privilege('authenticated', 'public.library_export_log', 'SELECT')
     or has_table_privilege('anon', 'public.library_export_log', 'SELECT')
     or not (select c.relrowsecurity from pg_class c where c.oid = 'public.library_export_log'::regclass) then
    raise exception '20270122_30 verify: library_export_log is readable outside the service role';
  end if;
  foreach f in array array['public.library_export_record(uuid,text,text,text,integer,integer)', 'public.library_export_top(timestamptz,integer)'] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception '20270122_30 verify: % has the wrong privileges', f;
    end if;
  end loop;
  raise notice '20270122_30 verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';
