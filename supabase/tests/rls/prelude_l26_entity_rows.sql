-- prelude_l26_entity_rows.sql — chain step (NOT a migration) for
-- l26_entity_rows_backfill.test.sql.
--
-- The business_delegations chain gives the real firm_profiles /
-- business_profiles / firm_members / business_members, both owner-membership
-- triggers (20260903, 20260914) and handle_new_user. 20261126_50 cannot load
-- on that chain (it needs lawyer practice_kind, lawyer_clients,
-- team_invitations, …), so its firm_profiles half is copied here VERBATIM
-- (lines 215-293: firm_kind + max_seats, kind_from_signup, kind_guard;
-- 528-576: firm_plan_seat_cap, firm_seat_cap; 621-659: the seat-cap guard on
-- firm_members) — the triggers the backfill's inserts fire on prod.
-- Then the fixtures (synthetic ids, no real accounts):
--   F1  firm      WITHOUT a firm_profiles row      (signed up individual, type set by hand — the admin path)
--   C1  corporate WITHOUT a business_profiles row  (same)
--   F2  firm      WITH its row (handle_new_user at signup)
--   C2  corporate WITH its row (handle_new_user at signup)
--   L1  lawyer    (signup), I1 individual (signup) — must stay untouched
--   F3  firm      WITHOUT a row, ACTIVE lawyer of F2's firm      — must be SKIPPED (fix round 1)
--   C3  corporate WITHOUT a row, ACTIVE employee of C2's company — must be SKIPPED
--   C4  corporate WITHOUT a row, only INVITED to C2's company     — gets its row
\set ON_ERROR_STOP on

-- ── 20261126_50, verbatim ──────────────────────────────────────────────────
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.firm_profiles add column if not exists firm_kind text not null default 'law_firm';
-- The seat override this file reads. Every live database has it (20260603);
-- the guard only matters to a schema built without it.
alter table public.firm_profiles add column if not exists max_seats int not null default 5;

do $c$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.firm_profiles'::regclass
                    and conname = 'firm_profiles_firm_kind_check') then
    alter table public.firm_profiles
      add constraint firm_profiles_firm_kind_check check (firm_kind in ('law_firm', 'consulting_office'));
  end if;
end
$c$;

comment on column public.firm_profiles.firm_kind is
  'R9 (20261126_50): law_firm = شركة / مكتب محاماة; consulting_office = مكتب استشارات مرخص (Art. 18). Set at signup (metadata firm_kind) or by the onboarding claim; a session never changes it.';

create or replace function public.firm_profile_kind_from_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_meta jsonb;
begin
  if new.firm_kind is distinct from 'law_firm' then
    return new;   -- an explicit value (the claim route) stands
  end if;
  begin
    select pg_catalog.to_jsonb(u) -> 'raw_user_meta_data' into v_meta
      from auth.users u
     where u.id = new.owner_user_id;
    if v_meta is not null and pg_catalog.jsonb_typeof(v_meta) = 'object'
       and v_meta ->> 'firm_kind' = 'consulting_office' then
      new.firm_kind := 'consulting_office';
    end if;
  exception when others then
    raise warning 'firm_profile_kind_from_signup: % (%) — firm of % kept law_firm', sqlerrm, sqlstate, new.owner_user_id;
  end;
  return new;
end
$fn$;

comment on function public.firm_profile_kind_from_signup() is
  'R9 (20261126_50): BEFORE INSERT on firm_profiles — firm_kind = consulting_office when the signup metadata says exactly that. Never raises.';

drop trigger if exists trg_firm_profiles_kind_from_signup on public.firm_profiles;
create trigger trg_firm_profiles_kind_from_signup
  before insert on public.firm_profiles
  for each row execute function public.firm_profile_kind_from_signup();

create or replace function public.firm_profile_kind_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $fn$
begin
  if current_user in ('anon', 'authenticated')
     and ((tg_op = 'INSERT' and new.firm_kind is distinct from 'law_firm')
          or (tg_op = 'UPDATE' and (new.firm_kind is distinct from old.firm_kind
                                    or new.max_seats is distinct from old.max_seats))) then
    raise exception 'firm_kind_locked' using errcode = '42501';
  end if;
  return new;
end
$fn$;

comment on function public.firm_profile_kind_guard() is
  'R9 / seat cap (20261126_50): anon / authenticated never set firm_kind or max_seats (SECURITY INVOKER on purpose: it reads current_user).';

drop trigger if exists trg_firm_profiles_kind_guard on public.firm_profiles;
create trigger trg_firm_profiles_kind_guard
  before insert or update of firm_kind, max_seats on public.firm_profiles
  for each row execute function public.firm_profile_kind_guard();

create or replace function public.firm_plan_seat_cap(p_plan text)
returns int
language sql
immutable
set search_path = ''
as $fn$
  select case p_plan
           when 'firm-enterprise' then 15
           when 'firm-basic'      then 5
           else null
         end;
$fn$;

comment on function public.firm_plan_seat_cap(text) is
  'Seat cap (20261126_50, owner TODO S10 «8»: 5/15): firm-basic 5, firm-enterprise 15; null for any other plan.';

create or replace function public.firm_seat_cap(p_firm uuid)
returns int
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_owner    uuid;
  v_override int;
  v_plan     int;
begin
  select fp.owner_user_id, coalesce((pg_catalog.to_jsonb(fp) ->> 'max_seats')::int, 5)
    into v_owner, v_override
    from public.firm_profiles fp
   where fp.id = p_firm;
  if not found then
    return 0;
  end if;
  if to_regclass('public.subscriptions') is not null then
    execute 'select max(public.firm_plan_seat_cap(s.plan_id))
               from public.subscriptions s
              where (s.user_id = $1 or (s.entity_type = ''firm'' and s.entity_id = $2))
                and s.status = ''active''
                and (s.current_period_end is null or s.current_period_end > now())'
      into v_plan using v_owner, p_firm;
  end if;
  return greatest(coalesce(v_plan, 0), coalesce(v_override, 5));
end
$fn$;

comment on function public.firm_seat_cap(uuid) is
  'Seat cap (20261126_50): greatest(the active firm plan''s seats — basic 5, enterprise 15 —, firm_profiles.max_seats). max_seats is the per-firm override raised by sales/admin.';

create or replace function public.firm_seat_cap_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_cap int;
  v_n   int;
begin
  if new.status not in ('invited', 'active', 'suspended') then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.status in ('invited', 'active', 'suspended')
     and old.firm_id = new.firm_id then
    return new;   -- already a seat: accept, suspend, re-activate
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('firm_seats:' || new.firm_id::text));
  v_cap := public.firm_seat_cap(new.firm_id);
  select count(*) into v_n
    from public.firm_members m
   where m.firm_id = new.firm_id
     and m.id is distinct from new.id
     and m.status in ('invited', 'active', 'suspended');
  if v_n >= v_cap then
    raise exception 'firm_seats_full' using errcode = 'P0001', detail = 'firm_members';
  end if;
  return new;
end
$fn$;

comment on function public.firm_seat_cap_guard() is
  'Seat cap (20261126_50): a firm_members row that BECOMES a seat is refused when the firm is full (firm_seat_cap). Keyed on the row, so the service role is held too.';

drop trigger if exists trg_firm_seat_cap on public.firm_members;
create trigger trg_firm_seat_cap
  before insert or update of status, firm_id on public.firm_members
  for each row execute function public.firm_seat_cap_guard();

-- ── public.user_settings (handle_new_user inserts a row for every user; the
--    live database has it, this chain does not — same stub as
--    business_delegations.test.sql) ─────────────────────────────────────────
create table if not exists public.user_settings (
  user_id     uuid primary key references public.profiles(id) on delete cascade,
  preferences jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now()
);

-- ── fixtures ───────────────────────────────────────────────────────────────
insert into auth.users (id, email, raw_user_meta_data) values
  ('f1000000-0000-0000-0000-0000000000f1', 'f1@l26.test', '{"user_type":"individual","display_name":"F1"}'::jsonb),
  ('c1000000-0000-0000-0000-0000000000c1', 'c1@l26.test', '{"user_type":"individual","display_name":"C1"}'::jsonb),
  ('f2000000-0000-0000-0000-0000000000f2', 'f2@l26.test', '{"user_type":"firm","display_name":"F2"}'::jsonb),
  ('c2000000-0000-0000-0000-0000000000c2', 'c2@l26.test', '{"user_type":"corporate","company_name":"شركة اختبار","display_name":"C2"}'::jsonb),
  ('11000000-0000-0000-0000-0000000000a1', 'l1@l26.test', '{"user_type":"lawyer","display_name":"L1"}'::jsonb),
  ('12000000-0000-0000-0000-0000000000a2', 'i1@l26.test', '{"user_type":"individual","display_name":"I1"}'::jsonb),
  -- fix round 1: members of ANOTHER firm / company
  ('f3000000-0000-0000-0000-0000000000f3', 'f3@l26.test', '{"user_type":"individual","display_name":"F3"}'::jsonb),
  ('c3000000-0000-0000-0000-0000000000c3', 'c3@l26.test', '{"user_type":"individual","display_name":"C3"}'::jsonb),
  ('c4000000-0000-0000-0000-0000000000c4', 'c4@l26.test', '{"user_type":"individual","display_name":"C4"}'::jsonb);

-- F3: an ACTIVE lawyer of F2's firm; C3: an ACTIVE employee of C2's company;
-- C4: only INVITED to C2's company (an invitation does not block)
insert into public.firm_members (firm_id, user_id, role, status)
select f.id, 'f3000000-0000-0000-0000-0000000000f3', 'lawyer', 'active'
  from public.firm_profiles f where f.owner_user_id = 'f2000000-0000-0000-0000-0000000000f2';
insert into public.business_members (business_id, user_id, role, status)
select b.id, 'c3000000-0000-0000-0000-0000000000c3', 'employee', 'active'
  from public.business_profiles b where b.owner_user_id = 'c2000000-0000-0000-0000-0000000000c2';
insert into public.business_members (business_id, user_id, role, status)
select b.id, 'c4000000-0000-0000-0000-0000000000c4', 'employee', 'invited'
  from public.business_profiles b where b.owner_user_id = 'c2000000-0000-0000-0000-0000000000c2';

-- the admin's old path: the type alone
update public.profiles set user_type = 'firm'      where id = 'f1000000-0000-0000-0000-0000000000f1';
update public.profiles set user_type = 'corporate' where id = 'c1000000-0000-0000-0000-0000000000c1';
update public.profiles set user_type = 'firm'      where id = 'f3000000-0000-0000-0000-0000000000f3';
update public.profiles set user_type = 'corporate' where id in ('c3000000-0000-0000-0000-0000000000c3', 'c4000000-0000-0000-0000-0000000000c4');

do $$
begin
  if (select count(*) from public.firm_profiles where owner_user_id = 'f1000000-0000-0000-0000-0000000000f1') <> 0
     or (select count(*) from public.business_profiles where owner_user_id = 'c1000000-0000-0000-0000-0000000000c1') <> 0 then
    raise exception 'FIXTURE FAIL: F1 / C1 must start without their entity row';
  end if;
  if (select count(*) from public.firm_profiles where owner_user_id = 'f2000000-0000-0000-0000-0000000000f2') <> 1
     or (select count(*) from public.business_profiles where owner_user_id = 'c2000000-0000-0000-0000-0000000000c2') <> 1 then
    raise exception 'FIXTURE FAIL: handle_new_user built no row for F2 / C2';
  end if;
  if (select user_type from public.profiles where id = '11000000-0000-0000-0000-0000000000a1') <> 'lawyer' then
    raise exception 'FIXTURE FAIL: L1 is not a lawyer';
  end if;
  if (select count(*) from public.firm_profiles where owner_user_id = 'f3000000-0000-0000-0000-0000000000f3') <> 0
     or (select count(*) from public.business_profiles
          where owner_user_id in ('c3000000-0000-0000-0000-0000000000c3', 'c4000000-0000-0000-0000-0000000000c4')) <> 0 then
    raise exception 'FIXTURE FAIL: F3 / C3 / C4 must start without their own entity row';
  end if;
  if (select count(*) from public.firm_members where user_id = 'f3000000-0000-0000-0000-0000000000f3' and status = 'active') <> 1
     or (select count(*) from public.business_members where user_id = 'c3000000-0000-0000-0000-0000000000c3' and status = 'active') <> 1
     or (select count(*) from public.business_members where user_id = 'c4000000-0000-0000-0000-0000000000c4' and status = 'invited') <> 1 then
    raise exception 'FIXTURE FAIL: the F3 / C3 / C4 memberships are not in place';
  end if;
  raise notice 'FIXTURES OK: F1 / C1 without a row, F2 / C2 with one, L1 lawyer, I1 individual; F3 / C3 active members elsewhere, C4 invited only';
end $$;
