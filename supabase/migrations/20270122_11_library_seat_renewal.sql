-- =============================================================================
-- 20270122_11_library_seat_renewal.sql — release 33, track A (owner v10, 19 Dec
-- 2026, R30 Q9: «تثبيت سعر المقعد الإضافي عند تجديده»)   verify id: r33_seat_renewal
--
-- WHAT
--   An extra named library seat is RENEWED: an order that names the seat makes the
--   seat's next twelve months, from the day it ends, at the same position, for the
--   same holder, at the price it was bought at. Before this, each seat order was a new
--   seat priced at the next position, starting the day it was paid.
--
--   1. library_seats.renews_seat_id: the seat a renewal follows. One open renewal per
--      seat (unique index); a refunded renewal frees its place.
--   2. library_seat_renewal_of(seat): may this seat be renewed now, and at what price.
--      {seat_id, state, position, price_sar, ends_at, opens_on, closes_on}; state:
--        due       | bundle (it renews with the firm's bundle) | closed | renewed
--        too_early (more than 60 days before its last day, Riyadh)
--        too_late  (more than 30 days after it: a new seat at today's price)
--        no_price  (its order does not say what it cost: never a guess)
--      price_sar: before VAT, the price the seat was BOUGHT at: the order's kept_sar when
--      it carries one (a year paid at 1,990 while the firm's bundle ran keeps the bought
--      price aside), else the line of its position (fix round, MONEY-review I6). The app
--      still asks the lower of it and 1,990 while a bundle runs.
--   3. library_seat_renewals(kind, entity): the same for every extra seat of an entity
--      (the seats screen and the checkout read this one answer).
--   4. library_seat_reserve / library_seat_fulfil: re-created from 20270119_60 (their
--      newest bodies) WORD FOR WORD, plus the branch of an order whose
--      metadata.library_seats names renews_seat_id. New answers: reserve 'not_renewable',
--      fulfil 'renewed' (another paid order renewed the seat first: nothing is made and
--      the order goes to the refund review). Every other order behaves as before.
--      A renewal paid after the seat ended starts on the day it is fulfilled: the closed
--      days are not charged.
--
-- WHO CAN DO WHAT — SECURITY DEFINER, search_path '', EXECUTE for service_role only.
--
-- ORDER: after 20270119_60. Either order with the deploy: without this file the screen
--   shows no renewal button and a renewal link answers «غير متاح بعد».
--   A later re-run of 20270119_60 takes the renewal branch out: run this file again
--   after it. Idempotent: twice is the same as once.
--
-- ROLLBACK (by hand; before any renewal was paid — after one, keep the column)
--   re-run 20270119_60 (library_seat_reserve, library_seat_fulfil);
--   drop function public.library_seat_renewals(text, uuid), public.library_seat_renewal_of(uuid);
--   alter table public.library_seats drop column renews_seat_id;
-- =============================================================================

set lock_timeout = '5s';

begin;

do $pre$
begin
  if to_regclass('public.library_seats') is null
     or to_regprocedure('public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)') is null then
    raise exception '20270122_11: run 20270119_60_library_named_seats.sql first';
  end if;
end $pre$;

-- ── 1. the seat a renewal follows ─────────────────────────────────────────────
alter table public.library_seats add column if not exists renews_seat_id uuid
  references public.library_seats(id) on delete set null;
comment on column public.library_seats.renews_seat_id is
  '20270122_11 (owner v10, R30 Q9): the seat whose next period this one is; null = bought new or a bundle''s seat.';
create unique index if not exists library_seats_renews_key
  on public.library_seats (renews_seat_id) where renews_seat_id is not null and closed_at is null;

-- ── 2. may this seat be renewed now, and at what price ────────────────────────
create or replace function public.library_seat_renewal_of(p_seat uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s        public.library_seats%rowtype;
  o        record;
  v_today  date := (now() at time zone 'Asia/Riyadh')::date;
  v_last   date;
  v_price  int;
  v_state  text;
begin
  select * into s from public.library_seats x where x.id = p_seat;
  if not found then return null; end if;
  select po.status, po.metadata into o from public.payment_orders po where po.id = s.order_id;
  v_last := (s.ends_at at time zone 'Asia/Riyadh')::date;
  if s.source <> 'extra' then
    v_state := 'bundle';
  elsif s.closed_at is not null or o.status is distinct from 'paid' then
    v_state := 'closed';
  elsif exists (select 1 from public.library_seats r where r.renews_seat_id = s.id and r.closed_at is null) then
    v_state := 'renewed';
  elsif v_today < v_last - 60 then
    v_state := 'too_early';
  elsif v_today > v_last + 30 then
    v_state := 'too_late';
  else
    -- whole riyals before VAT: the bought price a renewal kept aside (one that cannot be
    -- read gives no price, never the lower line), else the line of this seat's position
    if o.metadata -> 'library_seats' ? 'kept_sar' then
      if (o.metadata -> 'library_seats' ->> 'kept_sar') ~ '^[1-9][0-9]{0,5}$' then
        v_price := (o.metadata -> 'library_seats' ->> 'kept_sar')::int;
      end if;
    else
    select (l.line ->> 'sar')::int into v_price
      from pg_catalog.jsonb_array_elements(case when pg_catalog.jsonb_typeof(o.metadata -> 'library_seats' -> 'lines') = 'array'
                                                then o.metadata -> 'library_seats' -> 'lines' else '[]'::jsonb end) as l(line)
     where l.line ->> 'position' = s.position::text and (l.line ->> 'sar') ~ '^[1-9][0-9]{0,5}$'
     limit 1;
    end if;
    v_state := case when v_price is null then 'no_price' else 'due' end;
  end if;
  return pg_catalog.jsonb_build_object('seat_id', s.id, 'state', v_state, 'position', s.position, 'price_sar', v_price,
                                       'ends_at', s.ends_at, 'opens_on', v_last - 60, 'closes_on', v_last + 30);
end;
$$;

create or replace function public.library_seat_renewals(p_kind text, p_entity uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.jsonb_agg(public.library_seat_renewal_of(s.id) order by s.ends_at, s.position, s.id), '[]'::jsonb)
    from public.library_seats s
   where s.entity_kind = p_kind and s.entity_id = p_entity and s.source = 'extra';
$$;

-- ── 3. checkout: from 20270119_60 §4, plus the renewal ────────────────────────
-- 'reserved' | 'pending' | 'changed' | 'above_limit' | 'not_owner' | 'invalid'
-- | 'not_renewable' (the named seat is not due, not this entity's, or not its mode)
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
  v_renews uuid;            -- 20270122_11: the seat this order renews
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
    v_renews := (v_meta ->> 'renews_seat_id')::uuid;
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

  -- 20270122_11: a renewal takes no new position — its own seat must be due, of this
  -- entity, one seat, at its own place, and paid in the mode the seat itself was paid in
  if v_renews is not null then
    if v_count <> 1
       or not exists (select 1 from public.library_seats s join public.payment_orders so on so.id = s.order_id
                       where s.id = v_renews and s.entity_kind = v_kind and s.entity_id = v_entity and s.position = v_first
                         and (so.live is false or coalesce(so.metadata ->> 'gateway_mode', '') = 'test')
                             = (coalesce(o.metadata ->> 'gateway_mode', '') = 'test'))
       or public.library_seat_renewal_of(v_renews) ->> 'state' is distinct from 'due' then
      return 'not_renewable';
    end if;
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

-- ── 4. fulfilment: from 20270119_60 §5, plus the renewal ──────────────────────
-- 'created' | 'already' | 'not_paid' | 'no_entity' | 'invalid'
-- | 'renewed' (another paid order already renewed the named seat)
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
  v_renews uuid;                          -- 20270122_11: the seat this order renews
  v_old    public.library_seats%rowtype;  -- … and its row
  v_starts timestamptz := p_starts;
  v_ends   timestamptz := p_ends;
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
      v_renews := (o.metadata -> 'library_seats' ->> 'renews_seat_id')::uuid;
    exception when others then
      return 'invalid';
    end;
    if v_count is null or v_count < 1 or v_count > 15 or v_first is null or v_first < 1
       or (p_seats is not null and p_seats <> v_count) or (v_renews is not null and v_count <> 1) then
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

  -- 20270122_11: a renewal follows the seat it names: the next twelve months from the
  -- day that seat ends (from now when it already ended), at the same position. A seat
  -- renewed meanwhile by another paid order gives nothing: 'renewed', a refund review.
  if v_renews is not null then
    select * into v_old from public.library_seats s
     where s.id = v_renews and s.entity_kind = v_kind and s.entity_id = v_entity and s.source = 'extra'
       for update;
    if not found then return 'invalid'; end if;
    if exists (select 1 from public.library_seats s where s.renews_seat_id = v_renews and s.closed_at is null) then
      return 'renewed';
    end if;
    v_first := v_old.position;
    v_starts := case when v_old.closed_at is null then greatest(v_old.ends_at, now()) else now() end;
    v_ends := v_starts + interval '12 months';
  end if;

  for i in 1 .. v_count loop
    insert into public.library_seats (entity_kind, entity_id, owner_user_id, order_id, slot, position, source,
                                      plan_ref, starts_at, ends_at, points_total, renews_seat_id)
    values (v_kind, v_entity, o.user_id, o.id, i, v_first + i - 1, v_source,
            p_plan_ref, v_starts, v_ends, p_points_per_seat, v_renews)
    returning id into v_seat;
    insert into public.library_seat_events (seat_id, actor_id, action, note)
    values (v_seat, null, 'created', 'order ' || o.id::text);

    -- Review (18 Dec 2026): a renewed bundle carries the holder of the same slot forward
    -- when its period follows his running seat. The renewal's points are his at once,
    -- ending with the new period (a refund of the renewal revokes them).
    -- 20270122_11: a renewed extra seat carries its own holder the same way.
    if v_source = 'bundle' or v_renews is not null then
      v_carry := null;
      if v_renews is not null then
        v_carry := v_old.holder_user_id;
      else
      select x.holder_user_id into v_carry
        from public.library_seats x
        join public.payment_orders xo on xo.id = x.order_id and xo.status = 'paid'
       where x.entity_kind = v_kind and x.entity_id = v_entity and x.source = 'bundle' and x.slot = i
         and x.order_id <> o.id and x.closed_at is null and x.holder_user_id is not null
         and x.ends_at > now() and x.ends_at <= p_starts
       order by x.ends_at desc, x.id
       limit 1;
      end if;
      if v_carry is not null
         and public.library_seat_holder_ok(v_kind, v_entity, v_carry)
         and (not v_test or public.is_test_account(v_carry))
         and not exists (select 1 from public.library_seats y
                           join public.payment_orders yo on yo.id = y.order_id and yo.status = 'paid'
                          where y.entity_kind = v_kind and y.entity_id = v_entity and y.holder_user_id = v_carry
                            and y.id <> v_seat and y.closed_at is null and y.ends_at > now()
                            and y.starts_at < v_ends and v_starts < y.ends_at) then
        v_lot := null;
        if p_points_per_seat > 0 then
          v_lot := public.credit_wallet_points(v_carry, p_points_per_seat, 'grant', v_ends, null,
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

do $grants$
declare f text;
begin
  foreach f in array array[
    'public.library_seat_renewal_of(uuid)', 'public.library_seat_renewals(text,uuid)', 'public.library_seat_reserve(uuid)',
    'public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $grants$;

comment on function public.library_seat_renewal_of(uuid) is
  '20270122_11 (owner v10, R30 Q9): may this extra library seat be renewed now (60 days before its last day to 30 after, Riyadh), and the price it was bought at (kept_sar of its order, else the line). Service role only.';

-- ── self-check ────────────────────────────────────────────────────────────────
do $verify$
declare f text;
begin
  foreach f in array array['public.library_seat_renewal_of(uuid)', 'public.library_seat_renewals(text,uuid)', 'public.library_seat_reserve(uuid)',
    'public.library_seat_fulfil(uuid,integer,text,timestamp with time zone,timestamp with time zone,integer)'] loop
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p where p.oid = f::regprocedure)
       or has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception '20270122_11 verify: % is not service role only with an empty search_path', f;
    end if;
  end loop;
  if to_regclass('public.library_seats_renews_key') is null then
    raise exception '20270122_11 verify: the one-renewal-per-seat index is missing';
  end if;
  raise notice 'r33_seat_renewal verify: OK';
end $verify$;

commit;

notify pgrst, 'reload schema';
