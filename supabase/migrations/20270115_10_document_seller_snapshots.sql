-- Snapshot only newly issued credit notes and newly granted free receipts.
-- No backfill: the historical issuer cannot be inferred from current settings.
begin;

alter table public.payment_credit_notes add column if not exists seller_snapshot jsonb;
alter table public.coupon_redemptions add column if not exists seller_snapshot jsonb;

create or replace function public.capture_document_issuer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  company jsonb;
begin
  if tg_op = 'UPDATE' then
    new.seller_snapshot := old.seller_snapshot;
    if tg_table_name = 'payment_credit_notes' or old.seller_snapshot is not null then
      return new;
    end if;
    if old.status = 'granted' then return new; end if;
  else
    new.seller_snapshot := null;
  end if;
  if tg_table_name = 'coupon_redemptions' then
    if new.status <> 'granted' then return new; end if;
  end if;
  select s.value into company from public.platform_settings s where s.key = 'billing_company';
  new.seller_snapshot := pg_catalog.jsonb_build_object(
    'company', case when pg_catalog.jsonb_typeof(company) = 'object' then company else null end,
    'taken_at', pg_catalog.now()
  );
  return new;
end;
$$;

revoke all on function public.capture_document_issuer() from public, anon, authenticated;
drop trigger if exists trg_credit_note_issuer on public.payment_credit_notes;
create trigger trg_credit_note_issuer before insert or update on public.payment_credit_notes
  for each row execute function public.capture_document_issuer();
drop trigger if exists trg_redemption_issuer on public.coupon_redemptions;
create trigger trg_redemption_issuer before insert or update on public.coupon_redemptions
  for each row execute function public.capture_document_issuer();

commit;
