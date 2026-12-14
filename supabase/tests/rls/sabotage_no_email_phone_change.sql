-- sabotage_no_email_phone_change.sql — NEGATIVE CONTROL for
-- lawyer_no_email_signup.test.sql: removes the phone-change guard of
-- 20270113_10 (trg_profiles_no_email_phone_change), so an e-mail-less account
-- can move onto a number another account holds. The test must then FAIL at
-- N16a («… got ok, want refused:23505:confirmed_phone_taken»).
drop trigger if exists trg_profiles_no_email_phone_change on public.profiles;
