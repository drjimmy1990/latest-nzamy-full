/**
 * profileReviewW3Lead.test.ts — profile review 2026-12-10, Wave 3: the pieces
 * finished after the area branches were merged (files no area owned).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/api/v1/profileReviewW3Lead.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = (rel: string) => readFileSync(join(here, "..", "..", "..", rel), "utf8");

test("A-17: the request detail names a timeline or document list it could not read", () => {
  const route = src("app/api/v1/service-requests/[id]/route.ts");
  assert.match(route, /\.\.\.\(eventsError \|\| activityError \? \["events"\] : \[\]\)/);
  assert.match(route, /\.\.\.\(attachmentsError \? \["attachments"\] : \[\]\)/);
  assert.match(route, /\.\.\.\(unreadable\.length > 0 \? \{ unreadable \} : \{\}\)/);
  // the lawyer case page reads exactly these names
  const page = src("app/dashboard/lawyer/cases/[id]/page.tsx");
  assert.match(page, /unreadableParts\.has\("events"\)/);
  assert.match(page, /unreadableParts\.has\("attachments"\)/);
});

test("A-22: the firm contracts list shows «—» for a count the server could not read", () => {
  const page = src("app/dashboard/firm/contracts/page.tsx");
  assert.match(page, /countsUnreadable\?: string\[\] \}\)\.countsUnreadable \?\? \[\]/);
  assert.match(page, /unreadableCounts\.includes\("obligations"\)/);
  assert.match(page, /unreadableCounts\.includes\("versions"\) \? "النسخ: —"/);
});

test("A-33: a dashboard note whose firm check could not be read answers 500, a refusal stays 400", () => {
  const shared = src("app/api/v1/lawyer/dashboard-notes/_shared.ts");
  assert.match(shared, /return \{ error: "تعذّر التحقق من عضويتك في المكتب\.", status: 500 \};/);
  assert.match(shared, /Promise<\{ firmId: string \| null \} \| FirmRefusal>/);
  for (const rel of ["app/api/v1/lawyer/dashboard-notes/route.ts", "app/api/v1/lawyer/dashboard-notes/[id]/route.ts"]) {
    const route = src(rel);
    assert.match(route, /\{ status: firm\.status \?\? 400 \}/, rel);
    assert.doesNotMatch(route, /\{ error: firm\.error \}, \{ status: 400 \}/, rel);
  }
});

test("A-34: the case-stages route answers in Arabic only", () => {
  const route = src("app/api/v1/lawyer/case-stages/[caseId]/route.ts");
  assert.doesNotMatch(route, /error: "[A-Za-z]/, "no English error text reaches the lawyer");
  assert.match(route, /الدرجة غير موجودة\./);
});

test("D-13: the company members route calls a failed invite an invitation, not «إضافة»", () => {
  const route = src("app/api/v1/business/members/route.ts");
  assert.match(route, /addFailed: "تعذّر إرسال الدعوة\. حاول مرة أخرى\.",/);
  assert.doesNotMatch(route, /إضافة العضو/);
});

test("F-09: the priority window saves only for a role with settings.write; others read it", () => {
  const box = src("components/marketplace/PrioritySettingsBox.tsx");
  assert.match(box, /\{ isDark, canWrite = true \}: \{ isDark: boolean; canWrite\?: boolean \}/);
  assert.match(box, /<fieldset disabled=\{!canWrite\}/);
  assert.match(box, /\{canWrite \? \(\s*<button[\s\S]*?حفظ نافذة الأولوية[\s\S]*?\) : \(\s*<span[^>]*>تعديل نافذة الأولوية لقيادة المنصة/);
  const page = src("app/dashboard/admin/marketplace/orders/page.tsx");
  assert.match(page, /<PrioritySettingsBox isDark=\{isDark\} canWrite=\{canWriteSettings\} \/>/);
  assert.match(page, /const canWriteSettings = staffMaySee\(staffRole, "settings\.write"\);/);
});
