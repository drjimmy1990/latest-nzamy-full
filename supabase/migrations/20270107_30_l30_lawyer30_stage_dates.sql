-- =============================================================================
-- Migration: 20270107_30_l30_lawyer30_stage_dates.sql   (verify id: l30_laws_offer_dates)
-- =============================================================================
-- PURPOSE (owner package v3 of 11 Dec 2026, file 08 «قرارات الأولوية الحاكمة»,
-- item 5): LAWYER30 / the /laws-offer stages on the owner's new dates.
--
--   free     until 31 Dec 2026 inclusive — the exclusive end 2027-01-01 00:00 +03
--   paid150  from 1 Jan 2027 — with NO end while the 300 date is not decided
--   paid300  only once an admin sets its start (laws_offer_set_stage_dates)
--
-- Everything else stays as 20261229_10 made it: activation waits for the
-- licence approval, one claim per lawyer, a photo upload is not an approval
-- (the redeem / paid-check / paid-grant functions are NOT re-created here).
--
-- Today in production (read by the lead, 11 Dec): laws_offer_stage1_starts_at =
-- "2026-12-09T21:00:00Z" (10 Dec 00:00 Riyadh); the l28 stages are durations
-- (free until start + 240 h = 20 Dec 00:00, paid150 until + 960 h = 19 Jan,
-- then paid300); library_30d_launch_v3.ends_at = 2026-12-19 21:00Z (20 Dec
-- 00:00 Riyadh), is_active true. Without this file the free stage ends 20 Dec.
--
--   1. public.laws_offer_stage_between(p_start, p_stage2, p_stage3, p_at) →
--      text, pure — the SQL twin of lawsOfferStageBetween
--      (src/lib/campaigns/lawsOfferStage.ts; the same rows in
--      src/app/l30-lawyer30-dates.test.ts): null start → 'legacy'; before
--      coalesce(p_stage2, p_start + 240 h) → 'free' (also before the start);
--      from a NOT NULL p_stage3 → 'paid300'; else 'paid150'.
--   2. public.laws_offer_stage2_start() / laws_offer_stage3_start() — the two
--      new keys read like laws_offer_stage1_start (an ISO instant with a zone,
--      else null):
--        laws_offer_stage2_starts_at  the paid150 start = the free end
--        laws_offer_stage3_starts_at  the paid300 start; JSON null = not set
--   3. public.laws_offer_stage(p_at default now()) — SAME name, signature and
--      privileges; its body now reads the three keys through (1). Every SQL
--      caller (the redeem function's paid-stage guard and its claim, the paid
--      check, the paid grant, the backfills) follows it unchanged.
--      public.laws_offer_stage_at (the l28 durations) is left as it is; no
--      caller reads it any more.
--   4. public.laws_offer_set_stage1_start(p_start, p_force) — SAME signature;
--      the LAWYER30 row now moves to the FREE END (the stored paid150 start,
--      start + 240 h only while none is stored), so the documented repair
--      call never cuts the free stage back to start + 10 days. A start at or
--      after the stored paid150 start is refused. Its answer's
--      paid150_ends_at is the stored paid300 start (null = not set).
--   5. public.laws_offer_set_stage_dates(p_stage2, p_stage3, p_force default
--      false) → jsonb — the admin switch for the two instants (service_role /
--      supabase_admin only). Both are stated on every call (p_stage3 null =
--      not decided). Refused: no stage-1 start; p_stage2 null, not after the
--      stage-1 start, or outside 2026–2029; p_stage3 not after p_stage2; a NEW
--      p_stage2 / p_stage3 not in the future unless p_force (a typo must not
--      end the free stage, or start the 300 one, for everyone now —
--      re-asserting the stored value is never refused). In ONE transaction it
--      writes both keys and moves the LAWYER30 row's end to p_stage2.
--   6. The owner's decision: laws_offer_stage2_starts_at =
--      "2026-12-31T21:00:00.000000Z" (1 Jan 2027 00:00 Riyadh) and
--      laws_offer_stage3_starts_at = null — each written ONLY when its key is
--      absent (a re-run never overwrites an admin's later date); the LAWYER30
--      row's end moves 2026-12-20 00:00+03 → 2027-01-01 00:00+03 ONLY if it
--      still ends 2026-12-20 00:00+03 (today's value). Its start, is_active
--      and every other column are untouched.
--   7. privileges; 8. a raising self-check (the twin rows, the bodies, the
--      stored state, the privileges).
--
-- Not touched: coupons (LAWYER30 is not a coupons row — campaignCodeClash
-- refuses one), the claims, the grants, the redemptions, any price.
--
-- HOW TO RUN — right AFTER the code deploy, both before 2026-12-20 00:00 Riyadh.
-- (The new code without these keys behaves as today until 20 Dec — the free
-- end falls back to start + 240 h — and then never moves to 300 by itself.
-- The old code with this file would still name 19 Dec on /laws-offer while the
-- row and the SQL say 31 Dec. If only one can land before 20 Dec, run THIS.)
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270107_30_l30_lawyer30_stage_dates.sql
--   Expect: NOTICE  20270107_30: keys written: 2 … LAWYER30 row moved …: 1
--           NOTICE  l30_laws_offer_dates verify: OK … and a row with `t`.
--   Rows changed: platform_settings + 2 (new keys), verified_library_trial_campaign 1 (ends_at); 0 / 0 on a re-run.
--   Then _verify.sql: l21_lawyer30_open, l24_offer, l28_laws_offer and l30_laws_offer_dates read t.
--
-- LATER (when the owner decides the 300 date), e.g. 1 Feb 2027 00:00 Riyadh:
--   select public.laws_offer_set_stage_dates('2027-01-01 00:00:00+03', '2027-02-01 00:00:00+03');
--
-- RE-RUN HAZARD: never re-run 20261229_10 after this file — it puts back the
--   l28 bodies of laws_offer_stage (free 10 days, 150 for 30 days, then 300
--   AUTOMATICALLY) and of the stage-1 setter (row to start + 240 h); _verify
--   l30 turns f. If it happens, re-run THIS file (its keys are kept; if the
--   old setter was called, the row is moved back only from 20 Dec 00:00 —
--   otherwise repair with laws_offer_set_stage_dates(<stored dates>)).
--
-- Docker proof: supabase/tests/rls/l30_laws_offer_dates.test.sql (chain in its header).
--
-- ROLLBACK (only on the owner's word — back to the l28 durations):
--   delete from public.platform_settings where key in ('laws_offer_stage2_starts_at', 'laws_offer_stage3_starts_at');
--   update public.verified_library_trial_campaign set ends_at = '2026-12-20 00:00:00+03'
--    where slug = 'library_30d_launch_v3' and ends_at = '2027-01-01 00:00:00+03';
--   re-run 20261229_10 (its laws_offer_stage and setter bodies), then
--   drop function if exists public.laws_offer_set_stage_dates(timestamptz, timestamptz, boolean),
--     public.laws_offer_stage3_start(), public.laws_offer_stage2_start(),
--     public.laws_offer_stage_between(timestamptz, timestamptz, timestamptz, timestamptz);
--   notify pgrst, 'reload schema';
-- =============================================================================

SET search_path = public, extensions;

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regprocedure('public.laws_offer_stage(timestamp with time zone)') is null
     or to_regprocedure('public.laws_offer_stage1_start()') is null
     or to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone, boolean)') is null
     or to_regclass('public.laws_offer_claims') is null then
    raise exception '20270107_30: run 20261229_10_l28_laws_offer_stages.sql first';
  end if;
  if to_regclass('public.platform_settings') is null or to_regclass('public.verified_library_trial_campaign') is null
     or to_regclass('public.library_trial_coupon_redemptions') is null then
    raise exception '20270107_30: public.platform_settings / verified_library_trial_campaign / library_trial_coupon_redemptions are missing';
  end if;
end
$pre$;

-- ── 1. the stage from explicit instants (SQL twin of lawsOfferStageBetween) ──
create or replace function public.laws_offer_stage_between(p_start timestamptz, p_stage2 timestamptz, p_stage3 timestamptz, p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_start is null or p_at is null then 'legacy'
    when p_at < coalesce(p_stage2, p_start + 240 * interval '1 hour') then 'free'
    when p_stage3 is not null and p_at >= p_stage3 then 'paid300'
    else 'paid150'
  end
$$;

comment on function public.laws_offer_stage_between(timestamptz, timestamptz, timestamptz, timestamptz) is
  'l30 (20270107_30): the /laws-offer stage at p_at — legacy (no stage-1 start) | free (before the paid150 start p_stage2, or start + 240 h while it is null; also before the start) | paid300 (from p_stage3, only when it is set) | paid150. Twin of lawsOfferStageBetween in src/lib/campaigns/lawsOfferStage.ts.';

-- ── 2. the two new keys ──────────────────────────────────────────────────────
create or replace function public.laws_offer_stage2_start()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  t text;
begin
  select ps.value into v from public.platform_settings ps where ps.key = 'laws_offer_stage2_starts_at';
  if v is null or pg_catalog.jsonb_typeof(v) <> 'string' then
    return null;
  end if;
  t := pg_catalog.btrim(v #>> '{}');
  -- an ISO instant WITH a zone only (the setter writes UTC «…Z»); anything else is unset
  if t !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$' then
    return null;
  end if;
  return t::timestamptz;
exception when others then
  return null;
end
$$;

comment on function public.laws_offer_stage2_start() is
  'l30 (20270107_30): platform_settings.laws_offer_stage2_starts_at — the paid150 start, which is the free stage''s exclusive end — as a timestamptz, or null (absent / not an ISO instant with a zone → the free stage ends start + 240 h).';

create or replace function public.laws_offer_stage3_start()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  t text;
begin
  select ps.value into v from public.platform_settings ps where ps.key = 'laws_offer_stage3_starts_at';
  if v is null or pg_catalog.jsonb_typeof(v) <> 'string' then
    return null;
  end if;
  t := pg_catalog.btrim(v #>> '{}');
  if t !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$' then
    return null;
  end if;
  return t::timestamptz;
exception when others then
  return null;
end
$$;

comment on function public.laws_offer_stage3_start() is
  'l30 (20270107_30): platform_settings.laws_offer_stage3_starts_at — the paid300 start — as a timestamptz, or null (JSON null = not decided, absent, unreadable → paid150 has no end; never an automatic 300).';

-- ── 3. the stage: same name and signature, now from the three keys ──────────
create or replace function public.laws_offer_stage(p_at timestamptz default now())
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.laws_offer_stage_between(public.laws_offer_stage1_start(), public.laws_offer_stage2_start(), public.laws_offer_stage3_start(), p_at)
$$;

comment on function public.laws_offer_stage(timestamptz) is
  'l28 (20261229_10), l30 (20270107_30): the /laws-offer stage at p_at from the three stored instants — laws_offer_stage_between(laws_offer_stage1_start(), laws_offer_stage2_start(), laws_offer_stage3_start(), p_at).';

-- ── 4. the stage-1 setter: same signature; the row follows the FREE END ─────
create or replace function public.laws_offer_set_stage1_start(p_start timestamptz, p_force boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_value  jsonb;
  v_end    timestamptz;
  n_key    int;
  n_row    int;
  n_claims int;
  c        record;
begin
  if p_start is null then
    raise exception 'laws_offer_set_stage1_start: the start is required' using errcode = '22023';
  end if;
  if p_start < '2026-01-01 00:00:00+03'::timestamptz or p_start > '2030-01-01 00:00:00+03'::timestamptz then
    raise exception 'laws_offer_set_stage1_start: % is outside 2026–2029 — check the date', p_start using errcode = '22023';
  end if;
  -- fix round 1 (review M1): a typo must not end the free month for everyone
  if p_start > now() + interval '60 days' then
    raise exception 'laws_offer_set_stage1_start: % is more than 60 days ahead — check the date', p_start using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('laws_offer_stage1', 0));
  -- l30 (20270107_30): the free stage ends at the stored paid150 start; start + 240 h only while none is stored
  if public.laws_offer_stage2_start() <= p_start then
    raise exception 'laws_offer_set_stage1_start: % is not before the paid150 start % — check the date, or move the paid150 start first (laws_offer_set_stage_dates)',
      p_start, public.laws_offer_stage2_start() using errcode = '22023';
  end if;
  v_end := coalesce(public.laws_offer_stage2_start(), p_start + 240 * interval '1 hour');
  if v_end <= now() and not coalesce(p_force, false)
     and public.laws_offer_stage1_start() is distinct from p_start then
    raise exception 'laws_offer_set_stage1_start: the free stage of % is already over (it ended %) — check the date, or pass p_force => true on purpose',
      p_start, v_end using errcode = '22023';
  end if;
  v_value := pg_catalog.to_jsonb(pg_catalog.to_char(p_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));

  insert into public.platform_settings (key, value, description)
  values ('laws_offer_stage1_starts_at', v_value,
          'l28 (20261229_10, l30 20270107_30): the /laws-offer stage-1 start (ISO, UTC). Empty = legacy. Written ONLY by laws_offer_set_stage1_start, which also moves the LAWYER30 row to the free end: the paid150 start (laws_offer_stage2_starts_at), or start + 10 days while none is set.')
  on conflict (key) do update
     set value = excluded.value, description = excluded.description
   where public.platform_settings.value is distinct from excluded.value;
  get diagnostics n_key = row_count;

  -- the free stage = the LAWYER30 row's window; today's open claims are never closed (least start)
  update public.verified_library_trial_campaign vc
     set starts_at = least(vc.starts_at, p_start), ends_at = v_end
   where vc.slug = 'library_30d_launch_v3'
     and (vc.starts_at is distinct from least(vc.starts_at, p_start) or vc.ends_at is distinct from v_end);
  get diagnostics n_row = row_count;

  insert into public.laws_offer_claims (user_id, stage, redemption_id, created_at)
  select distinct on (r.user_id) r.user_id, public.laws_offer_stage(r.redeemed_at), r.id, r.redeemed_at
    from public.library_trial_coupon_redemptions r
   order by r.user_id, r.redeemed_at
  on conflict (user_id) do nothing;
  get diagnostics n_claims = row_count;

  select vc.is_active, vc.starts_at, vc.ends_at into c
    from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3';
  raise notice 'laws_offer_set_stage1_start: start % — key changed: %, LAWYER30 rows changed: % (now active=% % → %), claims backfilled: %, stage now: %',
    p_start, n_key, n_row, c.is_active, c.starts_at, c.ends_at, n_claims, public.laws_offer_stage(now());

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'start', p_start,
    'free_ends_at', v_end,
    'paid150_ends_at', public.laws_offer_stage3_start(),
    'key_changed', n_key > 0,
    'campaign_rows_changed', n_row,
    'campaign', case when c.starts_at is null then null
                     else pg_catalog.jsonb_build_object('is_active', c.is_active, 'starts_at', c.starts_at, 'ends_at', c.ends_at) end,
    'claims_backfilled', n_claims,
    'stage_now', public.laws_offer_stage(now()));
end
$$;

comment on function public.laws_offer_set_stage1_start(timestamptz, boolean) is
  'l28 (20261229_10), l30 (20270107_30): the admin switch of the /laws-offer stage-1 start — stores platform_settings.laws_offer_stage1_starts_at AND moves the LAWYER30 row (library_30d_launch_v3) to [least(its start, p_start), the free end) in one transaction — the free end is the stored paid150 start, or p_start + 240 h while none is stored (is_active untouched) — then backfills laws_offer_claims. A second identical call changes nothing. Refuses a NEW start whose free stage is over unless p_force, any start more than 60 days ahead, and a start at or after the stored paid150 start. service_role / supabase_admin only.';

-- ── 5. the admin switch for the paid150 / paid300 starts ────────────────────
create or replace function public.laws_offer_set_stage_dates(p_stage2 timestamptz, p_stage3 timestamptz, p_force boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_start timestamptz;
  v_v2    jsonb;
  v_v3    jsonb;
  n       int;
  n_keys  int := 0;
  n_row   int;
  c       record;
begin
  v_start := public.laws_offer_stage1_start();
  if v_start is null then
    raise exception 'laws_offer_set_stage_dates: the stage-1 start is not set — run laws_offer_set_stage1_start first' using errcode = '22023';
  end if;
  if p_stage2 is null then
    raise exception 'laws_offer_set_stage_dates: the paid150 start (the free end) is required' using errcode = '22023';
  end if;
  if p_stage2 < '2026-01-01 00:00:00+03'::timestamptz or p_stage2 > '2030-01-01 00:00:00+03'::timestamptz
     or p_stage3 < '2026-01-01 00:00:00+03'::timestamptz or p_stage3 > '2030-01-01 00:00:00+03'::timestamptz then
    raise exception 'laws_offer_set_stage_dates: % / % is outside 2026–2029 — check the dates', p_stage2, p_stage3 using errcode = '22023';
  end if;
  if p_stage2 <= v_start then
    raise exception 'laws_offer_set_stage_dates: the paid150 start % is not after the stage-1 start % — check the date', p_stage2, v_start using errcode = '22023';
  end if;
  if p_stage3 is not null and p_stage3 <= p_stage2 then
    raise exception 'laws_offer_set_stage_dates: the paid300 start % must be after the paid150 start % (or null: not decided)', p_stage3, p_stage2 using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('laws_offer_stage1', 0));
  -- a typo must not end the free stage, or start the 300 one, for everyone NOW; re-asserting the stored value is never refused
  if p_stage2 <= now() and not coalesce(p_force, false) and public.laws_offer_stage2_start() is distinct from p_stage2 then
    raise exception 'laws_offer_set_stage_dates: the paid150 start % is not in the future — it would end the free stage now; check the date, or pass p_force => true on purpose',
      p_stage2 using errcode = '22023';
  end if;
  if p_stage3 is not null and p_stage3 <= now() and not coalesce(p_force, false) and public.laws_offer_stage3_start() is distinct from p_stage3 then
    raise exception 'laws_offer_set_stage_dates: the paid300 start % is not in the future — it would start the 300 stage now; check the date, or pass p_force => true on purpose',
      p_stage3 using errcode = '22023';
  end if;

  v_v2 := pg_catalog.to_jsonb(pg_catalog.to_char(p_stage2 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
  v_v3 := case when p_stage3 is null then 'null'::jsonb
               else pg_catalog.to_jsonb(pg_catalog.to_char(p_stage3 at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')) end;

  insert into public.platform_settings (key, value, description)
  values ('laws_offer_stage2_starts_at', v_v2,
          'l30 (20270107_30): the /laws-offer paid150 start = the free stage''s exclusive end (ISO, UTC). Written ONLY by laws_offer_set_stage_dates (and once by 20270107_30), which also moves the LAWYER30 row''s end to it.')
  on conflict (key) do update
     set value = excluded.value, description = excluded.description
   where public.platform_settings.value is distinct from excluded.value;
  get diagnostics n = row_count;
  n_keys := n_keys + n;
  insert into public.platform_settings (key, value, description)
  values ('laws_offer_stage3_starts_at', v_v3,
          'l30 (20270107_30): the /laws-offer paid300 start (ISO, UTC), or JSON null while the owner has not decided it — paid150 then has no end. Written ONLY by laws_offer_set_stage_dates (and once by 20270107_30).')
  on conflict (key) do update
     set value = excluded.value, description = excluded.description
   where public.platform_settings.value is distinct from excluded.value;
  get diagnostics n = row_count;
  n_keys := n_keys + n;

  -- the free stage = the LAWYER30 row's window: it ends with the free stage
  update public.verified_library_trial_campaign vc
     set ends_at = p_stage2
   where vc.slug = 'library_30d_launch_v3'
     and vc.ends_at is distinct from p_stage2;
  get diagnostics n_row = row_count;

  select vc.is_active, vc.starts_at, vc.ends_at into c
    from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3';
  raise notice 'laws_offer_set_stage_dates: free until % (paid150 from then), paid300 from % — keys changed: %, LAWYER30 rows changed: % (now active=% % → %), stage now: %',
    p_stage2, coalesce(p_stage3::text, 'not set'), n_keys, n_row, c.is_active, c.starts_at, c.ends_at, public.laws_offer_stage(now());

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'stage1_starts_at', v_start,
    'free_ends_at', p_stage2,
    'paid150_starts_at', p_stage2,
    'paid300_starts_at', p_stage3,
    'keys_changed', n_keys,
    'campaign_rows_changed', n_row,
    'campaign', case when c.starts_at is null then null
                     else pg_catalog.jsonb_build_object('is_active', c.is_active, 'starts_at', c.starts_at, 'ends_at', c.ends_at) end,
    'stage_now', public.laws_offer_stage(now()));
end
$$;

comment on function public.laws_offer_set_stage_dates(timestamptz, timestamptz, boolean) is
  'l30 (20270107_30): the admin switch of the /laws-offer paid150 start (= the free end) and paid300 start (null = not decided: paid150 has no end) — writes platform_settings.laws_offer_stage2_starts_at / laws_offer_stage3_starts_at AND moves the LAWYER30 row''s end (library_30d_launch_v3) to the paid150 start, in one transaction. Both are stated on every call. Refuses: no stage-1 start; a paid150 start null, not after the stage-1 start or outside 2026–2029; a paid300 start not after the paid150 start; a NEW start not in the future unless p_force. A second identical call changes nothing. service_role / supabase_admin only.';

-- ── 6. the owner's decision of 11 Dec 2026: written once, the row from today's end only ──
do $data$
declare
  v_free_end constant timestamptz := '2027-01-01 00:00:00+03';
  v_old_end  constant timestamptz := '2026-12-20 00:00:00+03';
  n      int;
  n_keys int := 0;
  n_row  int;
begin
  insert into public.platform_settings (key, value, description)
  values ('laws_offer_stage2_starts_at', pg_catalog.to_jsonb(pg_catalog.to_char(v_free_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')),
          'l30 (20270107_30): the /laws-offer paid150 start = the free stage''s exclusive end (ISO, UTC). Written ONLY by laws_offer_set_stage_dates (and once by 20270107_30), which also moves the LAWYER30 row''s end to it.')
  on conflict (key) do nothing;
  get diagnostics n = row_count;
  n_keys := n_keys + n;
  insert into public.platform_settings (key, value, description)
  values ('laws_offer_stage3_starts_at', 'null'::jsonb,
          'l30 (20270107_30): the /laws-offer paid300 start (ISO, UTC), or JSON null while the owner has not decided it — paid150 then has no end. Written ONLY by laws_offer_set_stage_dates (and once by 20270107_30).')
  on conflict (key) do nothing;
  get diagnostics n = row_count;
  n_keys := n_keys + n;

  update public.verified_library_trial_campaign c
     set ends_at = v_free_end
   where c.slug = 'library_30d_launch_v3'
     and c.ends_at = v_old_end;
  get diagnostics n_row = row_count;

  raise notice '20270107_30: keys written: % (0 on a re-run), LAWYER30 row moved from 2026-12-20 00:00+03 to 2027-01-01 00:00+03: % (0 on a re-run)', n_keys, n_row;
end
$data$;

-- ── 7. privileges ────────────────────────────────────────────────────────────
do $priv$
declare
  f text;
begin
  foreach f in array array[
    'public.laws_offer_stage2_start()',
    'public.laws_offer_stage3_start()',
    'public.laws_offer_stage(timestamp with time zone)',
    'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)',
    'public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'supabase_admin') then
      execute format('grant execute on function %s to supabase_admin', f);
    end if;
  end loop;
  -- the pure twin reads nothing: anyone may call it (as laws_offer_stage_at)
  execute 'grant execute on function public.laws_offer_stage_between(timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone) to service_role';
end
$priv$;

-- ── 8. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  missing  text := '';
  s timestamptz := '2026-12-10 00:00:00+03';
  e timestamptz := '2027-01-01 00:00:00+03';
  p timestamptz := '2027-02-01 00:00:00+03';
  n timestamptz := null;
  r        record;
  c        record;
  v_start  timestamptz;
  v_stage2 timestamptz;
  v_stage3 timestamptz;
  v_end    timestamptz;
  f        text;
begin
  set local search_path = '';
  -- the twin rows (lawsOfferStageBetween is held to the same rows by src/app/l30-lawyer30-dates.test.ts)
  for r in select * from (values
      (n, e, n, timestamptz '2026-12-25 00:00:00+03', 'legacy'),
      (s, e, n, timestamptz '2026-12-07 12:00:00+03', 'free'),
      (s, e, n, timestamptz '2026-12-20 00:00:00+03', 'free'),
      (s, e, n, timestamptz '2026-12-25 00:00:00+03', 'free'),
      (s, e, n, timestamptz '2026-12-31 23:59:59.999+03', 'free'),
      (s, e, n, timestamptz '2027-01-01 00:00:00+03', 'paid150'),
      (s, e, n, timestamptz '2027-01-05 00:00:00+03', 'paid150'),
      (s, e, n, timestamptz '2027-06-01 00:00:00+03', 'paid150'),
      (s, e, n, timestamptz '2031-01-01 00:00:00+03', 'paid150'),
      (s, e, p, timestamptz '2027-01-31 23:59:59.999+03', 'paid150'),
      (s, e, p, timestamptz '2027-02-01 00:00:00+03', 'paid300'),
      (s, e, p, timestamptz '2027-02-02 00:00:00+03', 'paid300'),
      (s, n, n, timestamptz '2026-12-19 23:59:59.999+03', 'free'),
      (s, n, n, timestamptz '2026-12-20 00:00:00+03', 'paid150'),
      (s, n, n, timestamptz '2027-01-19 00:00:00+03', 'paid150')) v(st, s2, s3, at, want) loop
    if public.laws_offer_stage_between(r.st, r.s2, r.s3, r.at) is distinct from r.want then
      missing := missing || format(' stage_between(%s, %s, %s, %s) = %s, want %s;',
                                   r.st, r.s2, r.s3, r.at, public.laws_offer_stage_between(r.st, r.s2, r.s3, r.at), r.want);
    end if;
  end loop;

  -- the bodies: the stage reads the three keys; the stage-1 setter keeps the free end;
  -- the redeem function's paid-stage guard still asks laws_offer_stage (not re-created here)
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.laws_offer_stage(timestamp with time zone)'::pg_catalog.regprocedure),
       'laws_offer_stage_between') = 0 then
    missing := missing || ' laws_offer_stage does not read the paid150 / paid300 starts (20261229_10 re-run after this file?);';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.laws_offer_set_stage1_start(timestamp with time zone, boolean)'::pg_catalog.regprocedure),
       'laws_offer_stage2_start') = 0 then
    missing := missing || ' laws_offer_set_stage1_start still moves the LAWYER30 row to start + 240 h;';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'::pg_catalog.regprocedure),
       'public.laws_offer_stage(now()) in (''paid150'', ''paid300'')') = 0 then
    missing := missing || ' the redeem function no longer asks laws_offer_stage in the paid stages;';
  end if;

  -- the stored state: both keys there and readable, in order, and the LAWYER30 row ends at the free end
  v_start  := public.laws_offer_stage1_start();
  v_stage2 := public.laws_offer_stage2_start();
  v_stage3 := public.laws_offer_stage3_start();
  if v_stage2 is null then
    missing := missing || ' laws_offer_stage2_starts_at is missing or not an ISO instant;';
  end if;
  if not exists (select 1 from public.platform_settings ps
                  where ps.key = 'laws_offer_stage3_starts_at'
                    and (pg_catalog.jsonb_typeof(ps.value) = 'null' or v_stage3 is not null)) then
    missing := missing || ' laws_offer_stage3_starts_at is missing or neither null nor an ISO instant;';
  end if;
  if v_stage3 is not null and v_stage2 is not null and v_stage3 <= v_stage2 then
    missing := missing || format(' the paid300 start %s is not after the paid150 start %s;', v_stage3, v_stage2);
  end if;
  if v_start is not null then
    if v_stage2 <= v_start then
      missing := missing || format(' the paid150 start %s is not after the stage-1 start %s;', v_stage2, v_start);
    end if;
    -- the row is data an admin can put right with the new setter, so a mismatch WARNS (and
    -- _verify l30 reads f) instead of rolling the functions back with it
    v_end := coalesce(v_stage2, v_start + 240 * interval '1 hour');
    select vc.ends_at into c from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3';
    if not found then
      raise warning 'l30_laws_offer_dates: the LAWYER30 row (library_30d_launch_v3) is missing — nothing to move';
    elsif c.ends_at is distinct from v_end then
      raise warning '%', format('l30_laws_offer_dates: the LAWYER30 row ends %s, not at the free end %s (only a row still ending 2026-12-20 00:00+03 is moved) — look at it, then: select public.laws_offer_set_stage_dates(%L, %L);',
        c.ends_at, v_end, v_stage2, v_stage3);
    end if;
  end if;

  -- the new functions: SECURITY DEFINER, empty search_path, service role only
  foreach f in array array[
    'public.laws_offer_stage2_start()',
    'public.laws_offer_stage3_start()',
    'public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)'] loop
    if not exists (select 1 from pg_catalog.pg_proc pp
                    where pp.oid = f::pg_catalog.regprocedure and pp.prosecdef and pp.proconfig @> array['search_path=""'])
       or pg_catalog.has_function_privilege('anon', f, 'EXECUTE')
       or pg_catalog.has_function_privilege('authenticated', f, 'EXECUTE')
       or not pg_catalog.has_function_privilege('service_role', f, 'EXECUTE') then
      missing := missing || format(' %s is not definer / empty search_path / service role only;', f);
    end if;
  end loop;
  if pg_catalog.has_function_privilege('authenticated', 'public.laws_offer_stage(timestamp with time zone)', 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', 'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)', 'EXECUTE') then
    missing := missing || ' laws_offer_stage / the stage-1 setter is callable by a session;';
  end if;

  if missing <> '' then
    raise exception 'l30_laws_offer_dates verify:%', missing;
  end if;
  raise notice 'l30_laws_offer_dates verify: OK — stage-1 start %, free until % (paid150 from then), paid300 %; stage now %, on 2026-12-25 %, on 2027-01-05 %, on 2027-06-01 %',
    v_start, v_stage2, coalesce(v_stage3::text, 'not set (no automatic 300)'), public.laws_offer_stage(now()),
    public.laws_offer_stage('2026-12-25 00:00:00+03'::timestamptz), public.laws_offer_stage('2027-01-05 00:00:00+03'::timestamptz),
    public.laws_offer_stage('2027-06-01 00:00:00+03'::timestamptz);
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20270107_30 l30 LAWYER30 dates (free until 31 Dec 2026, 150 from 1 Jan 2027, no automatic 300)' as migration,
       to_regprocedure('public.laws_offer_stage_between(timestamp with time zone, timestamp with time zone, timestamp with time zone, timestamp with time zone)') is not null
       and to_regprocedure('public.laws_offer_set_stage_dates(timestamp with time zone, timestamp with time zone, boolean)') is not null
       and exists (select 1 from public.platform_settings where key = 'laws_offer_stage2_starts_at') as ok;
