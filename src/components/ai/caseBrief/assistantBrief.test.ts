/**
 * assistantBrief.test.ts — l28 Track M fix round 1, finding M5.
 *
 * «إرسال مع السياق» → «المستشار القانوني الذكي» hands the case brief to the
 * assistant's message box, which takes ASSISTANT_HANDOFF_MAX_CHARS (3,200) of
 * context. The brief ends with the client's requests, so a head cut lost them.
 * The assistant now gets the requests FIRST, then as much of the rest as fits;
 * the menu item says when its copy is shortened, and so does the note on the
 * assistant's page. The drafter (100k) still gets the whole file.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/caseBrief/assistantBrief.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CASE_BRIEF_TITLE_AR, asCaseBrief, caseBriefAssistantText, caseBriefText, type CaseBriefResult } from "./caseBriefExport.ts";
import { ASSISTANT_HANDOFF_KEY, ASSISTANT_HANDOFF_MAX_CHARS, consumeAssistantHandoff, writeAssistantHandoff } from "../../../lib/ai/assistantHandoff.ts";

const MAX = ASSISTANT_HANDOFF_MAX_CHARS;
const REQUESTS_HEAD = "طلبات ذكية من العميل:";
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

function brief(storyChars: number, requests = 2): CaseBriefResult {
  return asCaseBrief({
    caseCard: { type: "تجاري", stage: "ابتدائي", position: "مدعى عليه", parties: "أ ضد ب", court: "المحكمة التجارية بالرياض", caseNo: "123", claim: "٥٠٠٬٠٠٠" },
    story: "و".repeat(storyChars),
    highlights: [{ kind: "warning", text: "العقد غير موقّع من الطرف الثاني" }],
    assessment: "medium",
    assessmentReason: "الأوراق ناقصة",
    options: [{ label: "التسوية", requires: "موافقة الموكل" }],
    questions: ["هل وصل إنذار؟"],
    clientRequests: Array.from({ length: requests }, (_, i) => ({ request: `الطلب رقم ${i + 1}: صورة العقد الأصلي`, reason: "لإثبات التوقيع", priority: "critical", type: "document" })),
  })!;
}

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

test("M5: a long brief — the requests come first, the copy fits the box, and it says it was cut", () => {
  const r = brief(6000);
  assert.ok(caseBriefText(r).length > MAX, "the fixture must be longer than the box");
  const { text, cut } = caseBriefAssistantText(r, MAX);
  assert.equal(cut, true);
  assert.ok(text.length <= MAX, `${text.length}`);
  assert.ok(text.startsWith(`${CASE_BRIEF_TITLE_AR}\n\n${REQUESTS_HEAD}`), text.slice(0, 80));
  for (const q of r.clientRequests) assert.ok(text.includes(q.request), q.request);
  assert.ok(text.includes("بطاقة القضية:"), "the rest follows as far as it fits");
  assert.ok(text.endsWith("…"), "the section that did not fit is marked as cut");
});

test("M5: a short brief — every section is there, only the requests moved first", () => {
  const r = brief(200);
  const full = caseBriefText(r);
  const { text, cut } = caseBriefAssistantText(r, MAX);
  assert.equal(cut, false);
  assert.equal(text.length, full.length);
  assert.deepEqual(text.split("\n\n").sort(), full.split("\n\n").sort());
  assert.ok(text.indexOf(REQUESTS_HEAD) < text.indexOf("بطاقة القضية:"));
});

test("M5: no requests — the file as it is; requests longer than the box are cut too", () => {
  const none = brief(200, 0);
  assert.deepEqual(caseBriefAssistantText(none, MAX), { text: caseBriefText(none), cut: false });
  const many = brief(200, 120);
  const { text, cut } = caseBriefAssistantText(many, MAX);
  assert.equal(cut, true);
  assert.ok(text.length <= MAX);
  assert.ok(text.startsWith(`${CASE_BRIEF_TITLE_AR}\n\n${REQUESTS_HEAD}`));
});

test("M5: a copy shortened before the hand-off is stored as shortened, so the assistant's page says so", () => {
  const s = memoryStorage();
  assert.equal(writeAssistantHandoff(s, "نص قصير", "مصدر", 1000, { shortened: true }), true);
  assert.equal(consumeAssistantHandoff(s, 2000)?.truncated, true);
  assert.equal(writeAssistantHandoff(s, "نص قصير", "مصدر", 1000), true);
  assert.equal(consumeAssistantHandoff(s, 2000)?.truncated, false, "unchanged without the flag");
  assert.equal(s.m.has(ASSISTANT_HANDOFF_KEY), false);
});

test("M5: the studio hands the assistant its own copy; the menu item and the assistant's note say it is shortened", () => {
  const studio = read("src/components/ai/caseBrief/CaseBriefStudio.tsx");
  assert.ok(studio.includes("caseBriefAssistantText(result, ASSISTANT_HANDOFF_MAX_CHARS)"));
  assert.ok(/<SendWithContextMenu text=\{caseFile\} sourceLabel=\{CASE_BRIEF_TITLE_AR\} assistantText=\{forAssistant\.text\} assistantShortened=\{forAssistant\.cut\} \/>/.test(studio));
  const menu = read("src/components/ai/SendWithContextMenu.tsx");
  assert.ok(menu.includes("writeAssistantHandoff(storage, forAssistant, sourceLabel, Date.now(), { shortened })"));
  assert.ok(menu.includes("assistantShortened ?? forAssistant.trim().length > ASSISTANT_HANDOFF_MAX_CHARS"), "any long text is marked too");
  assert.ok(menu.includes("تصله نسخة مختصرة لطول النص"));
  assert.ok(menu.includes('writeTranscriptHandoff(storage, text, sourceLabel)'), "the drafter still gets the whole file");
  const page = read("src/app/ai/assistant/page.tsx");
  assert.ok(page.includes('handoff.truncated ? " (نسخة مختصرة منه لطوله)" : ""'));
  assert.equal(page.includes("جزؤه الأول فقط"), false, "a requests-first copy is not «its first part»");
});
