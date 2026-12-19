-- =============================================================================
-- Migration: 20270121_20_yearly_topup_discount_pros.sql   (verify id: r32_yearly_topup_pros)
-- =============================================================================
-- PURPOSE (release 32, track B; owner package v10, 19 Dec 2026: R29 Q2 / Q3,
-- R30 Q1): the yearly discount on a point pack, with the pack's bonus points,
-- for the professional yearly holders too. platform_settings
-- 'annual_topup_discount_pct' gains, on the packs 500 / 1,000 / 2,500 / 5,000 /
-- 10,000:
--     lawyer-pro 5, firm-basic (5 users) 10, lawyer-bundle 15,
--     firm-enterprise (15 users) 15, lib-annual 10, lawyer-founder-2026 10.
--   The individual's smart plan keeps its own line (5 on 100, 15 on 250).
--
-- WHAT IS KEPT: a plan that is already in the map keeps its whole line, whatever
--   the admin typed there (0 included); only a plan the map does not name is
--   added. An empty map {} means «no yearly discount for anyone» and stays. A
--   value that is not an object is left alone with a notice.
--
-- WHO CAN DO WHAT: nothing changes — no table, policy or function is touched.
--   Who holds which plan is decided by the application on the server
--   (src/lib/payments/annualTopupDiscount.ts; its test holds this map equal to
--   OWNER_V10_TOPUP_DISCOUNT).
--
-- HOW TO RUN (file on the server at its repo path):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270121_20_yearly_topup_discount_pros.sql
--   Expect: NOTICE  r32_yearly_topup_pros verify: OK …  and a row with `t`.
--
-- RUN ORDER: after 20270117_10, and AFTER THE DEPLOY of release 32. The older
--   code refuses a map that names lib-annual or the founder membership: it then
--   falls back to the smart plan's own percents (nobody loses or gains), and its
--   admin card cannot save this setting. Before this file the new code gives the
--   new plans nothing.
-- IDEMPOTENT: a second run finds every plan in the map and changes nothing.
--
-- ROLLBACK (removes the six plans, also if an admin changed their percents):
--   update public.platform_settings
--      set value = value - array['lawyer-pro', 'firm-basic', 'lawyer-bundle', 'firm-enterprise', 'lib-annual', 'lawyer-founder-2026']
--    where key = 'annual_topup_discount_pct';
-- =============================================================================

begin;

do $$
declare
  c_pros constant jsonb := '{"lawyer-pro": {"topup-500": 5, "topup-1000": 5, "topup-2500": 5, "topup-5000": 5, "topup-10000": 5}, "firm-basic": {"topup-500": 10, "topup-1000": 10, "topup-2500": 10, "topup-5000": 10, "topup-10000": 10}, "lawyer-bundle": {"topup-500": 15, "topup-1000": 15, "topup-2500": 15, "topup-5000": 15, "topup-10000": 15}, "firm-enterprise": {"topup-500": 15, "topup-1000": 15, "topup-2500": 15, "topup-5000": 15, "topup-10000": 15}, "lib-annual": {"topup-500": 10, "topup-1000": 10, "topup-2500": 10, "topup-5000": 10, "topup-10000": 10}, "lawyer-founder-2026": {"topup-500": 10, "topup-1000": 10, "topup-2500": 10, "topup-5000": 10, "topup-10000": 10}}'::jsonb;
  c_desc constant text := 'خصم المشترك السنوي على سعر حزمة الشحن قبل الضريبة مع نقاط المكافأة، بالباقة ثم الحزمة (عدد صحيح 0–50، وما لا يُذكر = بلا خصم) — قرار المالك 16 و19 ديسمبر 2026 (20270117_10 و20270121_20)';
  v_old jsonb;
begin
  insert into public.platform_settings (key, value, description)
    values ('annual_topup_discount_pct', '{"ind-ai": {"topup-100": 5, "topup-250": 15}}'::jsonb || c_pros, c_desc)
  on conflict (key) do nothing;

  select s.value into strict v_old from public.platform_settings s where s.key = 'annual_topup_discount_pct' for update;
  if pg_catalog.jsonb_typeof(v_old) is distinct from 'object' then
    raise notice 'r32_yearly_topup_pros: the setting is not an object (%): left as it is', v_old;
  elsif v_old = '{}'::jsonb then
    raise notice 'r32_yearly_topup_pros: the yearly discount is switched off for everyone ({}): left as it is';
  elsif not v_old @> (c_pros || v_old) then
    -- the right side of || wins: a plan already there keeps the admin's numbers
    update public.platform_settings s set value = c_pros || v_old, description = c_desc where s.key = 'annual_topup_discount_pct';
  end if;
end $$;

do $verify$
declare
  v jsonb := (select s.value from public.platform_settings s where s.key = 'annual_topup_discount_pct');
begin
  if v is null then raise exception 'r32_yearly_topup_pros verify: the setting is missing'; end if;
  if pg_catalog.jsonb_typeof(v) = 'object' and v <> '{}'::jsonb
     and not v ?& array['lawyer-pro', 'firm-basic', 'lawyer-bundle', 'firm-enterprise', 'lib-annual', 'lawyer-founder-2026'] then
    raise exception 'r32_yearly_topup_pros verify: a plan is missing from %', v;
  end if;
  raise notice 'r32_yearly_topup_pros verify: OK (%)', v;
end $verify$;

commit;

select 'r32: the yearly discount on the professional point packs (20270121_20)' as migration, true as ok;
