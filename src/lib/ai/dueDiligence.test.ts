/**
 * OP-4 «العناية الواجبة» (owner's prompt BIZ-02, mode «عناية واجبة»): what may be asked, what may be
 * stored, and the gate memo drawn from it — above all, that what was not examined is said.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { asDueDiligence, ddRunInput, ddSearchText, dueDiligenceDocument, dueDiligenceInput, dueDiligenceOutput, type DueDiligenceOutput } from "./dueDiligence.ts";
import { blocksText, sectionBlocks, unverifiedItems, type SectionItem } from "./sectionDocument.ts";
import { asDealFacts, dealForOrder, dealMissing, EMPTY_DEAL } from "../services/dueDiligenceDeal.ts";

const Q = "تنوي موكلتي شراء ستين في المئة من حصص شركة مقاولات، ويهمنا وضع عقودها وديونها.";
const DEAL = { structure: "شراء حصص أو أسهم", legalForm: "ذات مسؤولية محدودة", listed: "لا أحد منهما", foreign: "لا يوجد", room: "مقيدة الوصول أو لم تكتمل", sector: "مقاولات", cutoff: "" };
const FORM = { deal: DEAL, entityType: "شركة", entityName: "شركة الأفق", entityNumber: "", goal: "استحواذ", side: "مشترٍ", scope: { legal_structure: true, contracts: true, tax: true, disputes: false }, description: Q, unreadFiles: [] as string[] };
const input = (over: Partial<typeof FORM> = {}) => {
  const r = dueDiligenceInput(ddRunInput({ ...FORM, ...over }));
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.input;
};
const FINDING = { area: "legal_structure", finding: "عقد التأسيس يقيد بيع الحصص بموافقة الشركاء", document: "عقد التأسيس، البند ٩", confidence: "confirmed", impact: "condition", effect: "لا تنتقل الحصص قبل الموافقة", basis: "للشركاء حق الاسترداد [S1]", treatment: "تقديم تنازل مكتوب من الشركاء", clause: "يلتزم البائع بتقديم تنازل الشركاء قبل الإقفال.", owner: "board" };
const RAW = {
  subject: "شراء حصص في شركة الأفق",
  summary: { deal: "شراء ستين في المئة من الحصص", why: "قيد على نقل الحصص ومستندات زكاة ناقصة", decision: "هل تستمر الصفقة قبل تنازل الشركاء؟" },
  documents: [{ name: "عقد التأسيس", date: "١٤٤٠هـ", source: "وزارة التجارة", state: "complete", gist: "الشركاء والحصص" }],
  findings: [FINDING],
  areas: [{ area: "legal_structure", examined: "عقد التأسيس", gap: "لم يُقدَّم التأكيد السنوي", effect: "قد يكون السجل غير محدّث", requests: ["شهادة التأكيد السنوي"] }],
  steps: [{ step: "الإبلاغ عن التركز الاقتصادي", law: "نظام المنافسة [S2]", trigger: "الاستحواذ على حصة مسيطرة", condition: "بلوغ حد المبيعات", who: "المستحوذ", proof: "رد الهيئة" }],
  escalate: ["غرفة بيانات تمنع فحص ملفات الزكاة"], files_read: 2, written_at: "2026-12-21T09:00:00.000Z",
};
const CITES = [
  { sid: "S1", kind: "article", title: "نظام الشركات — المادة 178", url: "/laws/companies#a", status: "active" },
  { sid: "S2", kind: "article", title: "نظام المنافسة — المادة 7", url: "/laws/competition#a", status: "active" },
];
const out = (raw: Record<string, unknown> = RAW, i = input()): DueDiligenceOutput => {
  const o = asDueDiligence(dueDiligenceOutput(raw, i));
  assert.ok(o, "a stored output");
  return o;
};
const doc = (raw: Record<string, unknown> = RAW, i = input()) => dueDiligenceDocument(out(raw, i), CITES);
const section = (d: ReturnType<typeof doc>, id: string) => d.sections.find((s) => s.id === id);
const table = (d: ReturnType<typeof doc>, id: string) => section(d, id)!.items.find((x) => x.kind === "table") as Extract<SectionItem, { kind: "table" }> | undefined;
const words = (d: ReturnType<typeof doc>) => blocksText(sectionBlocks(d.title, d.sections, d.dropped));

test("the deal's answers are the lists' own; the choices left are named, the two texts are optional", () => {
  assert.deepEqual(asDealFacts({}), EMPTY_DEAL);
  assert.equal(asDealFacts({ structure: "بيع" }), null);
  assert.equal(asDealFacts({ sector: "س".repeat(121) }), null);
  assert.equal(asDealFacts("x"), null);
  assert.deepEqual(dealMissing({ ...EMPTY_DEAL, structure: "اندماج", listed: "لا أعلم" }), ["الشكل القانوني للهدف", "الطرف الأجنبي", "غرفة البيانات"]);
  assert.equal(dealForOrder(EMPTY_DEAL), null);
  assert.deepEqual(dealForOrder({ ...EMPTY_DEAL, room: "مكتملة" }), { room: "مكتملة" });
});

test("the input: the deal, at least one area, a described scope; anything not from the lists is dropped", () => {
  const i = input({ entityType: "مركبة", scope: { legal_structure: true, unknown: true } as never });
  assert.deepEqual(i.areas, ["legal_structure"]);
  assert.match((i.scope as string[])[0], /^legal_structure — الهيكل القانوني: .*المستفيد الحقيقي/, "the prompt is told what each area covers");
  assert.equal(i.entity_type, null);
  assert.equal(i.side, "مشترٍ");
  const refused = (over: Record<string, unknown>) => dueDiligenceInput(ddRunInput({ ...FORM, ...over } as never));
  const missing = refused({ deal: { ...DEAL, room: "" } });
  assert.ok(!missing.ok && /غرفة البيانات/.test(missing.error), "names what is left");
  assert.equal(refused({ scope: {} }).ok, false);
  assert.equal(refused({ description: "قصير" }).ok, false);
  assert.equal(dueDiligenceInput(null).ok, false);
});

test("the search is led by the deal's own questions, then what the lawyer wrote", () => {
  const text = ddSearchText(input({ deal: { ...DEAL, foreign: "في المستحوذ" }, scope: { employment: true } as never }));
  for (const word of [/الاسترداد/, /التركز الاقتصادي/, /المستثمر الأجنبي/, /عقود العمل/]) assert.match(text, word);
  assert.doesNotMatch(text, /السوق المالية|الزكاة/, "neither listed nor in the scope");
  assert.ok(text.endsWith(Q));
});

test("a finding with no document is never a fact: it needs a paper, and its effect waits for it", () => {
  const f = out({ ...RAW, findings: [{ ...FINDING, document: "", impact: "blocker" }] }).findings[0];
  assert.deepEqual([f.confidence, f.impact, f.if_proven], ["needs_doc", "verify", "blocker"]);
  const doubted = out({ ...RAW, findings: [{ ...FINDING, confidence: "needs_doc" }] }).findings[0];
  assert.deepEqual([doubted.impact, doubted.if_proven], ["verify", "condition"], "a paper still wanted is his sixth class");
  const odd = out({ ...RAW, findings: [{ ...FINDING, confidence: "sure", impact: "fatal", owner: "me" }] }).findings[0];
  assert.deepEqual([odd.confidence, odd.impact, odd.owner], ["needs_doc", "verify", "counsel"]);
  assert.match(table(doc({ ...RAW, findings: [{ ...FINDING, document: "", impact: "blocker" }] }), "matrix")!.rows[0].join("|"), /يحتاج تحقق \(إن ثبت: مانع إتمام\)/);
});

test("the matrix is his six columns, the gravest first, and every word of the scale is the code's", () => {
  const d = doc({ ...RAW, findings: [{ ...FINDING, impact: "disclosed", finding: "إفصاح" }, FINDING, { ...FINDING, impact: "blocker", finding: "بطلان" }] });
  const t = table(d, "matrix")!;
  assert.deepEqual([...t.head], ["مجال الفحص", "الاكتشاف وسنده", "درجة الثقة", "أثره على الصفقة", "المعالجة المقترحة", "مالك القرار"]);
  assert.deepEqual(t.rows.map((r) => r[3]), ["مانع إتمام", "شرط سابق للإقفال", "إفصاح مقبول"]);
  assert.deepEqual([t.rows[1][0], t.rows[1][2], t.rows[1][5]], ["الهيكل القانوني", "مؤكد", "المجلس"]);
  assert.match(t.rows[1][1], /عقد التأسيس، البند ٩/);
});

test("an area with no paper is «ما لم يُفحص», never a clean one; the areas left out of the scope are said too", () => {
  const d = doc();
  const rows = table(d, "unexamined")!.rows;
  assert.deepEqual(rows.map((r) => r[0]), ["الهيكل القانوني", "العقود القائمة", "الزكاة والضريبة والجمارك"]);
  assert.match(rows[0][1], /التأكيد السنوي/);
  assert.match(rows[1][1], /لم يُقرأ فيه مستند/);
  assert.match(rows[1][2], /ليس نفياً للمخاطر/);
  assert.match(words(d), /خارج النطاق الذي اخترته: .*النزاعات المعلقة/);
  assert.equal(section(d, "unexamined")!.removable, false);
  assert.equal(section(d, "matrix")!.removable, false);
  assert.ok(unverifiedItems(d.sections) >= 1, "an open data room keeps it «تحتاج استيفاء»");
});

test("no files: no document was examined, and the memo says so in the matrix's own section", () => {
  const d = doc({ ...RAW, files_read: 0, documents: [], findings: [], areas: [{ area: "contracts", examined: "العقود", gap: "", effect: "", requests: [] }] }, input({ unreadFiles: ["قديم.doc"] }));
  assert.match(words(d), /لم تُقرأ مستندات/);
  assert.equal(table(d, "unexamined")!.rows.length, 3, "a claim of having examined counts for nothing");
  assert.match(words(d), /أُرفق ولم يُقرأ: قديم\.doc/);
  assert.equal(section(d, "risks"), undefined);
  assert.ok(d.dropped.some((x) => /المخاطر المادية/.test(x.title) && /لا ينفي/.test(x.why)));
});

test("a complete room with every area read leaves nothing unverified", () => {
  const i = input({ deal: { ...DEAL, room: "مكتملة" }, scope: { legal_structure: true } as never });
  const d = doc({ ...RAW, areas: [{ area: "legal_structure", examined: "عقد التأسيس", gap: "", effect: "", requests: [] }] }, i);
  assert.equal(unverifiedItems(d.sections), 0);
  assert.equal(d.toCheck.length, 0);
  assert.equal(table(d, "unexamined"), undefined);
  assert.match(words(d), /كل المجالات التي اخترتها/);
});

test("a material finding with no library source, and a Saudi step with none, are marked", () => {
  const bare = doc({ ...RAW, findings: [{ ...FINDING, basis: "حق الاسترداد" }], steps: [{ ...RAW.steps[0], law: "نظام المنافسة", condition: "تجاوز ٢٠٠ مليون" }] });
  assert.ok(section(bare, "risks")!.items.some((x) => x.kind === "unverified"));
  const row = table(bare, "saudi")!.rows[0];
  assert.match(row[1], /يحتاج تحقق/);
  assert.match(row[3], /يحتاج تحقق/, "a figure with no source is not a rule");
  const backed = table(doc(), "saudi")!.rows[0];
  assert.doesNotMatch(backed.join("|"), /يحتاج تحقق/);
});

test("the memo keeps the owner's lines: no price, no control before closing, confidential, unsigned", () => {
  const t = words(doc());
  for (const line of [/ليس قرار استثمار/, /ولا رأياً في السعر/, /لا تُمارس سيطرة/, /سري/, /\[اسم المحامي\]/, /شراء حصص أو أسهم/, /لم يُحدد: تاريخ القطع|تاريخ القطع: لم يُحدد/]) assert.match(t, line);
  assert.match(t, /مانع إتمام: ٠|شرط سابق للإقفال: ١/);
});

test("the stored output: a reason is needed, the rest is cut and not refused, another tool's is not read as one", () => {
  assert.equal(dueDiligenceOutput({ ...RAW, summary: { why: "" } }, input()), null);
  assert.equal(dueDiligenceOutput("x", input()), null);
  assert.equal(out({ ...RAW, findings: Array.from({ length: 60 }, () => FINDING) }).findings.length, 25);
  assert.equal(out({ ...RAW, findings: [{ ...FINDING, area: "disputes" }] }).findings[0].area, "disputes", "a finding outside the scope is kept under its area");
  assert.equal(asDueDiligence({ summary: {}, issues: [] }), null);
  assert.equal(asDueDiligence(null), null);
});
