-- =============================================================================
-- Migration: 20270119_30_targeted_offers.sql   (verify id: targeted_offers)
-- =============================================================================
-- PURPOSE (owner package v9, 16 Dec 2026, OWN16-04 / OWN15-02: a special offer
-- or a grant for one or several chosen accounts, labelled «منحة من الإدارة»).
--
--   1. public.offers (20261128_50) may name five more audience keys:
--        provider, micro, government, ngo — the account types the popup did not
--                     reach; nothing is shown to them until an admin makes an
--                     offer that names them;
--        accounts   — the offer is for the accounts listed in offer_targets and
--                     for nobody else. No account type is ever read as
--                     'accounts', so code that does not know the key shows such
--                     an offer to nobody.
--      offers_accounts_audience_check: an 'accounts' offer names that key alone,
--      carries no campaign, plan or seats, and always has an end.
--   2. public.offer_targets — who may open which offer, what it grants, who gave
--      it and why, and when it was claimed. Server only: RLS on, no policy, no
--      session privilege.
--   3. public.offer_targeted_create(...) — the offer, its accounts and one audit
--      row per account in ONE transaction: an offer never exists without them.
--      After review (17 Dec 2026): the admin form's request id is stored once
--      (public.offer_target_requests); the same request again returns the first
--      offer and creates nothing.
--   4. public.offer_target_claim(...) — the account takes its grant: the target
--      row is locked, the offer must be active and inside its window, the grant
--      goes through the existing functions (library_grant_access,
--      adjust_admin_points), claimed_at and the audit row are written in the
--      same transaction. A second claim grants nothing and answers 'already'.
--      The amounts come from offer_targets, never from the caller. An account
--      that has since joined the staff gets nothing (after review, 17 Dec 2026).
--
-- RUN ORDER: any time after 20261201_20, 20261030_65, 20261022_34 and
--   20260603_phase1_003 / _005. Before it runs the app shows the offers as today
--   and the admin form answers that the feature is not active yet.
--   Idempotent: no existing offer, setting or grant is changed.
--
-- ROLLBACK (one transaction):
--   drop function if exists public.offer_target_claim(uuid, uuid, timestamptz);
--   drop function if exists public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid);
--   drop table if exists public.offer_target_requests;
--   drop table if exists public.offer_targets;
--   delete from public.offers where audience_account_types && array['accounts', 'provider', 'micro', 'government', 'ngo']::text[];
--   alter table public.offers drop constraint if exists offers_accounts_audience_check;
--   alter table public.offers drop constraint if exists offers_audience_check;
--   alter table public.offers add constraint offers_audience_check check (audience_account_types <@ array['lawyer', 'consultant', 'firm', 'individual', 'corporate', 'guest']::text[] and cardinality(audience_account_types) >= 1);
--   (grants already claimed stay: they are ordinary library grants and points)
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regclass('public.offers') is null then
    raise exception '20270119_30: public.offers is missing — run 20261128_50 first';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.offers'::regclass and conname = 'offers_guest_verification_check') then
    raise exception '20270119_30: run 20261201_20 first (the guest audience)';
  end if;
  if to_regprocedure('public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)') is null then
    raise exception '20270119_30: run 20261030_65 first (library_grant_access)';
  end if;
  if to_regprocedure('public.adjust_admin_points(uuid, integer, timestamptz, text)') is null then
    raise exception '20270119_30: run 20261022_34 first (adjust_admin_points)';
  end if;
  if to_regclass('public.admin_audit_events') is null or to_regclass('public.coupons') is null then
    raise exception '20270119_30: admin_audit_events / coupons are missing';
  end if;
end
$pre$;

-- ── 1. the audience keys ─────────────────────────────────────────────────────
do $c$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.offers'::regclass and conname = 'offers_audience_check'
                    and pg_catalog.pg_get_constraintdef(oid) like '%accounts%') then
    alter table public.offers drop constraint if exists offers_audience_check;
    alter table public.offers add constraint offers_audience_check
      check (audience_account_types <@ array['lawyer', 'consultant', 'firm', 'individual', 'corporate', 'guest',
                                             'provider', 'micro', 'government', 'ngo', 'accounts']::text[]
             and cardinality(audience_account_types) >= 1);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.offers'::regclass and conname = 'offers_accounts_audience_check') then
    alter table public.offers add constraint offers_accounts_audience_check
      check (not ('accounts' = any (audience_account_types))
             or (cardinality(audience_account_types) = 1 and audience_verification = 'any'
                 and campaign_id is null and plan_ref is null and seats_total is null and ends_at is not null));
  end if;
end
$c$;

comment on column public.offers.audience_account_types is
  'lawyer = advocate lawyer (practice_kind advocate), consultant = legal consultant (a lawyer account with practice_kind consultant), firm, individual, corporate, guest (a visitor), provider, micro, government, ngo; accounts = only the accounts in public.offer_targets (20270119_30), always alone.';

-- ── 2. who may open which offer ──────────────────────────────────────────────
create table if not exists public.offer_targets (
  offer_id      uuid        not null references public.offers(id) on delete cascade,
  user_id       uuid        not null references auth.users(id) on delete cascade,
  grant_kind    text        not null,
  grant_amount  integer     null,
  coupon_id     uuid        null references public.coupons(id) on delete set null,
  reason        text        not null,
  granted_by    uuid        null references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  claimed_at    timestamptz null,
  grant_ends_at timestamptz null,
  constraint offer_targets_pkey primary key (offer_id, user_id),
  constraint offer_targets_reason_check check (char_length(btrim(reason)) between 3 and 1000),
  constraint offer_targets_grant_check check (
    (grant_kind = 'none' and grant_amount is null and coupon_id is null)
    or (grant_kind = 'library_days' and grant_amount between 1 and 3660 and coupon_id is null)
    or (grant_kind = 'points' and grant_amount between 1 and 100000 and coupon_id is null)
    or (grant_kind = 'coupon' and grant_amount is null))
);

create index if not exists offer_targets_user_idx on public.offer_targets (user_id);

comment on table public.offer_targets is
  'Owner v9 OWN16-04 (20270119_30): the accounts an ''accounts'' offer is for, what each one gets, who gave it, why, and when it was claimed. Server only: RLS on, no policy, no session privilege.';

alter table public.offer_targets enable row level security;
revoke all on public.offer_targets from public, anon, authenticated;
grant select, insert, update, delete on public.offer_targets to service_role;

-- the admin form's request id (made when the form opens): one offer per request
create table if not exists public.offer_target_requests (
  request_id uuid        primary key,
  offer_id   uuid        null references public.offers(id) on delete cascade,
  coupon_id  uuid        null references public.coupons(id) on delete set null,
  created_by uuid        not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.offer_target_requests is
  'Owner v9 OWN16-04 (20270119_30, after review): the admin form''s request id, stored once with the offer it made, so a repeated submit returns the first offer. Server only: RLS on, no policy, no session privilege.';

alter table public.offer_target_requests enable row level security;
revoke all on public.offer_target_requests from public, anon, authenticated;
grant select, insert, update, delete on public.offer_target_requests to service_role;

-- ── 3. create: the offer, its accounts and the audit rows, together ──────────
-- the form before the request id (never ran anywhere; dropped so one form remains)
drop function if exists public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text);

create or replace function public.offer_targeted_create(
  p_actor   uuid,
  p_users   uuid[],
  p_offer   jsonb,
  p_kind    text,
  p_amount  integer,
  p_coupon  uuid,
  p_reason  text,
  p_request uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  v_users uuid[];
  v_known integer;
  v_offer uuid;
  v_ends  timestamptz;
  v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
  v_first record;
begin
  if p_actor is null or p_offer is null or p_kind is null or p_request is null then
    raise exception 'targeted_offer_invalid_arguments' using errcode = '22023';
  end if;
  -- the request first: a second call with the same id waits here for the first
  -- transaction, then returns its offer and creates nothing
  insert into public.offer_target_requests (request_id, coupon_id, created_by)
  values (p_request, p_coupon, p_actor)
  on conflict (request_id) do nothing;
  if not found then
    select r.offer_id, r.created_by into v_first from public.offer_target_requests r where r.request_id = p_request;
    if v_first.created_by is distinct from p_actor or v_first.offer_id is null then
      raise exception 'targeted_offer_request_taken' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object('id', v_first.offer_id, 'repeat', true);
  end if;
  select pg_catalog.array_agg(distinct u) into v_users
    from pg_catalog.unnest(p_users) u where u is not null;
  if coalesce(pg_catalog.cardinality(v_users), 0) not between 1 and 200 then
    raise exception 'targeted_offer_accounts_count' using errcode = '22023';
  end if;
  if p_kind = 'coupon' and p_coupon is null then
    raise exception 'targeted_offer_coupon_missing' using errcode = '22023';
  end if;
  -- an existing account of the platform's users, never a staff account
  select pg_catalog.count(*) into v_known
    from public.profiles p where p.id = any (v_users) and p.user_type <> 'admin';
  if v_known <> pg_catalog.cardinality(v_users) then
    raise exception 'targeted_offer_unknown_account' using errcode = 'P0002';
  end if;
  v_ends := (p_offer ->> 'ends_at')::timestamptz;
  if v_ends is null or v_ends <= pg_catalog.now() then
    raise exception 'targeted_offer_end_in_the_past' using errcode = '22023';
  end if;

  insert into public.offers (title, body, cta_label, cta_href, audience_account_types, audience_verification,
                             exclude_buyers, ends_at, priority, status, dismiss_return_minutes, created_by, updated_by)
  values (p_offer ->> 'title', coalesce(p_offer ->> 'body', ''), p_offer ->> 'cta_label', p_offer ->> 'cta_href',
          array['accounts']::text[], 'any', false, v_ends, 0, 'active', 525600, p_actor, p_actor)
  returning id into v_offer;

  insert into public.offer_targets (offer_id, user_id, grant_kind, grant_amount, coupon_id, reason, granted_by)
  select v_offer, u, p_kind, p_amount, p_coupon, v_reason, p_actor
    from pg_catalog.unnest(v_users) u;

  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, after_state, metadata)
  select p_actor, 'admin', 'targeted_offer_created', 'profile', u::text,
         pg_catalog.jsonb_build_object('offer_id', v_offer, 'title', p_offer ->> 'title', 'kind', p_kind,
                                       'amount', p_amount, 'coupon_id', p_coupon, 'ends_at', v_ends),
         pg_catalog.jsonb_build_object('reason', v_reason, 'accounts', pg_catalog.cardinality(v_users))
    from pg_catalog.unnest(v_users) u;

  update public.offer_target_requests set offer_id = v_offer where request_id = p_request;
  return pg_catalog.jsonb_build_object('id', v_offer, 'repeat', false);
end
$fn$;

comment on function public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid) is
  'Owner v9 OWN16-04 (20270119_30): one ''accounts'' offer with its accounts (1..200, no staff account) and one audit row each, in one transaction; the same request id again returns the first offer ({id, repeat}). Service role only; the route checks who may give what.';

-- ── 4. claim: once, from the stored amounts, through the existing functions ──
create or replace function public.offer_target_claim(
  p_offer          uuid,
  p_user           uuid,
  p_points_expires timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  t      public.offer_targets%rowtype;
  o      record;
  v_now  timestamptz := pg_catalog.now();
  v_done jsonb;
  v_ends timestamptz;
begin
  if p_offer is null or p_user is null then
    raise exception 'targeted_offer_invalid_arguments' using errcode = '22023';
  end if;
  -- the lock: a second claim waits here, then reads claimed_at
  select * into t from public.offer_targets
   where offer_id = p_offer and user_id = p_user for update;
  if not found then
    return pg_catalog.jsonb_build_object('status', 'not_target');
  end if;
  if t.claimed_at is not null then
    return pg_catalog.jsonb_build_object('status', 'already', 'kind', t.grant_kind, 'amount', t.grant_amount,
                                         'ends_at', t.grant_ends_at);
  end if;
  if t.grant_kind not in ('library_days', 'points') then
    return pg_catalog.jsonb_build_object('status', 'not_claimable');
  end if;
  -- after review: an account that has since joined the staff takes nothing
  if not exists (select 1 from public.profiles p where p.id = p_user and p.user_type <> 'admin') then
    return pg_catalog.jsonb_build_object('status', 'not_target');
  end if;
  select f.status, f.starts_at, f.ends_at, f.title into o from public.offers f where f.id = p_offer for share;
  if not found or o.status <> 'active' or (o.starts_at is not null and o.starts_at > v_now)
     or (o.ends_at is not null and o.ends_at <= v_now) then
    return pg_catalog.jsonb_build_object('status', 'closed');
  end if;

  if t.grant_kind = 'library_days' then
    v_done := public.library_grant_access(p_user, 'lib-admin', 'admin', t.grant_amount, t.granted_by, null,
                                          t.reason, 'offer:' || p_offer::text);
    v_ends := (v_done ->> 'ends_at')::timestamptz;
  else
    if p_points_expires is null or p_points_expires <= v_now then
      raise exception 'targeted_offer_points_expiry' using errcode = '22023';
    end if;
    v_done := public.adjust_admin_points(p_user, t.grant_amount, p_points_expires, 'offer:' || p_offer::text);
    v_ends := p_points_expires;
  end if;

  update public.offer_targets set claimed_at = v_now, grant_ends_at = v_ends
   where offer_id = p_offer and user_id = p_user;

  -- the account holder may read the audit rows he is the actor of: the admin's
  -- reason stays in the creation row (actor = the admin) and out of this one
  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, after_state, metadata)
  values (p_user, 'user', 'targeted_offer_claimed', 'profile', p_user::text,
          pg_catalog.jsonb_build_object('offer_id', p_offer, 'title', o.title, 'kind', t.grant_kind,
                                        'amount', t.grant_amount, 'ends_at', v_ends),
          '{}'::jsonb);

  return pg_catalog.jsonb_build_object('status', 'granted', 'kind', t.grant_kind, 'amount', t.grant_amount,
                                       'ends_at', v_ends);
end
$fn$;

comment on function public.offer_target_claim(uuid, uuid, timestamptz) is
  'Owner v9 OWN16-04 (20270119_30): the account takes the library days or points an ''accounts'' offer gives it — row lock, window check, the existing grant function, claimed_at and the audit row in one transaction. Claiming twice grants once. Service role only.';

revoke all on function public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.offer_target_claim(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid) to service_role;
grant execute on function public.offer_target_claim(uuid, uuid, timestamptz) to service_role;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  def text;
  fn  text;
begin
  select pg_catalog.pg_get_constraintdef(oid) into def from pg_catalog.pg_constraint
   where conrelid = 'public.offers'::regclass and conname = 'offers_audience_check';
  if def is null or def not like '%accounts%' or def not like '%provider%' or def not like '%guest%' then
    raise exception '20270119_30 verify: offers_audience_check does not list the new keys';
  end if;
  foreach fn in array array['offers_accounts_audience_check', 'offers_guest_verification_check', 'offers_founder_audience_check'] loop
    if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.offers'::regclass and conname = fn) then
      raise exception '20270119_30 verify: % is missing', fn;
    end if;
  end loop;
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.offer_targets'::regclass)
     or exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.offer_targets'::regclass)
     or has_table_privilege('authenticated', 'public.offer_targets', 'SELECT')
     or has_table_privilege('anon', 'public.offer_targets', 'SELECT') then
    raise exception '20270119_30 verify: offer_targets is not server-only';
  end if;
  if not (select relrowsecurity from pg_catalog.pg_class where oid = 'public.offer_target_requests'::regclass)
     or exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.offer_target_requests'::regclass)
     or has_table_privilege('authenticated', 'public.offer_target_requests', 'SELECT')
     or has_table_privilege('anon', 'public.offer_target_requests', 'SELECT') then
    raise exception '20270119_30 verify: offer_target_requests is not server-only';
  end if;
  if to_regprocedure('public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text)') is not null then
    raise exception '20270119_30 verify: the form without a request id is still there';
  end if;
  foreach fn in array array['public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid)',
                            'public.offer_target_claim(uuid, uuid, timestamptz)'] loop
    if has_function_privilege('authenticated', fn, 'EXECUTE') or has_function_privilege('anon', fn, 'EXECUTE')
       or not has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '20270119_30 verify: % has the wrong privileges', fn;
    end if;
  end loop;
  raise notice '20270119_30 verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20270119_30 targeted offers (offer_targets, create + claim functions, five more audience keys)' as step,
       (to_regclass('public.offer_targets') is not null) as ok;
