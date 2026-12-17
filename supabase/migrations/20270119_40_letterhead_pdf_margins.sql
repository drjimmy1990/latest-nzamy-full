-- =============================================================================
-- Migration: 20270119_40_letterhead_pdf_margins.sql   (verify part of the same name)
-- =============================================================================
-- PURPOSE (owner package v9, decision 4 / W-11, 16 Dec 2026): the lawyer or the
-- office sets the top and bottom margins of the uploaded PDF letterhead (3 cm
-- and 2 cm by default, proposed by the form). The PDF export writes between
-- them, on that letterhead.
--
--   public.branding_assets gets margin_top_mm and margin_bottom_mm (whole
--   millimetres), both NULL or both set, and only on the letterhead_pdf row.
--   NULL = no margins were set: a letterhead uploaded before this file keeps
--   today's export (the generated header) until its owner sets them. Nothing is
--   filled in here.
--
-- The limits are those of src/lib/branding/letterheadMargins.ts; its test reads
-- this file. Writes stay the server's only and reading stays with the vault's
-- managers (20261030_14): columns added to a table follow its own grants and RLS.
--
-- RUN ORDER: after 20261030_14. Before or after the deploy: without the columns
-- the app works as it did and says the margins are not active yet.
-- Idempotent.
-- ROLLBACK:
--   alter table public.branding_assets drop constraint if exists branding_assets_pdf_margins;
--   alter table public.branding_assets drop column if exists margin_top_mm, drop column if exists margin_bottom_mm;
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regclass('public.branding_assets') is null then
    raise exception '20270119_40: public.branding_assets is missing (run 20261030_14_branding_assets.sql first)';
  end if;
end
$pre$;

alter table public.branding_assets add column if not exists margin_top_mm integer;
alter table public.branding_assets add column if not exists margin_bottom_mm integer;

alter table public.branding_assets drop constraint if exists branding_assets_pdf_margins;
alter table public.branding_assets add constraint branding_assets_pdf_margins check (
  (margin_top_mm is null and margin_bottom_mm is null)
  or (kind = 'letterhead_pdf'
      and margin_top_mm is not null and margin_bottom_mm is not null
      and margin_top_mm between 10 and 120
      and margin_bottom_mm between 10 and 100
      and margin_top_mm + margin_bottom_mm <= 177));

comment on column public.branding_assets.margin_top_mm is
  '20270119_40 (W-11): top margin of the uploaded PDF letterhead, in millimetres; NULL = not set, the export keeps the generated header.';
comment on column public.branding_assets.margin_bottom_mm is
  '20270119_40 (W-11): bottom margin of the uploaded PDF letterhead, in millimetres; set together with margin_top_mm.';

do $verify$
begin
  if has_table_privilege('authenticated', 'public.branding_assets', 'UPDATE')
     or has_column_privilege('authenticated', 'public.branding_assets', 'margin_top_mm', 'UPDATE')
     or has_column_privilege('anon', 'public.branding_assets', 'margin_top_mm', 'SELECT') then
    raise exception '20270119_40 verify: sessions may write branding_assets, or guests may read it';
  end if;
  raise notice '20270119_40 verify: OK — the PDF letterhead margins are in place; % letterhead(s) without margins keep the generated header',
    (select count(*) from public.branding_assets where kind = 'letterhead_pdf' and margin_top_mm is null);
end
$verify$;

commit;
notify pgrst, 'reload schema';
