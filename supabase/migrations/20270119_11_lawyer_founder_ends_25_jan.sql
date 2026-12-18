-- =============================================================================
-- Migration: 20270119_11_lawyer_founder_ends_25_jan.sql   (verify id: r30_lawyer_founder_end)
-- =============================================================================
-- PURPOSE (release 30, track A; owner package v9, 16 Dec 2026, file 10 §0: the
-- three founder plans end on 25 January 2027)
--
--   Moves the LAWYER founder sale's last day from 2027-01-31 to 2027-01-25 in
--   platform_settings 'founder_campaign'. Only the field ends_on, and only while it
--   still holds 2027-01-31: a date an admin set later is kept. The seats (1,096), the
--   price, the pause and every other rule are not touched.
--
--   THIS FILE IS OPTIONAL: nothing in release 30 depends on it. Not run, the lawyer
--   plan simply stays on sale to 31 January, as today.
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270119_11_lawyer_founder_ends_25_jan.sql
--   Expect: NOTICE  r30_lawyer_founder_end: <before> → <after>  and a row with `t`.
--   Idempotent: a second run changes nothing.
--
-- ROLLBACK:
--   update public.platform_settings set value = jsonb_set(value, '{ends_on}', '"2027-01-31"')
--    where key = 'founder_campaign' and value ->> 'ends_on' = '2027-01-25';
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $mig$
declare
  v_before text;
  v_after  text;
begin
  select s.value ->> 'ends_on' into v_before from public.platform_settings s where s.key = 'founder_campaign' for update;
  if not found then
    raise exception '20270119_11: platform_settings has no founder_campaign row';
  end if;
  update public.platform_settings
     set value = pg_catalog.jsonb_set(value, '{ends_on}', '"2027-01-25"'::jsonb)
   where key = 'founder_campaign' and value ->> 'ends_on' = '2027-01-31';
  select s.value ->> 'ends_on' into v_after from public.platform_settings s where s.key = 'founder_campaign';
  raise notice 'r30_lawyer_founder_end: % → %', v_before, v_after;
end
$mig$;

commit;

select 'r30_lawyer_founder_end: the lawyer founder sale no longer ends on 31 Jan 2027' as step,
       (select s.value ->> 'ends_on' is distinct from '2027-01-31' from public.platform_settings s where s.key = 'founder_campaign') as ok;
