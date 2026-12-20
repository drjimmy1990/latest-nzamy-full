-- library_export_log.test.sql — proves 20270122_30 (owner v10, B 5.5: the log
-- of copies, prints and downloads of the library): counts only, bounded,
-- pruned by the monitor's own retention setting, and closed to every session.
--
-- CHAIN (stubs.sql first): the library_monitor_settings statements cut out of
-- 20261031_10 (SETTINGS), then 20270122_30 TWICE:
--   sed -n '/^create table if not exists public.library_monitor_settings/,/on conflict (id) do nothing;/p' 20261031_10_library_activity_monitor.sql > $SETTINGS
-- NEGATIVE CONTROL: without 20270122_30 it fails at T0.
-- Every assertion RAISES on failure.

do $$
begin
  if to_regclass('public.library_export_log') is null or to_regprocedure('public.library_export_record(uuid,text,text,text,integer,integer)') is null then
    raise exception 'T0 FAIL: the export log does not exist (20270122_30 not applied)';
  end if;
end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-0000000030a1'), ('00000000-0000-0000-0000-0000000030a2');

do $$
declare r record; n int;
begin
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', 'companies-law', 1, 120);
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', 'companies-law', 2, 80);
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'word', 'draft', null, 14, 9000);
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'print', 'law', 'companies-law', null, null);
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a2', 'selection', 'book', 'نظام المرافعات', -5, 2000000000);
  select * into r from public.library_export_log where kind = 'copy';
  if r.times <> 2 or r.items <> 3 or r.chars <> 200 then raise exception 'T1 FAIL: one row per hour, document and kind, got %', to_jsonb(r); end if;
  select * into r from public.library_export_log where kind = 'selection';
  if r.items <> 0 or r.chars <> 20000000 then raise exception 'T1 FAIL: the numbers are not clamped: %', to_jsonb(r); end if;
  select count(*) into n from public.library_export_log;
  if n <> 4 then raise exception 'T1 FAIL: % rows', n; end if;
  raise notice 'T1 PASS';

  select * into r from public.library_export_top(now() - interval '1 day', 50) where user_id = '00000000-0000-0000-0000-0000000030a1';
  if r.copies <> 2 or r.files <> 1 or r.prints <> 1 or r.selections <> 0 or r.images <> 0 or r.documents <> 1 or r.chars <> 9200 then
    raise exception 'T2 FAIL: the totals are %', to_jsonb(r);
  end if;
  select count(*) into n from public.library_export_top(now() + interval '1 minute', 50);
  if n <> 0 then raise exception 'T2 FAIL: the range is ignored'; end if;
  raise notice 'T2 PASS';
end $$;

-- T3: what must fail does fail
do $$
declare bad text; failed int := 0;
begin
  foreach bad in array array[
    $q$select public.library_export_record(null, 'copy', 'law', 'x', 1, 1)$q$,
    $q$select public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'steal', 'law', 'x', 1, 1)$q$,
    $q$select public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'elsewhere', 'x', 1, 1)$q$,
    $q$select public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', repeat('x', 201), 1, 1)$q$,
    $q$select public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', E'line one\nline two', 1, 1)$q$] loop
    begin
      execute bad;
    exception when invalid_parameter_value or check_violation then failed := failed + 1;
    end;
  end loop;
  if failed <> 5 then raise exception 'T3 FAIL: only % of 5 bad calls were refused', failed; end if;
  raise notice 'T3 PASS';
end $$;

-- T4: a flood stays bounded, and is still counted
do $$
declare n int; t int;
begin
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a2', 'copy', 'law', 'doc-' || g, 1, 10) from generate_series(1, 700) g;
  select count(*), sum(times) filter (where kind = 'copy') into n, t from public.library_export_log where user_id = '00000000-0000-0000-0000-0000000030a2';
  if n > 502 or t <> 700 then raise exception 'T4 FAIL: % rows, % actions', n, t; end if;
  raise notice 'T4 PASS (% rows for 700 documents)', n;
end $$;

-- T5: the monitor's own retention setting prunes it
do $$
declare n int;
begin
  update public.library_export_log set last_at = now() - interval '8 days' where kind = 'word';
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', 'companies-law', 1, 1);
  select count(*) into n from public.library_export_log where kind = 'word';
  if n <> 1 then raise exception 'T5 FAIL: pruned before the 30 days'; end if;
  update public.library_monitor_settings set retention_days = 7;
  perform public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', 'companies-law', 1, 1);
  select count(*) into n from public.library_export_log where kind = 'word';
  if n <> 0 then raise exception 'T5 FAIL: not pruned after the setting'; end if;
  raise notice 'T5 PASS';
end $$;

-- T6: no session reads, writes or runs any of it, its own rows included
do $$
declare r text; q text; failed int := 0;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000030a1', true);
  foreach r in array array['anon', 'authenticated'] loop
    foreach q in array array[
      'select 1 from public.library_export_log',
      $q$insert into public.library_export_log (user_id, hour, kind, source) values ('00000000-0000-0000-0000-0000000030a1', now(), 'copy', 'law')$q$,
      $q$select public.library_export_record('00000000-0000-0000-0000-0000000030a1', 'copy', 'law', 'x', 1, 1)$q$,
      'select * from public.library_export_top(now() - interval ''1 day'', 5)'] loop
      begin
        execute format('set local role %I', r);
        execute q;
      exception when insufficient_privilege then failed := failed + 1;
      end;
      reset role;
    end loop;
  end loop;
  if failed <> 8 then raise exception 'T6 FAIL: only % of 8 session attempts were refused', failed; end if;
  raise notice 'T6 PASS';
end $$;
