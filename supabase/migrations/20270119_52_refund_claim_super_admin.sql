-- 20270119_52_refund_claim_super_admin.sql  (release 30, G4 / M7)
--
-- Owner v9 ح٢١ (16 Dec 2026): a refund is claimed by the super admin only. Release
-- 28 closed the refund button for the executive partner; this closes the claim
-- itself, so a licence decision by any other member of the team records the decision
-- and leaves the refund waiting for the super admin on «عمليات الدفع والاسترداد».
--
-- public.claim_payment_refund(uuid, uuid, text): the body of 20261220_30 §2 with
-- that one rule changed (it had let 'partner_ops' in since l21). The single claim
-- per order, the refusal of an order that is not paid and fulfilled, and the
-- retryable state are unchanged.
--
-- Safe before or after the deploy: an older page gets «refund_not_authorized», and
-- the order stays in the refund review. Run after 20261220_30; a re-run of
-- 20261220_30 brings the older rule back: run this file again. Idempotent.
--
-- ROLLBACK
--   run section 2 of 20261220_30_partner_ops_role.sql.

set lock_timeout = '5s';

begin;

create or replace function public.claim_payment_refund(p_order uuid, p_actor uuid, p_method text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o      public.payment_orders%rowtype;
  job    jsonb;
  v_role text;
begin
  select s.staff_role into v_role
    from public.platform_staff s
    join public.profiles p on p.id = s.user_id
   where s.user_id = p_actor and p.user_type = 'admin';
  if v_role = 'partner_ops' then
    raise exception 'refund_not_authorized' using errcode = '42501', hint = 'owner v9: the refund waits for the super admin';
  end if;
  if v_role is distinct from 'super_admin' then
    raise exception 'refund_not_authorized' using errcode = '42501';
  end if;
  if p_method is null or p_method not in ('void','refund') then raise exception 'invalid_refund_method' using errcode = '22023'; end if;
  select * into o from public.payment_orders where id = p_order for update;
  if not found or o.status <> 'paid' or o.fulfilled_at is null or o.merchant <> 'platform' then return null; end if;
  if o.metadata ? 'refund_job' and o.metadata -> 'refund_job' ->> 'state' is distinct from 'retryable' then return null; end if;
  job := jsonb_build_object('token',gen_random_uuid(),'state','processing','method',p_method,'actor_id',p_actor,'started_at',now());
  update public.payment_orders set metadata = metadata || jsonb_build_object('refund_job',job) where id = p_order;
  return job;
end $$;

revoke all on function public.claim_payment_refund(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_payment_refund(uuid, uuid, text) to service_role;

commit;

notify pgrst, 'reload schema';
