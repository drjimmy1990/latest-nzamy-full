-- founder_notes.test.sql — proves 20270122_31 (owner v10, A 2.16 + 2.27:
-- «قناة ملاحظات المؤسسين»): the seat decides who writes, a founder reads only
-- his own notes and the replies to them, no session writes either table.
--
-- CHAIN (stubs.sql first): an empty public.payment_orders (id uuid primary
-- key), the founder_seats table, its policy and grants cut out of 20261101_10,
-- the lapsed_at / status lines and founder_grace_days() cut out of
-- 20270119_10 (SEATS), then 20270122_31 TWICE.
-- NEGATIVE CONTROL: without 20270122_31 it fails at T0.
-- Every assertion RAISES on failure.

do $$
begin
  if to_regprocedure('public.founder_note_add(uuid,text)') is null or to_regclass('public.founder_note_replies') is null then
    raise exception 'T0 FAIL: the founder notes do not exist (20270122_31 not applied)';
  end if;
end $$;

-- a1 client founder, a2 company founder in the grace, a3 past the grace,
-- a4 reserved only, a5 the lawyer founder, a6 nothing
insert into auth.users (id) select ('00000000-0000-0000-0000-0000000031a' || g)::uuid from generate_series(1, 6) g;
insert into public.founder_seats (campaign_id, user_id, status, ends_at) values
  ('client-founder-2026',   '00000000-0000-0000-0000-0000000031a1', 'active',   now() + interval '300 days'),
  ('business-founder-2026', '00000000-0000-0000-0000-0000000031a2', 'active',   now() - interval '6 days'),
  ('client-founder-2026',   '00000000-0000-0000-0000-0000000031a3', 'active',   now() - interval '8 days'),
  ('client-founder-2026',   '00000000-0000-0000-0000-0000000031a4', 'reserved', now() + interval '300 days'),
  ('founder-2026',          '00000000-0000-0000-0000-0000000031a5', 'active',   now() + interval '300 days');

do $$
declare r jsonb; g int; n int;
begin
  r := public.founder_note_add('00000000-0000-0000-0000-0000000031a1', E'  الفلتر في صفحة الطلبات لا يحفظ اختياري \n');
  if r ->> 'result' <> 'added' then raise exception 'T1 FAIL: the client founder got %', r; end if;
  if (select body from public.founder_notes where id = (r ->> 'id')::uuid) <> 'الفلتر في صفحة الطلبات لا يحفظ اختياري' then raise exception 'T1 FAIL: the text was not trimmed'; end if;
  r := public.founder_note_add('00000000-0000-0000-0000-0000000031a2', 'ملاحظة الشركة في مهلة التجديد');
  if r ->> 'result' <> 'added' or (select campaign_id from public.founder_notes where id = (r ->> 'id')::uuid) <> 'business-founder-2026' then
    raise exception 'T1 FAIL: the company founder in the grace got %', r;
  end if;
  for g in 3..6 loop
    r := public.founder_note_add(('00000000-0000-0000-0000-0000000031a' || g)::uuid, 'ملاحظة لا تُقبل');
    if r ->> 'result' <> 'not_founder' then raise exception 'T1 FAIL: a% got %', g, r; end if;
  end loop;
  select count(*) into n from public.founder_notes;
  if n <> 2 then raise exception 'T1 FAIL: % notes', n; end if;
  raise notice 'T1 PASS';

  for g in 2..10 loop perform public.founder_note_add('00000000-0000-0000-0000-0000000031a1', 'ملاحظة رقم ' || g); end loop;
  r := public.founder_note_add('00000000-0000-0000-0000-0000000031a1', 'الملاحظة الحادية عشرة');
  if r ->> 'result' <> 'daily_limit' or (select count(*) from public.founder_notes where user_id = '00000000-0000-0000-0000-0000000031a1') <> 10 then
    raise exception 'T2 FAIL: past ten a day: %', r;
  end if;
  update public.founder_notes set created_at = created_at - interval '1 day' where user_id = '00000000-0000-0000-0000-0000000031a1';
  r := public.founder_note_add('00000000-0000-0000-0000-0000000031a1', 'ملاحظة اليوم التالي');
  if r ->> 'result' <> 'added' then raise exception 'T2 FAIL: the next day: %', r; end if;
  raise notice 'T2 PASS';
end $$;

do $$
declare r jsonb; v_note uuid; n int; failed int := 0; bad text;
begin
  select id into v_note from public.founder_notes where campaign_id = 'business-founder-2026';
  r := public.founder_note_reply(v_note, 'شكراً لملاحظتكم، سنراجعها.');
  if r ->> 'result' <> 'added' or (r ->> 'user_id')::uuid <> '00000000-0000-0000-0000-0000000031a2'
     or (select replied_at from public.founder_notes where id = v_note) is null then raise exception 'T3 FAIL: the reply: %', r; end if;
  r := public.founder_note_reply(gen_random_uuid(), 'رد بلا ملاحظة');
  if r ->> 'result' <> 'not_found' then raise exception 'T3 FAIL: a missing note: %', r; end if;
  for n in 2..50 loop perform public.founder_note_reply(v_note, 'رد ' || n); end loop;
  if public.founder_note_reply(v_note, 'الرد الحادي والخمسون') ->> 'result' <> 'reply_limit' then raise exception 'T3 FAIL: past fifty replies'; end if;

  foreach bad in array array[
    $q$select public.founder_note_add(null, 'ملاحظة سليمة')$q$,
    $q$select public.founder_note_add('00000000-0000-0000-0000-0000000031a1', E' \n قصر ')$q$,
    $q$select public.founder_note_add('00000000-0000-0000-0000-0000000031a1', repeat('أ', 2001))$q$,
    $q$select public.founder_note_reply(gen_random_uuid(), ' ')$q$,
    $q$select public.founder_note_reply(gen_random_uuid(), repeat('أ', 4001))$q$] loop
    begin
      execute bad;
    exception when invalid_parameter_value then failed := failed + 1;
    end;
  end loop;
  if failed <> 5 then raise exception 'T3 FAIL: only % of 5 bad calls were refused', failed; end if;
  raise notice 'T3 PASS';
end $$;

-- T4: what each session sees
do $$
declare n int; m int;
begin
  set local role authenticated;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000031a1', true);
  select count(*) into n from public.founder_notes; select count(*) into m from public.founder_note_replies;
  if n <> 11 or m <> 0 then raise exception 'T4 FAIL: a1 reads % notes and % replies', n, m; end if;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000031a2', true);
  select count(*) into n from public.founder_notes; select count(*) into m from public.founder_note_replies;
  if n <> 1 or m <> 50 then raise exception 'T4 FAIL: a2 reads % notes and % replies', n, m; end if;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000031a6', true);
  select count(*) into n from public.founder_notes; select count(*) into m from public.founder_note_replies;
  if n <> 0 or m <> 0 then raise exception 'T4 FAIL: a stranger reads % notes and % replies', n, m; end if;
  reset role;
  raise notice 'T4 PASS';
end $$;

-- T5: no session writes, its own rows included
do $$
declare q text; failed int := 0; v_note uuid;
begin
  select id into v_note from public.founder_notes where campaign_id = 'business-founder-2026';
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000031a2', true);
  foreach q in array array[
    $q$insert into public.founder_notes (user_id, campaign_id, body) values ('00000000-0000-0000-0000-0000000031a2', 'business-founder-2026', 'كتابة مباشرة')$q$,
    format($q$insert into public.founder_note_replies (note_id, body) values (%L, 'رد منتحل')$q$, v_note),
    $q$update public.founder_notes set body = 'نص آخر'$q$,
    'delete from public.founder_note_replies',
    $q$select public.founder_note_add('00000000-0000-0000-0000-0000000031a2', 'نداء مباشر')$q$,
    format($q$select public.founder_note_reply(%L, 'رد منتحل')$q$, v_note)] loop
    begin
      set local role authenticated;
      execute q;
    exception when insufficient_privilege then failed := failed + 1;
    end;
    reset role;
  end loop;
  begin
    set local role anon;
    perform 1 from public.founder_notes;
  exception when insufficient_privilege then failed := failed + 1;
  end;
  reset role;
  if failed <> 7 then raise exception 'T5 FAIL: only % of 7 session attempts were refused', failed; end if;
  raise notice 'T5 PASS';
end $$;

-- T6: the account's deletion takes its notes and replies
do $$
declare n int;
begin
  delete from auth.users where id = '00000000-0000-0000-0000-0000000031a2';
  select count(*) into n from public.founder_note_replies;
  if n <> 0 or exists (select 1 from public.founder_notes where campaign_id = 'business-founder-2026') then raise exception 'T6 FAIL: rows left after the deletion'; end if;
  raise notice 'T6 PASS';
end $$;
