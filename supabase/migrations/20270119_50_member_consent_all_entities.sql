-- 20270119_50_member_consent_all_entities.sql  (release 30, G1)
--
-- A person is an active member of a firm, a company, a government body or an
-- association only after HE accepts the invitation. 20260922_02 stated that for
-- an UPDATE on firm_members / business_members; this file states it for every
-- write of a signed-in session, on the four membership tables alike:
--
--   INSERT   another person's row is always an unanswered invitation:
--            status 'invited', accepted_at null, whatever was sent
--   UPDATE   a row never moves to another person, entity or id
--            'active' only from 'active', or from 'suspended' with an acceptance
--            'removed' goes back only to 'invited' (a new invitation, a new answer)
--            'invited' always clears the old acceptance
--            accepted_at is written by the invited person's own answer only
--   INVITEE  unchanged: active or removed, every other column pinned
--   OWNER    the entity owner's own row needs no invitation (the bootstrap
--            triggers ensure_firm/business_owner_membership write it)
--   ADMIN    an administrator's session no longer writes memberships; the admin
--            pages never did (no admin route touches these tables). He still reads.
--
-- The service role (no auth.uid()) is not limited: it writes after the person's
-- acceptance. Existing active members stay: government_members / ngo_members had
-- no accepted_at column; their active rows get their own created_at as the date.
-- Firm / company rows are not touched (an active row without a date stays active
-- and its role stays editable; _verify_parts counts them).
--
-- Run after 20260922_02, 20261206_70 and 20270115_20. A later re-run of
-- 20260921_03 or 20260922_02 puts the older policies / guard back: run this file
-- again after either. Idempotent. Safe before or after the deploy.
--
-- ROLLBACK
--   run 20260922_02 again (the older guard, BEFORE UPDATE only), then
--     drop policy "<t>: owner can insert" / "<t>: owner can update" on public.<t>;
--     create policy "<t>: owner or admin can insert" / "... can update" as in 20260921_03;
--   the two accepted_at columns may stay (nothing else reads them).

begin;

do $$
declare t text;
begin
  foreach t in array array['government_members', 'ngo_members'] loop
    if not exists (select 1 from pg_catalog.pg_attribute a
                    where a.attrelid = ('public.' || t)::regclass and a.attname = 'accepted_at' and not a.attisdropped) then
      execute format('alter table public.%I add column accepted_at timestamptz', t);
      -- once, with the column: the members of today keep their membership
      execute format('update public.%I set accepted_at = created_at where status in (''active'', ''suspended'')', t);
    end if;
  end loop;
end $$;

create or replace function public.entity_member_invitation_answer_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid   uuid := auth.uid();
  v_owner uuid;
  v_key   text;
  old_j   jsonb;
  new_j   jsonb;
  pinned  jsonb;
begin
  -- The service role, a cron job, a migration: it writes after the person's own
  -- acceptance, and RLS / the grants decide who holds that key.
  if v_uid is null then
    return new;
  end if;

  new_j := to_jsonb(new);
  v_key := case tg_table_name
             when 'firm_members' then 'firm_id'
             when 'business_members' then 'business_id'
             when 'government_members' then 'gov_id'
             when 'ngo_members' then 'ngo_id'
           end;

  -- ── the invited person answers his own invitation ─────────────────────────
  if tg_op = 'UPDATE' then
    old_j := to_jsonb(old);
    if old.user_id = v_uid and old.status = 'invited' then
      -- An answer is «accept» or «decline». Anything else is not an answer, and
      -- the policy's WITH CHECK refuses it too.
      if new.status is distinct from 'active' and new.status is distinct from 'removed' then
        raise exception
          'entity_member_invitation_answer_guard: an invitee may only accept (active) or decline (removed) their own invitation, not %',
          coalesce(new.status, '<null>')
          using errcode = '42501';
      end if;
      -- OLD wholesale, then only the answer through: role, permissions,
      -- department, metadata, user_id and the entity key are not his to send.
      pinned := old_j || jsonb_build_object('status', new.status, 'updated_at', new.updated_at);
      if new.status = 'active' and (pinned ->> 'accepted_at') is null then
        pinned := jsonb_set(pinned, '{accepted_at}', to_jsonb(now()));
      end if;
      new := jsonb_populate_record(new, pinned);
      return new;
    end if;

    -- ── nobody moves a membership ──────────────────────────────────────────
    if new.id is distinct from old.id
       or new.user_id is distinct from old.user_id
       or (new_j ->> v_key) is distinct from (old_j ->> v_key) then
      raise exception 'entity_member_invitation_answer_guard: a membership does not move to another person or entity'
        using errcode = '42501';
    end if;
  end if;

  -- ── the entity owner's own row needs no invitation ───────────────────────
  if tg_table_name = 'firm_members' then
    select e.owner_user_id into v_owner from public.firm_profiles e where e.id = (new_j ->> v_key)::uuid;
  elsif tg_table_name = 'business_members' then
    select e.owner_user_id into v_owner from public.business_profiles e where e.id = (new_j ->> v_key)::uuid;
  elsif tg_table_name = 'government_members' then
    select e.owner_user_id into v_owner from public.government_profiles e where e.id = (new_j ->> v_key)::uuid;
  elsif tg_table_name = 'ngo_members' then
    select e.owner_user_id into v_owner from public.ngo_profiles e where e.id = (new_j ->> v_key)::uuid;
  end if;
  if v_owner is not null and new.user_id = v_owner then
    return new;
  end if;

  -- ── everybody else: an insert is an invitation, never a membership ───────
  if tg_op = 'INSERT' then
    new := jsonb_populate_record(new, jsonb_build_object('status', 'invited', 'accepted_at', null));
    return new;
  end if;

  -- accepted_at is the only record that the person said yes: cleared by a new
  -- invitation, written by his own answer above, never by another hand.
  if new.status = 'invited' then
    new := jsonb_populate_record(new, jsonb_build_object('accepted_at', null));
  elsif (new_j ->> 'accepted_at') is distinct from (old_j ->> 'accepted_at') then
    new := jsonb_populate_record(new, jsonb_build_object('accepted_at', old_j -> 'accepted_at'));
  end if;

  if old.status = 'removed' and new.status is distinct from 'removed' and new.status is distinct from 'invited' then
    raise exception
      'entity_member_invitation_answer_guard: a removed member comes back by a new invitation that he accepts himself'
      using errcode = '42501';
  end if;

  -- THE CONSENT INVARIANT, for every row that is not already active.
  if new.status = 'active' and old.status is distinct from 'active'
     and not (old.status = 'suspended' and (old_j ->> 'accepted_at') is not null) then
    raise exception
      'entity_member_invitation_answer_guard: a membership cannot be active while accepted_at is null - only the invited person may accept their own invitation'
      using errcode = '42501';
  end if;

  return new;
end
$function$;

comment on function public.entity_member_invitation_answer_guard() is
  'G1 (release 30): a signed-in session can only invite; the invited person alone makes a membership active (20270119_50).';

revoke all on function public.entity_member_invitation_answer_guard() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('firm_members',       'firm_id',     'is_firm_owner'),
      ('business_members',   'business_id', 'is_business_owner'),
      ('government_members', 'gov_id',      'is_government_owner'),
      ('ngo_members',        'ngo_id',      'is_ngo_owner')
    ) as v(t, k, f)
  loop
    execute format('drop trigger if exists %I on public.%I', 'trg_' || r.t || '_invitation_answer', r.t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.entity_member_invitation_answer_guard()',
                   'trg_' || r.t || '_invitation_answer', r.t);

    execute format('drop policy if exists %I on public.%I', r.t || ': owner or admin can insert', r.t);
    execute format('drop policy if exists %I on public.%I', r.t || ': owner or admin can update', r.t);
    execute format('drop policy if exists %I on public.%I', r.t || ': owner can insert', r.t);
    execute format('drop policy if exists %I on public.%I', r.t || ': owner can update', r.t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.%I(%I))',
                   r.t || ': owner can insert', r.t, r.f, r.k);
    execute format('create policy %I on public.%I for update to authenticated using (public.%I(%I)) with check (public.%I(%I))',
                   r.t || ': owner can update', r.t, r.f, r.k, r.f, r.k);
  end loop;
end $$;

do $$
declare n int;
begin
  select count(*) into n from pg_catalog.pg_trigger g
   where not g.tgisinternal and g.tgname like 'trg\_%\_members\_invitation\_answer'
     and g.tgtype::int & 4 = 4 and g.tgtype::int & 16 = 16 and g.tgtype::int & 2 = 2;
  if n <> 4 then
    raise exception '20270119_50: % of 4 membership tables carry the BEFORE INSERT OR UPDATE guard', n;
  end if;
  raise notice '20270119_50: OK - an insert is an invitation and only the invited person activates it, on the four membership tables';
end $$;

commit;

notify pgrst, 'reload schema';
