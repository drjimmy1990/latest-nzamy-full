-- =============================================================================
-- 20270119_60_library_named_seats.sql — release 30, track B (owner v9, 16 Dec
-- 2026: decision 3 / OWN16-28, OWN16-08, OWN16-15; file 08 «مقاعد المكتبة
-- للشركات: تسعير سنوي تدريجي بالاسم»)
--
-- WHAT
--   A NAMED library seat: it belongs to an entity (a law firm, a company, a
--   government body or an association), comes from a paid order (a firm bundle
--   or extra seats), runs for a period, and opens the library to ONE person the
--   manager names — never to anyone else, never to a company, government or
--   association account (a firm's own account may hold its firm's seat: the
--   coordinator's ruling after the review, 18 Dec 2026).
--
--   1. payment_orders.kind accepts 'seats' (the extra-seat order; every value
--      allowed before stays allowed).
--   2. public.library_seats (+ library_seat_events, the audit): RLS on, no
--      policy, service role only. One holder per seat (a column), one running
--      seat per person per entity at a time (checked under the entity's lock),
--      (order_id, slot) unique; the points pointer is cleared with its lot.
--   3. Readers and writers, SECURITY DEFINER, search_path '', service role only:
--        library_seat_entity_of(owner)       the entity an account owns
--        library_seat_managed_entity(actor)  the entity an account manages
--                                            (owner; a firm's active managing partner)
--        library_seat_holder_ok(kind,e,user) may this person hold a seat here now
--        library_seat_holder_gone(kind,e,user) has he left the entity for good
--        library_seat_active_for(user)       does a seat open the library to him NOW
--        library_seat_plan_refs(user)        the pass each such seat stands for
--        library_seats_held(kind,e)          the positions an entity holds (pricing)
--        library_seat_reserve(order)         checkout: positions under the entity lock
--        library_seat_fulfil(order,…)        fulfilment: the order's seats, once
--        library_seat_assign / _withdraw     the manager's two actions
--        library_seats_overview(kind,e)      what the seat screens show
--   4. public.library_access_for(uuid) — from its newest body (20261231_10), one
--      addition: when the account type's switch says no, an active named seat
--      says yes (via 'seat'). Every earlier answer is unchanged: admin, the
--      exception, the switch. (OWN16-15: a company's type stays closed; only
--      the named holder gets in.)
--   5. public.finish_payment_refund(uuid,text,text) — from its newest body
--      (20261204_20), one addition: the seats an order brought close with the
--      refund and the points their holder still has are revoked.
--
-- WHO MAY HOLD A SEAT (library_seat_holder_ok; the rules every screen states)
--   - a firm's own account, for a seat of its own firm (review M4: the
--     coordinator's ruling, 18 Dec 2026 — a firm whose only user is its owner
--     gets the library it paid for);
--   - an ACTIVE member of the entity whose owner still holds the entity's
--     account type;
--   - a lawyer account (advocate or legal consultant), in any of the four;
--   - or a personal account in the entity's legal role (company legal_manager /
--     legal_staff, government counsel / judge / prosecutor, association
--     legal_advisor), only when the team verified the entity's legal department
--     (full_answers_verified_at, 20270119_55). Never a firm's own staff on a
--     personal account, never a company / government / association account,
--     never an account awaiting deletion (review, 18 Dec 2026). A seat paid in
--     gateway TEST mode (payment_orders.live = false or metadata.gateway_mode
--     'test', as founder_seat_counted) goes to a test account only.
--   Access is decided when it is read (library_seat_active_for): the end of the
--   period, the member's removal or a refund closes it at once, with no job.
--
-- MANAGER RULES (library_seat_assign / _withdraw, under the entity's lock)
--   one holder per seat; one running seat per person per entity at a time
--   (the next period's seat may be his); at most TWO changes of holder per
--   seat in its period (librarySeats.ts LIBRARY_SEAT_REPLACEMENTS_PER_PERIOD).
--   Review M1 (18 Dec 2026): EVERY change counts, a suspended holder's too; one
--   is free only when the previous holder left the entity (removed, account
--   gone or awaiting deletion) AND the new holder never held this seat before.
--   Withdrawing is free. A renewed bundle carries the holder of the same slot
--   forward when its period follows his running seat (library_seat_fulfil).
--   The seat's library-assistant points (the matching pass's, per seat) go to
--   its first holder, expiring with the seat. When he is replaced or withdrawn,
--   what he did not use goes back to the seat and on to the next holder: the
--   seat never brings more than its points. A refund revokes them.
--
-- POSITIONS (the price ladder, librarySeats.ts)
--   held = seats of the entity RUNNING now (started, not ended) of a paid, live
--   order, not closed (review, 18 Dec 2026: an upcoming renewal and a test-mode
--   seat are not positions).
--   library_seat_reserve takes the entity's advisory lock, refuses while
--   another reservation of the same entity may still be paid ('pending'), and
--   refuses when the held count moved since the price was read ('changed') or
--   would pass 15 ('above_limit'). So two orders opened at once never both take
--   the same position.
--
-- ORDER: run BEFORE deploying the code of the same change (checkout probes
--   library_seats_held and answers «not active yet» until this file has run;
--   nothing is sold before). Needs 20261022_10, 20261022_20, 20261026_70,
--   20261127_40, 20261127_80, 20261204_20, 20261231_10, 20270119_50,
--   20270119_55. A database that ran the earlier version of this file is
--   brought up to this one by running it again.
--   A later re-run of 20261231_10 (library_access_for) or 20261204_20
--   (finish_payment_refund) takes the seat out of them: run this file again
--   after either. Idempotent: twice is the same as once.
--
-- ROLLBACK (by hand)
--   re-run 20261231_10 (library_access_for) and 20261204_20 (finish_payment_refund);
--   drop function public.library_seat_assign(uuid,uuid,uuid), public.library_seat_withdraw(uuid,uuid),
--     public.library_seat_fulfil(uuid,integer,text,timestamptz,timestamptz,integer),
--     public.library_seat_reserve(uuid), public.library_seats_overview(text,uuid),
--     public.library_seats_held(text,uuid), public.library_seat_active_for(uuid),
--     public.library_seat_plan_refs(uuid), public.library_seat_holder_ok(text,uuid,uuid), public.library_seat_managed_entity(uuid),
--     public.library_seat_holder_gone(text,uuid,uuid),
--     public.library_seat_entity_of(uuid);
--   drop table public.library_seat_events, public.library_seats;
--   (payment_orders_kind_check may keep 'seats': no row uses it then.)
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. prerequisites ──────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.payment_orders') is null then
    raise exception '20270119_60: payment_orders is missing — run 20261022_10 first';
  end if;
  if to_regprocedure('public.credit_wallet_points(uuid,integer,text,timestamp with time zone,uuid,text,text)') is null
     or to_regprocedure('public.revoke_lot(uuid,text)') is null then
    raise exception '20270119_60: credit_wallet_points / revoke_lot are missing — run 20261022_20 and 20261127_40 first';
  end if;
  if to_regprocedure('public.acts_as_platform_staff(uuid)') is null then
    raise exception '20270119_60: acts_as_platform_staff is missing — run 20261231_10 first';
  end if;
  if to_regprocedure('public.finish_payment_refund(uuid,text,text)') is null then
    raise exception '20270119_60: finish_payment_refund is missing — run 20261204_20 first';
  end if;
  if to_regclass('public.account_deletion_requests') is null then
    raise exception '20270119_60: account_deletion_requests is missing — run 20261026_70 first';
  end if;
  if to_regprocedure('public.is_test_account(uuid)') is null then
    raise exception '20270119_60: is_test_account is missing — run 20261127_80 first';
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and column_name = 'accepted_at'
         and table_name in ('firm_members', 'business_members', 'government_members', 'ngo_members')) <> 4 then
    raise exception '20270119_60: a membership table has no accepted_at — run 20270119_50 first';
  end if;
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and column_name = 'full_answers_verified_at'
         and table_name in ('business_profiles', 'government_profiles', 'ngo_profiles')) <> 3 then
    raise exception '20270119_60: full_answers_verified_at is missing — run 20270119_55 first';
  end if;
end $pre$;

-- ── 1. payment_orders.kind: 'seats' ───────────────────────────────────────────
do $kind$
declare v_def text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into v_def
    from pg_catalog.pg_constraint c
   where c.conrelid = 'public.payment_orders'::regclass and c.conname = 'payment_orders_kind_check';
  if v_def is null or pg_catalog.strpos(v_def, '''seats''') = 0 then
    alter table public.payment_orders drop constraint if exists payment_orders_kind_check;
    alter table public.payment_orders add constraint payment_orders_kind_check
      check (kind in ('plan', 'library', 'topup', 'service', 'membership', 'seats'));
  end if;
end $kind$;

-- ── 2. the seats and their audit ──────────────────────────────────────────────
create table if not exists public.library_seats (
  id                  uuid primary key default gen_random_uuid(),
  entity_kind         text not null check (entity_kind in ('firm', 'business', 'government', 'ngo')),
  entity_id           uuid not null,
  owner_user_id       uuid not null references public.profiles(id) on delete cascade,
  order_id            uuid not null references public.payment_orders(id) on delete restrict,
  slot                int  not null check (slot between 1 and 15),
  position            int  not null check (position >= 1),
  source              text not null check (source in ('bundle', 'extra')),
  plan_ref            text not null check (plan_ref in ('lib-q1', 'lib-q2', 'lib-annual')),
  starts_at           timestamptz not null,
  ends_at             timestamptz not null,
  holder_user_id      uuid references public.profiles(id) on delete set null,
  holder_since        timestamptz,
  last_holder_user_id uuid,
  replacements_used   int  not null default 0 check (replacements_used >= 0),
  points_total        int  not null default 0 check (points_total >= 0),
  points_carry        int  not null default 0 check (points_carry >= 0),
  points_lot_id       uuid references public.points_lots(id) on delete set null,
  points_credited_at  timestamptz,
  closed_at           timestamptz,
  closed_reason       text check (closed_reason in ('refund', 'admin')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint library_seats_period check (ends_at > starts_at),
  constraint library_seats_order_slot_key unique (order_id, slot)
);

comment on table public.library_seats is
  '20270119_60 (owner v9 decision 3 / OWN16-08 / OWN16-15): a NAMED library seat of an entity, from a paid order; opens the library to holder_user_id only (library_seat_active_for). Service role only.';

-- Review (18 Dec 2026): a holder's points lots go with his account (points_lots.user_id
-- cascades), so the seat's pointer is cleared with its lot, never left dangling.
do $fk$
begin
  if not exists (select 1 from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.library_seats'::regclass and c.contype = 'f'
                    and c.confrelid = 'public.points_lots'::regclass) then
    update public.library_seats s set points_lot_id = null
     where s.points_lot_id is not null and not exists (select 1 from public.points_lots l where l.id = s.points_lot_id);
    alter table public.library_seats add constraint library_seats_points_lot_id_fkey
      foreign key (points_lot_id) references public.points_lots(id) on delete set null;
  end if;
end $fk$;

-- One RUNNING seat per person per entity at a time is checked by library_seat_assign and
-- the renewal carry, under the entity's lock. Review (18 Dec 2026): a unique index also
-- refused the next period's seat, so a renewal could not carry its holder.
drop index if exists public.library_seats_one_per_person;
create index if not exists library_seats_entity_holder_idx
  on public.library_seats (entity_kind, entity_id, holder_user_id, starts_at) where holder_user_id is not null;
create index if not exists library_seats_holder_idx on public.library_seats (holder_user_id) where holder_user_id is not null;
create index if not exists library_seats_entity_idx on public.library_seats (entity_kind, entity_id, ends_at);

alter table public.library_seats enable row level security;
revoke all on table public.library_seats from public, anon, authenticated;
grant select, insert, update, delete on table public.library_seats to service_role;

create table if not exists public.library_seat_events (
  id            bigint generated always as identity primary key,
  seat_id       uuid not null references public.library_seats(id) on delete cascade,
  actor_id      uuid,
  action        text not null check (action in ('created', 'assigned', 'replaced', 'withdrawn', 'closed')),
  holder_before uuid,
  holder_after  uuid,
  note          text,
  created_at    timestamptz not null default now()
);
create index if not exists library_seat_events_seat_idx on public.library_seat_events (seat_id, created_at);

comment on table public.library_seat_events is
  '20270119_60: who assigned, replaced or withdrew each named library seat, and when. Service role only.';

alter table public.library_seat_events enable row level security;
revoke all on table public.library_seat_events from public, anon, authenticated;
grant select, insert on table public.library_seat_events to service_role;
grant usage, select on sequence public.library_seat_events_id_seq to service_role;

-- ── 3. readers ────────────────────────────────────────────────────────────────

-- The entity an account OWNS (the buyer of seats): a firm, a company (corporate
-- accounts), a government body or an association. Nothing for any other type.
create or replace function public.library_seat_entity_of(p_owner uuid)
returns table (entity_kind text, entity_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_type text;
begin
  select p.user_type into v_type from public.profiles p where p.id = p_owner;
  if v_type = 'firm' then
    return query select 'firm'::text, e.id from public.firm_profiles e where e.owner_user_id = p_owner order by e.created_at, e.id limit 1;
  elsif v_type = 'corporate' then
    return query select 'business'::text, e.id from public.business_profiles e where e.owner_user_id = p_owner order by e.created_at, e.id limit 1;
  elsif v_type = 'government' then
    return query select 'government'::text, e.id from public.government_profiles e where e.owner_user_id = p_owner order by e.created_at, e.id limit 1;
  elsif v_type = 'ngo' then
    return query select 'ngo'::text, e.id from public.ngo_profiles e where e.owner_user_id = p_owner order by e.created_at, e.id limit 1;
  end if;
end;
$$;

-- The entity an account MANAGES: the one it owns, else (a firm) the firm where it
-- is an active managing partner.
create or replace function public.library_seat_managed_entity(p_actor uuid)
returns table (entity_kind text, entity_id uuid, owner_user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select o.entity_kind, o.entity_id, p_actor from public.library_seat_entity_of(p_actor) o;
  if found then return; end if;
  return query
    select 'firm'::text, f.id, f.owner_user_id
      from public.firm_members m
      join public.firm_profiles f on f.id = m.firm_id
      join public.profiles op on op.id = f.owner_user_id and op.user_type = 'firm'
     where m.user_id = p_actor and m.status = 'active' and m.role = 'managing_partner'
     order by m.created_at, f.id
     limit 1;
end;
$$;

-- May p_user hold a seat of this entity now? (the header's rules)
create or replace function public.library_seat_holder_ok(p_kind text, p_entity uuid, p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_type text;
begin
  if p_kind is null or p_entity is null or p_user is null then return false; end if;
  -- review (18 Dec 2026): an account awaiting deletion is never named
  if exists (select 1 from public.account_deletion_requests r
              where r.user_id = p_user and r.status in ('requested', 'purging', 'blocked')) then
    return false;
  end if;
  select p.user_type into v_type from public.profiles p where p.id = p_user;
  -- review M4, the coordinator's ruling (18 Dec 2026): the firm's own account may hold a
  -- seat of its own firm
  if p_kind = 'firm' and v_type = 'firm' then
    return exists (select 1 from public.firm_profiles e where e.id = p_entity and e.owner_user_id = p_user);
  end if;
  if v_type is null or v_type not in ('lawyer', 'individual') then return false; end if;
  if p_kind = 'firm' then
    return v_type = 'lawyer' and exists (
      select 1 from public.firm_members m
        join public.firm_profiles e on e.id = m.firm_id
        join public.profiles o on o.id = e.owner_user_id and o.user_type = 'firm'
       where m.firm_id = p_entity and m.user_id = p_user and m.status = 'active');
  elsif p_kind = 'business' then
    return exists (
      select 1 from public.business_members m
        join public.business_profiles e on e.id = m.business_id
        join public.profiles o on o.id = e.owner_user_id and o.user_type = 'corporate'
       where m.business_id = p_entity and m.user_id = p_user and m.status = 'active'
         and (v_type = 'lawyer'
              or (m.role in ('legal_manager', 'legal_staff') and e.full_answers_verified_at is not null)));
  elsif p_kind = 'government' then
    return exists (
      select 1 from public.government_members m
        join public.government_profiles e on e.id = m.gov_id
        join public.profiles o on o.id = e.owner_user_id and o.user_type = 'government'
       where m.gov_id = p_entity and m.user_id = p_user and m.status = 'active'
         and (v_type = 'lawyer'
              or (m.role in ('counsel', 'judge', 'prosecutor') and e.full_answers_verified_at is not null)));
  elsif p_kind = 'ngo' then
    return exists (
      select 1 from public.ngo_members m
        join public.ngo_profiles e on e.id = m.ngo_id
        join public.profiles o on o.id = e.owner_user_id and o.user_type = 'ngo'
       where m.ngo_id = p_entity and m.user_id = p_user and m.status = 'active'
         and (v_type = 'lawyer'
              or (m.role = 'legal_advisor' and e.full_answers_verified_at is not null)));
  end if;
  return false;
end;
$$;

-- Has p_user left this entity for good: his account is gone or awaiting deletion, or
-- he has no membership row other than 'removed' (a firm's owner never leaves his
-- firm)? A change of holder away from such a person may be free (library_seat_assign).
create or replace function public.library_seat_holder_gone(p_kind text, p_entity uuid, p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user is null or not exists (select 1 from public.profiles p where p.id = p_user) then return true; end if;
  if exists (select 1 from public.account_deletion_requests r
              where r.user_id = p_user and r.status in ('requested', 'purging', 'blocked')) then
    return true;
  end if;
  if p_kind = 'firm' then
    return not exists (select 1 from public.firm_profiles e where e.id = p_entity and e.owner_user_id = p_user)
       and not exists (select 1 from public.firm_members m where m.firm_id = p_entity and m.user_id = p_user and m.status <> 'removed');
  elsif p_kind = 'business' then
    return not exists (select 1 from public.business_members m where m.business_id = p_entity and m.user_id = p_user and m.status <> 'removed');
  elsif p_kind = 'government' then
    return not exists (select 1 from public.government_members m where m.gov_id = p_entity and m.user_id = p_user and m.status <> 'removed');
  elsif p_kind = 'ngo' then
    return not exists (select 1 from public.ngo_members m where m.ngo_id = p_entity and m.user_id = p_user and m.status <> 'removed');
  end if;
  return true;
end;
$$;

-- Does a named seat open the library to p_user NOW? Paid order, not closed, in
-- its period, and he is still an eligible member; a seat paid in gateway TEST mode
-- opens it to a test account only (review M3, 18 Dec 2026).
create or replace function public.library_seat_active_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and exists (
    select 1
      from public.library_seats s
      join public.payment_orders o on o.id = s.order_id and o.status = 'paid'
     where s.holder_user_id = p_user
       and s.closed_at is null
       and s.starts_at <= now() and s.ends_at > now()
       and (not (o.live is false or coalesce(o.metadata ->> 'gateway_mode', '') = 'test') or public.is_test_account(p_user))
       and public.library_seat_holder_ok(s.entity_kind, s.entity_id, p_user));
$$;

-- The library pass each seat that opens the library to p_user now stands for
-- (lib-q1 / lib-q2 / lib-annual): the full text and the library assistant treat
-- a seat holder as that pass's holder. Empty when none.
create or replace function public.library_seat_plan_refs(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.array_agg(distinct s.plan_ref), array[]::text[])
    from public.library_seats s
    join public.payment_orders o on o.id = s.order_id and o.status = 'paid'
   where p_user is not null
     and s.holder_user_id = p_user
     and s.closed_at is null
     and s.starts_at <= now() and s.ends_at > now()
     and (not (o.live is false or coalesce(o.metadata ->> 'gateway_mode', '') = 'test') or public.is_test_account(p_user))
     and public.library_seat_holder_ok(s.entity_kind, s.entity_id, p_user);
$$;

-- The positions an entity holds: seats RUNNING now (started, not ended) of a paid,
-- live order, not closed. Review (18 Dec 2026): positions are seats running at the
-- same time — an upcoming renewal and a test-mode seat are not positions.
create or replace function public.library_seats_held(p_kind text, p_entity uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
    from public.library_seats s
    join public.payment_orders o on o.id = s.order_id and o.status = 'paid'
   where s.entity_kind = p_kind and s.entity_id = p_entity
     and s.closed_at is null and s.starts_at <= now() and s.ends_at > now()
     and not (o.live is false or coalesce(o.metadata ->> 'gateway_mode', '') = 'test');
$$;

-- ── 4. checkout: the positions, under the entity's lock ──────────────────────
-- 'reserved' | 'pending' (another reservation of this entity may still be paid)
-- | 'changed' (the held count moved since the price was read) | 'above_limit'
-- | 'not_owner' | 'invalid'
-- A firm bundle's order is reserved the same way (its seats are positions too),
-- with no price check: its seats are part of the bundle's price.
create or replace function public.library_seat_reserve(p_order uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o        public.payment_orders%rowtype;
  v_meta   jsonb;
  v_kind   text;
  v_entity uuid;
  v_count  int;
  v_first  int;
  v_held   int;
  v_bundle boolean := false;
begin
  select * into o from public.payment_orders where id = p_order for update;
  if not found or o.status <> 'created' then return 'invalid'; end if;
  if o.kind = 'plan' and o.item_id in ('firm-bundle-5', 'firm-bundle-15') then
    v_bundle := true;
  elsif o.kind <> 'seats' then
    return 'invalid';
  end if;
  v_meta := o.metadata -> 'library_seats';
  if v_meta is null or pg_catalog.jsonb_typeof(v_meta) <> 'object' then return 'invalid'; end if;
  begin
    v_kind := v_meta ->> 'entity_kind';
    v_entity := (v_meta ->> 'entity_id')::uuid;
    v_count := (v_meta ->> 'count')::int;
    v_first := (v_meta ->> 'first_position')::int;
  exception when others then
    return 'invalid';
  end;
  if v_count is null or v_count < 1 then return 'invalid'; end if;
  if v_bundle then
    if v_kind is distinct from 'firm' or v_count > 2 then return 'invalid'; end if;
  elsif v_first is null or v_first < 1 then
    return 'invalid';
  end if;
  if not exists (select 1 from public.library_seat_entity_of(o.user_id) e where e.entity_kind = v_kind and e.entity_id = v_entity) then
    return 'not_owner';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('library_seats:' || v_kind || ':' || v_entity::text));

  if exists (
    select 1 from public.payment_orders x
     where x.id <> o.id
       and ((x.kind in ('seats', 'plan')
             and x.metadata -> 'library_seats' ->> 'entity_id' = v_entity::text
             and x.metadata -> 'library_seats' ? 'reserved_at')
            or (x.kind = 'plan' and x.user_id = o.user_id and x.item_id in ('firm-bundle-5', 'firm-bundle-15')))
       -- open within the payment form's life, or paid and its seats not made yet
       and ((x.status in ('created', 'initiated') and x.created_at > now() - interval '65 minutes')
            or (x.status = 'paid' and coalesce(x.paid_at, x.created_at) > now() - interval '1 day'
                and not exists (select 1 from public.library_seats s where s.order_id = x.id)))) then
    return 'pending';
  end if;

  if v_bundle then
    update public.payment_orders
       set metadata = pg_catalog.jsonb_set(metadata, '{library_seats,reserved_at}', pg_catalog.to_jsonb(now()))
     where id = o.id;
    return 'reserved';
  end if;

  v_held := public.library_seats_held(v_kind, v_entity);
  if v_held + 1 <> v_first then return 'changed'; end if;
  if v_held + v_count > 15 then return 'above_limit'; end if;

  update public.payment_orders
     set metadata = pg_catalog.jsonb_set(metadata, '{library_seats,reserved_at}', pg_catalog.to_jsonb(now()))
   where id = o.id;
  return 'reserved';
end;
$$;

-- ── 5. fulfilment: the order's seats, once ────────────────────────────────────
-- 'created' | 'already' (this order's seats exist) | 'not_paid' | 'no_entity'
-- | 'invalid'. A firm bundle passes its seat count; an extra-seat order's count
-- and positions are the ones it was priced with (metadata.library_seats).
create or replace function public.library_seat_fulfil(
  p_order uuid,
  p_seats int,
  p_plan_ref text,
  p_starts timestamptz,
  p_ends timestamptz,
  p_points_per_seat int)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o        public.payment_orders%rowtype;
  v_kind   text;
  v_entity uuid;
  v_count  int;
  v_first  int;
  v_source text;
  v_seat   uuid;
  v_test   boolean;
  v_carry  uuid;
  v_lot    uuid;
  i        int;
begin
  if p_plan_ref is null or p_plan_ref not in ('lib-q1', 'lib-q2', 'lib-annual')
     or p_starts is null or p_ends is null or p_ends <= p_starts
     or p_points_per_seat is null or p_points_per_seat < 0 then
    return 'invalid';
  end if;
  select * into o from public.payment_orders where id = p_order;
  if not found then return 'invalid'; end if;
  if o.status <> 'paid' then return 'not_paid'; end if;
  if exists (select 1 from public.library_seats s where s.order_id = p_order) then return 'already'; end if;

  if o.kind = 'seats' then
    v_source := 'extra';
    begin
      v_kind := o.metadata -> 'library_seats' ->> 'entity_kind';
      v_entity := (o.metadata -> 'library_seats' ->> 'entity_id')::uuid;
      v_count := (o.metadata -> 'library_seats' ->> 'count')::int;
      v_first := (o.metadata -> 'library_seats' ->> 'first_position')::int;
    exception when others then
      return 'invalid';
    end;
    if v_count is null or v_count < 1 or v_count > 15 or v_first is null or v_first < 1
       or (p_seats is not null and p_seats <> v_count) then
      return 'invalid';
    end if;
    if not exists (select 1 from public.library_seat_entity_of(o.user_id) e where e.entity_kind = v_kind and e.entity_id = v_entity) then
      return 'no_entity';
    end if;
  elsif o.kind = 'plan' and o.item_id in ('firm-bundle-5', 'firm-bundle-15') then
    v_source := 'bundle';
    select e.entity_kind, e.entity_id into v_kind, v_entity from public.library_seat_entity_of(o.user_id) e;
    if v_kind is distinct from 'firm' then return 'no_entity'; end if;
    v_count := p_seats;
    if v_count is null or v_count < 1 or v_count > 2 then return 'invalid'; end if;
  else
    return 'invalid';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('library_seats:' || v_kind || ':' || v_entity::text));
  if exists (select 1 from public.library_seats s where s.order_id = p_order) then return 'already'; end if;
  -- a bundle's positions: the seats running when its period starts (a renewal follows the
  -- seat it renews, so it takes that seat's place, not one after it)
  if v_first is null then
    select count(*)::int + 1 into v_first
      from public.library_seats s
      join public.payment_orders so on so.id = s.order_id and so.status = 'paid'
     where s.entity_kind = v_kind and s.entity_id = v_entity and s.closed_at is null
       and s.starts_at <= greatest(p_starts, now()) and s.ends_at > greatest(p_starts, now())
       and not (so.live is false or coalesce(so.metadata ->> 'gateway_mode', '') = 'test');
  end if;
  v_test := (o.live is false or coalesce(o.metadata ->> 'gateway_mode', '') = 'test');

  for i in 1 .. v_count loop
    insert into public.library_seats (entity_kind, entity_id, owner_user_id, order_id, slot, position, source,
                                      plan_ref, starts_at, ends_at, points_total)
    values (v_kind, v_entity, o.user_id, o.id, i, v_first + i - 1, v_source,
            p_plan_ref, p_starts, p_ends, p_points_per_seat)
    returning id into v_seat;
    insert into public.library_seat_events (seat_id, actor_id, action, note)
    values (v_seat, null, 'created', 'order ' || o.id::text);

    -- Review (18 Dec 2026): a renewed bundle carries the holder of the same slot forward
    -- when its period follows his running seat. The renewal's points are his at once,
    -- ending with the new period (a refund of the renewal revokes them).
    if v_source = 'bundle' then
      v_carry := null;
      select x.holder_user_id into v_carry
        from public.library_seats x
        join public.payment_orders xo on xo.id = x.order_id and xo.status = 'paid'
       where x.entity_kind = v_kind and x.entity_id = v_entity and x.source = 'bundle' and x.slot = i
         and x.order_id <> o.id and x.closed_at is null and x.holder_user_id is not null
         and x.ends_at > now() and x.ends_at <= p_starts
       order by x.ends_at desc, x.id
       limit 1;
      if v_carry is not null
         and public.library_seat_holder_ok(v_kind, v_entity, v_carry)
         and (not v_test or public.is_test_account(v_carry))
         and not exists (select 1 from public.library_seats y
                           join public.payment_orders yo on yo.id = y.order_id and yo.status = 'paid'
                          where y.entity_kind = v_kind and y.entity_id = v_entity and y.holder_user_id = v_carry
                            and y.id <> v_seat and y.closed_at is null and y.ends_at > now()
                            and y.starts_at < p_ends and p_starts < y.ends_at) then
        v_lot := null;
        if p_points_per_seat > 0 then
          v_lot := public.credit_wallet_points(v_carry, p_points_per_seat, 'grant', p_ends, null,
                                               'library_seat:' || v_seat::text, 'library_agent');
        end if;
        update public.library_seats
           set holder_user_id = v_carry, holder_since = now(), last_holder_user_id = v_carry,
               points_lot_id = v_lot, points_credited_at = now(), updated_at = now()
         where id = v_seat;
        insert into public.library_seat_events (seat_id, actor_id, action, holder_after, note)
        values (v_seat, null, 'assigned', v_carry, 'renewal');
      end if;
    end if;
  end loop;
  return 'created';
end;
$$;

-- ── 6. the manager's actions ──────────────────────────────────────────────────
-- jsonb {ok: true, …} or {ok: false, error: not_found | not_manager | closed |
-- not_eligible | already_holds | limit}
create or replace function public.library_seat_assign(p_actor uuid, p_seat uuid, p_holder uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s        public.library_seats%rowtype;
  v_prev   uuid;
  v_counts boolean := false;
  v_lot    uuid;
  v_carry  int := 0;
  v_give   int := 0;
begin
  if p_actor is null or p_seat is null or p_holder is null then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select * into s from public.library_seats where id = p_seat;
  if not found then return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not exists (select 1 from public.library_seat_managed_entity(p_actor) m
                  where m.entity_kind = s.entity_kind and m.entity_id = s.entity_id) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_manager');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('library_seats:' || s.entity_kind || ':' || s.entity_id::text));
  select * into s from public.library_seats where id = p_seat for update;

  if s.closed_at is not null or s.ends_at <= now()
     or not exists (select 1 from public.payment_orders o where o.id = s.order_id and o.status = 'paid') then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if s.holder_user_id = p_holder then
    return pg_catalog.jsonb_build_object('ok', true, 'unchanged', true, 'replacements_left', greatest(0, 2 - s.replacements_used));
  end if;
  if not public.library_seat_holder_ok(s.entity_kind, s.entity_id, p_holder) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_eligible');
  end if;
  -- review M3 (18 Dec 2026): a seat paid in gateway TEST mode goes to a test account only
  if exists (select 1 from public.payment_orders o
              where o.id = s.order_id and (o.live is false or coalesce(o.metadata ->> 'gateway_mode', '') = 'test'))
     and not public.is_test_account(p_holder) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_eligible');
  end if;

  -- one running seat per person per entity at a time: no other open seat of his whose
  -- period overlaps this one (the next period's seat may be his)
  if exists (select 1 from public.library_seats x
               join public.payment_orders xo on xo.id = x.order_id and xo.status = 'paid'
              where x.entity_kind = s.entity_kind and x.entity_id = s.entity_id
                and x.holder_user_id = p_holder and x.id <> s.id
                and x.closed_at is null and x.ends_at > now()
                and x.starts_at < s.ends_at and s.starts_at < x.ends_at) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'already_holds');
  end if;

  -- Review M1 (18 Dec 2026): every change of holder in the seat's period counts, a
  -- suspended holder's too. It is free only when the previous holder left the entity
  -- (removed, account gone or awaiting deletion) AND the new holder never held this seat.
  v_prev := coalesce(s.holder_user_id, s.last_holder_user_id);
  v_counts := v_prev is not null and v_prev <> p_holder
              and (not public.library_seat_holder_gone(s.entity_kind, s.entity_id, v_prev)
                   or exists (select 1 from public.library_seat_events e
                               where e.seat_id = s.id and e.holder_after = p_holder));
  if v_counts and s.replacements_used >= 2 then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'limit', 'replacements_left', 0);
  end if;

  -- the seat's points stay with the seat: what the person leaving did not use
  -- goes back and on to the new holder (never more than the seat brought)
  if s.points_lot_id is not null and exists (select 1 from public.points_lots l where l.id = s.points_lot_id) then
    v_carry := s.points_carry + public.revoke_lot(s.points_lot_id, 'admin_adjustment');
  else
    v_carry := s.points_carry;
  end if;
  v_give := case when s.points_credited_at is null then s.points_total else v_carry end;

  update public.library_seats
     set holder_user_id = p_holder,
         holder_since = now(),
         last_holder_user_id = p_holder,
         replacements_used = replacements_used + case when v_counts then 1 else 0 end,
         points_lot_id = null,
         points_carry = case when s.points_credited_at is null then 0 else v_carry end,
         updated_at = now()
   where id = s.id;

  if v_give > 0 then
    v_lot := public.credit_wallet_points(p_holder, v_give, 'grant', s.ends_at, null,
                                         'library_seat:' || s.id::text, 'library_agent');
    update public.library_seats
       set points_lot_id = v_lot, points_carry = 0, points_credited_at = coalesce(points_credited_at, now())
     where id = s.id;
  elsif s.points_credited_at is null then
    update public.library_seats set points_credited_at = now() where id = s.id;
  end if;

  insert into public.library_seat_events (seat_id, actor_id, action, holder_before, holder_after)
  values (s.id, p_actor, case when s.holder_user_id is null then 'assigned' else 'replaced' end, s.holder_user_id, p_holder);
  return pg_catalog.jsonb_build_object('ok', true, 'counted', v_counts,
                                       'replacements_left', greatest(0, 2 - s.replacements_used - case when v_counts then 1 else 0 end));
end;
$$;

create or replace function public.library_seat_withdraw(p_actor uuid, p_seat uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s      public.library_seats%rowtype;
  v_back int := 0;
begin
  if p_actor is null or p_seat is null then return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into s from public.library_seats where id = p_seat;
  if not found then return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if not exists (select 1 from public.library_seat_managed_entity(p_actor) m
                  where m.entity_kind = s.entity_kind and m.entity_id = s.entity_id) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_manager');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('library_seats:' || s.entity_kind || ':' || s.entity_id::text));
  select * into s from public.library_seats where id = p_seat for update;
  if s.holder_user_id is null then return pg_catalog.jsonb_build_object('ok', true, 'unchanged', true); end if;
  -- what he did not use stays with the seat for the next holder
  if s.points_lot_id is not null and exists (select 1 from public.points_lots l where l.id = s.points_lot_id) then
    v_back := public.revoke_lot(s.points_lot_id, 'admin_adjustment');
  end if;
  update public.library_seats
     set holder_user_id = null, holder_since = null, points_lot_id = null,
         points_carry = points_carry + v_back, updated_at = now()
   where id = s.id;
  insert into public.library_seat_events (seat_id, actor_id, action, holder_before)
  values (s.id, p_actor, 'withdrawn', s.holder_user_id);
  return pg_catalog.jsonb_build_object('ok', true);
end;
$$;

-- ── 7. what the screens show ──────────────────────────────────────────────────
create or replace function public.library_seats_overview(p_kind text, p_entity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_seats   jsonb;
  v_members jsonb;
begin
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'id', s.id, 'slot', s.slot, 'position', s.position, 'source', s.source,
           'order_id', s.order_id, 'starts_at', s.starts_at, 'ends_at', s.ends_at,
           'holder_user_id', s.holder_user_id, 'holder_name', hp.display_name,
           'holder_active', s.holder_user_id is not null and public.library_seat_holder_ok(s.entity_kind, s.entity_id, s.holder_user_id),
           'replacements_used', s.replacements_used, 'points_total', s.points_total,
           'test', (o.live is false or coalesce(o.metadata ->> 'gateway_mode', '') = 'test'),
           'state', case when s.closed_at is not null or o.status <> 'paid' then 'closed'
                         when s.ends_at <= now() then 'ended'
                         when s.starts_at > now() then 'upcoming'
                         else 'active' end)
         order by s.ends_at desc, s.position), '[]'::jsonb)
    into v_seats
    from public.library_seats s
    join public.payment_orders o on o.id = s.order_id
    left join public.profiles hp on hp.id = s.holder_user_id
   where s.entity_kind = p_kind and s.entity_id = p_entity;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
           'user_id', m.user_id, 'name', p.display_name,
           'eligible', public.library_seat_holder_ok(p_kind, p_entity, m.user_id))
         order by p.display_name nulls last, m.user_id), '[]'::jsonb)
    into v_members
    from (select f.owner_user_id as user_id from public.firm_profiles f where p_kind = 'firm' and f.id = p_entity
          union select fm.user_id from public.firm_members fm where p_kind = 'firm' and fm.firm_id = p_entity and fm.status = 'active'
          union select bm.user_id from public.business_members bm where p_kind = 'business' and bm.business_id = p_entity and bm.status = 'active'
          union select gm.user_id from public.government_members gm where p_kind = 'government' and gm.gov_id = p_entity and gm.status = 'active'
          union select nm.user_id from public.ngo_members nm where p_kind = 'ngo' and nm.ngo_id = p_entity and nm.status = 'active') m
    join public.profiles p on p.id = m.user_id;

  return pg_catalog.jsonb_build_object(
    'entity_kind', p_kind, 'entity_id', p_entity,
    'held', public.library_seats_held(p_kind, p_entity),
    'seats', v_seats, 'members', v_members);
end;
$$;

do $grants$
declare f text;
begin
  foreach f in array array[
    'public.library_seat_entity_of(uuid)', 'public.library_seat_managed_entity(uuid)',
    'public.library_seat_holder_ok(text,uuid,uuid)', 'public.library_seat_holder_gone(text,uuid,uuid)',
    'public.library_seat_active_for(uuid)', 'public.library_seat_plan_refs(uuid)',
    'public.library_seats_held(text,uuid)', 'public.library_seat_reserve(uuid)',
    'public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)',
    'public.library_seat_assign(uuid,uuid,uuid)', 'public.library_seat_withdraw(uuid,uuid)',
    'public.library_seats_overview(text,uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $grants$;

-- library_access_for and finish_payment_refund run as their owner: it must be able
-- to call the seat reader and revoke_lot (service role only), as 20261231_10 did
-- for acts_as_platform_staff.
do $owners$
declare r record;
begin
  for r in select distinct pg_catalog.pg_get_userbyid(p.proowner) as owner
             from pg_catalog.pg_proc p
            where p.oid in (to_regprocedure('public.library_access_for(uuid)'),
                            to_regprocedure('public.finish_payment_refund(uuid,text,text)'),
                            to_regprocedure('public.library_seat_active_for(uuid)')) loop
    execute format('grant execute on function public.library_seat_active_for(uuid) to %I', r.owner);
    execute format('grant execute on function public.library_seat_holder_ok(text,uuid,uuid) to %I', r.owner);
    execute format('grant execute on function public.library_seat_holder_gone(text,uuid,uuid) to %I', r.owner);
    execute format('grant execute on function public.is_test_account(uuid) to %I', r.owner);
  end loop;
end $owners$;

-- ── 8. library_access_for: the named seat, one more way in ──────────────────
-- From 20261231_10's body; only the «seat» lines are new.
create or replace function public.library_access_for(p_user uuid)
returns table (allowed boolean, account_key text, via text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type     text;
  v_kind     text;
  v_key      text;
  v_override boolean;
  v_expires  timestamptz;
  v_with_sub boolean;
  v_map      jsonb;
  v_allowed  boolean;
begin
  if p_user is null then
    raise exception 'library_access_for: p_user is required' using errcode = '22023';
  end if;

  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  if v_type is null then
    return query select false, null::text, 'no_profile'::text;
    return;
  end if;
  -- 20261231_10 (marketing role unlock): the admin account is platform staff only. A
  -- marketing admin gets no account key, so only an exception opens the library to it.
  if v_type = 'admin' and public.acts_as_platform_staff(p_user) then
    return query select true, 'admin'::text, 'admin'::text;
    return;
  end if;

  if v_type = 'lawyer' then
    select lp.practice_kind into v_kind from public.lawyer_profiles lp where lp.user_id = p_user;
  end if;
  v_key := case
    when v_type = 'lawyer' then case when v_kind = 'consultant' then 'consultant' else 'lawyer' end
    when v_type in ('firm', 'individual', 'provider') then v_type
    when v_type in ('corporate', 'micro', 'government', 'ngo') then 'business'
    else null end;

  select o.allowed, o.expires_at, o.ends_with_subscription
    into v_override, v_expires, v_with_sub
    from public.library_access_user_overrides o where o.user_id = p_user;
  -- l12_rules (Q94a): an exception with an end is in force only while its
  -- date is ahead or, when it ends with the subscription, while a library
  -- grant covers now. Out of force it is ignored (the type's switch answers).
  if v_override is not null and (
       (v_expires is null and not coalesce(v_with_sub, false))
       or (v_expires is not null and v_expires > now())
       or (coalesce(v_with_sub, false) and exists (
             select 1 from public.library_access_grants g
              where g.user_id = p_user and g.starts_at <= now() and g.ends_at > now()))) then
    return query select v_override, v_key, 'override'::text;
    return;
  end if;

  if v_key is null then
    return query select false, null::text, 'type'::text;
    return;
  end if;

  select ps.value into v_map from public.platform_settings ps where ps.key = 'library_access_by_account_type';
  v_allowed := case when pg_catalog.jsonb_typeof(v_map -> v_key) = 'boolean' then (v_map ->> v_key)::boolean
                    else v_key = 'lawyer' end;
  -- 20270119_60 (owner v9, OWN16-08 / OWN16-15): where the type's switch says no,
  -- a named library seat the person holds now says yes — the seat, never the type.
  if not v_allowed and public.library_seat_active_for(p_user) then
    return query select true, v_key, 'seat'::text;
    return;
  end if;
  return query select v_allowed, v_key, 'type'::text;
end;
$$;

-- ── 9. finish_payment_refund: an order's seats close with it ─────────────────
-- From 20261204_20's body; only the «20270119_60» block is new.
create or replace function public.finish_payment_refund(p_order uuid, p_token text, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.payment_orders%rowtype; lot record; purchased record; seat record; removed integer := 0; tier_now text := 'free'; now_at timestamptz := now(); job jsonb;
begin
  select * into o from public.payment_orders where id = p_order for update;
  if not found then raise exception 'refund_order_missing' using errcode = '22023'; end if;
  job := o.metadata -> 'refund_job';
  if p_token is null or p_method is null or p_method not in ('void','refund')
     or job ->> 'token' is distinct from p_token or job ->> 'method' is distinct from p_method then
    raise exception 'refund_claim_mismatch' using errcode = '22023';
  end if;
  if job ->> 'state' = 'done' then return jsonb_build_object('done',true,'duplicate',true,'tier',job ->> 'tier'); end if;
  if job ->> 'state' is distinct from 'processing' then raise exception 'refund_claim_not_processing' using errcode = '22023'; end if;
  if o.status <> 'paid' then raise exception 'refund_order_closed' using errcode = '22023'; end if;

  -- Touch only grants made for this order; never cancel a later purchase.
  if o.kind = 'plan' then
    select id,started_at,metadata into purchased from public.subscriptions
      where metadata ->> 'order_id' = o.id::text and user_id = o.user_id limit 1;
    update public.subscriptions set status = 'cancelled', cancelled_at = now_at, auto_renew = false, updated_at = now_at
     where metadata ->> 'order_id' = o.id::text and user_id = o.user_id;
    -- Restore a latest renewal's still-valid predecessors only when no newer
    -- plan runs. An admin cancellation or refunded prior period stays closed.
    if purchased.id is not null and not exists (select 1 from public.subscriptions s
       where s.user_id = o.user_id and s.status = 'active' and (s.current_period_end is null or s.current_period_end > now_at)) then
      update public.subscriptions s set status = 'active',cancelled_at = null,updated_at = now_at
       where s.user_id = o.user_id and s.id::text in
         (select jsonb_array_elements_text(coalesce(purchased.metadata -> 'replaced_ids','[]'::jsonb)))
         and s.status = 'cancelled' and s.cancelled_at = purchased.started_at
         and (s.current_period_end is null or s.current_period_end > now_at)
         and not exists (select 1 from public.payment_orders previous
                         where previous.id::text = s.metadata ->> 'order_id' and previous.status in ('refunded','voided'));
    end if;
  end if;
  -- 20261204_20 (batch l14): a library order's grant, and the library pass a
  -- bundle PLAN order brought (keyed on the same order), close with it.
  if o.kind in ('plan', 'library') then
    update public.library_access_grants
       set ends_at = greatest(starts_at + interval '1 second', now_at)
     where order_id = o.id and ends_at > now_at;
  end if;
  -- 20270119_60 (release 30): the named library seats a firm bundle or an
  -- extra-seat order brought close with it, and the points their first holder
  -- received go back (those lots are the holder's, not on this order).
  if o.kind in ('plan', 'seats') then
    for seat in select s.id, s.points_lot_id from public.library_seats s
                 where s.order_id = o.id and s.closed_at is null order by s.id for update loop
      update public.library_seats set closed_at = now_at, closed_reason = 'refund', updated_at = now_at where id = seat.id;
      insert into public.library_seat_events (seat_id, actor_id, action, note) values (seat.id, null, 'closed', 'refund');
      -- review (18 Dec 2026): a lot gone with its holder's account never stops the refund
      if seat.points_lot_id is not null and exists (select 1 from public.points_lots l where l.id = seat.points_lot_id) then
        perform public.revoke_lot(seat.points_lot_id, 'refund_revoke');
      end if;
    end loop;
  end if;
  for lot in select id from public.points_lots where order_id = o.id order by id for update loop
    removed := removed + public.revoke_lot(lot.id,'refund_revoke');
  end loop;
  select s.tier into tier_now from public.subscriptions s
   where s.user_id = o.user_id and s.status = 'active' and (s.current_period_end is null or s.current_period_end > now_at)
   order by case s.tier when 'enterprise' then 6 when 'corp' then 5 when 'max' then 4 when 'pro' then 3 when 'ai' then 2 when 'shield' then 1 else 0 end desc limit 1;
  tier_now := coalesce(tier_now,'free');
  job := job || jsonb_build_object('state','done','finished_at',now_at,'tier',tier_now,'points_revoked',removed);
  update public.payment_orders
     set status = case p_method when 'void' then 'voided' else 'refunded' end,
         refunded_halalas = total_halalas, refunded_at = now_at,
         metadata = metadata || jsonb_build_object('refund_job',job)
   where id = o.id;
  -- An audit failure rolls back reversal and stamp together; retry finishes
  -- from the gateway's already-refunded state without charging/refunding again.
  insert into public.admin_audit_events (actor_id,actor_type,action,target_type,target_id,before_state,after_state,metadata)
  values ((select id from public.profiles where id = (job ->> 'actor_id')::uuid),'admin','payment_refunded','payment_order',o.id::text,
          jsonb_build_object('status',o.status),jsonb_build_object('status',case p_method when 'void' then 'voided' else 'refunded' end,'refunded_halalas',o.total_halalas),
          jsonb_build_object('method',p_method,'points_revoked',removed,'payment_id',o.moyasar_payment_id,'refund_actor_id',job ->> 'actor_id'));
  return jsonb_build_object('done',true,'duplicate',false,'tier',tier_now,'points_revoked',removed);
end $$;
revoke all on function public.finish_payment_refund(uuid,text,text) from public, anon, authenticated;
grant execute on function public.finish_payment_refund(uuid,text,text) to service_role;

-- ── 10. self-check ────────────────────────────────────────────────────────────
do $check$
begin
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.library_access_for(uuid)'::regprocedure), 'library_seat_active_for') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.library_access_for(uuid)'::regprocedure), 'acts_as_platform_staff') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.finish_payment_refund(uuid,text,text)'::regprocedure), 'library_seats') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.finish_payment_refund(uuid,text,text)'::regprocedure), 'o.kind in (''plan'', ''library'')') = 0 then
    raise exception '20270119_60 self-check: a replaced function lost a rule';
  end if;
  if has_table_privilege('authenticated', 'public.library_seats', 'SELECT')
     or has_table_privilege('anon', 'public.library_seats', 'SELECT')
     or has_function_privilege('authenticated', 'public.library_seat_assign(uuid,uuid,uuid)', 'EXECUTE') then
    raise exception '20270119_60 self-check: a session can reach the seats';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.library_seats'::regclass and c.contype = 'f'
                    and c.confrelid = 'public.points_lots'::regclass and c.confdeltype = 'n')
     or to_regclass('public.library_seats_one_per_person') is not null then
    raise exception '20270119_60 self-check: the seat points pointer or the one-seat rule is not the reviewed one';
  end if;
  raise notice '20270119_60 library named seats: OK';
end $check$;

commit;

notify pgrst, 'reload schema';
