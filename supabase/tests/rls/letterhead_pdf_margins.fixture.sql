-- fixture of letterhead_pdf_margins.test.sql: letterheads uploaded BEFORE 20270119_40.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b0');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000000a1', 'lawyer', 'L'), ('00000000-0000-0000-0000-0000000000b0', 'firm', 'O');
insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('ffffffff-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000b0', 'F');
insert into public.branding_vaults (id, lawyer_user_id) values ('11111111-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1');
insert into public.branding_vaults (id, firm_id) values ('11111111-0000-0000-0000-0000000000f1', 'ffffffff-0000-0000-0000-0000000000f1');
insert into public.branding_assets (vault_id, kind, path, original_name, mime, size_bytes) values
  ('11111111-0000-0000-0000-0000000000a1', 'letterhead_pdf', 'u/00000000-0000-0000-0000-0000000000a1/asset-letterhead-pdf-abcdef12.pdf', 'a.pdf', 'application/pdf', 20000),
  ('11111111-0000-0000-0000-0000000000a1', 'stamp', 'u/00000000-0000-0000-0000-0000000000a1/asset-stamp-abcdef12.png', 's.png', 'image/png', 900),
  ('11111111-0000-0000-0000-0000000000f1', 'letterhead_pdf', 'f/ffffffff-0000-0000-0000-0000000000f1/asset-letterhead-pdf-abcdef12.pdf', 'f.pdf', 'application/pdf', 20000);
