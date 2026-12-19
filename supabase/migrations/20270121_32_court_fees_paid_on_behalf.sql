-- =============================================================================
-- Migration: 20270121_32_court_fees_paid_on_behalf.sql (verify id: court_fees_paid_on_behalf)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q18): an expense in the category «رسوم
-- المحكمة» is «مدفوع باسم الموكّل» by default, and the accountant may change it
-- until it is billed.
--
--  * lawyer_expense_recharge_guard() = the body of 20270119_25 with every rule it
--    has, plus the change of category:
--      - to court fees, while the expense has no classification: it becomes
--        paid_on_behalf. It is the server's default, not the writer's decision,
--        so recharge_by stays empty;
--      - away from court fees, when the classification is that default or the
--        writer's own: it is cleared, so a travel bill never keeps the tax
--        treatment of a court fee. What the firm's accountant set stays.
--    A request that names the classification itself is ruled as before.
--  * A new expense gets the default from the server route (an INSERT that leaves
--    the classification empty leaves it to the accountant on purpose).
--  * ONCE, on the first run: the court fees that exist, are not classified, not
--    billed and not void become paid_on_behalf. A second run changes none, so an
--    expense left to the accountant later is never classified by this file.
--
-- BEFORE IT RUNS: new court fees are already classified by the server; an old
-- unclassified one, and a category changed later, wait for the accountant as today.
--
-- RUN ORDER: after 20270119_25. Idempotent. If 20270119_25 is ever run again, run
-- this file again after it (the one-off step then runs again as well).
--
-- ROLLBACK: re-run lawyer_expense_recharge_guard() from 20270119_25. The rows the
-- default classified (nobody chose) are: category = 'court_fees' and
-- recharge_kind = 'paid_on_behalf' and recharge_by is null and billed_payment_id is null.
-- =============================================================================

set lock_timeout = '5s';

begin;

-- The one-off step: only while the function still has its earlier body.
do $$
begin
  if not exists (select 1 from pg_catalog.pg_proc p
                  where p.oid = to_regprocedure('public.lawyer_expense_recharge_guard()')
                    and p.prosrc like '%R30 Q18%') then
    update public.lawyer_expenses
       set recharge_kind = 'paid_on_behalf'
     where category = 'court_fees'
       and recharge_kind is null
       and billed_payment_id is null
       and voided_at is null;
  end if;
end
$$;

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
  -- R30 Q18 (19 Dec 2026): the default of court fees follows the category, as
  -- long as the expense is open and this request did not name a classification.
  elsif new.category is distinct from old.category and old.billed_payment_id is null and new.billed_payment_id is null
        and new.category = 'court_fees' and old.recharge_kind is null then
    new.recharge_kind := 'paid_on_behalf';
    new.recharge_by := null;
    new.recharge_at := pg_catalog.now();
  elsif new.category is distinct from old.category and old.billed_payment_id is null and new.billed_payment_id is null
        and old.category = 'court_fees' and old.recharge_kind = 'paid_on_behalf'
        and (old.recharge_by is null or old.recharge_by = old.created_by) then
    new.recharge_kind := null;
    new.recharge_by := null;
    new.recharge_at := null;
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

commit;
