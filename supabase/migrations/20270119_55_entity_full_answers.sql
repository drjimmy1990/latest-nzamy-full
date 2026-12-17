-- 20270119_55_entity_full_answers.sql  (release 30, G6; owner v9 OWN16-23, 16 Dec 2026)
--
-- A company, a government body or an association gets the practical level in the AI
-- tools, as every client does. Where it PROVES a legal department of its own or a
-- licensed lawyer or adviser, its people get the full professional level. The proof
-- is judged by the team, so the mark is the team's:
--
--   business_profiles / government_profiles / ngo_profiles
--     full_answers_verified_at   when the team verified it; null = the practical level
--
--   entity_full_answers_set()    the only writer: a member of the administration, with
--                                a reason, and the audit row in the same transaction.
--                                The permission («verifications.decide») is asked by
--                                the page before it calls.
--   entity_full_answers_of()     does this person belong to a verified entity: its
--                                owner, or a member who accepted the invitation himself
--                                and is active. The entity's owner must still hold an
--                                account of the entity's kind.
--   trigger entity_full_answers_guard
--     - a signed-in session can never set, move or clear the mark (the columns a
--       session may update are named ones, 20260922_03; this holds if that changes);
--     - the mark falls, with an audit row, when what it rests on is withdrawn: the
--       company says it has no legal department any more, or its verification is
--       rejected or suspended.
--
-- has_legal_dept, service_model and metadata stay what they are: the entity's own
-- word. They never raise the level.
--
-- Run after 20270119_50 (government_members / ngo_members.accepted_at), before or
-- after the deploy: until it runs, every entity keeps the practical level and the
-- page says nothing. Idempotent.
--
-- ROLLBACK
--   drop trigger entity_full_answers_guard on each of the three tables;
--   drop function public.entity_full_answers_guard(), public.entity_full_answers_of(uuid),
--     public.entity_full_answers_set(uuid, uuid, boolean, text), public.entity_full_answers_state(uuid);
--   alter table … drop column full_answers_verified_at on the three tables.

set lock_timeout = '5s';

begin;

alter table public.business_profiles   add column if not exists full_answers_verified_at timestamptz;
alter table public.government_profiles add column if not exists full_answers_verified_at timestamptz;
alter table public.ngo_profiles        add column if not exists full_answers_verified_at timestamptz;

comment on column public.business_profiles.full_answers_verified_at is
  'OWN16-23: the team verified a legal department, lawyer or adviser; its people get the full AI level. Written by entity_full_answers_set() only.';
comment on column public.government_profiles.full_answers_verified_at is
  'OWN16-23: the team verified a legal department, lawyer or adviser; its people get the full AI level. Written by entity_full_answers_set() only.';
comment on column public.ngo_profiles.full_answers_verified_at is
  'OWN16-23: the team verified a legal department, lawyer or adviser; its people get the full AI level. Written by entity_full_answers_set() only.';

create or replace function public.entity_full_answers_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb := pg_catalog.to_jsonb(new);
  v_why text;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.full_answers_verified_at := null; end if;
    return new;
  end if;
  if auth.uid() is not null then new.full_answers_verified_at := old.full_answers_verified_at; end if;
  if old.full_answers_verified_at is null or new.full_answers_verified_at is null then return new; end if;

  -- has_legal_dept is the company table's only; verification_status is on all three
  v_old := pg_catalog.to_jsonb(old);
  if v_old ->> 'has_legal_dept' = 'true' and v_new ->> 'has_legal_dept' = 'false' then
    v_why := 'legal_department_withdrawn';
  elsif v_new ->> 'verification_status' in ('rejected', 'suspended')
        and v_new ->> 'verification_status' is distinct from v_old ->> 'verification_status' then
    v_why := 'verification_' || (v_new ->> 'verification_status');
  end if;
  if v_why is null then return new; end if;

  new.full_answers_verified_at := null;
  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (auth.uid(), case when auth.uid() is null then 'system' else 'user' end, 'entity_full_answers_withdrawn', tg_table_name, new.owner_user_id::text,
          pg_catalog.jsonb_build_object('full_answers_verified_at', old.full_answers_verified_at),
          pg_catalog.jsonb_build_object('full_answers_verified_at', null),
          pg_catalog.jsonb_build_object('cause', v_why));
  return new;
end;
$$;

revoke all on function public.entity_full_answers_guard() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['business_profiles', 'government_profiles', 'ngo_profiles'] loop
    execute format('drop trigger if exists entity_full_answers_guard on public.%I', t);
    execute format('create trigger entity_full_answers_guard before insert or update on public.%I
                      for each row execute function public.entity_full_answers_guard()', t);
  end loop;
end $$;

-- ── who gets the level ──────────────────────────────────────────────────────

create or replace function public.entity_full_answers_of(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
           select 1 from public.business_profiles e
             join public.profiles o on o.id = e.owner_user_id and o.user_type = 'corporate'
            where e.full_answers_verified_at is not null
              and (e.owner_user_id = p_user
                   or exists (select 1 from public.business_members m
                               where m.business_id = e.id and m.user_id = p_user and m.status = 'active' and m.accepted_at is not null)))
      or exists (
           select 1 from public.government_profiles e
             join public.profiles o on o.id = e.owner_user_id and o.user_type = 'government'
            where e.full_answers_verified_at is not null
              and (e.owner_user_id = p_user
                   or exists (select 1 from public.government_members m
                               where m.gov_id = e.id and m.user_id = p_user and m.status = 'active' and m.accepted_at is not null)))
      or exists (
           select 1 from public.ngo_profiles e
             join public.profiles o on o.id = e.owner_user_id and o.user_type = 'ngo'
            where e.full_answers_verified_at is not null
              and (e.owner_user_id = p_user
                   or exists (select 1 from public.ngo_members m
                               where m.ngo_id = e.id and m.user_id = p_user and m.status = 'active' and m.accepted_at is not null)));
$$;

comment on function public.entity_full_answers_of(uuid) is
  'OWN16-23: true when this person is the owner or an accepted, active member of an entity the team verified. Service role only.';

-- ── the switch on the admin user page ───────────────────────────────────────

create or replace function public.entity_full_answers_state(p_owner uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type  text;
  v_state jsonb;
begin
  select p.user_type into v_type from public.profiles p where p.id = p_owner;
  if v_type = 'corporate' then
    select pg_catalog.jsonb_build_object('name', e.company_name_ar, 'verified_at', e.full_answers_verified_at, 'claims_legal_department', e.has_legal_dept, 'status', e.verification_status)
      into v_state from public.business_profiles e where e.owner_user_id = p_owner limit 1;
  elsif v_type = 'government' then
    select pg_catalog.jsonb_build_object('name', e.entity_name_ar, 'verified_at', e.full_answers_verified_at, 'status', e.verification_status)
      into v_state from public.government_profiles e where e.owner_user_id = p_owner limit 1;
  elsif v_type = 'ngo' then
    select pg_catalog.jsonb_build_object('name', e.org_name_ar, 'verified_at', e.full_answers_verified_at, 'status', e.verification_status)
      into v_state from public.ngo_profiles e where e.owner_user_id = p_owner limit 1;
  end if;
  return v_state; -- null: this account owns no such entity
end;
$$;

-- ok | unchanged | no_entity | rejected_entity | not_authorized | invalid
create or replace function public.entity_full_answers_set(p_actor uuid, p_owner uuid, p_on boolean, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type   text;
  v_table  text;
  v_before timestamptz;
  v_status text;
  v_after  timestamptz;
begin
  if p_actor is null or p_owner is null or p_on is null or p_reason is null
     or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 10 and 300 then
    return 'invalid';
  end if;
  -- a member of the administration, and never on an entity of his own
  perform 1 from public.platform_staff s
    join public.profiles p on p.id = s.user_id
   where s.user_id = p_actor and p.user_type = 'admin' and s.staff_role <> 'marketing';
  if not found or p_actor = p_owner then return 'not_authorized'; end if;

  select p.user_type into v_type from public.profiles p where p.id = p_owner;
  v_table := case v_type when 'corporate' then 'business_profiles' when 'government' then 'government_profiles' when 'ngo' then 'ngo_profiles' end;
  if v_table is null then return 'no_entity'; end if;

  execute pg_catalog.format('select full_answers_verified_at, verification_status from public.%I where owner_user_id = $1 order by id limit 1 for update', v_table)
    into v_before, v_status using p_owner;
  if v_status is null then return 'no_entity'; end if;
  if p_on = (v_before is not null) then return 'unchanged'; end if;
  if p_on and v_status in ('rejected', 'suspended') then return 'rejected_entity'; end if;

  v_after := case when p_on then pg_catalog.now() end;
  execute pg_catalog.format('update public.%I set full_answers_verified_at = $1 where owner_user_id = $2', v_table) using v_after, p_owner;

  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', case when p_on then 'entity_full_answers_verified' else 'entity_full_answers_removed' end, v_table, p_owner::text,
          pg_catalog.jsonb_build_object('full_answers_verified_at', v_before),
          pg_catalog.jsonb_build_object('full_answers_verified_at', v_after),
          pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason)));
  return 'ok';
end;
$$;

revoke all on function public.entity_full_answers_of(uuid) from public, anon, authenticated;
revoke all on function public.entity_full_answers_state(uuid) from public, anon, authenticated;
revoke all on function public.entity_full_answers_set(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.entity_full_answers_of(uuid) to service_role;
grant execute on function public.entity_full_answers_state(uuid) to service_role;
grant execute on function public.entity_full_answers_set(uuid, uuid, boolean, text) to service_role;

commit;

notify pgrst, 'reload schema';
