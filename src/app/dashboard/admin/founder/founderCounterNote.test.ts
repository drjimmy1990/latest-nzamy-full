/**
 * Owner package v6 (13 Dec 2026, QA13-19): the admin founder page showed
 * «المتبقية ١٠٩٦» while /pricing and /founder showed «١٠٣٨ من ١٠٩٦». Both are
 * right — the admin tile is the REAL seats (founder_seat_summary), the public
 * line is the display counter (library_counter_public(): a base number and
 * small steps plus the real sales until the crossover threshold, then the real
 * sales alone; settings → «عدّاد المؤسسين»). The admin page now names its number
 * as the real one and says why the public one is lower.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8").replace(/\r\n/g, "\n");

test("admin founder: the remaining tile says it is the real count", () => {
  assert.match(page, /\{ label: "المتبقية فعلياً \(المبيعات الحقيقية\)", value: String\(summary\.seatsLeft\) \}/);
  assert.doesNotMatch(page, /\{ label: "المتبقية", value:/);
});

test("admin founder: a note explains the lower public number and what the sale follows", () => {
  assert.match(page, /data-founder-counter-note/);
  for (const s of [
    "عدّاد المقاعد في صفحات الموقع (/founder وبطاقة المؤسس في التسعير) عدّاد عرض",
    "رقم أساس وخطوات صغيرة مع المبيعات الحقيقية حتى حدّ التحوّل، ثم المبيعات الحقيقية وحدها",
    "لذلك يظهر للزوار متبقٍّ أقل من الرقم هنا",
    "الحجز ونفاد المقاعد يتبعان الرقم الفعلي هنا",
    "الإعدادات ← عدّاد المؤسسين",
  ]) assert.ok(page.includes(s), s);
});
