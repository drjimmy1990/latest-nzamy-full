-- outreach_filter_stop.test.sql — proves 20261231_20 (owner package 2026-12-07
-- §٢-٤-٤): the contacts filters gain replied = 'stop' and optedOutOnly, and a
-- pick (which drops includeOptedOut) still never returns an opted-out contact.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the
-- worktree root, in Git Bash:
--   bash /d/nzwt/reports/filterstop-docker/run.sh        (all stages, logs there)
-- which runs the outreach proof's production chain, prod's search_path,
-- 20261230_10, then 20261231_20 TWICE, the _verify block, then this file.
--
-- NEGATIVE CONTROL (must FAIL): the same chain without 20261231_20 →
-- «T2 FAIL: replied stop …» (the old body ignores 'stop'; behaviour, not a missing name).
-- Every assertion RAISES on failure; the last line is «outreach_filter_stop: ALL PASS».
-- All rows are invented (no owner data).
\set ON_ERROR_STOP on

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
-- S1 opted out by a «إيقاف» reply · S2 opted out by hand, no stop reply ·
-- S3 replied «إيقاف» once, later allowed again (opted_out_at null) ·
-- S4 asked for a call · S5 nothing
do $$
begin
  perform public.outreach_merge_contacts(
    '[{"phone_e164":"+966500000101","full_name":"تجربة واحد","source":"generic"},
      {"phone_e164":"+966500000102","full_name":"تجربة اثنان","source":"generic"},
      {"phone_e164":"+966500000103","full_name":"تجربة ثلاثة","source":"generic"},
      {"phone_e164":"+966500000104","full_name":"تجربة أربعة","source":"generic"},
      {"phone_e164":"+966500000105","full_name":"تجربة خمسة","source":"generic"}]'::jsonb, null);
end $$;

update public.outreach_contacts set opted_out_at = now() - interval '2 days', opt_out_source = 'reply'
 where phone_e164 = '+966500000101';
update public.outreach_contacts set opted_out_at = now() - interval '1 day', opt_out_source = 'manual', opt_out_note = 'بطلبه هاتفياً'
 where phone_e164 = '+966500000102';
insert into public.outreach_replies (contact_id, kind, text)
  select id, 'stop', 'إيقاف العرض' from public.outreach_contacts where phone_e164 in ('+966500000101', '+966500000103');
insert into public.outreach_replies (contact_id, kind, text)
  select id, 'call_request', 'تحديد موعد مكالمة' from public.outreach_contacts where phone_e164 = '+966500000104';
update public.outreach_contacts set reply_count = 1, last_reply_kind = 'stop' where phone_e164 in ('+966500000101', '+966500000103');
update public.outreach_contacts set reply_count = 1, last_reply_kind = 'call_request' where phone_e164 = '+966500000104';

create or replace function pg_temp.phones(p jsonb, p_random boolean default false)
returns text language sql as $$
  select coalesce(string_agg(s.phone_e164, ',' order by s.phone_e164), '') from public.outreach_search(p, 100, 0, p_random) s
$$;

-- ── T1: what was there before is unchanged ─────────────────────────────────
do $$
begin
  if pg_temp.phones('{}') <> '+966500000103,+966500000104,+966500000105' then
    raise exception 'T1 FAIL: the default list must hide the opted-out: %', pg_temp.phones('{}');
  end if;
  if pg_temp.phones('{"includeOptedOut":true}') <> '+966500000101,+966500000102,+966500000103,+966500000104,+966500000105' then
    raise exception 'T1 FAIL: includeOptedOut: %', pg_temp.phones('{"includeOptedOut":true}');
  end if;
  if pg_temp.phones('{"replied":"call_request"}') <> '+966500000104' then
    raise exception 'T1 FAIL: replied call_request: %', pg_temp.phones('{"replied":"call_request"}');
  end if;
  raise notice 'T1 PASS: default, includeOptedOut and an old reply kind behave as before';
end $$;

-- ── T2: replied = stop ──────────────────────────────────────────────────────
do $$
begin
  if pg_temp.phones('{"replied":"stop","includeOptedOut":true}') <> '+966500000101,+966500000103' then
    raise exception 'T2 FAIL: replied stop (list, opted-out shown): %', pg_temp.phones('{"replied":"stop","includeOptedOut":true}');
  end if;
  -- the pick drops includeOptedOut: only S3, who was allowed again
  if pg_temp.phones('{"replied":"stop"}') <> '+966500000103' then
    raise exception 'T2 FAIL: replied stop without includeOptedOut must leave the opted-out out: %', pg_temp.phones('{"replied":"stop"}');
  end if;
  raise notice 'T2 PASS: replied stop lists those who asked to stop; without includeOptedOut the opted-out stay out';
end $$;

-- ── T3: optedOutOnly ────────────────────────────────────────────────────────
do $$
begin
  if pg_temp.phones('{"includeOptedOut":true,"optedOutOnly":true}') <> '+966500000101,+966500000102' then
    raise exception 'T3 FAIL: optedOutOnly must list only the opted-out (by reply and by hand): %',
      pg_temp.phones('{"includeOptedOut":true,"optedOutOnly":true}');
  end if;
  if pg_temp.phones('{"includeOptedOut":true,"optedOutOnly":true,"replied":"stop"}') <> '+966500000101' then
    raise exception 'T3 FAIL: optedOutOnly + replied stop';
  end if;
  raise notice 'T3 PASS: optedOutOnly lists only the opted-out, by reply or by hand';
end $$;

-- ── T4: what a pick sends can never reach an opted-out contact ─────────────
-- parsePick drops includeOptedOut and keeps optedOutOnly: the two ANDs meet no row.
do $$
begin
  if pg_temp.phones('{"optedOutOnly":true}') <> '' then
    raise exception 'T4 FAIL: optedOutOnly without includeOptedOut returned rows: %', pg_temp.phones('{"optedOutOnly":true}');
  end if;
  if pg_temp.phones('{"optedOutOnly":true}', true) <> '' then
    raise exception 'T4 FAIL: a random pick with optedOutOnly returned rows';
  end if;
  if pg_temp.phones('{"optedOutOnly":true,"replied":"stop"}') <> '' then
    raise exception 'T4 FAIL: optedOutOnly + stop without includeOptedOut returned rows';
  end if;
  if exists (select 1 from public.outreach_search('{"replied":"stop"}', 100, 0, true) s where s.opted_out_at is not null)
     or exists (select 1 from public.outreach_search('{"optedOutOnly":"yes"}', 100, 0, false) s where s.opted_out_at is not null) then
    raise exception 'T4 FAIL: a pick-shaped filter returned an opted-out contact';
  end if;
  raise notice 'T4 PASS: without includeOptedOut no filter returns an opted-out contact; optedOutOnly alone returns nobody';
end $$;

-- ── T5: the function is still service role only, same path, not definer ───
do $$
declare
  fn oid := to_regprocedure('public.outreach_search(jsonb, integer, integer, boolean)');
begin
  if fn is null then raise exception 'T5 FAIL: outreach_search is missing'; end if;
  if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE')
     or not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception 'T5 FAIL: the grants changed';
  end if;
  if (select prosecdef from pg_proc where oid = fn) then raise exception 'T5 FAIL: it became SECURITY DEFINER'; end if;
  if not (select coalesce(proconfig, '{}') @> array['search_path=public, pg_temp'] from pg_proc where oid = fn) then
    raise exception 'T5 FAIL: the search_path setting changed: %', (select proconfig from pg_proc where oid = fn);
  end if;
  raise notice 'T5 PASS: service role only, not SECURITY DEFINER, search_path public, pg_temp';
end $$;

do $$ begin raise notice 'outreach_filter_stop: ALL PASS'; end $$;
