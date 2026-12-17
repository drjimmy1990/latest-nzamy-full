-- letterhead_pdf_margins.test.sql — proves 20270119_40 (W-11, owner v9 decision 4).
--
-- CHAIN (PG_IMAGE=postgres:15-alpine). 20270119_40 runs TWICE, the second time
-- with a margin already stored. From the repo root:
--   T=supabase/tests/rls; M=supabase/migrations; PG_IMAGE=postgres:15-alpine bash $T/run.sh \
--     $T/prelude_storage_objects_stub.sql $T/prelude_storage_buckets_stub.sql \
--     $M/20261026_63_branding_vault.sql $M/20261030_14_branding_assets.sql \
--     $T/letterhead_pdf_margins.fixture.sql \
--     $M/20270119_40_letterhead_pdf_margins.sql $T/letterhead_pdf_margins.midway.sql \
--     $M/20270119_40_letterhead_pdf_margins.sql \
--     $T/letterhead_pdf_margins.test.sql
-- Every assertion RAISES on failure.
\set ON_ERROR_STOP 1

-- T0: a letterhead uploaded before the file has no margins; a second run keeps what was set
do $$
begin
  if (select margin_top_mm is not null or margin_bottom_mm is not null from public.branding_assets
       where path like 'f/%/asset-letterhead-pdf-%') then
    raise exception 'T0a FAIL: an existing letterhead was given margins nobody chose';
  end if;
  if (select (margin_top_mm, margin_bottom_mm) is distinct from (35, 25) from public.branding_assets
       where path like 'u/%/asset-letterhead-pdf-%') then
    raise exception 'T0b FAIL: the second run lost the margins the lawyer set';
  end if;
  raise notice 'T0 PASS: old letterheads stay without margins; a re-run keeps the stored ones';
end $$;

-- T1 (controls that must fail): the table refuses every margin outside the limits
do $$
declare
  bad record;
begin
  for bad in select * from (values
      (9, 20, 'top below 1 cm'), (121, 20, 'top above 12 cm'), (30, 9, 'bottom below 1 cm'), (30, 101, 'bottom above 10 cm'),
      (100, 78, 'no room for the text'), (30, null::integer, 'top alone'), (null::integer, 20, 'bottom alone'), (-30, 20, 'negative')) v(t, b, why)
  loop
    begin
      update public.branding_assets set margin_top_mm = bad.t, margin_bottom_mm = bad.b where path like 'u/%/asset-letterhead-pdf-%';
      raise exception 'T1 FAIL: accepted %', bad.why;
    exception when check_violation then null;
    end;
  end loop;
  begin
    update public.branding_assets set margin_top_mm = 30, margin_bottom_mm = 20 where kind = 'stamp';
    raise exception 'T1 FAIL: a stamp was given margins';
  exception when check_violation then null;
  end;
  update public.branding_assets set margin_top_mm = 120, margin_bottom_mm = 57 where path like 'u/%/asset-letterhead-pdf-%';
  update public.branding_assets set margin_top_mm = 10, margin_bottom_mm = 10 where path like 'u/%/asset-letterhead-pdf-%';
  raise notice 'T1 PASS: nine bad values refused, both edges accepted';
end $$;

-- T2: sessions — the lawyer reads his own margins, cannot write them, and reads nobody else's
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false);
set role authenticated;
do $$
begin
  if (select count(*) from public.branding_assets where margin_top_mm = 10) <> 1 then
    raise exception 'T2a FAIL: the lawyer cannot read his own margins';
  end if;
  if exists (select 1 from public.branding_assets where path like 'f/%') then
    raise exception 'T2b FAIL: he reads the office''s row';
  end if;
  begin
    update public.branding_assets set margin_top_mm = 40;
    raise exception 'T2c FAIL: a session wrote the margins';
  exception when insufficient_privilege then null;
  end;
  raise notice 'T2 PASS: own margins readable, not writable; no one else''s row';
end $$;
reset role;

\echo letterhead_pdf_margins: ALL PASS
