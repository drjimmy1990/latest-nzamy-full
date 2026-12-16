-- Separate from the OTP validity/attempt counters. A receipt can beat the send response.
begin;
create table public.signup_delivery_receipts (
  fingerprint text primary key check (fingerprint ~ '^[0-9a-f]{64}$'),
  challenge_id uuid unique references public.phone_otp_challenges(id) on delete cascade,
  state text not null check (state in ('accepted','sent','failed','delivered','read')),
  error_code text check (error_code ~ '^[0-9]{1,8}$'),
  received_at timestamptz not null default now()
);
create index signup_receipt_pending on public.signup_delivery_receipts(received_at) where challenge_id is null;
alter table public.signup_delivery_receipts enable row level security;
revoke all on public.signup_delivery_receipts from public, anon, authenticated;
grant select, insert, update, delete on public.signup_delivery_receipts to service_role;

create function public.record_signup_delivery(p_key text, p_challenge uuid, p_state text, p_code text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  precedence constant text[] := array['accepted','sent','failed','delivered','read'];
begin
  if (p_challenge is not null) <> (p_state = 'accepted') then
    raise exception 'invalid receipt source';
  end if;
  -- Unmatched hashes only bridge early callbacks. Purge opportunistically.
  delete from public.signup_delivery_receipts
    where challenge_id is null and received_at < now() - interval '10 minutes';
  insert into public.signup_delivery_receipts as r (fingerprint, challenge_id, state, error_code)
  values (p_key, p_challenge, p_state, case when p_state = 'failed' then p_code end)
  on conflict (fingerprint) do update set
    challenge_id = coalesce(r.challenge_id, excluded.challenge_id),
    state = case when array_position(precedence, excluded.state) > array_position(precedence, r.state)
      then excluded.state else r.state end,
    error_code = case when r.state in ('read','delivered') or excluded.state in ('read','delivered')
      then null else coalesce(r.error_code, excluded.error_code) end,
    received_at = case when array_position(precedence, excluded.state) > array_position(precedence, r.state)
      then now() else r.received_at end
  where r.challenge_id is null or excluded.challenge_id is null or r.challenge_id = excluded.challenge_id;
end;
$$;
revoke all on function public.record_signup_delivery(text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.record_signup_delivery(text,uuid,text,text) to service_role;
commit;
