begin;
-- R28. No accounts are created or promoted by the migration.
create table public.team_controls (
  user_id uuid primary key references auth.users(id) on delete cascade,
  member text not null unique check (member in ('ashraf','rami','fawzan','bassam','majed')),
  address text not null unique check (address ~ '^[a-z][a-z0-9._-]*@nezamy[.]sa$'),
  enabled boolean not null,
  tasks text[] not null default '{}'
    check (tasks <@ array['tickets','resolve','licenses']::text[] and array_position(tasks,null) is null),
  updated_at timestamptz not null default now()
);
alter table public.team_controls enable row level security;
revoke all on public.team_controls from public,anon,authenticated,service_role;
grant select on public.team_controls to service_role;

create function public.team_control_change(p_actor uuid,p_user uuid,p_reason text,p_input jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  op text := p_input->>'op';
  m text := p_input->>'member';
  addr text := lower(p_input->>'address');
  enabled_now boolean := (p_input->>'enabled')::boolean;
  assigned text[];
  u auth.users%rowtype;
  pr public.profiles%rowtype;
  old_row public.team_controls%rowtype;
  previous jsonb := '{}';
  changed jsonb := '{}';
  pid uuid;
begin
  if p_actor is null or p_user is null or p_actor=p_user or p_reason is null
    or length(btrim(p_reason)) not between 10 and 300 or op is null then return false; end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id=s.user_id
    join auth.users a on a.id=p.id
    where p.id=p_actor and p.user_type='admin' and s.staff_role='super_admin'
    and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now())
    and exists(select 1 from auth.mfa_factors where user_id=p_actor and factor_type='totp' and status='verified')
    for share of s,p;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('team:'||p_user::text,0));
  select * into u from auth.users where id=p_user and deleted_at is null for update;
  if not found then return false; end if;
  select * into pr from public.profiles where id=p_user for update;
  if not found then return false; end if;
  select * into old_row from public.team_controls where user_id=p_user for update;
  if op='member' then
    if addr is null or lower(u.email) is distinct from addr or u.email_confirmed_at is null
      or m is null or enabled_now is null or jsonb_typeof(p_input->'tasks') is distinct from 'array'
      or addr<>(m||'@nezamy.sa')
      or (old_row.user_id is not null and (old_row.member<>m or old_row.address<>addr
        or old_row.updated_at is distinct from (p_input->>'version')::timestamptz))
      or (old_row.user_id is null and p_input->>'version' is not null)
      then return false; end if;
    if m in ('ashraf','rami') then
      if pr.user_type<>'admin' or not exists(select 1 from public.platform_staff where user_id=p_user
        and staff_role=case when m='ashraf' then 'super_admin' else 'operations' end)
        or not exists(select 1 from auth.mfa_factors where user_id=p_user and factor_type='totp' and status='verified')
        or (m='ashraf' and not enabled_now) then return false; end if;
    elsif pr.user_type<>'lawyer' or exists(select 1 from public.platform_staff where user_id=p_user)
      then return false;
    end if;
    assigned:=array(select distinct jsonb_array_elements_text(p_input->'tasks'));
    if 'resolve'=any(assigned) and not 'tickets'=any(assigned) then return false; end if;
    if old_row.user_id is not null then previous:=to_jsonb(old_row); end if;
    if not enabled_now and coalesce(old_row.enabled,true) then
      if u.banned_until>now() then return false; end if;
      update auth.users set banned_until='9999-12-31 00:00:00+00',updated_at=now() where id=p_user;
    elsif enabled_now and old_row.enabled is false then
      if u.banned_until is distinct from '9999-12-31 00:00:00+00'::timestamptz then return false; end if;
      update auth.users set banned_until=null,updated_at=now() where id=p_user;
    elsif enabled_now and u.banned_until>now() then return false;
    end if;
    insert into public.team_controls(user_id,member,address,enabled,tasks)
      values (p_user,m,addr,enabled_now,assigned)
      on conflict(user_id) do update set enabled=excluded.enabled,tasks=excluded.tasks,updated_at=clock_timestamp()
      returning to_jsonb(team_controls.*) into changed;
  else
    if pr.user_type='admin' or old_row.user_id is not null or exists(select 1 from public.platform_staff where user_id=p_user)
      or (u.banned_until>now() and op<>'restore_phone') then return false; end if;
    if op in ('phone','restore_phone') then
      if op='restore_phone' then
        if u.banned_until is null or u.banned_until<=now() then return false; end if;
        previous:=jsonb_build_object('banned_until',u.banned_until);
        update auth.users set banned_until=null,updated_at=now() where id=p_user;
      end if;
      if not public.admin_verify_phone_manually(p_actor,p_user,p_input->>'value',p_reason)
        then raise exception 'phone rejected' using errcode='23514'; end if;
      changed:=jsonb_build_object('phone_verified',true,'restored',op='restore_phone');
    elsif op='email' then
      if u.email_confirmed_at is not null or u.email is null or u.email is distinct from p_input->>'value'
         or u.email_change<>'' or u.email !~ '^[^@ ]+@[^@ ]+[.][^@ ]+$' then return false; end if;
      update auth.users set email_confirmed_at=now(),confirmation_token='',updated_at=now() where id=p_user;
      changed:='{"email_confirmed":true}';
    elsif op='license' then
      if pr.user_type<>'lawyer' or pr.phone_verified_at is null then return false; end if;
      update public.lawyer_profiles set verification_status='verified',updated_at=now()
        where user_id=p_user and verification_status='pending' and license_number=p_input->>'value'
          and btrim(license_number)<>'' and (license_expiry is null or license_expiry>=current_date);
      if not found then return false; end if;
      update public.profiles set verified_at=coalesce(verified_at,now()) where id=p_user;
      previous:='{"verification_status":"pending"}'; changed:='{"verification_status":"verified"}';
    elsif op in ('plan','arrears') then
      pid:=(p_input->>'value')::uuid;
      perform 1 from public.subscriptions where id=pid and user_id=p_user
        and status=case when op='plan' then 'trialing' else 'past_due' end
        and current_period_start<=now() and current_period_end>now() for update;
      if not found or exists(select 1 from public.subscriptions where user_id=p_user and status='active')
        then return false; end if;
      update public.subscriptions set status='active' where id=pid;
      previous:=jsonb_build_object('status',case when op='plan' then 'trialing' else 'past_due' end);
      changed:=jsonb_build_object('subscription_id',pid,'status','active');
    else return false; end if;
  end if;
  insert into public.admin_audit_events(actor_id,actor_type,action,target_type,target_id,before_state,after_state,metadata)
    values(p_actor,'admin','team_'||op,'user',p_user::text,previous,changed,jsonb_build_object('reason',btrim(p_reason)));
  return true;
end;
$$;
revoke all on function public.team_control_change(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.team_control_change(uuid,uuid,text,jsonb) to service_role;
create function public.team_task(p_actor uuid,p_task text,p_ticket uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform 1 from public.team_controls c join auth.users u on u.id=c.user_id
    join public.profiles p on p.id=u.id
    where c.user_id=p_actor and c.enabled and p_task=any(c.tasks)
    and lower(u.email)=c.address and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())
    and p.user_type=case when c.member in ('ashraf','rami') then 'admin' else 'lawyer' end
    and exists(select 1 from auth.mfa_factors where user_id=p_actor and factor_type='totp' and status='verified')
    for share of c;
  if not found then return null; end if;
  if p_task='tickets' then
    select coalesce(jsonb_agg(t),'[]') into result from
      (select id,subject,status from public.support_tickets where status in ('open','pending') order by created_at limit 50) t;
  elsif p_task='licenses' then
    select coalesce(jsonb_agg(t),'[]') into result from
      (select p.display_name,l.verification_status from public.lawyer_profiles l join public.profiles p on p.id=l.user_id
        where l.verification_status='pending' order by l.user_id limit 50) t;
  elsif p_task='resolve' then
    update public.support_tickets set status='resolved' where id=p_ticket and status in ('open','pending');
    if not found then return null; end if;
    insert into public.admin_audit_events(actor_id,actor_type,action,target_type,target_id,metadata)
      values(p_actor,'admin','delegated_ticket_resolved','ticket',p_ticket::text,'{}');
    result:='true';
  end if;
  return result;
end;
$$;
revoke all on function public.team_task(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.team_task(uuid,text,uuid) to service_role;
commit;
