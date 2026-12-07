-- prelude_outreach.sql — the live columns 20261230_10 (outreach) reads that
-- stubs.sql lacks. NOT a migration; it never ships.
--   * public.profiles.phone — live since 20260603 (E.164, CHECKed by
--     20260921_04 to '^\+9665[0-9]{8}$'). outreach_search's `registered`
--     column and filter match outreach_contacts.phone_e164 against it.
-- Storage's buckets table comes from prelude_l22_storage_buckets.sql, the MFA
-- pieces is_admin() reads from prelude_admin_mfa.sql (chain in
-- outreach_whatsapp.test.sql).
alter table public.profiles add column if not exists phone text;
