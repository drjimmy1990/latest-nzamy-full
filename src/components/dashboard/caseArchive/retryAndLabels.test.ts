/**
 * Profile audit 2026-12-10:
 * A-42 a could-not-load state offers a retry (case «المحذوفات», linked contracts).
 * A-43 one name for the middle task priority: «عادية».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

test("A-42: «المحذوفات» could-not-load has a retry", () => {
  const panel = read("src/components/dashboard/caseArchive/CaseArchivePanel.tsx");
  const at = panel.indexOf("تعذّرت قراءة «المحذوفات» لهذه القضية.");
  assert.ok(at > 0);
  assert.match(panel.slice(at, at + 600), /onClick=\{load\}[\s\S]{0,300}إعادة المحاولة/);
});

test("A-42: linked contracts could-not-load has a retry", () => {
  const list = read("src/app/dashboard/lawyer/_components/contracts/LinkedContractsList.tsx");
  const at = list.indexOf("تعذّر تحميل العقود");
  assert.ok(at > 0);
  assert.match(list.slice(at, at + 600), /onClick=\{\(\) => setAttempt\(\(n\) => n \+ 1\)\}[\s\S]{0,200}إعادة المحاولة/);
  assert.match(list, /\[key, attempt, requestId, lawyerClientId, clientUserId\]/);
});

test("A-43: the add-task form names the middle priority as the board does", () => {
  const modal = read("src/app/dashboard/lawyer/_components/AddTaskModal.tsx");
  assert.match(modal, /<option value="normal">عادية<\/option>/);
  assert.ok(!modal.includes(">متوسطة<"));
});
