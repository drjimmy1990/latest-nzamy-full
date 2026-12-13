/**
 * requestsList.w3.test.ts — «طلباتي» (profile audit 2026-12-10, wave 3:
 * C-08, C-15, C-20, C-21).
 *
 *   - C-08: cancelling asks first, on the card and in the details window — a
 *     client cannot undo a cancel.
 *   - C-15: arriving from the request form (?success=1&id=…) shows that the
 *     request was received and marks its card.
 *   - C-20: logical sides (start/end), not physical ones, in this RTL page.
 *   - C-21: «تم النسخ» only when the copy really happened.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/client/requests/requestsList.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { submittedRequestFrom } from "./_submittedNotice.ts";
import { checkOrderIntake, persistedRequestMetadata } from "../../../../lib/services/intakeGuard.ts";
import { buildSummaryRows } from "../../../../lib/services/intakeValues.ts";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const page = strip(readFileSync(join(import.meta.dirname, "page.tsx"), "utf8"));
const form = strip(readFileSync(join(import.meta.dirname, "new", "page.tsx"), "utf8"));

test("C-15: the form's redirect is read back as the id of the request just sent", () => {
  assert.match(form, /router\.push\(`\/dashboard\/client\/requests\?success=1&id=\$\{request\.id\}`\)/);
  assert.equal(submittedRequestFrom("?success=1&id=REQ-ab12_cd"), "REQ-ab12_cd");
  assert.equal(submittedRequestFrom("?id=0b9f2c3e-1d2a-4c5b-9e8f-7a6b5c4d3e2f&success=1"), "0b9f2c3e-1d2a-4c5b-9e8f-7a6b5c4d3e2f");
  // no marker, no id, or an id that is not one of ours → nothing is announced
  assert.equal(submittedRequestFrom(""), null);
  assert.equal(submittedRequestFrom("?id=REQ-1"), null);
  assert.equal(submittedRequestFrom("?success=1"), null);
  assert.equal(submittedRequestFrom("?success=0&id=REQ-1"), null);
  assert.equal(submittedRequestFrom("?success=1&id=%3Cscript%3E"), null);
  assert.equal(submittedRequestFrom(`?success=1&id=${"a".repeat(101)}`), null);
});

test("C-15: the list says the request arrived and marks its card", () => {
  assert.match(page, /submittedRequestFrom\(locationSearch\)/);
  assert.match(page, /تم استلام طلبك/);
  assert.match(page, /highlighted=\{r\.id === submittedId\}/);
  assert.doesNotMatch(page, /useSearchParams/, "no Suspense boundary needed: the query is read like services/page.tsx reads it");
});

// R6-2 (our 12-11 notes): «يظهر في القائمة أدناه» — the notice sits right
// above the list it points at, after the search, the filter tabs and the notes
// about the list itself, not up by the page heading.
test("R6-2: the arrival notice sits right above the list", () => {
  // `page` has its comments stripped, so the anchors are code
  const notice = page.indexOf("{submittedId && !submittedDismissed && (");
  const list = page.indexOf("{filtered.length === 0 ? (");
  assert.ok(notice > 0 && list > 0);
  for (const before of ['placeholder="ابحث في طلباتك..."', "onClick={() => setFilter(f.key)}", '{view === "unreadable" && (', "{truncatedAt !== null && ("]) {
    const at = page.indexOf(before);
    assert.ok(at > 0 && at < notice, `${before} comes before the notice`);
  }
  assert.ok(notice < list, "the notice comes before the list");
});

test("C-08: a cancel is confirmed first, on the card and in the details window", () => {
  // the card: the first press only opens the confirmation
  assert.match(page, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); setConfirming\(true\); \}\}/);
  assert.match(page, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); setConfirming\(false\); onCancel\(req\.id\); \}\}/);
  // the details window: the same two steps before it closes
  assert.match(page, /onClick=\{\(\) => setConfirmingCancel\(true\)\}/);
  assert.match(page, /onClick=\{\(\) => \{\s*setConfirmingCancel\(false\);\s*onCancel\(req\.id\);\s*onClose\(\);\s*\}\}/);
  assert.equal((page.match(/تأكيد الإلغاء/g) ?? []).length, 2);
  assert.equal((page.match(/لا يمكن التراجع عن الإلغاء بعد تأكيده\./g) ?? []).length, 2);
  // onCancel is reached only from a confirm button
  assert.equal((page.match(/onCancel\(req\.id\)/g) ?? []).length, 2);
});

test("C-21: «تم النسخ» only after the clipboard accepted the text", () => {
  // every copy waits for the clipboard's answer
  assert.doesNotMatch(page, /(?<!await )navigator\.clipboard\.writeText/);
  assert.match(page, /await navigator\.clipboard\.writeText\(req\.description \|\| ""\);\s*setCopied\(true\);/);
  assert.match(page, /await navigator\.clipboard\.writeText\(reference\);\s*setCopiedRef\(true\);/);
  assert.match(page, /تعذّر النسخ/);
});

test("C-20: no physical left/right sides in this RTL page", () => {
  assert.doesNotMatch(page, /(?<![\w-])-?(mr|ml|pr|pl|left|right)-[\w.[\]]+/);
  assert.doesNotMatch(page, /border-[rl]-\d/);
  // the positions keep today's place: start = right, end = left in RTL
  assert.match(page, /absolute top-4 end-4/);
  assert.match(page, /absolute top-1\/2 -translate-y-1\/2 start-3\.5/);
  assert.match(page, /ps-10 pe-4/);
});

test("C-14: the required city reaches the team's brief, as its Arabic name", () => {
  const cityLabel = "const cityLabel = saudiCityLabelAr(city);";
  assert.ok(form.includes(cityLabel));
  assert.match(form, /intake: \{\s*service: serviceInfo\.serviceId,\s*subject,\s*description,\s*\.\.\.\(cityLabel \? \{ city: cityLabel \} : \{\}\),\s*\}/);
  // the top-level slug the open-request preview reads is unchanged
  assert.match(form, /sourcePath: "\/dashboard\/client\/requests\/new",\s*city,/);
  // intakeValues.ts prints the key under «المدينة»
  const labels = readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "lib", "services", "intakeValues.ts"), "utf8");
  assert.match(labels, /city: "المدينة",/);
  // a catalogue service is not a wizard intake: stored as sent, and the brief prints the row
  const md = { service: "general", intake: { service: "general", subject: "س", description: "و", city: "الرياض" } };
  assert.equal(checkOrderIntake(md).kind, "pass");
  assert.deepEqual((persistedRequestMetadata(md) as { intake: unknown }).intake, md.intake);
  const row = buildSummaryRows(md.intake).find((r) => r.key === "city");
  assert.equal(row?.label, "المدينة");
  assert.deepEqual(row?.value, { kind: "text", text: "الرياض" });
});
