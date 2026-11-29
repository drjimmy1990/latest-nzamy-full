-- Fixture for live29_laws_hub_order.test.sql (batch l20, LIVE-29-03): library.laws
-- in its production columns the view reads, the schema's default privileges as
-- production has them (20260922_01: new library tables readable by anon /
-- authenticated — the view must revoke that), and titles from the owner's
-- screenshot 02.
create table library.laws (
  slug varchar(200) primary key,
  title text not null,
  type varchar(50) not null default 'law'
);
grant usage on schema library to anon, authenticated, service_role;
alter default privileges in schema library grant select on tables to anon, authenticated;
alter default privileges in schema library grant all on tables to service_role;

insert into library.laws (slug, title) values
  ('f05', '05 نظام مزاولة المهن الهندسية'),
  ('f06', '06 نظام الهيئة السعودية للمهندسين'),
  ('f09', '09 نظام تطبيق كود البناء السعودي'),
  ('f10', '10 نظام التأمينات الاجتماعية'),
  ('f11', '11 لائحة تنظيم العمل الداخلي برياض الاطفال'),
  ('g1', 'AERODROME SAFETY INSPECTOR - AERODROME MANUAL CHECKLIST — GACAR Part 139 (GACA-AVSES-AGA-F016)'),
  ('g2', 'APPROVED TRAINING ORGANIZATION AUDIT/INSPECTION CHECKLIST (JOB AID) (GACA-AVSES-OPS-F090)'),
  ('g3', 'CHECKLIST-TRAINING CENTER OPERATIONS MANUAL STRUCTURE EVALUATION — GACAR Part 142 (GACA-AVSES-OPS-F083)'),
  ('a1', 'نظام العمل'),
  ('a2', 'نظام المرافعات الشرعية'),
  ('a3', 'لائحة الوقاية من الحرائق'),
  ('a4', 'نظام العمل'),                      -- a duplicate title: the slug breaks the tie
  ('y1', '2030 رؤية'),
  ('d1', '1446/02/08 قرار');
