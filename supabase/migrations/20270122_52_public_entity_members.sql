-- =============================================================================
-- Migration: 20270122_52_public_entity_members.sql   (verify id: public_entity_members)
-- =============================================================================
-- PURPOSE (B 5.7, the owner's yes of 19 Dec 2026 to question 25 of release 30):
--   government bodies and associations invite their members as firms and
--   companies do. The consent itself is in place since 20270119_50: an insert by
--   the owner is an invitation, and only the invited person accepts it. This file
--   adds what the screens need:
--   1. government_users_cap(gov): how many users the body's plan has, its own
--      account included. The published government plans say it
--      (src/constants/pricing/pricing.government.ts): the evaluation 1 user, the
--      department licence 10, the enterprise licence 100. The plan is the body's
--      running subscription (written by the administration or a purchase, never by
--      its owner); none running = the evaluation. Library seats it has bought
--      count too: a body that paid for three seats may invite three people to
--      hold them.
--   2. government_seat_cap_guard(): the cap held in the database, for an
--      invitation, and for a removed member who is invited again. Accepting,
--      suspending and re-activating change nothing. Members of today stay.
--   3. public_entity_member_status(kind, entity): {used, cap} for the team page.
--      The association plans name no number of users: cap is null, no limit.
--   4. leave_public_entity(kind, entity): a member leaves by himself, suspended
--      or not, as leave_firm does for an office. The account's owner does not leave it.
--
-- RUN ORDER: after 20270119_50 and 20270119_60. Until it runs, the team pages say
--   that invitations are not active yet, and nothing is written. Idempotent.
--
-- ROLLBACK
--   drop trigger trg_government_seat_cap on public.government_members;
--   drop function public.government_seat_cap_guard(), public.public_entity_member_status(text, uuid),
--     public.leave_public_entity(text, uuid), public.government_users_cap(uuid),
--     public.government_plan_users(text, text);
-- =============================================================================

set lock_timeout = '5s';

begin;

-- 1) the users of a government plan ---------------------------------------------
--    The catalogue's own row (government-pro) is the department licence. Another
--    plan given by the administration counts by its tier.

create or replace function public.government_plan_users(p_plan text, p_tier text)
returns integer
language sql
immutable
set search_path to ''
as $$
  select case
           when p_plan = 'gov-eval'                             then 1
           when p_plan in ('gov-department', 'government-pro')  then 10
           when p_plan = 'gov-enterprise'                       then 100
           when p_tier in ('max', 'corp', 'enterprise')         then 100
           when p_tier in ('shield', 'ai', 'pro')               then 10
           else 1
         end;
$$;

create or replace function public.government_users_cap(p_gov uuid)
returns integer
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_owner uuid;
  v_users integer;
  v_seats integer;
begin
  select g.owner_user_id into v_owner from public.government_profiles g where g.id = p_gov;
  if not found then
    return 0;
  end if;
  select max(public.government_plan_users(s.plan_id, s.tier)) into v_users
    from public.subscriptions s
   where (s.user_id = v_owner or (s.entity_type = 'government' and s.entity_id = p_gov))
     and s.status = 'active' and (s.current_period_end is null or s.current_period_end > now());
  select count(*) into v_seats
    from public.library_seats l
    join public.payment_orders o on o.id = l.order_id and o.status = 'paid'
   where l.entity_kind = 'government' and l.entity_id = p_gov and l.closed_at is null
     and l.starts_at <= now() and l.ends_at > now();   -- a seat renewed early counts once
  return greatest(coalesce(v_users, 1), 1 + v_seats);
end;
$$;

-- 2) the cap, held where the row is written --------------------------------------

create or replace function public.government_seat_cap_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_used integer;
begin
  if new.status not in ('invited', 'active', 'suspended') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status in ('invited', 'active', 'suspended') and old.gov_id = new.gov_id then
    return new;   -- already counted: accept, suspend, re-activate
  end if;
  if exists (select 1 from public.government_profiles g where g.id = new.gov_id and g.owner_user_id = new.user_id) then
    return new;   -- the body's own account
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('government_seats:' || new.gov_id::text));
  select count(*) into v_used
    from public.government_members m
    join public.government_profiles g on g.id = m.gov_id and g.owner_user_id <> m.user_id
   where m.gov_id = new.gov_id and m.id is distinct from new.id and m.status in ('invited', 'active', 'suspended');
  if v_used + 1 >= public.government_users_cap(new.gov_id) then
    raise exception 'government_seats_full' using errcode = 'P0001', detail = 'government_members';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_government_seat_cap on public.government_members;
create trigger trg_government_seat_cap
  before insert or update of status, gov_id on public.government_members
  for each row execute function public.government_seat_cap_guard();

-- 3) what the team page shows ------------------------------------------------------

create or replace function public.public_entity_member_status(p_kind text, p_entity uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_used integer;
begin
  if p_kind = 'government' then
    select count(*) into v_used
      from public.government_members m
      join public.government_profiles g on g.id = m.gov_id and g.owner_user_id <> m.user_id
     where m.gov_id = p_entity and m.status in ('invited', 'active', 'suspended');
    return jsonb_build_object('used', v_used + 1, 'cap', public.government_users_cap(p_entity));
  elsif p_kind = 'ngo' then
    select count(*) into v_used
      from public.ngo_members m
      join public.ngo_profiles g on g.id = m.ngo_id and g.owner_user_id <> m.user_id
     where m.ngo_id = p_entity and m.status in ('invited', 'active', 'suspended');
    return jsonb_build_object('used', v_used + 1, 'cap', null);
  end if;
  raise exception 'public_entity_member_status: unknown kind' using errcode = '22023';
end;
$$;

-- 4) a member leaves by himself -----------------------------------------------------

create or replace function public.leave_public_entity(p_kind text, p_entity uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'leave_public_entity: sign in' using errcode = '42501';
  end if;
  if p_kind = 'government' then
    if exists (select 1 from public.government_profiles g where g.id = p_entity and g.owner_user_id = v_uid) then
      raise exception 'leave_public_entity: the account''s owner does not leave it' using errcode = '42501';
    end if;
    update public.government_members set status = 'removed' where gov_id = p_entity and user_id = v_uid and status in ('active', 'suspended');
  elsif p_kind = 'ngo' then
    if exists (select 1 from public.ngo_profiles g where g.id = p_entity and g.owner_user_id = v_uid) then
      raise exception 'leave_public_entity: the account''s owner does not leave it' using errcode = '42501';
    end if;
    update public.ngo_members set status = 'removed' where ngo_id = p_entity and user_id = v_uid and status in ('active', 'suspended');
  else
    raise exception 'leave_public_entity: unknown kind' using errcode = '22023';
  end if;
  if not found then
    raise exception 'leave_public_entity: no membership here' using errcode = 'P0002';
  end if;
  return true;
end;
$$;

do $do$
declare
  f text;
begin
  foreach f in array array['public.government_plan_users(text, text)', 'public.government_users_cap(uuid)', 'public.government_seat_cap_guard()',
                           'public.public_entity_member_status(text, uuid)', 'public.leave_public_entity(text, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  grant execute on function public.leave_public_entity(text, uuid) to authenticated;
end
$do$;

commit;

notify pgrst, 'reload schema';
