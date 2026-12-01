-- =============================================================================
-- Migration: 20261220_41_platform_reviews.sql   (verify id: l21_platform_reviews)
-- =============================================================================
-- PURPOSE (owner package v4.5, 1 Dec 2026 — file 04 §2, file 00 §4, TC-21;
-- batch l21 «counter»)
--
--   «التقييمات الهادئة الموثّقة» — <VerifiedReviewsSection />: a licensed,
--   verified lawyer's opinion of the platform, published only after the
--   administration approves it, never shown while none is approved.
--
-- WHY A NEW TABLE (not public.reviews)
--   public.reviews (20260603_phase1_005) is a client's review OF A LAWYER:
--   reviewee_id is NOT NULL and the lawyer profile pages, /api/v1/reviews and
--   the lawyer's «تقييمات العملاء» panel read it. A review of the platform has
--   no reviewee, and mixing it in would put it on a lawyer's profile. So:
--
--   public.platform_reviews — one row per lawyer (UNIQUE user_id): rating
--     1..5, body 20..600 characters, an optional display_name (blank → the
--     section shows the badge only), role_badge «محامٍ مرخّص», status
--     pending → approved | rejected, moderated_by / moderated_at /
--     reject_reason. RLS on; a signed-in user reads ONLY his own row, and
--     not its moderated_by / reject_reason columns; nobody but the service
--     role writes.
--
-- FUNCTIONS (SECURITY DEFINER, search_path '', EXECUTE for service_role only)
--   platform_review_submit(user, rating, body, display_name) → jsonb
--     {"status": "submitted", "id"} | {"status": "not_verified_lawyer"} |
--     {"status": "invalid"}. Only profiles.user_type = 'lawyer' with
--     lawyer_profiles.verification_status = 'verified'. A second submission
--     replaces the text and goes back to pending (re-moderated).
--   platform_review_moderate(id, actor, decision, reason, seen_at) → 'approved'
--     | 'rejected' | 'not_found' | 'changed'. decision is 'approve' or
--     'reject'. seen_at is the row's updated_at the moderator saw (l21 fixer,
--     review money L3): the decision applies only to that exact text — a
--     resubmission since (submit bumps updated_at) answers 'changed' and
--     nothing is written. The 4-argument form of the first l21 draft is
--     dropped (never run anywhere).
--   platform_reviews_published(limit) → the approved rows, newest first,
--     only public columns, with the total; test / demo accounts, banned,
--     deleted and deletion-requested accounts are never published.
--
-- RUN: BEFORE the deploy (the section stays hidden until it has run).
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_41_platform_reviews.sql
-- Expected: NOTICE «l21_platform_reviews verify: OK …», then one row
--   (migration, ok = t, true). Rows changed: none (a new empty table).
--
-- ROLLBACK (manual):
--   drop function if exists public.platform_reviews_published(integer);
--   drop function if exists public.platform_review_moderate(uuid, uuid, text, text, timestamptz);
--   drop function if exists public.platform_review_submit(uuid, integer, text, text);
--   drop table if exists public.platform_reviews;
-- =============================================================================

set lock_timeout = '5s';

begin;

do $pre$
declare
  t text;
begin
  foreach t in array array['public.profiles', 'public.lawyer_profiles', 'public.account_deletion_requests'] loop
    if to_regclass(t) is null then
      raise exception '20261220_41: % is missing', t;
    end if;
  end loop;
  if to_regprocedure('public.is_test_account(uuid)') is null then
    raise exception '20261220_41: public.is_test_account(uuid) is missing (20261127_80)';
  end if;
end
$pre$;

create table if not exists public.platform_reviews (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  rating        integer not null
                constraint platform_reviews_rating_check check (rating between 1 and 5),
  body          text not null
                constraint platform_reviews_body_check check (char_length(btrim(body)) between 20 and 600),
  display_name  text
                constraint platform_reviews_display_name_check
                check (display_name is null or char_length(btrim(display_name)) between 2 and 60),
  role_badge    text not null default 'محامٍ مرخّص',
  status        text not null default 'pending'
                constraint platform_reviews_status_check check (status in ('pending', 'approved', 'rejected')),
  moderated_by  uuid,
  moderated_at  timestamptz,
  reject_reason text
                constraint platform_reviews_reason_check check (reject_reason is null or char_length(reject_reason) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint platform_reviews_user_key unique (user_id)
);

create index if not exists platform_reviews_status_idx on public.platform_reviews (status, moderated_at desc);

comment on table public.platform_reviews is
  'l21 (owner file 04 §2): a verified lawyer''s review of the platform, published in <VerifiedReviewsSection /> only once approved. One row per lawyer. The owner reads his own row; the service role writes.';

alter table public.platform_reviews enable row level security;
drop policy if exists "platform_reviews: owner reads own" on public.platform_reviews;
create policy "platform_reviews: owner reads own" on public.platform_reviews
  for select to authenticated using (user_id = auth.uid());

revoke all on table public.platform_reviews from public;
do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.platform_reviews from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table public.platform_reviews from authenticated;
    -- the author's own row, without the moderator's id and reason
    grant select (id, user_id, rating, body, display_name, role_badge, status, created_at, updated_at)
      on table public.platform_reviews to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on table public.platform_reviews to service_role;
  end if;
end
$grants$;

-- ── submit ───────────────────────────────────────────────────────────────────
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
         -- clock_timestamp(): every resubmission gets its own stamp, which the
         -- moderation binds to (l21 fixer, money L3)
         updated_at = clock_timestamp()
  returning r.id into v_id;
  return jsonb_build_object('status', 'submitted', 'id', v_id);
end
$fn$;

-- ── moderate ─────────────────────────────────────────────────────────────────
-- the first l21 draft's 4-argument form (no text binding) — never run anywhere
drop function if exists public.platform_review_moderate(uuid, uuid, text, text);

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
  -- l21 fixer (money L3): only the text the moderator saw
  update public.platform_reviews
     set status = v_status, moderated_by = p_actor, moderated_at = now(),
         reject_reason = case when v_status = 'rejected' then left(nullif(btrim(coalesce(p_reason, '')), ''), 300) end,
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

-- ── published ────────────────────────────────────────────────────────────────
create or replace function public.platform_reviews_published(p_limit integer)
returns table (id uuid, rating integer, body text, display_name text, role_badge text,
               published_at timestamptz, total bigint)
language sql
stable
security definer
set search_path = ''
as $fn$
  with visible as (
    select r.id, r.rating, r.body, r.display_name, r.role_badge, r.moderated_at
      from public.platform_reviews r
      join auth.users u on u.id = r.user_id
     where r.status = 'approved'
       and not public.is_test_account(r.user_id)
       and (u.banned_until is null or u.banned_until <= now())
       and u.deleted_at is null
       and not exists (select 1 from public.account_deletion_requests d
                        where d.user_id = r.user_id and d.status in ('requested', 'purging', 'blocked'))
  )
  select v.id, v.rating, v.body, v.display_name, v.role_badge, v.moderated_at,
         (select count(*) from visible)
    from visible v
   order by v.moderated_at desc nulls last, v.id
   limit greatest(1, least(coalesce(p_limit, 3), 12));
$fn$;

comment on function public.platform_review_submit(uuid, integer, text, text) is
  'l21 (owner file 04 §2): a verified lawyer submits or replaces his platform review (back to pending). Service role only.';
comment on function public.platform_review_moderate(uuid, uuid, text, text, timestamptz) is
  'l21 (owner file 04 §2): the administration approves or rejects a platform review — only the text whose updated_at the moderator saw (p_seen_at), else ''changed'' (l21 fixer). Service role only (the route gates reviews.moderate and audits).';
comment on function public.platform_reviews_published(integer) is
  'l21 (owner file 04 §2): the approved platform reviews (1..12, newest approval first) with the total; test / banned / deleted accounts never shown. Service role only.';

do $priv$
declare
  f text;
begin
  foreach f in array array['public.platform_review_submit(uuid, integer, text, text)',
                           'public.platform_review_moderate(uuid, uuid, text, text, timestamptz)',
                           'public.platform_reviews_published(integer)'] loop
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

-- The check below reads policy expressions as text (pg_policies.qual). Postgres
-- prints a function without its schema when that schema is on the search_path,
-- and the server's supabase_admin path includes auth: there the policy reads
-- `(user_id = uid())` and the check failed (prod run 2026-12-01). An empty path
-- for the rest of this transaction prints `auth.uid()` everywhere.
set local search_path = '';

do $verify$
declare
  missing text := '';
  f text;
begin
  if to_regclass('public.platform_reviews') is null then
    missing := missing || ' public.platform_reviews is missing;';
  else
    if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = 'public.platform_reviews'::regclass), false) then
      missing := missing || ' platform_reviews has RLS off;';
    end if;
    if has_table_privilege('anon', 'public.platform_reviews', 'SELECT')
       or has_table_privilege('authenticated', 'public.platform_reviews', 'INSERT')
       or has_table_privilege('authenticated', 'public.platform_reviews', 'UPDATE')
       or has_table_privilege('authenticated', 'public.platform_reviews', 'DELETE') then
      missing := missing || ' platform_reviews is open to anon reads or authenticated writes;';
    end if;
    if has_column_privilege('authenticated', 'public.platform_reviews', 'moderated_by', 'SELECT')
       or has_column_privilege('authenticated', 'public.platform_reviews', 'reject_reason', 'SELECT') then
      missing := missing || ' authenticated can read moderated_by / reject_reason;';
    end if;
    if exists (select 1 from pg_catalog.pg_policies where schemaname = 'public' and tablename = 'platform_reviews'
                and (cmd <> 'SELECT' or coalesce(qual, '') not like '%auth.uid()%')) then
      missing := missing || ' platform_reviews has a policy other than the owner''s own-row read;';
    end if;
  end if;
  foreach f in array array['public.platform_review_submit(uuid, integer, text, text)',
                           'public.platform_review_moderate(uuid, uuid, text, text, timestamptz)',
                           'public.platform_reviews_published(integer)'] loop
    if to_regprocedure(f) is null then
      missing := missing || format(' %s is missing;', f);
    elsif not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                         where oid = to_regprocedure(f)), false) then
      missing := missing || format(' %s is not SECURITY DEFINER with search_path = '''';', f);
    elsif has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE') then
      missing := missing || format(' %s is callable by anon / authenticated;', f);
    end if;
  end loop;
  if to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text)') is not null then
    missing := missing || ' the unbound 4-argument platform_review_moderate still exists;';
  end if;
  if to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)') is not null
     and pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure('public.platform_review_moderate(uuid, uuid, text, text, timestamptz)')), 'updated_at = p_seen_at') = 0 then
    missing := missing || ' platform_review_moderate does not bind the decision to the text seen;';
  end if;
  if missing <> '' then
    raise exception 'l21_platform_reviews verify:%', missing;
  end if;
  raise notice 'l21_platform_reviews verify: OK — platform_reviews (RLS, own-row read only), submit / moderate / published (definer, service role only)';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_41 verified platform reviews (owner file 04 §2)' as migration,
       to_regclass('public.platform_reviews') is not null
       and to_regprocedure('public.platform_reviews_published(integer)') is not null
       and not has_function_privilege('anon', 'public.platform_reviews_published(integer)', 'EXECUTE')
       as ok, true;
