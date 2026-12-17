/**
 * B-05 (profile audit 2026-12-10), PATCH half: a firm member whose role does
 * not open «جلسات المكتب» changes no hearing, stage outcome or deadline — the
 * three PATCH routes refuse it, and the screens that offer those controls
 * hide them for that role.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../../../../..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

test("the three PATCH routes call the firm-role check after the practice check, about the firm of the row, before the write (rule ح٢٣)", () => {
  for (const p of [
    "app/api/v1/lawyer/hearings/[id]/route.ts",
    "app/api/v1/lawyer/case-stages/[caseId]/route.ts",
    "app/api/v1/lawyer/deadlines/[id]/route.ts",
  ]) {
    const src = read(p);
    const patch = src.slice(src.indexOf("export async function PATCH"));
    assert.match(patch, /const firmRoleRefusal = await firmCourtWriteRefusal\(supabase, user\.id, auth\.userType, \w+(\.\w+)?\);\s*if \(firmRoleRefusal\) return firmRoleRefusal;/, p);
    assert.ok(patch.indexOf("assertCourtPractice") < patch.indexOf("firmCourtWriteRefusal"), `${p}: after assertCourtPractice`);
    assert.ok(patch.indexOf("firmCourtWriteRefusal") < patch.indexOf(".update("), `${p}: before the write`);
  }
});

test("both case pages draw the row actions under courtWritesAllowed (which carries the firm role)", () => {
  const lawyer = read("app/dashboard/lawyer/cases/[id]/page.tsx");
  assert.match(lawyer, /const courtWritesAllowed = courtToolsAllowed && firmRoleCourtOk;/);
  assert.match(lawyer, /const actions = courtWritesAllowed\s*\?\s*hearingActionsForRole/);
  assert.match(lawyer, /onAction=\{courtWritesAllowed \? \(next, reason\) => handleDeadlineAction/);
  const outcome = lawyer.indexOf("تسجيل النتيجة");
  assert.match(lawyer.slice(Math.max(0, outcome - 600), outcome), /courtWritesAllowed && \(/);
  const firm = read("app/dashboard/firm/cases/[id]/page.tsx");
  assert.match(firm, /onAction=\{courtWritesAllowed \? \(next, reason\) => handleDeadlineRowAction/);
  const firmOutcome = firm.indexOf("تسجيل النتيجة");
  assert.ok(firmOutcome > 0);
  assert.match(firm.slice(Math.max(0, firmOutcome - 600), firmOutcome), /courtWritesAllowed && \(/);
});

test("the hearings diary and the deadline radar hide add and row actions for a refused firm role", () => {
  const hearings = read("app/dashboard/lawyer/hearings/page.tsx");
  assert.match(hearings, /const firmCourtOk = user\.userType === "admin"\s*\|\| firmRoleMayWriteCourtRows\(/);
  assert.match(hearings, /actionable: ev\.actionable && firmCourtOk/);
  const add = hearings.indexOf("موعد جديد\n") > 0 ? hearings.indexOf("موعد جديد\n") : hearings.indexOf("موعد جديد\r\n");
  assert.ok(add > 0);
  assert.match(hearings.slice(Math.max(0, add - 500), add), /\{firmCourtOk && \(/);
  assert.match(hearings, /onAddOnDate=\{firmCourtOk \?/);
  const panel = read("app/dashboard/lawyer/_components/LawyerDeadlinesPanel.tsx");
  assert.match(panel, /const firmCourtOk = user\.userType === "admin"\s*\|\| firmRoleMayWriteCourtRows\(/);
  assert.match(panel, /onAction=\{firmCourtOk \? \(next, reason\) => handleRowAction/);
  const addDeadline = panel.indexOf("إضافة مهلة");
  assert.match(panel.slice(Math.max(0, addDeadline - 500), addDeadline), /\{firmCourtOk && \(/);
});

// ── Profile audit 2026-12-10, A-45: Arabic-Indic digits on the hearings page ──
test("A-45: the deadline alert and the group chips count in Arabic-Indic digits", () => {
  const src = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/hearings/page.tsx"), "utf8");
  assert.ok(!src.includes("{deadlineCount} مواعيد طعون"), "no bare Western count in the alert");
  assert.match(src, /\{countPhraseAr\(deadlineCount, DEADLINE_ALERT_COUNT\)\}/);
  assert.match(src, /\{toArabicDigits\(events\.length\)\}<\/span>/);
  assert.ok(!/>\{events\.length\}<\/span>/.test(src));
});
