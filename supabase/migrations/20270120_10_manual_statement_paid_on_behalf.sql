-- =============================================================================
-- Migration: 20270120_10_manual_statement_paid_on_behalf.sql (verify id: manual_statement_paid_on_behalf)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026, rule ح٢): what the office paid in the client's
-- own name is owed by the client and stays outside the taxable amount. Since
-- 20270119_25 this holds for a statement built from recorded expenses. A
-- statement written by hand had one amount only, so 15% was counted on all of it.
--
--  * create_lawyer_invoice_v5 = v3 (20261126_30) with every rule it has, plus
--    p_paid_on_behalf_halalas: the part of p_amount_halalas paid in the client's
--    name (1 .. the whole amount). VAT is counted on the rest only, and the two
--    parts are kept in metadata.vat under the names v4 uses.
--  * The issuer states the amount, as the writer of an expense states its kind
--    when he records it (20270119_25); metadata.issued_by keeps who he is.
--  * v3 (no such amount) and v4 (recorded expenses) are not touched. Statements
--    already issued are not touched.
--
-- BEFORE IT RUNS: the new code issues every statement without such an amount as
-- today (v3) and answers «not active yet» for one that has it. Nothing is written.
--
-- RUN ORDER: after 20261126_30. Idempotent.
-- ROLLBACK: drop function public.create_lawyer_invoice_v5(uuid, text, bigint, text, text, uuid, text, text, text, text, text, text, bigint);
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.create_lawyer_invoice_v5(
  p_actor            uuid,
  p_idempotency_key  text,
  p_amount_halalas   bigint,
  p_client_name      text,
  p_client_type      text,
  p_lawyer_client_id uuid,
  p_case_id          text,
  p_request_id       text,
  p_description      text,
  p_fee_type         text,
  p_case_title       text,
  p_contract_id      text,
  p_paid_on_behalf_halalas bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  prior          public.payments%rowtype;
  owner_id       uuid;
  card_id        uuid;
  card_name      text;
  card_type      text;
  card_owner     uuid;
  case_title     text;
  client_name    text;
  client_type    text;
  contract_owner uuid;
  contract_card  uuid;
  contract_title text;
  actor_firm     uuid;
  issuer         jsonb;
  vat_rate_bp    int;
  vat_halalas    bigint;
  total_halalas  bigint;
  amt            numeric(12,2);
  meta           jsonb;
  fp             text;
  created        public.payments%rowtype;
begin
  if p_actor is null
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or p_amount_halalas is null or p_amount_halalas <= 0 or p_amount_halalas > 999999999999
     or p_paid_on_behalf_halalas is null or p_paid_on_behalf_halalas <= 0 or p_paid_on_behalf_halalas > p_amount_halalas
     or (p_fee_type is not null and p_fee_type not in ('full', 'partial'))
     or (p_client_type is not null and p_client_type not in ('individual', 'company'))
     or length(coalesce(p_client_name, '')) > 200
     or length(coalesce(p_description, '')) > 2000
     or length(coalesce(p_case_title, '')) > 300
     or length(coalesce(p_contract_id, '')) > 100 then
    return jsonb_build_object('code', 'invalid');
  end if;
  fp := md5(jsonb_build_object(
    'v',        5,
    'onBehalf', p_paid_on_behalf_halalas,
    'amount',   p_amount_halalas,
    'client',   nullif(btrim(coalesce(p_client_name, '')), ''),
    'type',     p_client_type,
    'card',     p_lawyer_client_id,
    'case',     p_case_id,
    'caseTitle', nullif(btrim(coalesce(p_case_title, '')), ''),
    'request',  p_request_id,
    'desc',     nullif(btrim(coalesce(p_description, '')), ''),
    'feeType',  coalesce(p_fee_type, 'full'),
    'contract', p_contract_id)::text);

  -- 1. one form at a time per key (the same lock name as v1/v2: one key space)
  perform pg_advisory_xact_lock(hashtext('create_lawyer_invoice:' || p_idempotency_key));

  -- 2. already issued by this form?
  select p.* into prior from public.payments p
   where (p.metadata ->> 'create_key') = p_idempotency_key;
  if found then
    if (prior.metadata ->> 'issued_by') = p_actor::text and (prior.metadata ->> 'create_fp') = fp then
      return jsonb_build_object('code', 'ok', 'replay', true, 'payment', to_jsonb(prior));
    end if;
    return jsonb_build_object('code', 'key_reused');
  end if;

  -- 3. ownership, before anything is written ('forbidden' for missing and foreign alike)
  if p_request_id is not null then
    select sr.assigned_to into owner_id from public.service_requests sr where sr.id = p_request_id;
    if owner_id is distinct from p_actor then
      return jsonb_build_object('code', 'forbidden');
    end if;
  end if;

  if p_case_id is not null then
    owner_id := null;
    select sr.assigned_to, sr.title into owner_id, case_title
      from public.service_requests sr where sr.id = p_case_id;
    if owner_id is distinct from p_actor then
      return jsonb_build_object('code', 'forbidden');
    end if;
  end if;

  card_id := p_lawyer_client_id;
  if p_contract_id is not null then
    select c.owner_user_id, c.lawyer_client_id, c.title into contract_owner, contract_card, contract_title
      from public.contracts c where c.id = p_contract_id;
    if contract_owner is distinct from p_actor then
      return jsonb_build_object('code', 'forbidden');
    end if;
    -- the invoice of a contract is the contract client's invoice
    if card_id is not null and contract_card is not null and card_id <> contract_card then
      return jsonb_build_object('code', 'invalid');
    end if;
    if card_id is null and contract_card is not null
       and nullif(btrim(coalesce(p_client_name, '')), '') is null then
      card_id := contract_card;
    end if;
  end if;

  if card_id is not null then
    select lc.name, lc.client_type, lc.owner_user_id into card_name, card_type, card_owner
      from public.lawyer_clients lc where lc.id = card_id;
    if card_owner is distinct from p_actor then
      return jsonb_build_object('code', 'forbidden');
    end if;
    client_name := card_name;
    client_type := card_type;
  else
    client_name := btrim(coalesce(p_client_name, ''));
    client_type := p_client_type;
    if client_name = '' or client_type is null then
      return jsonb_build_object('code', 'invalid');
    end if;
  end if;

  -- 4. Q484: the issuer (his active firm, else himself) and its VAT state.
  --    The firm here is the one invoice_issuer_vat resolved — the same query
  --    v2 ran (first active membership by created_at).
  issuer := public.invoice_issuer_vat(p_actor);
  actor_firm := nullif(issuer ->> 'firm_id', '')::uuid;
  if issuer ->> 'state' = 'invalid' then
    return jsonb_build_object('code', 'vat_number_invalid', 'scope', issuer ->> 'scope');
  end if;
  vat_rate_bp := case when issuer ->> 'state' = 'registered' then 1500 else 0 end;
  -- half-up to the halala, in integers (src/lib/finance/invoiceVat.ts: vatHalalas)
  -- ح٢: what was paid in the client's own name is outside the taxable amount
  vat_halalas := ((p_amount_halalas - p_paid_on_behalf_halalas) * vat_rate_bp + 5000) / 10000;
  total_halalas := p_amount_halalas + vat_halalas;
  if total_halalas > 999999999999 then
    return jsonb_build_object('code', 'invalid');
  end if;
  amt := round(total_halalas::numeric / 100, 2);

  -- 5. ONE row: the invoice. No placeholder request (N01-9).
  meta := jsonb_build_object(
    'invoice', true,
    'client', client_name,
    'clientType', client_type,
    'description', coalesce(nullif(btrim(coalesce(p_description, '')), ''),
      case when p_paid_on_behalf_halalas = p_amount_halalas then 'مبالغ مدفوعة باسم الموكّل' else 'أتعاب قانونية' end),
    'issued_by', p_actor,
    'feeType', coalesce(p_fee_type, 'full'),
    'create_key', p_idempotency_key,
    'create_fp', fp,
    'vat', jsonb_build_object(
      'rate_bp',          vat_rate_bp,
      'subtotal_halalas', p_amount_halalas - p_paid_on_behalf_halalas,
      'recharged_halalas', 0,
      'paid_on_behalf_halalas', p_paid_on_behalf_halalas,
      'vat_halalas',      vat_halalas,
      'total_halalas',    total_halalas,
      'vat_number',       issuer -> 'vat_number',
      'scope',            issuer ->> 'scope',
      'issuer_name',      issuer ->> 'name'));
  if card_id is not null then
    meta := meta || jsonb_build_object('clientId', card_id);
  end if;
  if p_contract_id is not null then
    meta := meta || jsonb_build_object('contractId', p_contract_id, 'contractTitle', contract_title);
  end if;
  if p_case_id is not null then
    meta := meta || jsonb_build_object('caseId', p_case_id, 'caseTitle', case_title);
  elsif nullif(btrim(coalesce(p_case_title, '')), '') is not null then
    meta := meta || jsonb_build_object('caseTitle', btrim(p_case_title));
  end if;

  insert into public.payments
    (id, request_id, provider, amount, currency, status, metadata,
     owner_user_id, lawyer_client_id, firm_id, contract_id)
  values
    (gen_random_uuid()::text, p_request_id, 'manual', amt, 'SAR', 'requires_payment', meta,
     p_actor, card_id, actor_firm, p_contract_id)
  returning * into created;

  return jsonb_build_object('code', 'ok', 'replay', false, 'payment', to_jsonb(created));
end;
$$;

comment on function public.create_lawyer_invoice_v5(uuid, text, bigint, text, text, uuid, text, text, text, text, text, text, bigint) is
  'create_lawyer_invoice_v3 (20261126_30) for a manual statement that names what was paid in the client''s own name: p_amount_halalas is the fee before VAT plus that amount, VAT is counted on the fee only (owner v9, rule ح٢). 20270120_10. Service role only.';

revoke all on function public.create_lawyer_invoice_v5(uuid, text, bigint, text, text, uuid, text, text, text, text, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.create_lawyer_invoice_v5(uuid, text, bigint, text, text, uuid, text, text, text, text, text, text, bigint)
  to service_role;

commit;

notify pgrst, 'reload schema';
