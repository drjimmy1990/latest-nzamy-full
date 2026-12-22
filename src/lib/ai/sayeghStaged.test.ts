import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STAGE_REPEATS_MAX, STAGED_COPY, currentRuns, stagedCarry, stagedFromPrior, stagedPrior, stagedRuns, stagedTurn, withinSources,
  type PriorRun, type StagedStage,
} from "./sayeghStaged.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CASE = { kind: "appeal", client_role: "plaintiff", branch: "عمالي", plaintiff_name: "سالم", facts: "عمل سالم لدى الشركة خمس سنوات ثم أُنهي عقده بلا سبب." };
const base = (stage: StagedStage, more: Record<string, unknown> = {}) => ({ path: "staged", stage, phase: "draft", pipeline: "v2", ...more });
const run = (n: number, stage: StagedStage, input: Record<string, unknown>, output: unknown, status = "succeeded"): PriorRun => ({ id: id(n), status, input: base(stage, input), output });

const ISSUES_OUT = {
  stage: "issues", phase: "issues", facts_summary: "…",
  issues: [{ title: "سبب الإنهاء", detail: "لا سبب" }],
  defenses: [{ title: "الإنهاء غير مشروع", basis: "المادة تشترط سبباً مشروعاً [S3]", issue: 1 }, { title: "استحقاق المكافأة", basis: "عن كل سنة [S7][S3]", issue: 1 }],
  requests: ["التعويض"], missing: [],
};
const APPROVED = {
  issues: [{ title: "سبب الإنهاء", detail: "لا سبب" }],
  defenses: [{ title: "استحقاق المكافأة", basis: "عن كل سنة [S7][S3]" }, { title: "الإنهاء غير مشروع", basis: "المادة تشترط سبباً مشروعاً [S3] ولا يصح [S99]" }],
  requests: ["التعويض", "المكافأة"],
};
const MEMO = { stage: "write", phase: "draft", pipeline: "v2", title: "لائحة", sections: [{ heading: "الوقائع", body: "…" }, { heading: "الوجه الأول", body: "نص [S1]" }], requests: ["التعويض"], court_ready: true, blanks: [], citation_check: [{ law: "x" }] };
const EXTRACTION = { stage: "extraction", lawyer_notes: { extraction: { items: [{ sid: "S1", law: "نظام العمل", article: 77, verbatim: "أ", supports: "ب", verified: true }, { sid: "S2", law: "نظام العمل", article: 84, verbatim: "ج", supports: "د", verified: false }], gaps: ["نص لائحة كذا"], conflicts: [] } } };
const ADVERSARY = { stage: "adversary", lawyer_notes: { adversary: { verdict: "تحتاج عملاً", findings: [{ severity: "high", where: "الوجه الأول", issue: "بلا رد على سبب الحكم", suggestion: "أضف الرد" }, { severity: "low", where: "العنوان", issue: "طويل", suggestion: "اختصره" }] } } };

/** The conversation up to and including `last`, as the server stored it. */
function upTo(last: StagedStage, withFiles = false): PriorRun[] {
  const rows: PriorRun[] = [];
  const add = (n: number, stage: StagedStage, more: Record<string, unknown>, output: unknown) => rows.push(run(n, stage, more, output));
  if (withFiles) add(1, "intake", { kind: CASE.kind, client_role: CASE.client_role }, { stage: "intake", lawyer_notes: { intake: { brief: "الأطراف: سالم ضد الشركة. استند الحكم إلى المادة 77 من نظام العمل", facts: [], case: { case_number: "٤٤" } } } });
  add(2, "issues", { ...CASE, phase: "issues", search_text: "بحث" }, ISSUES_OUT);
  add(3, "sources", { ...CASE, ...APPROVED, sources_run: id(2), carry_sids: ["S7", "S3"], search_text: "بحث" }, { stage: "sources", lawyer_notes: { sources: { uses: [], missing: [] } } });
  add(4, "write", { ...CASE, ...APPROVED, sources_run: id(3), dropped_sids: ["S5"], own_texts: [{ title: "تعميم", text: "نص التعميم" }] }, MEMO);
  add(5, "extraction", { ...CASE, ...APPROVED, sources_run: id(3), dropped_sids: ["S5"], own_texts: [{ title: "تعميم", text: "نص التعميم" }] }, EXTRACTION);
  add(6, "adversary", { ...CASE, ...APPROVED, sources_run: id(3), dropped_sids: ["S5"], own_texts: [{ title: "تعميم", text: "نص التعميم" }], dropped_items: [1], library_texts: [{ kind: "article", id: "labor__art-80", title: "نظام العمل — المادة ٨٠", url: "/laws/labor#labor__art-80", text: "نص المادة" }] }, ADVERSARY);
  add(7, "refine", { ...CASE, ...APPROVED, sources_run: id(3), dropped_sids: ["S5"], own_texts: [{ title: "تعميم", text: "نص التعميم" }], library_texts: [{ kind: "article", id: "labor__art-80", title: "نظام العمل — المادة ٨٠", url: "/laws/labor#labor__art-80", text: "نص المادة" }] }, { ...MEMO, stage: "refine", title: "لائحة منقحة", lawyer_notes: { refine: { changes: [] } } });
  return rows.slice(0, rows.findIndex((r) => (r.input as { stage: string }).stage === last) + 1);
}
const ok = (r: ReturnType<typeof stagedFromPrior>) => {
  assert.ok(r.ok, r.ok ? "" : r.error);
  return (r as { input: Record<string, unknown> }).input;
};

test("a memo starts with the files or with the facts, never later", () => {
  assert.equal(stagedTurn(base("intake", CASE), 0, []), null);
  assert.equal(stagedTurn(base("issues", CASE), 0, []), null);
  assert.equal(stagedTurn(base("write"), 0, []), STAGED_COPY.order);
});

test("each stage waits for the one before it", () => {
  assert.equal(stagedTurn(base("sources", APPROVED), 1, upTo("issues")), null);
  assert.equal(stagedTurn(base("write"), 1, upTo("issues")), STAGED_COPY.order);
  assert.equal(stagedTurn(base("najiz"), 6, upTo("refine")), null);
  assert.equal(stagedTurn(base("intake", CASE), 1, upTo("issues")), STAGED_COPY.order, "a case typed by hand has no files to read later");
  assert.equal(stagedTurn(base("issues", CASE), 1, upTo("intake", true)), null);
});

test("nothing starts while a stage of the memo is running", () => {
  const rows = [...upTo("issues"), run(9, "sources", {}, null, "running")];
  assert.equal(stagedTurn(base("sources", APPROVED), 2, rows), STAGED_COPY.wait);
});

test("a stage done again makes the ones after it old", () => {
  const rows = [...upTo("refine"), run(9, "issues", { ...CASE }, ISSUES_OUT)];
  assert.deepEqual(Object.keys(currentRuns(stagedRuns(rows))), ["issues"]);
  assert.equal(stagedTurn(base("adversary"), 7, rows), STAGED_COPY.order);
  assert.equal(stagedTurn(base("sources", APPROVED), 7, rows), null);
});

test("a stage is written at most four times", () => {
  const rows = Array.from({ length: STAGE_REPEATS_MAX }, (_, n) => run(n + 1, "issues", { ...CASE }, ISSUES_OUT));
  assert.equal(stagedTurn(base("issues", CASE), rows.length, rows), STAGED_COPY.repeats);
});

test("the pleading's kind, which set the price, stays the one that was paid for", () => {
  const r = stagedFromPrior(base("issues", { ...CASE, kind: "claim" }), upTo("intake", true));
  assert.deepEqual(r, { ok: false, error: STAGED_COPY.kind });
});

test("the reading of the files travels from the stored run, not from the browser", () => {
  const input = ok(stagedFromPrior(base("issues", { ...CASE, read_brief: { brief: "مزوّر" } }), upTo("intake", true)));
  assert.match(String((input.read_brief as { brief: string }).brief), /المادة 77/);
  assert.equal(ok(stagedFromPrior(base("issues", { ...CASE, read_brief: { brief: "مزوّر" } }), [])).read_brief, undefined);
});

test("the approved defences keep pointing at the same texts under their new numbers", () => {
  const input = ok(stagedFromPrior(base("sources", APPROVED), upTo("issues")));
  assert.equal(input.sources_run, id(2));
  assert.deepEqual(input.carry_sids, ["S7", "S3"], "in the order the lawyer put his defences");
  assert.deepEqual((input.defenses as Array<{ basis: string }>).map((d) => d.basis), ["عن كل سنة [S1][S2]", "المادة تشترط سبباً مشروعاً [S2] ولا يصح"]);
  assert.equal(input.facts, CASE.facts, "the frame comes from the stored stage");
  assert.deepEqual(stagedCarry(input), { runId: id(2), sids: ["S7", "S3"], drop: [], added: [], search: true });
});

test("from the draft on, every stage reads the approved texts under one numbering", () => {
  const write = ok(stagedFromPrior(base("write", { dropped_sids: ["S5"], own_texts: [{ title: "تعميم", text: "نص التعميم" }] }), upTo("sources")));
  assert.equal(write.sources_run, id(3));
  assert.equal(write.carry_sids, undefined);
  const plan = stagedCarry(write)!;
  assert.equal(plan.search, false);
  assert.equal(plan.runId, id(3));
  assert.deepEqual(plan.drop, ["S5"]);
  assert.deepEqual(plan.added.map((s) => [s.sid, s.kind, s.title]), [["S101", "own", "تعميم"]]);

  const library = [{ kind: "article", id: "labor__art-80", title: "نظام العمل — المادة ٨٠", url: "/laws/labor#labor__art-80", text: "نص المادة" }];
  const adversary = ok(stagedFromPrior(base("adversary", { dropped_items: [1], library_texts: library, gap_texts: [{ title: "قرار", text: "نص القرار" }] }), upTo("extraction")));
  assert.deepEqual(stagedCarry(adversary)!.added.map((s) => s.sid), ["S101", "S151", "S201"]);
  const refine = ok(stagedFromPrior(base("refine", { decisions: [{ n: 0, accept: true, reason: "" }, { n: 1, accept: false, reason: "العنوان مناسب" }] }), upTo("adversary")));
  assert.deepEqual(stagedCarry(refine)!.added.map((s) => s.sid), ["S101", "S201"], "what an earlier stage added is still there");
});

test("what a stage decides is not sent again as the next one's, and the browser cannot change an approved stage", () => {
  const input = ok(stagedFromPrior(base("extraction", { facts: "وقائع أخرى", defenses: [] }), upTo("write")));
  assert.equal(input.facts, CASE.facts);
  assert.equal((input.defenses as unknown[]).length, 2);
  assert.equal(input.search_text, undefined);
});

test("every finding of the adversary is decided, and a refused one has its reason", () => {
  const rows = upTo("adversary");
  const refine = (decisions: unknown) => stagedFromPrior(base("refine", { decisions }), rows);
  assert.deepEqual(refine([{ n: 0, accept: true, reason: "" }]), { ok: false, error: STAGED_COPY.findings });
  assert.deepEqual(refine([{ n: 0, accept: true, reason: "" }, { n: 1, accept: false, reason: "" }]), { ok: false, error: STAGED_COPY.reason });
  assert.ok(refine([{ n: 0, accept: true, reason: "" }, { n: 1, accept: false, reason: "مناسب" }]).ok);
});

test("a stage's stored words reach the workflow apart from the input, so they are never taken for the client's own", () => {
  const rows = upTo("adversary");
  const input = ok(stagedFromPrior(base("refine", { decisions: [{ n: 0, accept: true, reason: "" }, { n: 1, accept: false, reason: "العنوان مناسب" }] }), rows));
  assert.ok(!JSON.stringify(input).includes("بلا رد على سبب الحكم"));
  const prior = stagedPrior(input, rows)!;
  assert.deepEqual(prior.accepted, [{ severity: "high", where: "الوجه الأول", issue: "بلا رد على سبب الحكم", suggestion: "أضف الرد" }]);
  assert.deepEqual(prior.rejected, [{ where: "العنوان", issue: "طويل", reason: "العنوان مناسب" }]);
  assert.equal((prior.extraction as { items: unknown[] }).items.length, 1, "the extracted text he dropped stays dropped");
  assert.deepEqual(Object.keys(prior.memo as object).sort(), ["requests", "sections", "title"]);
});

test("a memo deleted from the history is not written again for nothing", () => {
  const deleted = upTo("sources").map((r) => ({ ...r, input: null, output: null }));
  assert.equal(stagedTurn(base("issues", { ...CASE, kind: "claim" }), 2, deleted), STAGED_COPY.deleted);
});

test("a stage done again gets its last version, what he had approved for it, and his comment", () => {
  const rows = upTo("refine");
  const again = ok(stagedFromPrior(base("write", { again: true, feedback: "اختصر الوقائع" }), rows));
  assert.equal(again.feedback, "اختصر الوقائع");
  assert.deepEqual([again.dropped_sids, again.sources_run, (again.own_texts as unknown[]).length], [["S5"], id(3), 1]);
  const sources = ok(stagedFromPrior(base("sources", { again: true, feedback: "ابحث عن مدة الإشعار" }), rows));
  assert.deepEqual([sources.carry_sids, sources.sources_run, sources.search_text], [["S7", "S3"], id(2), "ابحث عن مدة الإشعار\nبحث"], "his comment leads the new search");
  assert.deepEqual(stagedFromPrior(base("najiz", { again: true, feedback: "أقصر" }), rows), { ok: false, error: STAGED_COPY.order });
  assert.equal((stagedPrior(again, rows)!.previous as { title: string }).title, "لائحة");
  assert.equal(stagedPrior(again, rows)!.memo, undefined, "a draft is not written from a draft");
  const issuesAgain = ok(stagedFromPrior(base("issues", { again: true, feedback: "أضف دفعاً شكلياً" }), rows));
  assert.ok(!JSON.stringify(stagedPrior(issuesAgain, rows)).includes("[S"), "its numbers were another search's");
  const first = ok(stagedFromPrior(base("extraction"), upTo("write")));
  assert.equal(stagedPrior(first, upTo("write"))!.previous, undefined);
});

test("the Najiz copy is made from the refined memo", () => {
  const rows = upTo("refine");
  assert.equal((stagedPrior(ok(stagedFromPrior(base("najiz"), rows)), rows)!.memo as { title: string }).title, "لائحة منقحة");
});

test("a marker of a text that is not sent any more is taken out of what is sent again", () => {
  assert.deepEqual(withinSources({ body: "نص [S1][S5] ثم [S101].", list: ["[S5] وحده"], n: 3 }, new Set(["S1", "S101"])), { body: "نص [S1] ثم [S101].", list: ["وحده"], n: 3 });
});
