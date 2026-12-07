/**
 * l28 Track M item E (owner ٩): «إحاطة القضية وطلبات الموكل» (/ai/analyze, tool
 * case-brief). The brief leaves the page as a clean case file — «تصدير ملف القضية
 * المنقّح (.md)», the copied / Word text, and what «أرسِل إلى الصائغ القانوني»
 * carries — with the client requests, and never as raw JSON (the old export put
 * the case card through JSON.stringify).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/caseBrief/caseBriefExport.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CASE_BRIEF_MD_EXPORT_AR,
  CASE_BRIEF_MD_FILENAME,
  CASE_BRIEF_SEND_TO_DRAFTER_AR,
  CASE_BRIEF_TITLE_AR,
  asCaseBrief,
  caseBriefMarkdown,
  caseBriefText,
  type CaseBriefResult,
} from "./caseBriefExport.ts";
import { AI_TOOLS } from "../../../lib/ai/tools.ts";
import { aiToolLabelAr } from "../../../lib/ai/toolLabels.ts";

const OUTPUT = AI_TOOLS["case-brief"].validateOutput(
  {
    caseCard: { type: "عمالية", stage: "قبل القيد", position: "المدعي", parties: "العامل ضد الشركة", court: "المحكمة العمالية", caseNo: "", claim: "أجور ثلاثة أشهر" },
    story: "فُصل العامل دون إنذار ولم تُصرف أجوره.",
    highlights: [{ kind: "warning", text: "لا يوجد عقد مكتوب" }, { kind: "error", text: "تاريخ الفصل متعارض" }],
    assessment: "strong",
    assessmentReason: "الأجور ثابتة بكشف الحساب",
    options: [{ label: "رفع دعوى عمالية", requires: "شهادة الراتب" }],
    questions: ["هل وُجّه إنذار؟"],
    clientRequests: [
      { request: "كشف الحساب البنكي", reason: "إثبات الأجر", priority: "critical", type: "financial" },
      { request: "اسم الشاهد", reason: "إثبات الفصل الشفهي", priority: "normal", type: "witness" },
    ],
  },
  {},
);
const brief = asCaseBrief(OUTPUT) as CaseBriefResult;

test("the name, the export's label and file, in the owner's words", () => {
  assert.equal(CASE_BRIEF_TITLE_AR, "إحاطة القضية وطلبات الموكل");
  assert.equal(aiToolLabelAr("case-brief"), CASE_BRIEF_TITLE_AR, "the registry's name is the page's");
  assert.equal(CASE_BRIEF_MD_EXPORT_AR, "تصدير ملف القضية المنقّح (.md)");
  assert.equal(CASE_BRIEF_MD_FILENAME, "case-brief.md");
  assert.equal(CASE_BRIEF_SEND_TO_DRAFTER_AR, "أرسِل إلى الصائغ القانوني");
});

test("asCaseBrief: the server's brief, each client request numbered; not a brief → null", () => {
  assert.ok(OUTPUT);
  assert.deepEqual(brief.clientRequests.map((r) => r.id), [1, 2]);
  assert.equal(asCaseBrief(null), null);
  assert.equal(asCaseBrief({ caseCard: {} }), null);
  assert.deepEqual(asCaseBrief({ story: "س" })!.clientRequests, []);
});

test("the Markdown file: every section, the client requests with their reason, and no JSON", () => {
  const md = caseBriefMarkdown(brief);
  assert.ok(md.startsWith(`# ${CASE_BRIEF_TITLE_AR}\n`));
  for (const part of [
    "## بطاقة القضية",
    "- **نوع القضية:** عمالية",
    "- **رقم القضية:** غير مذكور",
    "- **الأطراف:** العامل ضد الشركة",
    "## القصة باختصار\n\nفُصل العامل دون إنذار ولم تُصرف أجوره.",
    "## ما لفت الانتباه",
    "- **تنبيه:** لا يوجد عقد مكتوب",
    "- **خطأ:** تاريخ الفصل متعارض",
    "## التقييم الأولي\n\n**قوي** — الأجور ثابتة بكشف الحساب",
    "## الخيارات المتاحة\n\n1. رفع دعوى عمالية — يتطلب: شهادة الراتب",
    "## أسئلة للمحامي\n\n1. هل وُجّه إنذار؟",
    "## طلبات ذكية من العميل",
    "1. **كشف الحساب البنكي** (عاجل جداً · مالي)\n   السبب: إثبات الأجر",
    "2. **اسم الشاهد** (اعتيادي · شاهد)\n   السبب: إثبات الفصل الشفهي",
  ]) {
    assert.ok(md.includes(part), part);
  }
  assert.ok(!md.includes('{"'), "no raw JSON");
  assert.doesNotMatch(md, /\[object Object\]|undefined|null/);
});

test("the copied / Word text: the same file in plain lines, the requests included, no JSON and no Markdown marks", () => {
  const t = caseBriefText(brief);
  assert.ok(t.startsWith(`${CASE_BRIEF_TITLE_AR}\n`));
  for (const part of ["بطاقة القضية:", "نوع القضية: عمالية", "القصة باختصار:", "التقييم الأولي: قوي — الأجور ثابتة بكشف الحساب", "طلبات ذكية من العميل:", "1. كشف الحساب البنكي (عاجل جداً · مالي) — السبب: إثبات الأجر"]) {
    assert.ok(t.includes(part), part);
  }
  assert.ok(!t.includes('{"'));
  assert.doesNotMatch(t, /^#|\*\*/m);
});

test("empty sections are left out; an unrated brief says so, never a made-up level (owner ١٧٤)", () => {
  const bare = asCaseBrief({ ...OUTPUT, highlights: [], options: [], questions: [], clientRequests: [], assessment: null, assessmentReason: "" }) as CaseBriefResult;
  const md = caseBriefMarkdown(bare);
  for (const gone of ["## ما لفت الانتباه", "## الخيارات المتاحة", "## أسئلة للمحامي", "## طلبات ذكية من العميل"]) assert.ok(!md.includes(gone), gone);
  assert.ok(md.includes("**لم يُحدَّد في التحليل**"));
  assert.ok(!md.includes("متوسط"));
});

test("the studio: the export button, the drafter button carrying the whole file, and the menu too", () => {
  const studio = readFileSync(join(process.cwd(), "src/components/ai/caseBrief/CaseBriefStudio.tsx"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(!studio.includes("JSON.stringify(result.caseCard"), "the raw JSON export is gone");
  assert.ok(studio.includes("const caseFile = caseBriefText(result);"));
  assert.ok(studio.includes("text={caseFile}"), "copy / .txt / Word");
  assert.ok(studio.includes("downloadCaseBriefMarkdown(result)"));
  assert.ok(studio.includes("{CASE_BRIEF_MD_EXPORT_AR}"));
  assert.ok(studio.includes("writeTranscriptHandoff(sessionStorageOrNull(), caseFile, CASE_BRIEF_TITLE_AR)"));
  assert.ok(studio.includes("router.push(DRAFTER_TRANSCRIPT_URL)"));
  assert.ok(studio.indexOf("writeTranscriptHandoff(") < studio.indexOf("router.push(DRAFTER_TRANSCRIPT_URL)"), "write before navigating");
  assert.ok(studio.includes("{CASE_BRIEF_SEND_TO_DRAFTER_AR}"));
  // l28 fix round 1 (M5), changed on purpose: the assistant gets its own copy, requests first (assistantBrief.test.ts).
  assert.ok(studio.includes("<SendWithContextMenu text={caseFile} sourceLabel={CASE_BRIEF_TITLE_AR} assistantText={forAssistant.text} assistantShortened={forAssistant.cut} />"));
  assert.ok(!/text-gray-(100|200)/.test(studio));
});
