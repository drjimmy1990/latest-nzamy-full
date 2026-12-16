-- Manual fallback for a verified alternative contact. No backfill or role changes.
begin;
create function public.admin_verify_phone_manually(
  p_actor uuid, p_user uuid, p_phone text, p_reason text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := now();
begin
  if p_actor is null or p_user is null or p_actor = p_user
     or p_phone is null or p_phone !~ '^([+]966|966|0)5[0-9]{8}$'
     or p_reason is null or length(btrim(p_reason)) not between 10 and 300 then
    return false;
  end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
    where s.user_id = p_actor and s.staff_role = 'super_admin' and p.user_type = 'admin'
    for share of s, p;
  if not found then return false; end if;

  perform pg_advisory_xact_lock(hashtextextended('phone_otp:' || p_user::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('confirmed_phone:' || right(p_phone, 9), 0));
  perform 1 from public.profiles p join auth.users u on u.id = p.id
    where p.id = p_user and p.phone = p_phone and p.phone_verified_at is null
      and p.user_type <> 'admin' and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= v_now)
    for update of p;
  if not found then return false; end if;
  if exists (select 1 from public.platform_staff where user_id = p_user)
    or exists (select 1 from public.profiles p where p.id <> p_user
      and right(regexp_replace(p.phone, '[^0-9]', '', 'g'), 9) = right(p_phone, 9))
  then return false; end if;

  update public.profiles set phone_verified_at = v_now
    where id = p_user and phone = p_phone and phone_verified_at is null;
  if not found then return false; end if;
  update public.phone_otp_challenges set consumed_at = v_now
    where user_id = p_user and consumed_at is null and expires_at > v_now;
  insert into public.admin_audit_events
    (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'phone_verified_manually', 'user', p_user::text,
    jsonb_build_object('phone_verified_at', null), jsonb_build_object('phone_verified_at', v_now),
    jsonb_build_object('reason', btrim(p_reason), 'phone_last4', right(p_phone, 4), 'ownership_checked', true));
  return true;
end;
$$;
revoke all on function public.admin_verify_phone_manually(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.admin_verify_phone_manually(uuid,uuid,text,text) to service_role;
commit;
