/**
 * Profile audit 2026-12-10, Wave 3 — the lawyer's profile and its editor.
 *   A-26  a legal consultant is not listed in the lawyers' directory: no
 *         directory tiles, toggles, prices, courts or publishing steps, and
 *         the editor never sends the two flags the server refuses for him.
 *   A-29  a lawyer with no professional record is sent to the editor, where
 *         «أنشئ سجلك المهني» creates it (POST /api/v1/lawyer/profile-row).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(import.meta.dirname, p), "utf8");
const profile = read("page.tsx");
const edit = read("edit/page.tsx");

test("A-26 profile: no directory tiles, notice or public link for a consultant", () => {
  assert.match(profile, /const notInDirectory = user\.practiceKind === "consultant";/);
  assert.equal((profile.match(/\{!notInDirectory && \(/g) ?? []).length, 2);
  assert.match(profile, /\{profileData\.hasRoleProfile && !notInDirectory && \(/);
  assert.match(profile, /\{profileData\.slug && !notInDirectory && \(/);
  assert.match(profile, /المستشار القانوني لا يظهر في دليل المحامين/);
});

test("A-26 editor: directory fields hidden and the refused flags never sent for a consultant", () => {
  assert.match(edit, /const notInDirectory = practiceKind === "consultant";/);
  assert.match(edit, /if \(notInDirectory\) \{\s*delete body\.marketplace_visible;\s*delete body\.is_accepting_clients;/);
  assert.match(edit, /\{!notInDirectory && \(\s*<div><label className=\{label\}>سعر الساعة/);
  assert.match(edit, /\{!notInDirectory && \(\s*<div className=\{`rounded-xl border p-3\.5/);
  assert.match(edit, /\{!notInDirectory && \(\s*<div>\s*<label className=\{label\}>المحاكم<\/label>/);
  assert.match(edit, /\{notInDirectory \? \(/);
});

test("A-29 profile: the no-record banner points to the editor that creates the record", () => {
  assert.doesNotMatch(profile, /يُنشئه فريق نظامي/);
  assert.doesNotMatch(profile, /ولا يمكن إنشاء هذا السجل من لوحة التحكم/);
  assert.match(profile, /أنشئه من صفحة التعديل/);
  assert.match(profile, /<Link href="\/dashboard\/lawyer\/profile\/edit"[^>]*>\s*أنشئ سجلك المهني/);
});
