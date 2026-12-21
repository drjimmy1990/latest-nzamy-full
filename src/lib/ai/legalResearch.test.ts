/**
 * OP-2 «البحث القانوني» (owner Q10-RS, 20 Dec 2026): what the page sends, what may be stored, and what
 * the code — never the model — decides about a reference: its layer, its status, whether its words were checked.
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  legalResearchInput, legalResearchOutput, researchBlocks, researchLimits, researchRunInput, researchText, researchView, asResearch,
  JUDICIAL_NONE_AR, NOT_VERIFIED_AR, RESEARCH_DISCLAIMER_AR, RESEARCH_REFS_MAX,
} from "./legalResearch.ts";
import { MAX_LAWS } from "./citationCheck.ts";

const Q = "ما أثر تأخر المورّد عن التسليم على حق المشتري في فسخ عقد التوريد؟";
const INPUT = { research_type: "topic", question: Q, keywords: ["فسخ"], sections: ["laws", "judgments"], max_refs: 10, direction: "general", position: null };
const CITES = [
  { sid: "S1", kind: "article", id: "a1", title: "نظام المعاملات المدنية — المادة ١٠٧", url: "/laws/civil#a1", status: "active" },
  { sid: "S2", kind: "article", id: "a2", title: "نظام المعاملات المدنية — المادة ١٧٠", url: "/laws/civil#a2", status: "amended" },
  { sid: "S3", kind: "principle", id: "p1", title: "مبدأ رقم ١٢ — المحكمة العليا — ١٤٣٥هـ", url: "/precedents/c#p1" },
  { sid: "S4", kind: "article", id: "a4", title: "نظام المحاكم التجارية — المادة ١٩", url: "/laws/com#a4" },
];
const OUT = {
  answer: "للمشتري طلب الفسخ بعد الإعذار [S1].", certainty: "firm", support: null,
  refs: [
    { sid: "S1", quote: "إذا لم يوفّ أحد المتعاقدين بالتزامه", quoted: true, gist: "الفسخ بعد الإعذار", match: "direct" },
    { sid: "S3", quote: "كلام لم يطابق المكتبة", quoted: false, gist: "التأخير اليسير لا يبرر الفسخ", match: "near" },
    { sid: "S2", quote: "", quoted: false, gist: "قاعدة التعويض", match: "general" },
  ],
  text_layer: "يشترط النظام الإعذار [S1].", applied_layer: "قضت المحكمة العليا بأن التأخير اليسير لا يكفي [S3].", analysis: "الأقرب نجاح الطلب إن ثبت الإعذار.",
  procedure: "", against: ["قد يدفع البائع بقوة قاهرة [S2]."], gaps: ["لم أجد نصاً في مدة الإعذار."], needs: ["صورة الإعذار"],
  searched: ["فسخ العقد للتأخير"], searched_at: "2026-12-21T09:00:00.000Z",
};
const stored = (over: Record<string, unknown> = {}, input: Record<string, unknown> = INPUT) => legalResearchOutput({ ...OUT, ...over }, input);

test("the page's fields become the input: «قاعدة نظامي» is the whole library, «غير محدود» is the search's own ceiling", () => {
  const raw = researchRunInput({
    researchType: "topic", description: ` ${Q} `, keywords: ["فسخ", " "], sources: { nzamy: true, laws: true, judgments: false, decrees: false }, limit: "unlimited", direction: "general", position: "يُهمل",
  });
  assert.deepEqual(raw, { research_type: "topic", question: Q, keywords: ["فسخ"], sections: ["laws", "judgments", "decrees", "fiqh"], max_refs: RESEARCH_REFS_MAX, direction: "general", position: null });
  assert.equal(legalResearchInput(raw).ok, true);
  const some = researchRunInput({ researchType: "text", description: Q, keywords: [], sources: { nzamy: false, laws: false, judgments: true, decrees: true }, limit: "5", direction: "directed", position: " الفسخ صحيح " });
  assert.deepEqual([some.sections, some.max_refs, some.direction, some.position], [["judgments", "decrees"], 5, "directed", "الفسخ صحيح"]);
});

test("the input is checked again on the server; comparative research is not run", () => {
  assert.deepEqual(legalResearchInput(INPUT), { ok: true, input: INPUT });
  const refused = (over: Record<string, unknown>) => { const r = legalResearchInput({ ...INPUT, ...over }); return r.ok ? null : r.error; };
  assert.match(refused({ question: "قصير" }) ?? "", /اكتب/);
  assert.ok(refused({ question: "س".repeat(6001) }));
  assert.match(refused({ research_type: "compare" }) ?? "", /المقارن/);
  assert.match(refused({ sections: [] }) ?? "", /مصدر/);
  assert.ok(refused({ sections: ["internet"] }));
  assert.ok(refused({ max_refs: 50 }));
  assert.ok(refused({ keywords: Array(11).fill("ك") }));
  assert.match(refused({ direction: "directed", position: "" }) ?? "", /الموقف/);
  assert.equal(legalResearchInput(null).ok, false);
});

test("the references are shared out over the chosen sections, never over the citation gate's laws", () => {
  assert.ok(RESEARCH_REFS_MAX <= MAX_LAWS);
  const total = (l: ReturnType<typeof researchLimits>) => l.laws + l.principles + (l.decrees ?? 0) + (l.feqh ?? 0);
  for (const max_refs of [5, 10, 15]) {
    const all = researchLimits({ sections: ["laws", "judgments", "decrees", "fiqh"], max_refs });
    assert.equal(total(all), max_refs);
    assert.ok(all.laws >= all.principles && all.principles >= 1 && (all.decrees ?? 0) >= 1 && (all.feqh ?? 0) >= 1, String(max_refs));
    assert.deepEqual(researchLimits({ sections: ["judgments"], max_refs }), { laws: 0, principles: max_refs });
  }
});

test("a quote is kept only when the workflow matched it to the library's text", () => {
  const out = stored()!;
  const refs = out.refs as Array<Record<string, unknown>>;
  assert.equal(refs[0].quote, OUT.refs[0].quote);
  assert.equal(refs[1].quote, "", "not matched: the words are not shown as the library's");
  assert.ok(refs.every((r) => !("quoted" in r)));
  assert.deepEqual(out.searched, OUT.searched);
});

test("the output is bounded: no answer is refused, unknown words fall to the lowest, doubles and strangers are dropped", () => {
  assert.equal(stored({ answer: " " }), null);
  assert.equal(stored({ text_layer: "ب".repeat(8001) }), null);
  assert.equal(legalResearchOutput("x", INPUT), null);
  const out = stored({ certainty: "٩٠٪", support: "supported", refs: [...OUT.refs, OUT.refs[0], { sid: "x" }, null], against: "نص", searched_at: "أمس" })!;
  assert.equal(out.certainty, "unsettled");
  assert.equal(out.support, null, "no position was asked about");
  assert.equal((out.refs as unknown[]).length, 3);
  assert.deepEqual(out.against, []);
  assert.equal(out.searched_at, null);
  assert.equal(stored({ support: "partly" }, { ...INPUT, direction: "directed", position: "الفسخ" })!.support, "partly");
  assert.equal(stored({ support: "٪" }, { ...INPUT, direction: "directed", position: "الفسخ" })!.support, "unsupported");
});

test("the table's layer and status come from the library, and every cited text has a row", () => {
  const view = researchView(asResearch(stored())!, [...CITES]);
  assert.deepEqual(view.rows.map((r) => [r.sid, r.layer, r.status, r.confirmed]), [
    ["S1", "نص", "سارية", true],
    ["S3", "تطبيق قضائي", "—", false],
    ["S2", "نص", "معدّلة", false],
    ["S4", "نص", "غير مذكورة في المكتبة", false],
  ]);
  assert.equal(view.rows[0].match, "مباشر");
  assert.equal(view.rows[1].textKind, "مضمون");
  assert.equal(view.rows[0].textKind, "نص");
  assert.equal(view.unverified, 3);
  assert.deepEqual(view.ready.map((r) => r.sid), ["S1"]);
  const orphan = researchView(asResearch(stored())!, [CITES[0]]);
  assert.deepEqual(orphan.rows.map((r) => r.sid), ["S1"], "a reference that is no citation of this run is not a row");
});

test("no judicial source cited: the fixed sentence, never the model's words", () => {
  const without = researchView(asResearch(stored({ applied_layer: "استقر القضاء على ذلك." }))!, [CITES[0]]);
  assert.equal(without.applied, JUDICIAL_NONE_AR);
  assert.ok(without.gaps.some((g) => g.includes("الأحكام والمبادئ القضائية")));
  const viaArticle = researchView(asResearch(stored({ applied_layer: "طبّقه القضاء [S1]." }))!, [...CITES]);
  assert.equal(viaArticle.applied, JUDICIAL_NONE_AR, "an article is not a judgment");
  assert.match(researchView(asResearch(stored())!, [...CITES]).applied, /المحكمة العليا/);
});

test("what no text supports is said, and a deadline without a source is not shown", () => {
  const view = researchView(asResearch(stored({ text_layer: "كلام بلا سند", procedure: "المدة ثلاثون يوماً." }))!, [...CITES]);
  assert.equal(view.textUnsupported, true);
  assert.equal(view.procedure, "");
  assert.ok(view.gaps.some((g) => g.includes("الجهة المختصة")));
  assert.ok(!researchText(view).includes("ثلاثون يوماً"));
  assert.ok(researchText(view).includes(NOT_VERIFIED_AR));
  const sourced = researchView(asResearch(stored({ procedure: "تُرفع أمام المحكمة التجارية [S4]." }))!, [...CITES]);
  assert.match(sourced.procedure, /التجارية/);
});

test("certainty: «مؤكد» needs a confirmed text", () => {
  assert.equal(researchView(asResearch(stored())!, [...CITES]).certainty, "مؤكد بنص صريح");
  assert.equal(researchView(asResearch(stored({ refs: [] }))!, [...CITES]).certainty, "راجح");
});

test("the gaps say where the search looked, when, and that finding nothing is not proof", () => {
  const view = researchView(asResearch(stored())!, [...CITES]);
  const all = view.gaps.join("\n");
  assert.match(all, /مدة الإعذار/);
  assert.match(all, /مادة معدّلة/);
  assert.match(view.searchedLine, /الأنظمة واللوائح، الأحكام والمبادئ القضائية/);
  assert.match(view.searchedLine, /«فسخ العقد للتأخير»/);
  assert.match(view.searchedLine, /لا يعني/);
});

test("copy and Word carry the same four sections in the owner's order, with the table and the disclaimer, without markers", () => {
  const view = researchView(asResearch(stored())!, [...CITES]);
  const text = researchText(view);
  const at = ["الجواب", "جدول المراجع", "الفجوات", "حالة الجاهزية والتسليم"].map((h) => text.indexOf(h));
  assert.ok(at.every((n, i) => n >= 0 && (i === 0 || n > at[i - 1])), String(at));
  assert.ok(text.includes(RESEARCH_DISCLAIMER_AR));
  const blocks = researchBlocks(view);
  const table = blocks.find((b) => b.kind === "table");
  assert.ok(table && table.kind === "table" && table.rows.length === 4 && table.rows.every((r) => r.length === table.header.length));
  assert.doesNotMatch(JSON.stringify(blocks) + text, /\[S\d/);
  assert.doesNotMatch(text, /[٪%]/);
});

test("a stored output that is not a research is not drawn as one", () => {
  assert.equal(asResearch(null), null);
  assert.equal(asResearch({ summary: "x", sections: [] }), null);
});
