-- =============================================================================
-- Migration: 20270122_40_card_record_space.sql   (verify id: card_record_space)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q17): a firm member's work is in one of
-- two spaces, the office's (firm_id) or his own (no firm_id). A record and the
-- client card it names are in the same one. Release 32 put the rule in the
-- routes (src/lib/auth/firmRecordScope.ts, cardSpaceRefusal); this file holds it
-- for every write of a signed-in account.
--
--   public.card_record_space() + trg_06_card_record_space, BEFORE INSERT OR
--   UPDATE OF lawyer_client_id on public.service_requests, public.consultations,
--   public.contracts, and OF lawyer_client_id, contract_id on
--   public.contract_parties (a party is in its contract's space):
--     * the card is one the writer can open: his own, or one of his office that
--       its rules show him (can_access_case_row, client_card_visible). A card
--       that does not exist gets the same answer;
--     * the card's firm_id is the record's firm_id. The firm's own account has
--       one space, so its older rows with no firm go with the office's, as in
--       the routes.
--   Anything else is refused (42501; the routes answer 403).
--
-- WHAT IS NOT ASKED: a write with no signed-in account (service_role, a script,
-- the foreign keys); a record with no card; an update that leaves the card as it
-- was. So an older record whose card is of the other space stays, and the rest
-- of it is edited as before; it can only be unlinked or given a card of its own
-- space. The space of a record or a card is changed by the server only
-- (20261018_04, 20270121_31, 20270121_33, 20270122_41), so it is not asked again.
--
-- The trigger sorts after trg_05_private_case_row (20270121_30), which takes the
-- firm off a contract on a private case: the card is compared with the firm that
-- is stored.
--
-- RUN ORDER: any time after 20270121_33. The code of release 32 and of release
-- 33 works with it and without it. Idempotent.
--
-- ROLLBACK:
--   drop trigger if exists trg_06_card_record_space on public.service_requests;
--   drop trigger if exists trg_06_card_record_space on public.consultations;
--   drop trigger if exists trg_06_card_record_space on public.contracts;
--   drop trigger if exists trg_06_card_record_space on public.contract_parties;
--   drop function if exists public.card_record_space();
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.card_record_space()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_new   jsonb := pg_catalog.to_jsonb(new);
  v_old   jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) end;
  v_card  uuid  := new.lawyer_client_id;
  v_firm  uuid;
  v_owner uuid;
  v_space uuid;
begin
  if v_card is null or auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_card is not distinct from old.lawyer_client_id
     and (v_new ->> 'contract_id') is not distinct from (v_old ->> 'contract_id') then
    return new;
  end if;

  select c.owner_user_id, c.firm_id into v_owner, v_space
    from public.lawyer_clients c where c.id = v_card;
  if not found or not public.can_access_case_row(v_owner, v_space) or not public.client_card_visible(v_card) then
    raise exception using errcode = '42501',
      message = 'card_record_space: a record names a client card its writer can open';
  end if;

  if tg_table_name = 'contract_parties' then
    select c.firm_id into v_firm from public.contracts c where c.id = (v_new ->> 'contract_id');
  else
    v_firm := nullif(v_new ->> 'firm_id', '')::uuid;
  end if;
  if v_space is distinct from v_firm
     and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.user_type = 'firm') then
    raise exception using errcode = '42501',
      message = 'card_record_space: a record and its client card are in the same space';
  end if;
  return new;
end
$$;
revoke all on function public.card_record_space() from public, anon, authenticated;
grant execute on function public.card_record_space() to service_role;

do $do$
declare
  t text;
begin
  foreach t in array array['service_requests', 'consultations', 'contracts', 'contract_parties'] loop
    execute format('drop trigger if exists trg_06_card_record_space on public.%I', t);
    execute format('create trigger trg_06_card_record_space before insert or update of %s on public.%I
                      for each row execute function public.card_record_space()',
                   case when t = 'contract_parties' then 'lawyer_client_id, contract_id' else 'lawyer_client_id' end, t);
  end loop;
end
$do$;

commit;
