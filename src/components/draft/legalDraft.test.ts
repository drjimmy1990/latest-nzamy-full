/**
 * legalDraft.test.ts — the L14 wizard's two run inputs and how it reads the
 * results back. The run's own checks (tools.ts) must accept what is built here.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/draft/legalDraft.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_TOOLS } from "../../lib/ai/tools.ts";
import {
  analysisInput, asDraftAnalysis, asEditedSection, asPleading, canAnalyse, draftBlocker, draftInput, pleadingBlocks, pleadingText, pleadingWordHtml, struckRefs, withEditedSections,
  type WizardFacts,
} from "./legalDraft.ts";

const FACTS = "عمل الموكل لدى الشركة خمس سنوات ثم فُصل دون إنذار ولم تُصرف مستحقاته.";
const wizard = (over: Partial<WizardFacts> = {}): WizardFacts => ({
  kind: "claim", clientRole: "plaintiff", legalBranch: "عمالي", caseText: FACTS, notes: "", plaintiffName: "محمد", defendantName: "",
  judgment: { court: "", number: "", date: "", text: "", reasons: "" }, readableFiles: 0, ...over,
});
const tool = AI_TOOLS["legal-drafter"];

const analysisOut = {
  phase: "issues",
  facts_summary: "عمل المدعي خمس سنوات ثم فُصل دون إنذار ولم يُصرف له شيء.",
  issues: [{ title: "مشروعية الفصل", detail: "" }, { title: "المستحقات", detail: "مكافأة" }],
  defenses: [{ title: "الفصل دون سبب مشروع", basis: "المادة ٧٧ [S1]", issue: 1 }, { title: "دفع ضعيف", basis: "" }],
  requests: ["مكافأة نهاية الخدمة"],
  missing: ["عقد العمل"],
  cited: [],
};

test("the analysis input: typed facts sent; facts too short with files are «in the files»; the run accepts both", () => {
  const typed = analysisInput(wizard());
  assert.equal(typed.facts, FACTS);
  assert.equal(typed.facts_in_files, false);
  assert.ok(tool.validateInput(typed).ok);

  const filed = analysisInput(wizard({ caseText: "انظر المرفق", readableFiles: 2 }));
  assert.equal(filed.facts, "");
  assert.equal(filed.facts_in_files, true);
  assert.ok(tool.validateInput(filed).ok);

  assert.equal(canAnalyse(wizard({ caseText: "قصير" })), false);
  assert.equal(canAnalyse(wizard({ caseText: "قصير", readableFiles: 1 })), true);
});

test("an article struck out of the analysis is shown beside it; the others are not listed there", () => {
  const row = { cited: "المادة 1388", law: "نظام المعاملات المدنية", article: 1388, status: "not_found", origin: "removed" };
  assert.deepEqual(struckRefs({ ...analysisOut, citation_check: [{ ...row, article: 388, status: "ok", origin: undefined }, row] }), [row]);
  assert.deepEqual([struckRefs(analysisOut), struckRefs(null)], [[], []]);
  assert.match(readFileSync(new URL("./steps/StepAiDraft.tsx", import.meta.url), "utf8"), /struck\.length > 0 && \(?\s*<CitationCheckList\s+items=\{struck\}/);
  const memo = asPleading({ phase: "draft", title: "ل", sections: [{ heading: "أ", body: "ب" }], requests: [], citation_check: [] })!;
  assert.deepEqual(withEditedSections(memo, { 0: { index: 0, heading: "أ", body: "ج", citation_check: [row as never] } }).citation_check, [row], "a section edit's joins the memo's list");
});

test("an edited section that no longer cites a text of the library says so under it", () => {
  const out = { phase: "section", section_index: 0, heading: "الوقائع", body: "نص" };
  assert.deepEqual([asEditedSection({ ...out, ungrounded: true })!.uncited, asEditedSection(out)!.uncited], [true, false]);
  assert.match(readFileSync(new URL("./steps/StepAiDraft.tsx", import.meta.url), "utf8"), /edits\[n\]\?\.uncited && [\s\S]{0,200}لا يستند هذا القسم بعد التعديل إلى نص من المكتبة\. راجعه قبل تقديم المذكرة\./);
});

test("an approved defence takes the name of the law its marker stood for into the draft, once, and only a law's", () => {
  const sources = [
    { sid: "S1", kind: "article", title: "نظام المعاملات المدنية — المادة 419" }, { sid: "S2", kind: "principle", title: "مجموعة الأحكام — المبدأ رقم 7" },
    { sid: "S3", kind: "article", title: "نظام الإثبات — المادة 29" }, { sid: "S4", kind: "article", title: "الأدلة الإجرائية لنظام الإثبات — المادة 39" },
  ];
  const basisOf = (basis: string, from = sources) => {
    const a = asDraftAnalysis({ ...analysisOut, defenses: [{ title: "دفع", basis }] })!;
    return (draftInput(analysisInput(wizard()), a, from).defenses as Array<{ basis: string }>)[0].basis;
  };
  assert.equal(basisOf("المادة 419 تلزم المؤجر بالإصلاح [S1][S2]، ويؤكد ذلك المبدأ [S2]"), "المادة 419 تلزم المؤجر بالإصلاح، ويؤكد ذلك المبدأ (السند: نظام المعاملات المدنية — المادة 419)");
  assert.equal(basisOf("المحرر حجة [S3][S4] وفق نظام الإثبات"), "المحرر حجة وفق نظام الإثبات (السند: الأدلة الإجرائية لنظام الإثبات — المادة 39)", "a law the lawyer already reads there is not repeated");
  assert.equal(basisOf("بلا مصدر"), "بلا مصدر");
  assert.equal(basisOf("المادة 419 [S1]", []), "المادة 419", "a saved analysis with no list of its texts");
  const long = `${"أ".repeat(2990)} [S1]`;
  assert.equal(basisOf(long), "أ".repeat(2990), "never past what the draft accepts");
});

test("the analysis read back, edited, and sent as the draft: only kept defences, markers out of the bases, the run accepts it", () => {
  const a = asDraftAnalysis(analysisOut)!;
  assert.equal(a.defenses[0].issue, 1);
  assert.equal(a.defenses[1].issue, null);
  assert.equal(draftBlocker(a), null);
  a.defenses[1].kept = false;
  a.issues.push({ title: "  ", detail: "x" });
  const sent = analysisInput(wizard());
  const b = draftInput(sent, a);
  assert.equal(b.phase, "draft");
  assert.equal(b.kind, "claim");
  assert.equal("facts_in_files" in b, false);
  assert.deepEqual(b.defenses, [{ title: "الفصل دون سبب مشروع", basis: "المادة ٧٧" }]);
  assert.equal((b.issues as unknown[]).length, 2, "a blank issue is dropped");
  assert.ok(tool.validateInput(b).ok);

  assert.equal(draftBlocker({ ...a, defenses: a.defenses.map((d) => ({ ...d, kept: false })) }), "اعتمد دفعاً واحداً على الأقل");
  assert.match(draftBlocker({ ...a, facts_summary: "قصير" }) ?? "", /الوقائع/);
  assert.equal(asDraftAnalysis({ ...analysisOut, phase: "draft" }), null);
});

test("the pleading: plain text without markers, and a right-to-left Word file with its text escaped", () => {
  const p = asPleading({
    phase: "draft",
    title: "لائحة دعوى <عمالية>",
    sections: [{ heading: "الوقائع", body: "عمل المدعي [S1]\nثم فُصل" }, { heading: "الأسانيد", body: "المادة ٧٧ [S2]" }],
    requests: ["إلزام المدعى عليها"],
    citation_check: [{ cited: "المادة ٧٧", law: "نظام العمل", article: 77, status: "ok" }],
  })!;
  assert.equal(p.citation_check.length, 1);
  const t = pleadingText(p);
  assert.doesNotMatch(t, /\[S\d\]/);
  assert.match(t, /الطلبات\n1\. إلزام المدعى عليها/);
  const doc = pleadingWordHtml(p);
  assert.match(doc, /dir="rtl"/);
  assert.match(doc, /<h1>لائحة دعوى &lt;عمالية&gt;<\/h1>/);
  assert.match(doc, /<p>عمل المدعي<\/p><p>ثم فُصل<\/p>/);
  assert.doesNotMatch(doc, /\[S\d\]/);
  assert.equal(asPleading({ phase: "issues", title: "x", sections: [] }), null);
});

test("B9: no branch, or «أخرى» with nothing typed, goes to the run as no branch; the run accepts it", () => {
  for (const legalBranch of ["", "  ", "أخرى"]) {
    const input = analysisInput(wizard({ legalBranch }));
    assert.equal(input.branch, null, legalBranch);
    assert.ok(tool.validateInput(input).ok, legalBranch);
  }
  assert.equal(analysisInput(wizard({ legalBranch: " عمالي " })).branch, "عمالي");
  assert.equal(analysisInput(wizard({ legalBranch: "بحري دولي" })).branch, "بحري دولي");
});

test("pleading blocks: the section's fixture", () => {
  assert.deepEqual(
    pleadingBlocks({ title: "لائحة دعوى", sections: [{ heading: "الوقائع", body: "نص [S1]" }], requests: ["إلزام المدعى عليه"], citation_check: [] }),
    [
      { kind: "title", text: "لائحة دعوى" },
      { kind: "heading", text: "الوقائع" },
      { kind: "para", text: "نص" },
      { kind: "heading", text: "الطلبات" },
      { kind: "list", ordered: true, items: ["إلزام المدعى عليه"] },
    ],
  );
});

test("pleading blocks: no marker anywhere, lines become paragraphs, no requests no heading", () => {
  const blocks = pleadingBlocks({ title: "لائحة [S1]", sections: [{ heading: "الدفوع[S2]", body: "أول [S3]\n\nثانٍ [S4]" }], requests: [], citation_check: [] });
  assert.deepEqual(blocks, [
    { kind: "title", text: "لائحة" },
    { kind: "heading", text: "الدفوع" },
    { kind: "para", text: "أول" },
    { kind: "para", text: "ثانٍ" },
  ]);
});
