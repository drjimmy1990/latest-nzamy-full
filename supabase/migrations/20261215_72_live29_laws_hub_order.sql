-- =============================================================================
-- Migration: 20261215_72_live29_laws_hub_order.sql   (batch l20, live29)
-- =============================================================================
-- LIVE-29-03 (owner live test of 29 Nov 2026, screenshot 02): page 1 of the
-- laws hub under /laws was led by file-numbered titles («05 نظام مزاولة المهن
-- الهندسية», «06 …», «11 …») and then dozens of English GACA checklists,
-- because the hub read library.laws ordered by the raw title (digits and
-- Latin letters sort before Arabic).
--
-- WHAT IT ADDS: one view, read by the hub with the service role only.
--   library.laws_hub_order (slug, title, type, hub_group, hub_title)
--     hub_title  the title without a leading FILE INDEX: one to three digits
--                («5», «05», «011») and spaces, only when an Arabic letter
--                follows. Nothing else is touched — an instrument number
--                («م/56», «1446/02/08») or a year is never a leading index
--                followed by a space and an Arabic word.
--     hub_group  0 when hub_title starts with an Arabic letter (after any
--                spaces or opening quotes / brackets), else 1 — so the Arabic
--                laws and regulations lead and the English checklists /
--                annexes come last.
--   The hub orders by (hub_group, hub_title, slug): the slug (the primary key)
--   breaks every tie, so the order is total and the same on every page — no
--   row repeated or skipped between pages. Same rows as library.laws (no
--   filter): the hub's count still comes from library.laws.
--   The public name drops the same index in code (publicDocumentTitle,
--   src/lib/library/libraryMetadata.ts — stripLawFileIndex, the same pattern).
--
-- SECURITY: the view runs with its owner's rights, so it is NOT granted to
-- anon / authenticated (the schema's default privileges would grant it —
-- revoked right after). service_role only. Writes nothing.
--
-- ORDER: BEFORE the deploy, ideally (then the first hub read after the deploy
-- is already in the new order). After the deploy is safe too: until it runs,
-- the hub falls back to the old order (a missing view is not an error), and
-- that page stays cached up to an hour (HUB_REVALIDATE_SECONDS).
--
-- RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261215_72_live29_laws_hub_order.sql
--   Expect: NOTICE  live29_laws_hub_order verify: OK …   and a final row with `t`.
--   Idempotent: safe to run twice.
--
-- ROLLBACK: drop view if exists library.laws_hub_order;
-- =============================================================================

set lock_timeout = '10s';

do $pre$
begin
  if to_regclass('library.laws') is null then
    raise exception '20261215_72: library.laws is missing';
  end if;
end
$pre$;

create or replace view library.laws_hub_order as
select x.slug,
       x.title,
       x.type,
       case when x.hub_title ~ '^[[:space:]«"''(\[]*[ء-يٱ-ۓ]' then 0 else 1 end as hub_group,
       x.hub_title
  from (
    select l.slug,
           l.title,
           l.type,
           pg_catalog.regexp_replace(l.title, '^[[:space:]]*0?[0-9]{1,2}[[:space:]]+(?=[ء-يٱ-ۓ])', '') as hub_title
      from library.laws l
  ) x;

comment on view library.laws_hub_order is
  'LIVE-29-03 (20261215_72, batch l20): library.laws for the /laws hub — hub_title drops a leading file index («05 ») before an Arabic word; hub_group 0 = Arabic first, 1 = the rest (English checklists / annexes) last. Order by hub_group, hub_title, slug. Service role only.';

revoke all on library.laws_hub_order from public;
do $grants$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on library.laws_hub_order from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on library.laws_hub_order from authenticated';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant select on library.laws_hub_order to service_role';
  end if;
end
$grants$;

notify pgrst, 'reload schema';

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  v regclass := to_regclass('library.laws_hub_order');
  t record;
begin
  if v is null then
    raise exception 'live29_laws_hub_order verify: FAILED — library.laws_hub_order is missing';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') and has_table_privilege('anon', v, 'SELECT') then
    missing := missing || ' anon may read the view;';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') and has_table_privilege('authenticated', v, 'SELECT') then
    missing := missing || ' authenticated may read the view;';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') and not has_table_privilege('service_role', v, 'SELECT') then
    missing := missing || ' service_role may not read the view;';
  end if;
  -- the strip and the grouping on fixed samples (the same as the code's test)
  for t in
    select * from (values
      ('05 نظام مزاولة المهن الهندسية', 'نظام مزاولة المهن الهندسية', 0),
      ('11 لائحة تنظيم العمل الداخلي برياض الاطفال', 'لائحة تنظيم العمل الداخلي برياض الاطفال', 0),
      ('نظام المرافعات الشرعية', 'نظام المرافعات الشرعية', 0),
      ('«نظام» العمل', '«نظام» العمل', 0),
      ('2030 رؤية', '2030 رؤية', 1),
      ('1446/02/08 قرار', '1446/02/08 قرار', 1),
      ('GACA CHECKLIST (GACA-AVSES-OPS-F090)', 'GACA CHECKLIST (GACA-AVSES-OPS-F090)', 1),
      ('05 GACA annex', '05 GACA annex', 1)
    ) s(raw, want_title, want_group)
  loop
    if pg_catalog.regexp_replace(t.raw, '^[[:space:]]*0?[0-9]{1,2}[[:space:]]+(?=[ء-يٱ-ۓ])', '') <> t.want_title
       or (case when t.want_title ~ '^[[:space:]«"''(\[]*[ء-يٱ-ۓ]' then 0 else 1 end) <> t.want_group then
      missing := missing || format(' sample %L is not stripped / grouped as expected;', t.raw);
    end if;
  end loop;
  if missing <> '' then
    raise exception 'live29_laws_hub_order verify: FAILED —%', missing;
  end if;
  raise notice 'live29_laws_hub_order verify: OK — library.laws_hub_order (Arabic first, file index stripped), service role only';
end
$verify$;

select 'live29 laws hub order (20261215_72)' as migration, true;
