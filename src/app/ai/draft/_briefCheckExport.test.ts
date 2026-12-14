/**
 * W-11 (owner package 12-10): «فحص المذكرة» (brief-check's gaps report) exports
 * like the other AI tools: Word and print, on the lawyer's letterhead through the
 * shared result bar (AiResultActions → LetterheadToggleExport), and without one,
 * with a note, when there is none to print.
 *
 * The pure half: the report as one text (what is copied, downloaded and put on
 * the paper), in the words the screen already shows.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/draft/_briefCheckExport.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  BRIEF_CHECK_DISCLAIMER_AR,
  BRIEF_CHECK_EXPORT_TITLE,
  BRIEF_SEVERITY_AR,
  briefCheckReportText,
  citationVerdictAr,
} from "./_briefCheckExport.ts";
import { BRIEF_REVIEW_SCOPES } from "../../../lib/services/briefReviewOrder.ts";
import { briefFindingsHeadingAr } from "./_briefReviewView.ts";
import { letterheadExportChoice, LETTERHEAD_EMPTY_AR, LETTERHEAD_FALLBACK_AR } from "../../../lib/docx/exportPolicy.ts";
import { resultBlocks } from "../../../lib/docx/plainDocx.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const reportView = read("./_BriefCheckReport.tsx");
const citationList = read("../../../components/ai/CitationCheckList.tsx");

const REPORT = {
  summary: "المذكرة متماسكة في عمومها وتنقصها أسانيد في الدفع الثاني.",
  findings: [
    { severity: "low" as const, location: "الخاتمة", issue: "الطلبات غير مرقّمة.", fix: "رقّم الطلبات." },
    { severity: null, location: "المقدمة", issue: "لم يُذكر تاريخ الجلسة.", fix: "" },
    { severity: "high" as const, location: "الدفع الثاني", issue: "لا سند نظامي للدفع.", fix: "أضف المادة المنظمة." },
    { severity: "medium" as const, location: "الوقائع", issue: "تسلسل الوقائع مضطرب.", fix: "رتّبها زمنياً." },
  ],
  citation_check: [
    { cited: "المادة ٧٦ من نظام المرافعات الشرعية", law: "x", article: 76, status: "ok" as const },
    { cited: "المادة ٣ من نظام ما", law: "y", article: 3, status: "not_found" as const, missing: "law" as const },
    { cited: "المادة ٩٩٩ من نظام المرافعات الشرعية", law: "x", article: 999, status: "not_found" as const, missing: "article" as const },
    { cited: "المادة ١٢ من نظام آخر", law: "z", article: 12, status: "repealed" as const },
    { cited: "المادة ٥ من نظام ثالث", law: "w", article: 5, status: "amended" as const },
    { cited: "المادة ٨ من نظام رابع", law: "v", article: 8, status: "unchecked" as const },
  ],
};

test("the title is the screen's own name for the gaps report", () => {
  assert.equal(BRIEF_CHECK_EXPORT_TITLE, BRIEF_REVIEW_SCOPES.find((s) => s.id === "gaps_report")?.short);
});

test("the report as text: the summary, the gaps by severity, the library's verdicts, the disclaimer last", () => {
  const text = briefCheckReportText(REPORT);
  const parts = text.split("\n\n");
  assert.equal(parts[0], `الخلاصة\n${REPORT.summary}`);
  // fix pass H4: the screen's heading (briefFindingsHeadingAr), not «الثغرات (n)»
  assert.equal(parts[1], "أهم ما يحتاج معالجتك (٤)");
  assert.equal(parts[1], briefFindingsHeadingAr(REPORT.findings.length));
  // High first, then medium, then low, then the unrated one — as the screen orders them.
  assert.equal(parts[2], "خطيرة — الدفع الثاني\nلا سند نظامي للدفع.\nالتصحيح: أضف المادة المنظمة.");
  assert.equal(parts[3], "متوسطة — الوقائع\nتسلسل الوقائع مضطرب.\nالتصحيح: رتّبها زمنياً.");
  assert.equal(parts[4], "بسيطة — الخاتمة\nالطلبات غير مرقّمة.\nالتصحيح: رقّم الطلبات.");
  assert.equal(parts[5], "بلا تصنيف — المقدمة\nلم يُذكر تاريخ الجلسة.", "no «التصحيح:» line when the review gave none");
  assert.equal(
    parts[6],
    [
      "المواد المستشهد بها — تحقّقت منها المنصة في مكتبة الأنظمة",
      "- المادة ٧٦ من نظام المرافعات الشرعية: سارية",
      "- المادة ٣ من نظام ما: لم يُعثر على النظام في المكتبة",
      "- المادة ٩٩٩ من نظام المرافعات الشرعية: لا توجد مادة بهذا الرقم في النظام",
      "- المادة ١٢ من نظام آخر: ملغاة",
      "- المادة ٥ من نظام ثالث: معدّلة — راجع نصها الحالي",
      "- المادة ٨ من نظام رابع: لم يُتحقق منها",
    ].join("\n"),
  );
  assert.equal(parts[7], BRIEF_CHECK_DISCLAIMER_AR);
  assert.equal(parts.length, 8);
  // The points charged are the account's business, not the paper's.
  assert.doesNotMatch(text, /نقطة|خُصمت/);
  // The caller's report is not reordered in place.
  assert.equal(REPORT.findings[0].severity, "low");
});

test("an empty report says so, in the screen's words", () => {
  const text = briefCheckReportText({ summary: "لا ملاحظات.", findings: [], citation_check: [] });
  assert.deepEqual(text.split("\n\n"), [
    "الخلاصة\nلا ملاحظات.",
    "الثغرات (٠)\nلم تُرصد ثغرات.",
    "المواد المستشهد بها — تحقّقت منها المنصة في مكتبة الأنظمة\nلم يستخرج التحقق قائمة بمواد نظامية مستشهد بها من هذه المذكرة؛ إن كانت تذكر مواد فراجعها في مكتبة الأنظمة.",
    BRIEF_CHECK_DISCLAIMER_AR,
  ]);
});

test("the words are the screen's: the severity labels, the verdicts, the headings and the disclaimer", () => {
  for (const [key, label] of Object.entries(BRIEF_SEVERITY_AR)) {
    if (key === "unrated") assert.ok(reportView.includes(`const UNRATED = { label: "${label}"`), key);
    else assert.match(reportView, new RegExp(`${key}:\\s+\\{ label: "${label}"`), key);
  }
  for (const status of ["ok", "amended", "repealed", "unchecked"] as const) {
    assert.ok(citationList.includes(`"${citationVerdictAr({ status })}"`), status);
  }
  assert.ok(citationList.includes(`c.missing === "law" ? "${citationVerdictAr({ status: "not_found", missing: "law" })}" : "${citationVerdictAr({ status: "not_found", missing: "article" })}"`));
  for (const s of ["المواد المستشهد بها — تحقّقت منها المنصة في مكتبة الأنظمة", "لم يستخرج التحقق قائمة بمواد نظامية مستشهد بها من هذه المذكرة؛ إن كانت تذكر مواد فراجعها في مكتبة الأنظمة.", "لم تُرصد ثغرات."]) {
    assert.ok(reportView.includes(s), s);
  }
  // fix pass H4: one heading for the gaps, on the screen and in Word / print / copy
  assert.ok(reportView.includes("{briefFindingsHeadingAr(findings.length)}"), "the screen's heading");
  assert.ok(read("./_briefCheckExport.ts").includes("const head = briefFindingsHeadingAr(findings.length);"), "the export's heading");
  assert.ok(reportView.replace(/\s+/g, " ").includes(BRIEF_CHECK_DISCLAIMER_AR), "the disclaimer is the one under the report");
});

test("the report on the letterhead: its own blocks, the title on top, nothing empty", () => {
  const blocks = resultBlocks(briefCheckReportText(REPORT), BRIEF_CHECK_EXPORT_TITLE);
  assert.deepEqual(blocks[0], { kind: "title", text: BRIEF_CHECK_EXPORT_TITLE });
  assert.ok(blocks.some((b) => b.kind === "list" && b.items.includes("المادة ١٢ من نظام آخر: ملغاة")));
  assert.ok(blocks.every((b) => b.kind !== "para" || b.text.trim() !== ""));
});

test("the result bar is mounted under the report, with the letterhead (W-11)", () => {
  const code = reportView.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(code.includes('import AiResultActions from "@/components/AiResultActions";'));
  const tags = code.match(/<AiResultActions\b[\s\S]*?\/>/g) ?? [];
  assert.equal(tags.length, 1, "one result bar");
  const [tag] = tags;
  assert.ok(tag.includes("text={briefCheckReportText(report)}"));
  assert.ok(tag.includes("letterhead={{ title: BRIEF_CHECK_EXPORT_TITLE }}"), "the shared letterhead path, not a second one");
  assert.ok(tag.includes("title={BRIEF_CHECK_EXPORT_TITLE}"), "the plain Word file is headed in Arabic too");
  assert.doesNotMatch(code, /LetterheadExportBar|LetterheadPrintDocument|downloadDocx/, "no letterhead code of its own");
});

test("no letterhead on file: the export goes out plain, and the screen says so (never a made-up header)", () => {
  // What the shared bar does for this tool too (ExportButtons → letterheadExportChoice).
  const nameless = letterheadExportChoice({ toggleOn: true, status: "ready", identity: { nameAr: " ", nameEn: "" } });
  assert.equal(nameless.use, "plain");
  assert.equal(nameless.note, `${LETTERHEAD_EMPTY_AR}؛ ${LETTERHEAD_FALLBACK_AR}`);
  const unread = letterheadExportChoice({ toggleOn: true, status: "error", identity: null });
  assert.equal(unread.use, "plain");
  assert.ok(unread.note?.endsWith(LETTERHEAD_FALLBACK_AR));
});
// Owner v6 (QA13-15): an empty extracted list is not proof the memo cites no
// article — the review once named article 999999 while this section said
// «لا تستشهد المذكرة بمواد نظامية مرقّمة». Neither the screen nor Word / print /
// copy says that any more.
test("an empty citation list never claims the memo cites no article", () => {
  const text = briefCheckReportText({ summary: "س", findings: [], citation_check: [] });
  assert.doesNotMatch(text, /لا تستشهد المذكرة/);
  assert.ok(!reportView.includes("لا تستشهد المذكرة"), "the screen");
});

test("the contract drafter's empty list does not claim the contract cites no article either", () => {
  const drafter = read("../contract-drafter/_components/StepContractResult.tsx");
  assert.ok(!drafter.includes("لا يستند العقد إلى مواد نظامية مرقّمة"), "AR");
  assert.ok(!drafter.includes("The contract cites no numbered articles."), "EN");
  assert.ok(drafter.includes("لم تُرفق المسودة قائمة بمواد نظامية يستند إليها العقد؛ إن كان نص العقد يذكر مواد فراجعها في مكتبة الأنظمة."));
});
