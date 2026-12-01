-- l21_partner_ops_refund.test.sql — proves 20261220_30 §2 (owner package
-- v4.5, file 01 §2, TC-18 at the database): claim_payment_refund admits a
-- super_admin OR a partner_ops actor who is still an admin, and nobody else
-- (operations, auditor, a demoted partner, a non-staff user); a session role
-- never executes it.
--
-- CHAIN (Git Bash, repo root) — the payment_refunds chain, then 20261220_30
-- twice (idempotent):
-- bash supabase/tests/rls/run.sh \
-- supabase/migrations/20260603_phase1_003_subscriptions_billing.sql \
-- supabase/migrations/20260627_platform_settings.sql \
-- supabase/migrations/20261019_10_library_access_grants.sql \
-- supabase/migrations/20261022_10_payments_core.sql \
-- supabase/tests/rls/prelude_points_lots_fixture.sql \
-- supabase/migrations/20261022_20_points_lots.sql \
-- supabase/migrations/20261022_30_claim_payment_order.sql \
-- supabase/tests/rls/prelude_payment_refunds.sql \
-- supabase/migrations/20261022_32_payment_refunds.sql \
-- supabase/migrations/20261220_30_partner_ops_role.sql \
-- supabase/migrations/20261220_30_partner_ops_role.sql \
-- supabase/tests/rls/l21_partner_ops_refund.test.sql
-- NEGATIVE CONTROL: drop the two 20261220_30 lines — T2 fails (the partner's
-- claim raises refund_not_authorized).

insert into auth.users (id) values
 ('00000000-0000-0000-0000-00000000f002'), ('00000000-0000-0000-0000-00000000f003'),
 ('00000000-0000-0000-0000-00000000f004'), ('00000000-0000-0000-0000-00000000f005');
insert into public.profiles (id,user_type) values
 ('00000000-0000-0000-0000-00000000f002','admin'),
 ('00000000-0000-0000-0000-00000000f003','admin'),
 ('00000000-0000-0000-0000-00000000f004','lawyer'),
 ('00000000-0000-0000-0000-00000000f005','admin');
insert into public.platform_staff values
 ('00000000-0000-0000-0000-00000000f002','partner_ops'),
 ('00000000-0000-0000-0000-00000000f003','operations'),
 ('00000000-0000-0000-0000-00000000f004','partner_ops'),
 ('00000000-0000-0000-0000-00000000f005','auditor');
insert into public.payment_orders (id,user_id,kind,item_id,billing,net_halalas,vat_halalas,total_halalas,vat_mode,status,live,fulfilled_at) values
 ('00000000-0000-0000-0000-00000000fb11','00000000-0000-0000-0000-00000000e001','library','lib-q1','once',10000,1500,11500,'exclusive','paid',false,now()),
 ('00000000-0000-0000-0000-00000000fb12','00000000-0000-0000-0000-00000000e001','library','lib-q1','once',10000,1500,11500,'exclusive','paid',false,now());

-- T1 a session never executes the claim
set role authenticated;
do $$ begin
  begin
    perform public.claim_payment_refund('00000000-0000-0000-0000-00000000fb11','00000000-0000-0000-0000-00000000f002','refund');
    raise exception 'T1 FAIL: a session executed the refund claim';
  exception when insufficient_privilege then null; end;
  raise notice 'T1 PASS: a session role cannot execute claim_payment_refund';
end $$;
reset role;

-- T2..T4
do $$
declare job jsonb; actor text;
begin
  -- T2 operations, auditor, a demoted partner and a non-staff user are refused
  foreach actor in array array['00000000-0000-0000-0000-00000000f003','00000000-0000-0000-0000-00000000f005',
                               '00000000-0000-0000-0000-00000000f004','00000000-0000-0000-0000-00000000e001'] loop
    begin
      perform public.claim_payment_refund('00000000-0000-0000-0000-00000000fb11', actor::uuid, 'refund');
      raise exception 'T2 FAIL: % claimed a refund', actor;
    exception when insufficient_privilege then null; end;
  end loop;
  if (select metadata ? 'refund_job' from public.payment_orders where id = '00000000-0000-0000-0000-00000000fb11') then
    raise exception 'T2 FAIL: a refused claim left a refund job';
  end if;
  raise notice 'T2 PASS: operations, auditor, a demoted partner and a non-staff user are refused (42501), nothing claimed';

  -- T3 the partner (an admin) claims
  job := public.claim_payment_refund('00000000-0000-0000-0000-00000000fb11','00000000-0000-0000-0000-00000000f002','refund');
  if job ->> 'token' is null or job ->> 'actor_id' <> '00000000-0000-0000-0000-00000000f002' then
    raise exception 'T3 FAIL: the partner''s claim is %', job;
  end if;
  if public.claim_payment_refund('00000000-0000-0000-0000-00000000fb11','00000000-0000-0000-0000-00000000f002','refund') is not null then
    raise exception 'T3 FAIL: the partner claimed the same order twice';
  end if;
  raise notice 'T3 PASS: partner_ops claims once, the job records him as the actor';

  -- T4 the super admin still claims
  job := public.claim_payment_refund('00000000-0000-0000-0000-00000000fb12','00000000-0000-0000-0000-00000000f001','void');
  if job ->> 'token' is null then raise exception 'T4 FAIL: the super admin can no longer claim'; end if;
  raise notice 'T4 PASS: super_admin claims as before';
end $$;

do $$ begin raise notice 'l21_partner_ops_refund: ALL PASS'; end $$;
