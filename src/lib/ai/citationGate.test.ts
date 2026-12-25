/**
 * Release 29, C1 (a), (d), (e): what happens to a document whose reference the library does not
 * confirm. The client's own reference is reported, never a reason to refuse; the model's invention is
 * still refused; a database failure is neither; each cause has its own message.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { callbackWith, AI_COPY } from "./runCore.ts";
import { DOCUMENT_TOOLS } from "./draftingSources.ts";
import { RUN_ERROR_AR, runFailureMessage } from "./runErrors.ts";
import { aiRunErrorLabelAr } from "./aiAdminLabels.ts";
import { ARTICLES, fakeRun, LAWS, RUN } from "./citationGate.test-helper.ts";
import type { CitationResult } from "./citationCheck.ts";
import { recommendation, type VerdictClause } from "../contracts/reviewVerdict.ts";

type Opts = Parameters<typeof fakeRun>[2];
interface Check { cited: string; law: string; article: number; status: string; origin?: string; missing?: string; library_id?: string }

async function settle(tool: string, input: Record<string, unknown>, output: Record<string, unknown>, opts: Opts = {}) {
  const run = fakeRun(tool, input, opts);
  const r = await callbackWith(run.admin, { run_id: RUN, status: "succeeded", output, citations: ["S1"] });
  const stored = run.saved[0]?.output as Record<string, unknown> | undefined;
  return {
    final: r.body.final,
    code: run.failed[0]?.p_code as string | undefined,
    refunds: run.failed.length,
    checks: (stored?.citation_check ?? []) as Check[],
    stored,
    reads: run.library.log.reads,
  };
}

const brief = (c: Check) => [c.law, c.article, c.status, c.origin ?? null];
const CONTRACT = "عقد عمل بين الطرفين. البند الثامن: ينتهي العقد وفق المادة 999 من نظام العمل دون إشعار، ويتقاضى العامل أجره شهرياً.";
const review = (issue: string, over: Record<string, unknown> = {}) => ({
  summary: "ملخص العقد", overall_risk: "high",
  clauses: [{ ref: "البند الثامن", quote: "", category: "termination", risk: "high", issue, defensive_edit: "", negotiating_edit: "" }],
  missing: [], cited: [], ...over,
});
const sections = (body: string) => [{ heading: "الأول", body }, { heading: "الثاني", body: "نص آخر" }];

/** Each tool: an input carrying `text` as the user's own words, and an output carrying `body`. */
const TOOL: Record<string, (text: string, body: string) => { input: Record<string, unknown>; output: Record<string, unknown> }> = {
  "contract-drafter": (text, body) => ({ input: { type: "employment", fields: [{ label: "شروط خاصة", value: text }] }, output: { title: "عقد", sections: sections(body), cited: [] } }),
  "simple-contract": (text, body) => ({ input: { type: "employment", fields: [{ label: "شروط خاصة", value: text }] }, output: { title: "عقد", sections: sections(body), cited: [] } }),
  "contracts-pro": (text, body) => ({ input: { type_name: "عقد عمل", description: text, language: { primary: "العربية", alt: null } }, output: { title: "عقد", sections: sections(body), cited: [] } }),
  "contract-review": (text, body) => ({ input: { represented_party: "العامل", contract_text: text }, output: review(body) }),
  "contract-negotiator": (text, body) => ({
    input: { our_party: "العامل", clauses: [{ text, their_demand: null, our_goal: null }] },
    output: { summary: "الخطة", clauses: [{ index: 0, issue: body, risk: "high", alternatives: [{ stance: "firm", text: "نص", rationale: "" }], fallback: "" }], cited: [] },
  }),
  "legal-opinion-letter": (text, body) => ({ input: { type: "إنذار", subject: "مطالبة", legal_ref: text }, output: { title: "إنذار", body, cited: [] } }),
  "legal-opinion-consult": (text, body) => ({ input: { question: text }, output: { summary: "الخلاصة [S1]", sections: [{ heading: "الرأي", body }] } }),
  "legal-research": (text, body) => ({
    input: { research_type: "topic", question: text, sections: ["laws"], max_refs: 5, direction: "general" },
    output: { answer: "الجواب [S1]", certainty: "likely", refs: [], text_layer: body, applied_layer: "", analysis: "", procedure: "", against: [], gaps: [], needs: [] },
  }),
  "due-diligence": (text, body) => ({
    input: { deal: { structure: "اندماج" }, areas: ["contracts"], question: text.padEnd(20) },
    output: { summary: { why: "سبب التقييم" }, findings: [{ area: "contracts", finding: "اكتشاف", document: "عقد التوريد", basis: body }], areas: [], steps: [] },
  }),
  "legal-study": (text, body) => ({
    input: { classification: { caseType: "تجاري", stage: "ابتدائي", position: "مدعى عليه" }, area: null, question: text.padEnd(20) },
    output: {
      summary: { why: "سبب التقييم [S1]" }, facts: [{ text: "واقعة", source: "العميل", state: "disputed" }], qualification: {},
      issues: [{ title: "محور", basis: body, conclusion: "نتيجة" }], scenarios: [{ title: "خيار", explain: "شرح" }], opponent: {}, recommendation: { text: "توصية" },
    },
  }),
  "legal-drafter": (text, body) => ({ input: { phase: "draft", kind: "statement_of_claim", facts: text }, output: { title: "مذكرة", sections: sections(body), requests: [], cited: [] } }),
  "sayegh-v2": (text, body) => ({ input: { phase: "draft", pipeline: "v2", kind: "statement_of_claim", facts: text }, output: { title: "مذكرة", sections: sections(body), requests: [], cited: [] } }),
};

test("(a) the client's contract cites an article that does not exist: the review reports it", async () => {
  const r = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT }, review("يحيل البند إلى المادة 999 من نظام العمل، ولا وجود لها."));
  assert.deepEqual([r.final, r.refunds], ["succeeded", 0]);
  assert.deepEqual(r.checks.map(brief), [["نظام العمل", 999, "not_found", "document"]]);
});

test("(a) the model may list the client's reference in `cited`, or say nothing of it: it is reported either way", async () => {
  const listed = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT }, review("صياغة مجحفة", { cited: [{ law: "نظام العمل السعودي", article: 999, as_written: "المادة 999" }] }));
  assert.deepEqual(listed.checks.map(brief), [["نظام العمل السعودي", 999, "not_found", "document"]]);
  const silent = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT }, review("صياغة مجحفة"));
  assert.deepEqual(silent.checks.map(brief), [["نظام العمل", 999, "not_found", "document"]]);
});

test("Sayegh v2's own review notes: a reference it struck out never costs the memo, and is never shown as confirmed", async () => {
  const t = TOOL["sayegh-v2"]("وقائع الدعوى", "استناداً إلى المادة 80 من نظام العمل");
  const struck = "حُذفت الإحالة إلى المادة 999 من نظام العمل لأنها غير موجودة";
  for (const stage of ["extraction", "adversary", "refine"]) {
    const r = await settle("sayegh-v2", t.input, { ...t.output, lawyer_notes: { [stage]: { changes: [struck] } } });
    assert.deepEqual([r.final, r.refunds], ["succeeded", 0], stage);
    assert.deepEqual(r.checks.filter((c) => c.article === 999).map(brief), [["نظام العمل", 999, "not_found", "notes"]], stage);
  }
  const confirmed = await settle("sayegh-v2", t.input, { ...t.output, lawyer_notes: { adversary: { points: ["قد يحتج الخصم بالمادة 77 من نظام العمل"] } } });
  assert.deepEqual(confirmed.checks.map(brief), [["نظام العمل", 80, "ok", null]], "the list says what the memo cites: a sound reference of the notes is not one of them");
  const kept = await settle("sayegh-v2", t.input, { ...t.output, sections: sections("استناداً إلى المادة 999 من نظام العمل"), lawyer_notes: { refine: { changes: [struck] } } });
  assert.equal(kept.code, "citation_invented", "still in the memo: refused, whatever the note says");
});

test("(a) the simplified contract carries the notice itself: its user is not sent the list", async () => {
  const t = TOOL["simple-contract"]("اذكر المادة 999 من نظام العمل", "استناداً إلى المادة 999 من نظام العمل");
  const r = await settle("simple-contract", t.input, t.output);
  assert.match(String(r.stored?.reference_notice), /المادة 999 من نظام العمل/);
  const clean = TOOL["simple-contract"]("لا إحالة", "نص");
  assert.equal((await settle("simple-contract", clean.input, clean.output)).stored?.reference_notice, undefined);
});

test("(a) a repealed article in the client's contract is reported as repealed", async () => {
  const r = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT.replace("999", "39") }, review("المادة 39 من نظام العمل ملغاة"));
  assert.deepEqual(r.checks.map((c) => c.status), ["repealed"]);
});

test("C1: the article a «مخالف» names is checked like any other, and only the library's verdict makes it a breach", async () => {
  const input = { represented_party: "العامل", contract_text: CONTRACT };
  const flagged = (basis: string) => {
    const r = review("إنهاء بلا إشعار");
    return { ...r, clauses: [{ ...r.clauses[0], level: "high", mandatory: { status: "breach", basis } }] };
  };
  const card = (stored: Record<string, unknown> | undefined) =>
    recommendation(stored!.clauses as VerdictClause[], stored!.citation_check as CitationResult[], {});
  const real = await settle("contract-review", input, flagged("المادة 80 من نظام العمل"));
  assert.deepEqual([real.final, card(real.stored)], ["succeeded", "dont_sign"]);
  // The article is the contract's own, and the library has no such article: reported, and no proof of a breach.
  const own = await settle("contract-review", input, flagged("المادة 999 من نظام العمل"));
  assert.deepEqual([own.final, card(own.stored)], ["succeeded", "conditional"]);
  // One the tool made up is refused and refunded, as everywhere in the report.
  const invented = await settle("contract-review", input, flagged("المادة 998 من نظام العمل"));
  assert.deepEqual([invented.code, invented.refunds], ["citation_invented", 1]);
});

test("(a) the negotiator: a clause the client pasted may cite a wrong article", async () => {
  const t = TOOL["contract-negotiator"]("ينتهي العقد وفق المادة 999 من نظام العمل دون إشعار", "المادة 999 من نظام العمل لا وجود لها");
  const r = await settle("contract-negotiator", t.input, t.output);
  assert.deepEqual(r.checks.map(brief), [["نظام العمل", 999, "not_found", "document"]]);
});

test("(a) the client's reference is told from the model's, in every document tool", async () => {
  assert.deepEqual(Object.keys(TOOL).sort(), [...DOCUMENT_TOOLS].sort());
  for (const [tool, make] of Object.entries(TOOL)) {
    const own = make("اذكر المادة 999 من نظام العمل في النص", "استناداً إلى المادة 999 من نظام العمل");
    const kept = await settle(tool, own.input, own.output);
    assert.deepEqual([kept.final, ...kept.checks.map(brief)], ["succeeded", ["نظام العمل", 999, "not_found", "document"]], tool);
    // The input has 80; the model invents 998 beside it.
    const lie = make("اذكر المادة 80 من نظام العمل في النص", "وفق المادة 80 من نظام العمل والمادة 998 من نظام العمل");
    const refused = await settle(tool, lie.input, lie.output);
    assert.deepEqual([refused.final, refused.code, refused.refunds], ["failed", "citation_invented", 1], tool);
  }
});

test("an invented article, law, marker or listed citation is still refused", async () => {
  const input = { represented_party: "العامل", contract_text: CONTRACT };
  for (const out of [
    review("تخالف المادة 998 من نظام العمل"),
    review("تخالف المادة 5 من نظام العقود الرقمية الموحد"),
    review("تخالف المادة 999 من نظام الشركات"), // the client's number, another law
    review("نص [S99]"),
    review("نص", { cited: [{ law: "نظام العمل", article: 998, as_written: "" }] }),
    review("نص", { summary: "وفق المادة 998 من نظام العمل" }),
  ]) {
    const r = await settle("contract-review", input, out);
    assert.deepEqual([r.final, r.code, r.refunds], ["failed", "citation_invented", 1], JSON.stringify(out));
  }
});

test("(a) an attached Word or text contract is read by the app; the model's word is not taken for it", async () => {
  const files = { "file-1": { name: "عقد.txt", mime: "text/plain", body: CONTRACT } };
  const ok = await settle("contract-review", { represented_party: "العامل" }, review("المادة 999 من نظام العمل لا وجود لها"), { files });
  assert.deepEqual(ok.checks.map(brief), [["نظام العمل", 999, "not_found", "document"]]);
  const quoted = review("صياغة مجحفة");
  (quoted.clauses[0] as Record<string, unknown>).quote = "وفق المادة 998 من نظام العمل";
  const lie = await settle("contract-review", { represented_party: "العامل" }, quoted, { files });
  assert.equal(lie.code, "citation_invented", "the file was read and does not say it");
});

test("(a) a PDF the app cannot read: the quoted reference is delivered unconfirmed, the model's own is refused", async () => {
  const files = { "file-1": { name: "عقد.pdf", mime: "application/pdf", body: "%PDF" } };
  const quoted = (issue: string) => {
    const r = review(issue);
    (r.clauses[0] as Record<string, unknown>).quote = "ينتهي العقد وفق المادة 999 من نظام العمل";
    return r;
  };
  const ok = await settle("contract-review", { represented_party: "العامل" }, quoted("المادة 999 من نظام العمل لا وجود لها"), { files });
  assert.deepEqual(ok.checks.map(brief), [["نظام العمل", 999, "not_found", "attachment"]]);
  const passages = await settle("contract-review", { represented_party: "العامل" }, review("المادة 999 من نظام العمل لا وجود لها", { citation_passages: ["المادة 999 من نظام العمل"] }), { files });
  assert.deepEqual(passages.checks.map(brief), [["نظام العمل", 999, "not_found", "attachment"]]);
  const lie = await settle("contract-review", { represented_party: "العامل" }, quoted("تخالف المادة 998 من نظام العمل"), { files });
  assert.equal(lie.code, "citation_unread_file", "told to type it or attach Word");
});

test("(a) Sayegh v2 reads its attachments into notes; a drafted memo has no such quotes and is refused with a way out", async () => {
  const files = { "file-1": { name: "حكم.pdf", mime: "application/pdf", body: "%PDF" } };
  const t = TOOL["sayegh-v2"]("وقائع الدعوى", "استند الحكم إلى المادة 999 من نظام العمل");
  const noted = await settle("sayegh-v2", t.input, { ...t.output, lawyer_notes: { intake: { items: [{ verbatim: "استند الحكم إلى المادة 999 من نظام العمل" }] } } }, { files });
  assert.deepEqual(noted.checks.map(brief), [["نظام العمل", 999, "not_found", "attachment"]]);
  const d = TOOL["legal-drafter"]("وقائع الدعوى", "استند الحكم إلى المادة 999 من نظام العمل");
  assert.equal((await settle("legal-drafter", d.input, d.output, { files })).code, "citation_unread_file");
});

test("(c) the client's clause number in `cited`, or an empty row, is not a citation", async () => {
  const input = { represented_party: "العامل", contract_text: "المادة 12: القانون الواجب التطبيق. يخضع هذا العقد لنظام العمل السعودي وأنظمة المملكة العربية السعودية." };
  const r = await settle("contract-review", input, review("المادة 12 من العقد غامضة: القانون الواجب التطبيق", {
    cited: [{ law: "هذا العقد", article: 12, as_written: "المادة 12" }, { law: "القانون الواجب التطبيق", article: 12, as_written: "" }, { law: "", article: 0, as_written: "" }],
  }));
  assert.deepEqual([r.final, r.checks], ["succeeded", []]);
});

test("a judicial principle listed among the articles is no article: it neither breaks the list nor is looked up as a law", async () => {
  const t = TOOL["sayegh-v2"]("وقائع الدعوى", "استناداً إلى المادة 80 من نظام العمل، وما استقر عليه القضاء [S1]");
  const row = { law: "نظام العمل", article: 80, as_written: "المادة 80" };
  for (const [law, article] of [
    ["ديوان المظالم - مبدأ رقم 36", 0], ["أحكام ومبادئ ديوان المظالم 1439ه المجلد الأول", 0],
    ["الأحكام والمبادئ الإدارية لديوان المظالم — 1402-1426ه — المجلد الثالث — المبدأ رقم 36", 36], ["مبادئ ديوان المظالم لعام 1428هـ المجلد الثاني، المبدأ رقم 101", 101],
  ] as const) {
    const r = await settle("sayegh-v2", t.input, { ...t.output, cited: [row, { law, article, as_written: "عدم اشتراط شكل خاص" }] });
    assert.deepEqual([r.final, r.code, r.checks.map(brief)], ["succeeded", undefined, [["نظام العمل", 80, "ok", null]]], law);
  }
  const invented = await settle("sayegh-v2", t.input, { ...t.output, cited: [row, { law: "نظام المبادئ القضائية", article: 36, as_written: "" }] });
  assert.equal(invented.code, "citation_invented", "a law whose name has the word is still a law");
});

test("a memo that refers back to the law it named is delivered; an article hidden behind the words is refused", async () => {
  const write = (body: string, cited: unknown[] = []) => {
    const t = TOOL["sayegh-v2"]("وقائع الدعوى", body);
    return settle("sayegh-v2", t.input, { ...t.output, cited });
  };
  const good = await write("نصت المادة 80 من نظام العمل على ذلك. وتجيز المادة 77 من النظام ذاته التعويض.", [{ law: "النظام ذاته", article: 77, as_written: "" }]);
  assert.deepEqual([good.final, good.checks.map(brief)], ["succeeded", [["نظام العمل", 80, "ok", null], ["نظام العمل", 77, "ok", null]]]);
  assert.equal((await write("نصت المادة 80 من نظام العمل على ذلك. وتجيز المادة 999 من النظام ذاته التعويض.")).code, "citation_invented");
  assert.equal((await write("نصت المادة 80 من نظام العمل على ذلك. والمادة 999 من النظام وإن طال الأجل تمنع ذلك.")).code, "citation_invented");
  const unnamed = await write("وتجيز المادة 77 من النظام ذاته التعويض.");
  assert.deepEqual([unnamed.final, unnamed.checks.map((c) => [c.article, c.status, c.missing])], ["succeeded", [[77, "unchecked", "law_name"]]]);
});

test("(d) one failed library read is tried again; two refuse the run with the temporary message", async () => {
  const input = { represented_party: "العامل", contract_text: "عقد عمل بين الطرفين لا يذكر أي نظام ولا مادة فيه." };
  const out = review("يخالف المادة 80 من نظام العمل");
  for (const once of [1, 2, 3]) {
    const r = await settle("contract-review", input, out, { fail: (n) => n === once });
    assert.deepEqual([r.final, r.checks.map((c) => c.status)], ["succeeded", ["ok"]], `read ${once} failed once`);
  }
  for (const fail of [() => true, (n: number) => n >= 2]) {
    const r = await settle("contract-review", input, out, { fail });
    assert.deepEqual([r.final, r.code, r.refunds], ["failed", "citation_unavailable", 1]);
  }
});

test("(d) with the library down, only the client's own references are delivered, as not checked", async () => {
  const r = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT }, review("صياغة مجحفة"), { fail: () => true });
  assert.deepEqual(r.checks.map(brief), [["نظام العمل", 999, "unchecked", "document"]]);
});

// 22 Dec 2026: the run knows which articles it was given (here article 80 of the labour law).
test("an article the run was given is confirmed though the sentence runs on after the law's name; one it was not given is not", async () => {
  const letter = (body: string) => settle("legal-opinion-letter", { type: "إنذار", subject: "مطالبة" }, { title: "إنذار", body, cited: [] });
  const ok = await letter("توجب المادة 80 من نظام العمل لزوم إتاحة الفرصة للعامل قبل الفصل");
  assert.deepEqual([ok.final, ok.checks.map(brief)], ["succeeded", [["نظام العمل", 80, "ok", null]]]);
  const twice = await letter("توجب المادة 80 من نظام العمل لزوم إتاحة الفرصة للعامل قبل الفصل. وتنص المادة 80 من نظام العمل على ذلك.");
  assert.deepEqual(twice.checks.map(brief), [["نظام العمل", 80, "ok", null]], "one article, one row");
  const no = await letter("توجب المادة 81 من نظام العمل لزوم إتاحة الفرصة للعامل قبل الفصل");
  assert.deepEqual([no.code, no.refunds], ["citation_invented", 1]);
});

// 22 Dec 2026: the analysis of a judgment named article 156 in full, then twice by a shorter name, and was refused whole.
const HR = "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية";
const HR_LIBRARY = { laws: [...LAWS, { slug: "hr", title: HR }], articles: [...ARTICLES, { law_slug: "hr", number: 156 }] };

test("the same article of a law named in full beside it is that article: a shorter name, or one that runs on into the sentence", async () => {
  const memo = (body: string, facts = "وقائع الدعوى") => { const t = TOOL["sayegh-v2"](facts, body); return settle("sayegh-v2", t.input, t.output, HR_LIBRARY); };
  const full = `تجيز المادة 156 من ${HR} ذلك. `;
  for (const short of ["المادة 156 من لائحة الموارد البشرية", "المادة 156 من اللائحة التنفيذية للموارد البشرية بحسم الأيام من رصيده"]) {
    const r = await memo(`${full}ويطلب احتياطياً معاملته وفق ${short}.`);
    assert.deepEqual([r.final, r.code, r.checks.map((c) => [c.library_id, c.status])], ["succeeded", undefined, [["hr__art-156", "ok"]]], short);
    assert.equal((await memo(`يطلب معاملته وفق ${short}.`)).code, "citation_invented", `alone, no one says which bylaw: ${short}`);
  }
  assert.equal((await memo(`${full}ويطلب معاملته وفق المادة 157 من لائحة الموارد البشرية.`)).code, "citation_invented", "another article of it is not confirmed by this one");
  assert.equal((await memo(`${full}ويطلب معاملته وفق المادة 156 من لائحة الموارد المائية.`)).code, "citation_invented", "nor is another law's");
  assert.equal((await memo(`${full}ويطلب معاملته وفق المادة 156 من نظام الموارد البشرية.`)).code, "citation_invented", "nor a law by its bylaw");
});

test("an article the client's own text names is his, though the document's sentence runs on after the law's name", async () => {
  const LAW = "نظام المرافعات أمام ديوان المظالم";
  const memo = (body: string) => { const t = TOOL["sayegh-v2"](`قبلت الدائرة الدعوى شكلاً استناداً إلى المادة الثامنة من ${LAW}.`, body); return settle("sayegh-v2", t.input, t.output); };
  const r = await memo(`يلزم التحقق من نص المادة الثامنة من ${LAW} ومدة السكوت ومدة رفع الدعوى.`);
  assert.deepEqual([r.final, r.code, r.checks.map((c) => [c.article, c.status, c.origin])], ["succeeded", undefined, [[8, "not_found", "document"]]]);
  assert.equal((await memo(`يلزم التحقق من نص المادة التاسعة من ${LAW} ومدة السكوت ومدة رفع الدعوى.`)).code, "citation_invented");
});

// 22 Dec 2026: «… وفق المادة 170 من نظام المعاملات المدنية والمستندات المؤيدة» refused a whole memo.
test("«and the documents», «and the contract» after a law's name are the sentence going on; «and the workers» may be a law's name", async () => {
  const OLD = { laws: [...LAWS, { slug: "old", title: "نظام العمل والعمال لعام 1389هـ", status: "repealed" },
    { slug: "money", title: "نظام مزاولة نقل النقود والمعادن الثمينة والمستندات ذات القيمة", status: "active" }], articles: [...ARTICLES, { law_slug: "old", number: 77 }, { law_slug: "money", number: 3 }] };
  const memo = (body: string) => { const t = TOOL["sayegh-v2"]("وقائع الدعوى", body); return settle("sayegh-v2", t.input, t.output, OLD); };
  const given = await memo("يطلب التعويض وفق المادة 80 من نظام العمل والمستندات المؤيدة.");
  assert.deepEqual([given.final, given.code, given.checks.map((c) => [c.library_id, c.status])], ["succeeded", undefined, [["labor__art-80", "ok"]]], "an article the run was given");
  assert.equal((await memo("يطلب التعويض وفق المادة 998 من نظام العمل والعقد المبرم بين الطرفين.")).code, "citation_invented", "a number the law lacks");
  assert.equal((await memo("يطلب التعويض وفق المادة 80 من نظام العمل والتأمينات.")).code, "citation_invented", "may be another law");
  assert.deepEqual((await memo("توجب ذلك المادة 3 من نظام مزاولة نقل النقود والمعادن الثمينة والمستندات ذات القيمة.")).checks.map((c) => [c.library_id, c.status]), [["money__art-3", "ok"]], "a law whose own name holds the word");
  assert.deepEqual((await memo("كانت المادة 77 من نظام العمل والعمال تجيز ذلك.")).checks.map((c) => [c.library_id, c.status]), [["old__art-77", "repealed"]]);
  assert.equal((await memo("توجب المادة 80 من نظام العمل ذلك، وكذلك المادة 80 من نظام العمل والعمال.")).code, "citation_invented", "that law has no such article");
});

test("(e) more references than one check takes is its own cause", async () => {
  const many = Array.from({ length: 31 }, (_, i) => `المادة ${i + 100} من نظام العمل.`).join("\n");
  const r = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT }, review(many.slice(0, 1190)));
  assert.equal(r.code, "citation_limit");
  // The client's contract may hold as many as it likes.
  const long = await settle("contract-review", { represented_party: "العامل", contract_text: many }, review("صياغة مجحفة"));
  assert.equal(long.final, "succeeded");
  assert.equal(long.checks.length, 30);
});

test("(e) a listed citation that names no article is its own cause", async () => {
  const r = await settle("contract-review", { represented_party: "العامل", contract_text: CONTRACT }, review("نص", { cited: [{ law: "نظام العمل", article: "غير معلوم" }] }));
  assert.equal(r.code, "citation_malformed");
});

test("(e) one message per cause, true of a refunded run, with a label for the admin", () => {
  const codes = ["citation_invented", "citation_unread_file", "citation_malformed", "citation_unavailable", "citation_limit"];
  const texts = codes.map((c) => RUN_ERROR_AR[c]);
  assert.equal(new Set(texts).size, codes.length);
  const copy = Object.values(AI_COPY);
  for (const [i, code] of codes.entries()) {
    assert.ok(texts[i].includes("وأُعيدت نقاطك"), code);
    assert.ok(copy.includes(texts[i] as never), `${code}: the same sentence as AI_COPY`);
    assert.equal(runFailureMessage(code, true, false), texts[i]);
    assert.equal(runFailureMessage(code, false, false), texts[i].replace(/،? وأُعيدت نقاطك/, ""), "the same cause, and no refund claimed that did not happen");
    assert.notEqual(aiRunErrorLabelAr(code), code, "the admin reads Arabic");
  }
  assert.match(RUN_ERROR_AR.citation_unavailable, /مؤقتاً/);
  assert.doesNotMatch(RUN_ERROR_AR.citation_unavailable, /لا وجود|لم نجدها/);
});
