-- =============================================================================
-- Migration: 20261223_40_l23_reviews_auto_moderation.sql   (verify id: l23_reviews)
-- =============================================================================
-- PURPOSE (owner replies of 1 Dec 2026, file 01 §٧ «س٢٦م»; batch l23 «reviews»)
--
--   «مراجعة واعتماد آلي للتقييمات الموثّقة»: a verified lawyer's platform
--   review (public.platform_reviews, 20261220_41) is checked before it is
--   published. A clean, clear review is approved and published at once (the
--   owner is told at once and can hide it with one press); a review with
--   abuse, a phone number, a link or a hint of spam stays pending for the
--   moderators (super_admin and partner_ops, reviews.moderate).
--
--   The CHECK itself runs in the application (POST /api/v1/platform-reviews:
--   fixed rules first, then one AI classification; any doubt, error, timeout
--   or missing key = held). This file only stores its outcome, bound to the
--   exact text that was checked, exactly like the admin path (20261220_41,
--   l21 fixer money L3).
--
-- WHAT CHANGES
--   public.platform_reviews + 4 columns (never readable by a signed-in user —
--   the column grant of 20261220_41 lists the readable columns one by one):
--     moderation_source  'auto' | 'manual' | NULL — who made the current
--                        approve / reject decision (NULL while pending);
--     auto_verdict       'approved' | 'held' | NULL — what the automatic check
--                        decided for the current text;
--     auto_reason        the check's reason codes (≤ 300), e.g. 'phone,url',
--                        'ai_spam', 'ai_clean' — the admin page names them;
--     auto_checked_at    when the check ran.
--   platform_review_submit — re-created from its 20261220_41 body: a
--     resubmission also clears the four columns, and the answer carries the
--     row's updated_at (the token the automatic decision binds to).
--   platform_review_moderate — re-created from its 20261220_41 body: unchanged
--     rules (still bound to `updated_at = p_seen_at`; no status predicate, so
--     «إخفاء» = reject on an approved row works), plus moderation_source =
--     'manual'. The auto_* columns stay as the record of the check.
--   NEW platform_review_auto_approve(review, seen_at, reason) → 'approved' |
--     'changed' | 'not_found' | 'switched_off'. Only a PENDING row whose
--     updated_at is still the one checked, whose author is still a verified
--     lawyer, and only while feature_flags.reviews_auto_moderation is not
--     false. moderated_by stays NULL (no person decided), moderated_at = now()
--     (the public list orders by it), moderation_source = 'auto'.
--   NEW platform_review_auto_hold(review, seen_at, reason) → 'held' |
--     'changed' | 'not_found'. Records why a pending row was held; it stays
--     pending and its updated_at is NOT touched (the text did not change, so a
--     moderator's open page stays valid).
--   Both: SECURITY DEFINER, search_path '', EXECUTE for service_role only.
--
-- RUN: BEFORE the deploy (needs 20261220_41). Until it runs, the new code
--   finds no updated_at in the submit answer and leaves every review pending,
--   as today.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261223_40_l23_reviews_auto_moderation.sql
-- Expected: NOTICE «l23_reviews verify: OK …», then one row (migration, ok = t,
--   true). Rows changed: none (4 empty columns on the existing rows).
--
-- ROLLBACK (manual; the old code ignores the columns):
--   drop function if exists public.platform_review_auto_approve(uuid, timestamptz, text);
--   drop function if exists public.platform_review_auto_hold(uuid, timestamptz, text);
--   then re-run 20261220_41 (its submit / moderate bodies), then
--   alter table public.platform_reviews drop column if exists moderation_source,
--     drop column if exists auto_verdict, drop column if exists auto_reason,
--     drop column if exists auto_checked_at;
-- =============================================================================

set lock_timeout = '5s';

begin;

do $pre$
begin
  if to_regclass('public.platform_reviews') is null
     or to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)') is null then
    raise exception '20261223_40: run 20261220_41_platform_reviews.sql first';
  end if;
  if to_regclass('public.platform_settings') is null then
    raise exception '20261223_40: public.platform_settings is missing';
  end if;
end
$pre$;

alter table public.platform_reviews
  add column if not exists moderation_source text,
  add column if not exists auto_verdict      text,
  add column if not exists auto_reason       text,
  add column if not exists auto_checked_at   timestamptz;

do $constraints$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.platform_reviews'::regclass and conname = 'platform_reviews_moderation_source_check') then
    alter table public.platform_reviews add constraint platform_reviews_moderation_source_check
      check (moderation_source is null or moderation_source in ('auto', 'manual'));
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.platform_reviews'::regclass and conname = 'platform_reviews_auto_verdict_check') then
    alter table public.platform_reviews add constraint platform_reviews_auto_verdict_check
      check (auto_verdict is null or auto_verdict in ('approved', 'held'));
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.platform_reviews'::regclass and conname = 'platform_reviews_auto_reason_check') then
    alter table public.platform_reviews add constraint platform_reviews_auto_reason_check
      check (auto_reason is null or char_length(auto_reason) <= 300);
  end if;
end
$constraints$;

comment on column public.platform_reviews.moderation_source is
  'l23 (owner س٢٦م): who made the current decision — auto (the automatic check published it) or manual (a moderator). NULL while pending.';
comment on column public.platform_reviews.auto_verdict is
  'l23 (owner س٢٦م): the automatic check''s outcome for the current text — approved or held (stays pending for a moderator).';
comment on column public.platform_reviews.auto_reason is
  'l23 (owner س٢٦م): the automatic check''s reason codes (phone, url, email, handle, repeated, abuse, ai_*), named in Arabic on /dashboard/admin/reviews.';

-- ── submit (from 20261220_41; + clears the check, + answers updated_at) ────
create or replace function public.platform_review_submit(p_user uuid, p_rating integer, p_body text, p_display_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_name text := nullif(btrim(coalesce(p_display_name, '')), '');
  v_id uuid;
  v_at timestamptz;
begin
  if p_user is null or p_rating is null or p_rating not between 1 and 5
     or char_length(v_body) not between 20 and 600
     or (v_name is not null and char_length(v_name) not between 2 and 60) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if not exists (select 1 from public.profiles p
                   join public.lawyer_profiles lp on lp.user_id = p.id
                  where p.id = p_user and p.user_type = 'lawyer' and lp.verification_status = 'verified') then
    return jsonb_build_object('status', 'not_verified_lawyer');
  end if;

  insert into public.platform_reviews as r (user_id, rating, body, display_name)
  values (p_user, p_rating, v_body, v_name)
  on conflict (user_id) do update
     set rating = excluded.rating, body = excluded.body, display_name = excluded.display_name,
         status = 'pending', moderated_by = null, moderated_at = null, reject_reason = null,
         -- l23 (س٢٦م): a new text is checked again from nothing
         moderation_source = null, auto_verdict = null, auto_reason = null, auto_checked_at = null,
         -- clock_timestamp(): every resubmission gets its own stamp, which the
         -- moderation binds to (l21 fixer, money L3)
         updated_at = clock_timestamp()
  returning r.id, r.updated_at into v_id, v_at;
  -- l23: updated_at is the token the automatic check binds its decision to
  return jsonb_build_object('status', 'submitted', 'id', v_id, 'updated_at', v_at);
end
$fn$;

-- ── moderate (from 20261220_41; + moderation_source = 'manual') ────────────
create or replace function public.platform_review_moderate(p_id uuid, p_actor uuid, p_decision text, p_reason text, p_seen_at timestamptz)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_status text;
begin
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception 'platform_review_moderate: decision must be approve or reject' using errcode = '22023';
  end if;
  if p_seen_at is null then
    raise exception 'platform_review_moderate: seen_at (the updated_at the moderator saw) is required' using errcode = '22023';
  end if;
  v_status := case when p_decision = 'approve' then 'approved' else 'rejected' end;
  -- l21 fixer (money L3): only the text the moderator saw. No status
  -- predicate: «إلغاء النشر / إخفاء» is a reject on an approved row (l23).
  update public.platform_reviews
     set status = v_status, moderated_by = p_actor, moderated_at = now(),
         reject_reason = case when v_status = 'rejected' then left(nullif(btrim(coalesce(p_reason, '')), ''), 300) end,
         -- l23 (س٢٦م): a person decided; auto_verdict / auto_reason stay as the check's record
         moderation_source = 'manual',
         updated_at = now()
   where id = p_id and updated_at = p_seen_at;
  if found then
    return v_status;
  end if;
  if exists (select 1 from public.platform_reviews where id = p_id) then
    return 'changed';
  end if;
  return 'not_found';
end
$fn$;

-- ── auto approve (new) ───────────────────────────────────────────────────────
create or replace function public.platform_review_auto_approve(p_review uuid, p_seen_at timestamptz, p_reason text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
begin
  if p_review is null or p_seen_at is null then
    raise exception 'platform_review_auto_approve: review and seen_at (the updated_at that was checked) are required' using errcode = '22023';
  end if;
  -- the owner's switch: feature_flags.reviews_auto_moderation = false → nothing
  -- is published automatically (a missing key is the default, on)
  if exists (select 1 from public.platform_settings s
              where s.key = 'feature_flags' and s.value -> 'reviews_auto_moderation' = 'false'::jsonb) then
    return 'switched_off';
  end if;
  -- only the text that was checked, only while it is still pending, only while
  -- its author is still a verified lawyer; no person decided → moderated_by NULL
  update public.platform_reviews r
     set status = 'approved', moderated_by = null, moderated_at = now(), reject_reason = null,
         moderation_source = 'auto', auto_verdict = 'approved',
         auto_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300), auto_checked_at = now(),
         updated_at = now()
   where r.id = p_review and r.updated_at = p_seen_at and r.status = 'pending'
     and exists (select 1 from public.profiles p
                   join public.lawyer_profiles lp on lp.user_id = p.id
                  where p.id = r.user_id and p.user_type = 'lawyer' and lp.verification_status = 'verified');
  if found then
    return 'approved';
  end if;
  if exists (select 1 from public.platform_reviews where id = p_review) then
    return 'changed';
  end if;
  return 'not_found';
end
$fn$;

-- ── auto hold (new) ──────────────────────────────────────────────────────────
create or replace function public.platform_review_auto_hold(p_review uuid, p_seen_at timestamptz, p_reason text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
begin
  if p_review is null or p_seen_at is null then
    raise exception 'platform_review_auto_hold: review and seen_at (the updated_at that was checked) are required' using errcode = '22023';
  end if;
  -- stays pending; updated_at untouched (same text, a moderator's page stays valid)
  update public.platform_reviews r
     set auto_verdict = 'held',
         auto_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300), auto_checked_at = now()
   where r.id = p_review and r.updated_at = p_seen_at and r.status = 'pending';
  if found then
    return 'held';
  end if;
  if exists (select 1 from public.platform_reviews where id = p_review) then
    return 'changed';
  end if;
  return 'not_found';
end
$fn$;

comment on function public.platform_review_submit(uuid, integer, text, text) is
  'l21 (owner file 04 §2) + l23: a verified lawyer submits or replaces his platform review (back to pending, the automatic check cleared); answers the row''s updated_at. Service role only.';
comment on function public.platform_review_moderate(uuid, uuid, text, text, timestamptz) is
  'l21 (owner file 04 §2) + l23: a moderator approves or rejects (hides) a platform review — only the text whose updated_at he saw (p_seen_at), else ''changed''; moderation_source = manual. Service role only (the route gates reviews.moderate and audits).';
comment on function public.platform_review_auto_approve(uuid, timestamptz, text) is
  'l23 (owner س٢٦م): publishes a PENDING platform review the automatic check found clean — only the text checked (p_seen_at), only a verified author, only while feature_flags.reviews_auto_moderation is not false; moderated_by NULL, moderation_source auto. Service role only.';
comment on function public.platform_review_auto_hold(uuid, timestamptz, text) is
  'l23 (owner س٢٦م): records why the automatic check held a PENDING platform review for a moderator (it stays pending; updated_at untouched). Service role only.';

do $priv$
declare
  f text;
begin
  foreach f in array array['public.platform_review_submit(uuid, integer, text, text)',
                           'public.platform_review_moderate(uuid, uuid, text, text, timestamptz)',
                           'public.platform_review_auto_approve(uuid, timestamptz, text)',
                           'public.platform_review_auto_hold(uuid, timestamptz, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', f);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', f);
    end if;
  end loop;
end
$priv$;

-- Prod trap (l21, 2026-12-01): supabase_admin's search_path includes auth, so
-- any text the check reads must be read under an empty path.
set local search_path = '';

do $verify$
declare
  missing text := '';
  f text;
  c text;
  src text;
begin
  foreach c in array array['moderation_source', 'auto_verdict', 'auto_reason', 'auto_checked_at'] loop
    if not exists (select 1 from pg_catalog.pg_attribute
                    where attrelid = 'public.platform_reviews'::regclass and attname = c and not attisdropped) then
      missing := missing || format(' platform_reviews.%s is missing;', c);
    elsif exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
          and has_column_privilege('authenticated', 'public.platform_reviews', c, 'SELECT') then
      missing := missing || format(' authenticated can read platform_reviews.%s;', c);
    end if;
  end loop;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.platform_reviews'::regclass
         and conname in ('platform_reviews_moderation_source_check', 'platform_reviews_auto_verdict_check',
                         'platform_reviews_auto_reason_check')) <> 3 then
    missing := missing || ' a check constraint on the new columns is missing;';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
     and (has_table_privilege('authenticated', 'public.platform_reviews', 'INSERT')
          or has_table_privilege('authenticated', 'public.platform_reviews', 'UPDATE')) then
    missing := missing || ' authenticated can write platform_reviews;';
  end if;

  foreach f in array array['public.platform_review_submit(uuid, integer, text, text)',
                           'public.platform_review_moderate(uuid, uuid, text, text, timestamptz)',
                           'public.platform_review_auto_approve(uuid, timestamptz, text)',
                           'public.platform_review_auto_hold(uuid, timestamptz, text)'] loop
    if to_regprocedure(f) is null then
      missing := missing || format(' %s is missing;', f);
    elsif not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                         where oid = to_regprocedure(f)), false) then
      missing := missing || format(' %s is not SECURITY DEFINER with search_path = '''';', f);
    elsif (exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') and has_function_privilege('anon', f, 'EXECUTE'))
       or (exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') and has_function_privilege('authenticated', f, 'EXECUTE')) then
      missing := missing || format(' %s is callable by anon / authenticated;', f);
    end if;
  end loop;

  -- the bodies (prosrc is the verbatim body, independent of the search_path)
  src := coalesce((select prosrc from pg_catalog.pg_proc where oid = to_regprocedure('public.platform_review_auto_approve(uuid, timestamptz, text)')), '');
  if strpos(src, 'r.updated_at = p_seen_at') = 0 or strpos(src, 'r.status = ''pending''') = 0
     or strpos(src, 'moderated_by = null') = 0 or strpos(src, 'moderation_source = ''auto''') = 0
     or strpos(src, 'reviews_auto_moderation') = 0 or strpos(src, 'lp.verification_status = ''verified''') = 0 then
    missing := missing || ' platform_review_auto_approve is not bound to the pending text checked / the switch / a verified author;';
  end if;
  src := coalesce((select prosrc from pg_catalog.pg_proc where oid = to_regprocedure('public.platform_review_auto_hold(uuid, timestamptz, text)')), '');
  if strpos(src, 'r.updated_at = p_seen_at') = 0 or strpos(src, 'r.status = ''pending''') = 0
     or strpos(src, 'status = ''approved''') > 0 then
    missing := missing || ' platform_review_auto_hold is not bound to the pending text or can publish;';
  end if;
  src := coalesce((select prosrc from pg_catalog.pg_proc where oid = to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)')), '');
  if strpos(src, 'updated_at = p_seen_at') = 0 or strpos(src, 'moderation_source = ''manual''') = 0 then
    missing := missing || ' platform_review_moderate lost the text binding or does not mark a manual decision;';
  end if;
  src := coalesce((select prosrc from pg_catalog.pg_proc where oid = to_regprocedure('public.platform_review_submit(uuid, integer, text, text)')), '');
  if strpos(src, 'auto_reason = null') = 0 or strpos(src, '''updated_at'', v_at') = 0 then
    missing := missing || ' platform_review_submit does not clear the check or answer updated_at;';
  end if;

  if missing <> '' then
    raise exception 'l23_reviews verify:%', missing;
  end if;
  raise notice 'l23_reviews verify: OK — platform_reviews + moderation_source / auto_verdict / auto_reason / auto_checked_at (not readable by authenticated); submit (clears, answers updated_at), moderate (manual), auto_approve (pending text checked, switch, verified author), auto_hold — definer, service role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261223_40 platform reviews: automatic check (owner س٢٦م)' as migration,
       to_regprocedure('public.platform_review_auto_approve(uuid, timestamptz, text)') is not null
       and to_regprocedure('public.platform_review_auto_hold(uuid, timestamptz, text)') is not null
       and not has_function_privilege('anon', 'public.platform_review_auto_approve(uuid, timestamptz, text)', 'EXECUTE')
       as ok, true;
