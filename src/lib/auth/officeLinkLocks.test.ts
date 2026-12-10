/**
 * A-12 (profile audit 2026-12-10): on the free side a link into a page that
 * OfficePlanGuard locks carries 🔒 and the plan's name, as the sidebar row
 * does. The href stays: the page itself shows the plans.
 *   - lawyer home: shortcuts, «الجدول الكامل», «رادار المهل», and the rows
 *     and «عرض الكل» links that open the hearings or deadlines page;
 *   - cases list header «الجلسات»;
 *   - consultation «بطاقة الموكّل».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { officeLinkLocked } from "./officeControls.ts";

const SRC = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("officeLinkLocked: only a locked page, and only on the free side", () => {
  for (const href of [
    "/dashboard/lawyer/hearings",
    "/dashboard/lawyer/deadlines",
    "/dashboard/lawyer/documents",
    "/dashboard/lawyer/clients/abc",
  ]) {
    assert.equal(officeLinkLocked(true, href), true, href);
    assert.equal(officeLinkLocked(false, href), false, href);
  }
  for (const href of [
    "/dashboard/lawyer/tasks",
    "/dashboard/lawyer/consultations?book=1",
    "/dashboard/lawyer/cases/abc?tab=hearings",
    "/ai/draft",
  ]) {
    assert.equal(officeLinkLocked(true, href), false, href);
  }
});

test("lawyer home: links into locked pages carry the plan chip", () => {
  const src = read("app/dashboard/lawyer/page.tsx");
  assert.match(src, /const officeGate = useOfficeGateFor\("office"\);/);
  assert.match(src, /const lockChipFor = \(href: string\) => officeLinkLocked\(officeGate\.locked, href\) \? <OfficeLockChip plan=\{lockAudience\} \/> : null;/);
  // shortcuts, the two card headers, the rows and the «more» links
  assert.match(src, /\{item\.label\}\s*\{lockChipFor\(item\.href\)\}/);
  assert.match(src, /الجدول الكامل\{lockChipFor\("\/dashboard\/lawyer\/hearings"\)\}/);
  assert.match(src, /رادار المهل\{lockChipFor\("\/dashboard\/lawyer\/deadlines"\)\}/);
  assert.match(src, /\{lockChipFor\(h\.href\)\}/);
  assert.match(src, /\{d\.label\}\{lockChipFor\(d\.href\)\}/);
  assert.equal((src.match(/\{lockChipFor\(moreCriticalLink\)\}/g) ?? []).length, 2);
});

test("cases list header «الجلسات» carries the plan chip", () => {
  const src = read("app/dashboard/lawyer/cases/page.tsx");
  assert.match(src, /<CalendarCheck size=\{15\} \/>الجلسات\s*\{officeGate\.locked && <OfficeLockChip plan=\{officeLockAudienceOf\(user\.userType\)\} \/>\}/);
});

test("consultation «بطاقة الموكّل» carries the plan chip", () => {
  const src = read("app/dashboard/lawyer/_components/consultations/ConsultationDetail.tsx");
  assert.match(src, /const officeGate = useOfficeGateFor\("office"\);/);
  assert.match(src, /بطاقة الموكّل\s*\{officeGate\.locked && <OfficeLockChip plan=\{officeLockAudienceOf\(user\.userType\)\} \/>\}/);
});
