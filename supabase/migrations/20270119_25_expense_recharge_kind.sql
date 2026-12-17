-- =============================================================================
-- Migration: 20270119_25_expense_recharge_kind.sql (verify id: expense_recharge_kind)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026, rule ح٢): «فصل مصروفات المورد المعاد تحميلها
-- عن المدفوع باسم العميل، بمراجعة محاسب لكل مستند غير مصنّف».
--
--  * lawyer_expenses.recharge_kind: 'supplier_recharge' (the office bought it
--    and charges it on: part of the taxable amount) or 'paid_on_behalf' (paid in
--    the client's own name: outside it). NULL = not classified. Every row that
--    exists today stays NULL: nothing is guessed from its category.
--  * Who sets it: the writer when he records the expense; afterwards the solo
--    writer himself or, in a firm, its finance readers (can_read_firm_finance).
--    Never once billed. Who and when are stamped by the trigger.
--  * An expense that is not classified cannot be billed, whoever writes.
--  * create_lawyer_invoice_v4 = v3 (20261126_30) with every rule it has, plus the
--    statement's expenses: read and locked here, refused when one is unclassified
--    or changed, VAT counted on (total - paid on behalf) only, the two parts kept
--    in metadata.vat, the expenses stamped in the same transaction. v3 stays for
--    statements without expenses.
--
-- BEFORE IT RUNS: the new code issues statements without expenses as today and
-- answers «not active yet» for a statement that carries expenses.
--
-- RUN ORDER: after 20261126_30 and 20261126_40. Idempotent.
--
-- ROLLBACK: drop function public.create_lawyer_invoice_v4(uuid,text,bigint,text,
--   text,uuid,text,text,text,text,text,text,uuid[]); drop trigger
--   trg_01_lawyer_expenses_recharge on public.lawyer_expenses; drop function
--   public.lawyer_expense_recharge_guard(), public.expense_can_classify(public.lawyer_expenses);
--   re-run finance_row_guard from 20261126_40; then, if the classifications may
--   go, drop the columns recharge_kind, recharge_by, recharge_at.
-- =============================================================================

set lock_timeout = '5s';

begin;

alter table public.lawyer_expenses
  add column if not exists recharge_kind text,
  add column if not exists recharge_by uuid references auth.users(id) on delete set null,
  add column if not exists recharge_at timestamptz;
alter table public.lawyer_expenses drop constraint if exists lawyer_expenses_recharge_kind_check;
alter table public.lawyer_expenses add constraint lawyer_expenses_recharge_kind_check
  check (recharge_kind is null or recharge_kind in ('supplier_recharge', 'paid_on_behalf'));
-- The table's grants are per column (20261126_40): the classification only; who
-- and when are the trigger's.
grant insert (recharge_kind), update (recharge_kind) on public.lawyer_expenses to authenticated;

-- May the caller classify this expense? Also read by the screens as a computed
-- column, so the button and the trigger cannot disagree.
create or replace function public.expense_can_classify(e public.lawyer_expenses)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select auth.uid() is not null
     and case when (e).firm_id is null then (e).created_by = auth.uid()
              else public.can_read_firm_finance((e).firm_id) end;
$$;
revoke all on function public.expense_can_classify(public.lawyer_expenses) from public, anon;
grant execute on function public.expense_can_classify(public.lawyer_expenses) to authenticated, service_role;

create or replace function public.lawyer_expense_recharge_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    new.recharge_by := case when new.recharge_kind is null then null else coalesce(auth.uid(), new.recharge_by) end;
    new.recharge_at := case when new.recharge_kind is null then null else pg_catalog.now() end;
    return new;
  end if;
  if new.recharge_kind is distinct from old.recharge_kind then
    if old.billed_payment_id is not null then
      raise exception 'a billed expense keeps its classification' using errcode = '42501';
    end if;
    if auth.uid() is not null and not public.expense_can_classify(old) then
      raise exception 'expense_classifier_only' using errcode = '42501';
    end if;
    new.recharge_by := case when new.recharge_kind is null then null else coalesce(auth.uid(), new.recharge_by) end;
    new.recharge_at := case when new.recharge_kind is null then null else pg_catalog.now() end;
  else
    -- (an operator's account deletion sets recharge_by to null through the key)
    new.recharge_at := old.recharge_at;
    if auth.uid() is not null then new.recharge_by := old.recharge_by; end if;
  end if;
  if new.billed_payment_id is not null and old.billed_payment_id is null and new.recharge_kind is null then
    raise exception 'expense_unclassified' using errcode = '55000';
  end if;
  return new;
end
$$;
revoke all on function public.lawyer_expense_recharge_guard() from public, anon, authenticated;

drop trigger if exists trg_01_lawyer_expenses_recharge on public.lawyer_expenses;
create trigger trg_01_lawyer_expenses_recharge
  before insert or update on public.lawyer_expenses
  for each row execute function public.lawyer_expense_recharge_guard();

-- The shared guard (20261126_40) with two changes: the classification is not one
-- of the writer's content edits (it has its own rule above), and an expense's
-- amount is one (the writer only, and only before it is billed).
create or replace function public.finance_row_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reason text;
  v_uid    uuid := auth.uid();
  -- columns anyone allowed to UPDATE may change without being the writer
  -- (amount_halalas is GENERATED: NULL in NEW inside a BEFORE trigger)
  v_free   text[] := array['billed_payment_id', 'billed_at', 'updated_at', 'voided_at', 'voided_by', 'void_reason',
                           'amount_halalas',
                           'recharge_kind', 'recharge_by', 'recharge_at'];
begin
  -- an expense's amount is a written value, not a generated one: a content edit
  if tg_table_name = 'lawyer_expenses' then
    v_free := array_remove(v_free, 'amount_halalas');
  end if;

  if old.voided_at is not null then
    raise exception 'this row was voided on % — a voided row never changes', old.voided_at
      using errcode = '55000';
  end if;

  -- Voiding: only the void columns move, whatever else the statement carried.
  if new.voided_at is not null then
    v_reason := btrim(coalesce(new.void_reason, ''));
    if length(v_reason) < 3 or length(v_reason) > 500 then
      raise exception 'a void needs a reason of 3..500 characters' using errcode = '23514';
    end if;
    new := old;
    new.voided_at := now();
    new.voided_by := v_uid;
    new.void_reason := v_reason;
    return new;
  end if;

  if tg_table_name = 'client_trust_ledger' then
    raise exception 'a trust ledger entry cannot be edited — void it with a reason and record a new one'
      using errcode = '42501';
  end if;

  if new.void_reason is not null then
    raise exception 'void_reason is set only together with voided_at' using errcode = '23514';
  end if;

  -- Content edits: the writer only, and only while the row is not billed.
  -- An operator (no session uid) is not limited here.
  if v_uid is not null
     and (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free)
     and (old.created_by is distinct from v_uid or old.billed_payment_id is not null) then
    raise exception 'only the writer edits this row, and only before it is billed'
      using errcode = '42501';
  end if;

  if tg_table_name = 'lawyer_expenses' and v_uid is not null
     and (to_jsonb(new) ->> 'receipt_path') is distinct from (to_jsonb(old) ->> 'receipt_path')
     and (to_jsonb(new) ->> 'receipt_path') is not null
     and split_part(to_jsonb(new) ->> 'receipt_path', '/', 1) <> v_uid::text then
    raise exception 'a receipt must be stored under the writer''s own folder' using errcode = '42501';
  end if;

  if new.billed_payment_id is distinct from old.billed_payment_id then
    new.billed_at := case when new.billed_payment_id is null then null else now() end;
  else
    new.billed_at := old.billed_at;
  end if;
  return new;
end;
$$;
revoke all on function public.finance_row_guard() from public;

create or replace function public.create_lawyer_invoice_v4(p_actor uuid, p_idempotency_key text, p_amount_halalas bigint, p_client_name text, p_client_type text, p_lawyer_client_id uuid, p_case_id text, p_request_id text, p_description text, p_fee_type text, p_case_title text, p_contract_id text, p_expense_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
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
  ids            uuid[];
  n_found        int;
  n_unclassified int;
  on_behalf      bigint;
  recharged      bigint;
begin
  if p_actor is null
     or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 100
     or p_amount_halalas is null or p_amount_halalas <= 0 or p_amount_halalas > 999999999999
     or (p_fee_type is not null and p_fee_type not in ('full', 'partial'))
     or (p_client_type is not null and p_client_type not in ('individual', 'company'))
     or length(coalesce(p_client_name, '')) > 200
     or length(coalesce(p_description, '')) > 2000
     or length(coalesce(p_case_title, '')) > 300
     or length(coalesce(p_contract_id, '')) > 100 then
    return jsonb_build_object('code', 'invalid');
  end if;
  select coalesce(array_agg(x order by x), '{}') into ids
    from (select distinct x from unnest(p_expense_ids) x where x is not null) d;
  if cardinality(ids) not between 1 and 500 then
    return jsonb_build_object('code', 'invalid');
  end if;
  fp := md5(jsonb_build_object(
    'v',        4,
    'expenses', to_jsonb(ids),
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

  -- 3b. Owner v9, rule ح٢: the statement's own expenses, locked. Each must be
  --     live, billable, unbilled, of this case (else of this client card), and
  --     the actor's own or in a firm whose finance he reads.
  perform 1 from public.lawyer_expenses e where e.id = any (ids) order by e.id for update;
  select count(*), count(*) filter (where e.recharge_kind is null),
         coalesce(sum(e.amount_halalas) filter (where e.recharge_kind = 'paid_on_behalf'), 0),
         coalesce(sum(e.amount_halalas) filter (where e.recharge_kind = 'supplier_recharge'), 0)
    into n_found, n_unclassified, on_behalf, recharged
    from public.lawyer_expenses e
   where e.id = any (ids)
     and e.voided_at is null and e.billable and e.billed_payment_id is null
     and case when p_case_id is not null then e.case_request_id = p_case_id else e.lawyer_client_id = card_id end
     and (e.created_by = p_actor
          or exists (select 1 from public.firm_profiles fp where fp.id = e.firm_id and fp.owner_user_id = p_actor)
          or exists (select 1 from public.firm_members m
                      where m.firm_id = e.firm_id and m.user_id = p_actor and m.status = 'active'
                        and m.role in ('managing_partner', 'partner', 'finance_manager')));
  if n_found <> cardinality(ids) then
    return jsonb_build_object('code', 'expenses_changed');
  end if;
  if n_unclassified > 0 then
    return jsonb_build_object('code', 'expenses_unclassified', 'count', n_unclassified);
  end if;
  if on_behalf + recharged > p_amount_halalas then
    return jsonb_build_object('code', 'invalid');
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
  vat_halalas := ((p_amount_halalas - on_behalf) * vat_rate_bp + 5000) / 10000;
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
    'description', coalesce(nullif(btrim(coalesce(p_description, '')), ''), 'أتعاب قانونية'),
    'issued_by', p_actor,
    'feeType', coalesce(p_fee_type, 'full'),
    'create_key', p_idempotency_key,
    'create_fp', fp,
    'vat', jsonb_build_object(
      'rate_bp',          vat_rate_bp,
      'subtotal_halalas', p_amount_halalas - on_behalf,
      'recharged_halalas', recharged,
      'paid_on_behalf_halalas', on_behalf,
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

  -- 6. the expenses leave every later statement in the same transaction
  update public.lawyer_expenses set billed_payment_id = created.id where id = any (ids);

  return jsonb_build_object('code', 'ok', 'replay', false, 'payment', to_jsonb(created));
end;
$function$;

revoke all on function public.create_lawyer_invoice_v4(uuid, text, bigint, text, text, uuid, text, text, text, text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.create_lawyer_invoice_v4(uuid, text, bigint, text, text, uuid, text, text, text, text, text, text, uuid[]) to service_role;

commit;

notify pgrst, 'reload schema';
