import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adversaryInput, analysisInput, blocked, caseForm, caseInput, decisionsReady, draftsOf, move, openAt, refineInput, openScreens, inSources, EMPTY_CASE, reportBlocks, sameAsApproved, STAGED_SCREENS, startInput, type CaseForm, type StagedMemoView, begunHere, NO_MEMOS, pageKey, unfinished,
} from "./stagedView.ts";

const run = (output: object) => ({ runId: "r", output: output as Record<string, unknown>, citations: [] });
const LEFT = { intake: 3, issues: 3, sources: 3, write: 3, extraction: 3, adversary: 3, refine: 3, najiz: 4 };
const memo = (over: Partial<StagedMemoView> = {}): StagedMemoView => ({
  conversationId: "c", stages: {}, left: LEFT, running: null, approved: { case: { kind: "appeal", client_role: "plaintiff", facts: "وقائع" } }, sources: [], ...over,
});
const EMPTY = EMPTY_CASE;
const FORM: CaseForm = {
  kind: "appeal", client_role: "plaintiff", branch: "عمالي", plaintiff_name: " سالم ", defendant_name: "", notes: "", case_number: "12", facts: "عمل سالم خمس سنوات.",
  judgment: { court: "العمالية", number: "", date: "", text: "", reasons: "" },
};

test("eleven screens in the owner's order", () => {
  assert.deepEqual(STAGED_SCREENS.map((s) => s.label), [
    "نوع الصياغة", "المصدر والاستخلاص", "الوقائع", "المسائل والدفوع", "المصادر", "المسودة", "الاستخراج", "سدّ الفجوات", "الفاحص العدائي", "التنقيح", "التسليم",
  ]);
});

test("a memo opens where it waits for the lawyer", () => {
  assert.equal(openAt(null), "kind");
  assert.equal(openAt(memo({ stages: { intake: run({}) } })), "source", "what was read is his to correct first");
  assert.equal(openAt(memo({ stages: { issues: run({}) } })), "issues");
  assert.equal(openAt(memo({ stages: { issues: run({}), sources: run({}), write: run({}), extraction: run({}) } })), "extraction");
  assert.equal(openAt(memo({ stages: { refine: run({}) } })), "refine");
  assert.equal(openAt(memo({ stages: { refine: run({}), najiz: run({}) } })), "delivery");
  assert.equal(openAt(memo({ stages: { issues: run({}) }, running: { runId: "x", stage: "sources" } })), "sources", "the stage at work");
});

test("the case is sent without what he left empty, and read from the file only where he typed nothing", () => {
  assert.deepEqual(caseInput(FORM), {
    kind: "appeal", client_role: "plaintiff", branch: "عمالي", plaintiff_name: "سالم", case_number: "12", facts: "عمل سالم خمس سنوات.", judgment: { court: "العمالية" },
  });
  assert.ok(!("branch" in caseInput({ ...FORM, branch: "أخرى" })));
  const read = run({ lawyer_notes: { intake: { brief: "ملخص", case_facts: "وقائع الملف", case: { plaintiff_name: "محمد", defendant_name: "الشركة", court: "الاستئناف", judgment_number: "77", ruling: "رفض", reasons: "لعدم الثبوت" }, pages: { ruling: 4 } } } });
  const form = caseForm(memo({ stages: { intake: read }, approved: { case: { kind: "appeal", client_role: "plaintiff", plaintiff_name: "سالم", judgment: { court: "العمالية" } } } }));
  assert.deepEqual([form.plaintiff_name, form.defendant_name, form.facts], ["سالم", "الشركة", "وقائع الملف"]);
  assert.deepEqual(form.judgment, { court: "العمالية", number: "77", date: "", text: "رفض", reasons: "لعدم الثبوت" });
  const approved = caseForm(memo({ stages: { intake: read, issues: run({}) }, approved: { case: { kind: "appeal", client_role: "plaintiff", facts: "صححها" } } }));
  assert.deepEqual([approved.facts, approved.defendant_name], ["صححها", ""], "once approved, what he cleared stays cleared");
});

test("approving a stage again with nothing changed goes on without writing the next one again", () => {
  const issues = [{ title: "م", detail: "" }];
  const defenses = [{ title: "أ", basis: "سند [S7]" }];
  const m = memo({
    stages: { issues: run({}), sources: run({}), write: run({}), adversary: run({}), refine: run({}) },
    approved: {
      case: caseInput(FORM), analysis: { issues, defenses, requests: ["ط"] }, write: { dropped_sids: ["S2"], own_texts: [] },
      adversary: { dropped_items: [1], gap_texts: [], library_texts: [{ url: "/a", token: "new-token" }] }, refine: { decisions: [{ n: 0, accept: true, reason: "" }] },
    },
  });
  assert.ok(sameAsApproved(m, "issues", caseInput(FORM)));
  assert.ok(!sameAsApproved(m, "issues", caseInput({ ...FORM, facts: "غيرها" })));
  assert.ok(sameAsApproved(m, "sources", { issues, defenses, requests: ["ط"] }));
  assert.ok(!sameAsApproved(m, "sources", { issues, defenses: [], requests: ["ط"] }));
  assert.ok(sameAsApproved(m, "write", { dropped_sids: ["S2"], own_texts: [] }));
  assert.ok(sameAsApproved(m, "adversary", { dropped_items: [1], gap_texts: [], library_texts: [{ url: "/a", title: "ت", token: "old-token" }] }), "a text signed again is the same text");
  assert.ok(sameAsApproved(m, "refine", { decisions: [{ n: 0, accept: true, reason: "" }] }));
  assert.ok(!sameAsApproved(m, "extraction", {}), "a stage not written yet is to be written");
  assert.ok(!sameAsApproved(null, "issues", caseInput(FORM)));
});

test("what is sent for a stage: his decisions, the added texts by their signature alone", () => {
  assert.deepEqual(startInput("adversary", { dropped_items: [], gap_texts: [], library_texts: [{ id: "a", title: "ت", token: "t1" }] }), { path: "staged", stage: "adversary", dropped_items: [], gap_texts: [], library_texts: ["t1"] });
  assert.deepEqual(startInput("extraction", {}), { path: "staged", stage: "extraction" });
});

test("every finding is accepted, or rejected with a reason, before the refining", () => {
  assert.equal(decisionsReady(2, { 0: { accept: true, reason: "" } }), false);
  assert.equal(decisionsReady(2, { 0: { accept: true, reason: "" }, 1: { accept: false, reason: " " } }), false);
  assert.equal(decisionsReady(2, { 0: { accept: true, reason: "" }, 1: { accept: false, reason: "لا يخص الدعوى" } }), true);
  assert.equal(decisionsReady(0, {}), true);
});

test("the screens start from what he approved, else from what the stage wrote", () => {
  const written = { phase: "issues", facts_summary: "", issues: [{ title: "م", detail: "" }], defenses: [{ title: "أ", basis: "[S1]", issue: 1 }], requests: ["ط"], missing: [] };
  const fresh = draftsOf(memo({ stages: { issues: run(written) } }));
  assert.deepEqual(fresh.analysis, { issues: [{ title: "م", detail: "" }], defenses: [{ title: "أ", basis: "[S1]" }], requests: ["ط"] });
  assert.deepEqual([fresh.write, fresh.adversary, fresh.decisions], [{ dropped_sids: [], own_texts: [] }, { dropped_items: [], gap_texts: [], library_texts: [] }, {}]);
  const again = draftsOf(memo({ stages: { issues: run(written) }, approved: {
    case: {}, analysis: { issues: [{ title: "ب", detail: "" }], defenses: [], requests: [] }, write: { dropped_sids: ["S2"], own_texts: [] }, refine: { decisions: [{ n: 1, accept: false, reason: "لا" }] },
  } }));
  assert.deepEqual([again.analysis.issues[0].title, again.write.dropped_sids, again.decisions], ["ب", ["S2"], { 1: { accept: false, reason: "لا" } }]);
});

test("a screen opens once what it shows exists", () => {
  assert.deepEqual([...openScreens(null, EMPTY, "files")], ["kind"]);
  const chosen = { ...EMPTY, kind: "claim", client_role: "plaintiff" };
  assert.deepEqual([...openScreens(null, chosen, "files")], ["kind", "source"], "the file is read before its facts are shown");
  assert.deepEqual([...openScreens(null, chosen, "typed")], ["kind", "source", "facts"]);
  const m = memo({ stages: { intake: run({}), issues: run({}), sources: run({}), write: run({}), extraction: run({}) } });
  assert.deepEqual([...openScreens(m, chosen, "files")], ["kind", "source", "facts", "issues", "sources", "write", "extraction", "gaps"]);
  assert.ok(openScreens(memo({ stages: { refine: run({}) } }), chosen, "typed").has("delivery"));
});

test("a memo is not written from no source at all", () => {
  const m = memo({ sources: [{ sid: "S1", kind: "article", id: "a", title: "م", url: "/x", text: "" }] });
  assert.equal(blocked.sources(m, { dropped_sids: [], own_texts: [] }), null);
  assert.match(blocked.sources(m, { dropped_sids: ["S1"], own_texts: [] })!, /واحداً على الأقل/);
  assert.equal(blocked.sources(m, { dropped_sids: ["S1"], own_texts: [{ title: "ت", text: "ن" }] }), null);
  assert.match(blocked.sources(m, { dropped_sids: [], own_texts: [{ title: "", text: "ن" }] })!, /عنوان/);
});

test("what still keeps a screen from being approved is said, and blank rows are not sent", () => {
  const analysis = { issues: [{ title: " م ", detail: "" }, { title: "", detail: "" }], defenses: [{ title: "أ", basis: " سند " }, { title: " ", basis: "" }], requests: ["ط", " "] };
  assert.deepEqual(analysisInput(analysis), { issues: [{ title: "م", detail: "" }], defenses: [{ title: "أ", basis: "سند" }], requests: ["ط"] });
  assert.equal(blocked.analysis(analysis), null);
  assert.match(blocked.analysis({ ...analysis, issues: [] })!, /مسألة/);
  assert.match(blocked.analysis({ ...analysis, defenses: [] })!, /دفع/);
  assert.match(blocked.analysis({ ...analysis, defenses: [{ title: "", basis: "سند بلا عنوان" }] })!, /عنوان/, "a basis he wrote is never dropped in silence");
  assert.match(blocked.kind(EMPTY)!, /نوع/);
  assert.match(blocked.kind({ ...EMPTY, kind: "claim" })!, /صفة/);
  assert.match(blocked.facts({ ...EMPTY, facts: "قصيرة" })!, /الوقائع/);
  assert.equal(blocked.own([{ title: "", text: "" }]), null, "an empty box is no text");
  assert.match(blocked.own([{ title: "", text: "نص" }])!, /عنوان/);
  assert.deepEqual(adversaryInput({ dropped_items: [2, 0], gap_texts: [{ title: "", text: "" }], library_texts: [] }), { dropped_items: [0, 2], gap_texts: [], library_texts: [] });
  assert.deepEqual(refineInput(2, { 1: { accept: false, reason: " لا " }, 0: { accept: true, reason: "" } }), { decisions: [{ n: 0, accept: true, reason: "" }, { n: 1, accept: false, reason: "لا" }] });
});

test("a row moves up or down, and never off the list", () => {
  assert.deepEqual(move(["أ", "ب", "ج"], 2, -1), ["أ", "ج", "ب"]);
  assert.deepEqual(move(["أ", "ب"], 0, -1), ["أ", "ب"]);
  assert.deepEqual(move(["أ", "ب"], 1, 1), ["أ", "ب"]);
});

test("the lawyer's report: what was used, what is missing, each finding with his decision, and the changes", () => {
  const m = memo({
    stages: {
      sources: run({ lawyer_notes: { sources: { uses: [], missing: [{ what: "المادة 75", defense: 1 }] } } }),
      extraction: run({ lawyer_notes: { extraction: { items: [], gaps: ["مدة الإشعار"], conflicts: ["تعارض"] } } }),
      adversary: run({ lawyer_notes: { adversary: { verdict: "تحتاج عملاً", findings: [{ severity: "high", where: "الوجه الأول", issue: "ضعيف [S1]", suggestion: "" }, { severity: "low", where: "", issue: "طويل", suggestion: "" }] } } }),
      refine: run({ lawyer_notes: { refine: { changes: [{ where: "الوقائع", what: "اختُصرت" }] } } }),
    },
    approved: { case: {}, write: { dropped_sids: ["S2"], own_texts: [{ title: "تعميم", text: "نص" }] }, refine: { decisions: [{ n: 0, accept: true, reason: "" }, { n: 1, accept: false, reason: "مقصود" }] } },
    sources: [{ sid: "S1", kind: "article", id: "a", title: "نظام العمل — المادة 77", url: "/x", text: "" }, { sid: "S2", kind: "article", id: "b", title: "نظام العمل — المادة 80", url: "/y", text: "", status: "repealed" }],
  });
  assert.deepEqual(reportBlocks(m), [
    { heading: "المصادر المعتمدة", lines: ["نظام العمل — المادة 77", "تعميم (نص أضافه المحامي)"] },
    { heading: "نقاط بلا نص عند كتابة المسودة", lines: ["المادة 75", "مدة الإشعار"] },
    { heading: "تعارضات بين النصوص", lines: ["تعارض"] },
    { heading: "ملاحظات الفاحص وقرار المحامي", lines: ["تحتاج عملاً", "الوجه الأول: ضعيف — قُبلت", "طويل — رُفضت: مقصود"] },
    { heading: "ما تغيّر في التنقيح", lines: ["الوقائع: اختُصرت"] },
  ]);
});

test("a text added for a gap is told apart from what the memo was first written on", () => {
  const m = memo({
    sources: [{ sid: "S1", kind: "article", id: "a", title: "المادة 80", url: "/x", text: "" }, { sid: "S2", kind: "article", id: "b", title: "المادة 81", url: "/y", text: "" }],
    stages: { extraction: run({ lawyer_notes: { extraction: { gaps: ["المادة 5"] } } }) },
    approved: { case: null, write: { dropped_sids: ["S2"], own_texts: [] }, adversary: { library_texts: [{ title: "المادة 5", text: "ن", url: "/z", token: "t" }], gap_texts: [{ title: "تعميم", text: "ن" }] } } as never,
  });
  assert.deepEqual(reportBlocks(m), [
    { heading: "المصادر المعتمدة", lines: ["المادة 80"] },
    { heading: "نقاط بلا نص عند كتابة المسودة", lines: ["المادة 5"] },
    { heading: "نصوص أُضيفت بعدها لسدّ الفجوات", lines: ["المادة 5", "تعميم (نص أضافه المحامي)"] },
  ]);
  assert.equal(inSources(m, "/x"), true, "the search finds a text the memo already stands on");
  assert.equal(inSources(m, "/y"), false, "one he removed may come back for a gap");
});

test("a memo that begins on the page keeps the page as it is, however many were tried before it", () => {
  let own = NO_MEMOS;
  assert.equal(pageKey(own, null), "here");
  own = begunHere(own, "here", "c1");
  assert.deepEqual([pageKey(own, null), pageKey(own, "c1")], ["here", "here"], "before the address changes, and after");
  own = begunHere(own, "here", "c2");
  assert.deepEqual([pageKey(own, "c1"), pageKey(own, "c2")], ["here", "here"], "a first stage that failed is started again as another memo");
  assert.equal(begunHere(own, "here", "c2"), own, "said again, it changes nothing");
  assert.equal(pageKey(own, "x"), "x", "another memo from the history starts the page afresh");
  own = begunHere(own, "x", "c3");
  assert.deepEqual([pageKey(own, "x"), pageKey(own, "c3"), pageKey(own, "c1"), pageKey(own, null)], ["x", "x", "c1", "here"]);
});

test("a stage watched from another page is known to have failed by its own run, not by an older version of it", () => {
  const watched = { runId: "r9", stage: "write" as const };
  assert.equal(unfinished(memo({ stages: { write: run({}) }, running: watched }), watched), false, "still at work");
  assert.equal(unfinished(memo({ stages: { write: { ...run({}), runId: "r9" } } }), watched), false);
  assert.equal(unfinished(memo({ stages: { write: { ...run({}), runId: "r1" } } }), watched), true, "the version before it is still there");
  assert.equal(unfinished(memo({ stages: {} }), watched), true);
});
