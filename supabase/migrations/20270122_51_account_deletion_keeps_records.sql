-- =============================================================================
-- Migration: 20270122_51_account_deletion_keeps_records.sql   (verify id: account_deletion_keeps_records)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026; owner ٢٩٨ and ٣١٠ of 30 Oct): an account that
-- has activity or money records can be deleted, and those records stay without
-- the name of the person.
--   The foreign keys already say so: created_by, voided_by, recharge_by,
--   granted_by … are ON DELETE SET NULL. Three things refused that last step:
--   1. a voided time entry or expense «never changes», and a trust line is never
--      edited (finance_row_guard, 20261126_40 / 20270119_25);
--   2. a delegation of a company can only be revoked
--      (business_delegations_guard_update, 20261017_30);
--   3. a record that names the person twice, and his office or his client card
--      too, was checked against the office after the office had gone (23503).
--   1 and 2: both guards let one change through: a link that becomes empty
--   because the row it named has gone, while an account is being deleted, with
--   nothing else in the record touched (public.row_link_gone). No session can
--   make that change: a link to a row that exists is refused as before, and a
--   foreign key keeps every other link pointing at a row that exists.
--   3: account_delete_keep_rules() deletes the person's own office / company /
--   entity (already refused while it has other members) and his client cards
--   first, then the account. The same rows went with him before.
-- ALSO
--   * account_keep_rules() counts the records that stay, for the report kept on
--     the deletion request, and clears his written name from the activity rows
--     that nobody else reads (his own cases, his own office). The office he
--     worked in and the other party of a shared case keep who did what.
--   * account_keep_rules() also empties what he wrote of himself on his requests
--     (service_requests.requester: name, mobile, e-mail, account number) when
--     nobody else is on them: no other lawyer, requester, office or company. Only
--     the kind of account stays. The text of the request stays as it was
--     written. On a request with another party the other party keeps whom he
--     served.
--   * account_purge_storage_paths(): the receipt of an expense that belongs to
--     an office stays with that expense. A receipt of his own goes, as before.
--
-- NOTHING NEW IS DELETED AND NO PERIOD IS CHOSEN: how long the records stay is
-- an open question for the owner.
--
-- RUN ORDER: after 20261026_70, 20261017_30 and 20270119_25, before or after the
-- code of release 33. Running one of those three again puts older bodies back:
-- run this file again after it. Idempotent.
--
-- ROLLBACK: put back finance_row_guard() from 20270119_25,
--   business_delegations_guard_update() from 20261017_30, and
--   account_keep_rules(), account_delete_keep_rules() and
--   account_purge_storage_paths() from 20261026_70; then
--   drop function public.row_link_gone(oid, jsonb, jsonb).
-- =============================================================================

set lock_timeout = '5s';

begin;

-- 1) a link that is empty because the row it named has gone --------------------
--    True only when every column that differs is a single-column foreign key with
--    ON DELETE SET NULL, is empty now, and names a row that no longer exists.
--    (Generated columns are not computed yet inside a BEFORE trigger; updated_at
--    is the table's own stamp.)

create or replace function public.row_link_gone(p_rel oid, p_old jsonb, p_new jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  k      text;
  v_tbl  regclass;
  v_col  text;
  v_type text;
  v_here boolean;
  v_any  boolean := false;
begin
  for k in
    select o.key from pg_catalog.jsonb_each(p_old) o
     where o.value is distinct from (p_new -> o.key) and o.key <> 'updated_at'
       and not exists (select 1 from pg_catalog.pg_attribute g
                        where g.attrelid = p_rel and g.attname = o.key and g.attgenerated <> '')
  loop
    if pg_catalog.jsonb_typeof(p_new -> k) is distinct from 'null' then
      return false;
    end if;
    select con.confrelid::regclass, fa.attname, pg_catalog.format_type(fa.atttypid, fa.atttypmod) into v_tbl, v_col, v_type
      from pg_catalog.pg_constraint con
      join pg_catalog.pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
      join pg_catalog.pg_attribute fa on fa.attrelid = con.confrelid and fa.attnum = con.confkey[1]
     where con.conrelid = p_rel and con.contype = 'f' and con.confdeltype = 'n'
       and pg_catalog.cardinality(con.conkey) = 1 and a.attname = k
     limit 1;
    if not found then
      return false;
    end if;
    execute pg_catalog.format('select exists (select 1 from %s r where r.%I = $1::%s)', v_tbl, v_col, v_type) into v_here using p_old ->> k;
    if v_here then
      return false;
    end if;
    v_any := true;
  end loop;
  return v_any;
end;
$$;

comment on function public.row_link_gone(oid, jsonb, jsonb) is
  '20270122_51: the change between two versions of a row is only this: links (ON DELETE SET NULL) that became empty because the row they named no longer exists. Read by finance_row_guard and business_delegations_guard_update while an account is deleted.';

-- 2) the two guards: their live bodies and that one change ----------------------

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

  -- 20270122_51: the account (or the office, or the client card) it named is
  -- being deleted with its owner: the name goes, the row stays as it was
  if pg_catalog.current_setting('nzamy.account_deletion', true) = 'on'
     and current_user not in ('anon', 'authenticated') then
    if public.row_link_gone(tg_relid, to_jsonb(old), to_jsonb(new)) then
      return new;
    end if;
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

create or replace function public.business_delegations_guard_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 20270122_51: who gave it, or took it back, deleted his account
  if pg_catalog.current_setting('nzamy.account_deletion', true) = 'on' then
    if public.row_link_gone(tg_relid, to_jsonb(old), to_jsonb(new)) then
      return new;
    end if;
  end if;

  if old.revoked_at is not null then
    raise exception 'business_delegations: a revoked delegation is final'
      using errcode = '23514';
  end if;

  if new.business_id      is distinct from old.business_id
  or new.delegate_user_id is distinct from old.delegate_user_id
  or new.scope            is distinct from old.scope
  or new.note             is distinct from old.note
  or new.expires_on       is distinct from old.expires_on
  or new.granted_by       is distinct from old.granted_by
  or new.granted_at       is distinct from old.granted_at
  or new.created_at       is distinct from old.created_at then
    raise exception 'business_delegations: only revocation is allowed on an existing delegation'
      using errcode = '23514';
  end if;

  if new.revoked_at is null then
    -- Nothing to do; keep the row exactly as it was.
    new.revoked_by := old.revoked_by;
    new.updated_at := old.updated_at;
    return new;
  end if;

  new.revoked_at := now();
  new.revoked_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

-- 3) the deletion itself: the bodies of 20261026_70 ------------------------------

create or replace function public.account_keep_rules(p_user uuid, p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  moved     jsonb;
  detached  int := 0;
  snapped   int := 0;
  hold_sql  text := '';
  prof      jsonb;
  kept      jsonb := '{}'::jsonb;
  n         bigint;
  r         record;
begin
  moved := public.transfer_firm_assets(p_user, null, 'account_deleted');

  -- c. documents on a case someone else is on (or under legal hold) stay
  if to_regclass('public.attachments') is not null then
    if public.account_column_exists('attachments', 'legal_hold') then
      hold_sql := ' or a.legal_hold';
    end if;
    execute format(
      'update public.attachments a set owner_user_id = null
        where a.owner_user_id = $1
          and ((a.request_id is not null and exists (
                  select 1 from public.service_requests sr
                   where sr.id = a.request_id
                     and ((sr.requester_user_id is not null and sr.requester_user_id <> $1)
                       or (sr.assigned_to is not null and sr.assigned_to <> $1))))%s)', hold_sql)
      using p_user;
    get diagnostics detached = row_count;
  end if;

  -- d. the buyer on the tax invoices
  if to_regclass('public.payment_orders') is not null then
    select to_jsonb(p) into prof from public.profiles p where p.id = p_user;
    update public.payment_orders po
       set metadata = coalesce(po.metadata, '{}'::jsonb) || jsonb_build_object('buyer_snapshot', jsonb_build_object(
             'user_id',      p_user,
             'display_name', prof->>'display_name',
             'email',        coalesce(nullif(btrim(p_email), ''), prof->>'email'),
             'user_type',    prof->>'user_type',
             'captured_at',  now(),
             'reason',       'account_deleted'))
     where po.user_id = p_user
       and po.status in ('paid', 'refunded')
       and not (coalesce(po.metadata, '{}'::jsonb) ? 'buyer_snapshot');
    get diagnostics snapped = row_count;
  end if;

  -- e. 20270122_51: his written name leaves the activity rows of a case nobody
  -- else is on, and of no office but his own. In an office he worked in, and on a
  -- case someone else is on, the history keeps who did what.
  if public.account_column_exists('activity_events', 'actor_name') then
    update public.activity_events e set actor_name = ''
     where e.actor_user_id = p_user and e.actor_name <> ''
       and not exists (select 1 from public.firm_profiles f where f.id = e.firm_id and f.owner_user_id is distinct from p_user)
       and not exists (select 1 from public.service_requests sr where sr.id = e.case_request_id
                        and (coalesce(sr.requester_user_id, p_user) <> p_user or coalesce(sr.assigned_to, p_user) <> p_user));
  end if;
  if public.account_column_exists('request_events', 'actor_name') then
    update public.request_events e set actor_name = ''
     where e.actor_user_id = p_user and e.actor_name <> ''
       and not exists (select 1 from public.service_requests sr where sr.id = e.request_id
                        and (coalesce(sr.requester_user_id, p_user) <> p_user or coalesce(sr.assigned_to, p_user) <> p_user
                             or exists (select 1 from public.firm_profiles f where f.id = sr.firm_id and f.owner_user_id is distinct from p_user)));
  end if;

  -- what he wrote of himself on the requests nobody else is on: the kind of
  -- account stays, the person goes. (requester is written by the order forms.)
  update public.service_requests sr
     set requester = coalesce((select jsonb_object_agg(k.key, k.value) from jsonb_each(sr.requester) k
                                where k.key in ('role', 'tier', 'businessRole')), '{}'::jsonb)
   where (sr.requester_user_id = p_user or sr.assigned_to = p_user)
     and coalesce(sr.requester_user_id, p_user) = p_user and coalesce(sr.assigned_to, p_user) = p_user
     and jsonb_typeof(sr.requester) = 'object' and sr.requester - array['role', 'tier', 'businessRole'] <> '{}'::jsonb
     and not exists (select 1 from public.firm_profiles f where f.id = sr.firm_id and f.owner_user_id is distinct from p_user)
     and not exists (select 1 from public.business_profiles b where b.id = sr.business_id and b.owner_user_id is distinct from p_user);

  -- f. 20270122_51: the money and activity records that stay without his name,
  -- counted for the report of the request. Their foreign keys clear the name.
  for r in
    select c.relname::text as tbl, string_agg(format('t.%I = $1', a.attname), ' or ' order by a.attname) as cond
      from pg_catalog.pg_constraint con
      join pg_catalog.pg_class c on c.oid = con.conrelid and c.relnamespace = 'public'::regnamespace
      join pg_catalog.pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
     where con.contype = 'f' and con.confdeltype = 'n' and cardinality(con.conkey) = 1
       and con.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and c.relname in ('time_entries', 'lawyer_expenses', 'client_trust_ledger', 'payments', 'invoice_collections', 'receipts',
                         'legal_ledger_entries', 'activity_events', 'payment_orders', 'payment_credit_notes', 'admin_audit_events')
     group by c.relname
  loop
    execute format('select count(*) from public.%I t where %s', r.tbl, r.cond) into n using p_user;
    if n > 0 then kept := kept || jsonb_build_object(r.tbl, n); end if;
  end loop;

  return jsonb_build_object('records_kept_without_name', kept, 'transferred', moved, 'documents_kept_for_others', detached, 'invoices_snapshotted', snapped);
end;
$$;

create or replace function public.account_delete_keep_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_block text;
  v_left  jsonb;
  t       text;
begin
  -- 20270122_51: the guards of the money records read this mark
  perform set_config('nzamy.account_deletion', 'on', true);
  v_block := public.account_entity_owner_block(old.id);
  if v_block is not null then
    raise exception using errcode = '42501',
      message = format('ACCOUNT_DELETE_ENTITY_OWNER: account %s owns a %s that still has members — remove them or transfer the %s first (owner ٢٩٨, 20261026_70)', old.id, v_block, v_block);
  end if;
  -- auth.users.email read through to_jsonb: a database whose auth.users has
  -- no such column (the Docker stub) still deletes.
  perform public.account_keep_rules(old.id, to_jsonb(old)->>'email');
  -- A firm row still pointing at him after the moves (a guard refused one)
  -- would go with the cascade: refuse the delete, nothing is lost.
  v_left := public.transfer_firm_assets(old.id, null, 'account_deleted', true);
  if coalesce((v_left->>'total')::int, 0) > 0 then
    raise exception using errcode = '42501',
      message = format('ACCOUNT_DELETE_FIRM_ASSETS_LEFT: account %s still owns %s firm row(s) the transfer did not move (%s) — nothing was deleted (20261026_70)',
                       old.id, v_left->>'total', v_left->'by_column');
  end if;
  -- 20270122_51: what would go with him anyway and is named by records that
  -- stay goes first, one table at a time. A record that names him twice (who
  -- wrote it, who voided it) and his office or his client card as well is then
  -- never checked against a row that has just gone.
  foreach t in array array['firm_profiles', 'business_profiles', 'government_profiles', 'ngo_profiles', 'lawyer_clients'] loop
    if public.account_column_exists(t, 'owner_user_id') then
      execute format('delete from public.%I where owner_user_id = $1', t) using old.id;
    end if;
  end loop;
  return old;
end;
$$;

create or replace function public.account_purge_storage_paths(p_user uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paths text[];
  keepers text := '';
begin
  if p_user is null then return '{}'; end if;
  if exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '55000', message = 'ACCOUNT_PURGE_USER_EXISTS: the account still exists — its files are not listed';
  end if;
  if to_regclass('storage.objects') is null then return '{}'; end if;

  if public.account_column_exists('attachments', 'storage_path') then
    keepers := keepers || ' and not exists (select 1 from public.attachments k where k.storage_path = o.name)';
  end if;
  if public.account_column_exists('contract_versions', 'storage_path') then
    keepers := keepers || ' and not exists (select 1 from public.contract_versions k where k.storage_path = o.name)';
  end if;
  if public.account_column_exists('contracts', 'document_path') then
    keepers := keepers || ' and not exists (select 1 from public.contracts k where k.document_path = o.name)';
  end if;
  if public.account_column_exists('document_shares', 'document_path') then
    keepers := keepers || ' and not exists (select 1 from public.document_shares k where k.document_path = o.name)';
  end if;

  -- 20270122_51: the receipt of an expense the office keeps
  if public.account_column_exists('lawyer_expenses', 'receipt_path') and public.account_column_exists('lawyer_expenses', 'firm_id') then
    keepers := keepers || ' and not exists (select 1 from public.lawyer_expenses k where k.receipt_path = o.name and k.firm_id is not null)';
  end if;

  execute format(
    'select coalesce(array_agg(o.name order by o.name), ''{}'')
       from storage.objects o
      where o.bucket_id = ''documents''
        and (o.name like %L or o.name like %L) %s',
    p_user::text || '/%', 'licences/' || p_user::text || '/%', keepers)
    into v_paths;
  return v_paths;
end;
$$;

do $do$
declare
  f text;
begin
  foreach f in array array['public.row_link_gone(oid, jsonb, jsonb)', 'public.account_keep_rules(uuid, text)', 'public.account_delete_keep_rules()',
                           'public.account_purge_storage_paths(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$do$;

commit;
