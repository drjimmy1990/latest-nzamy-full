import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AI_HISTORY_COLUMNS,
  AI_HISTORY_TOOLS,
  AI_RUN_HIDE_CLEARS,
  historyCursor,
  historyItem,
  historyToolFilter,
  isMissingHiddenColumn,
  memoWords,
  parseRetentionMonths,
  retentionSettingIssue,
  runAnswer,
  runQuestion,
} from "./aiHistory.ts";

const APP = join(import.meta.dirname, "../../app");
const RUN = "11111111-2222-4333-8444-555555555555";

test("the question and the answer: the tool's own field, one line, capped", () => {
  assert.equal(runQuestion({ message: "  ما حكم \n الشرط الجزائي؟ " }), "ما حكم الشرط الجزائي؟");
  assert.equal(runQuestion({ facts: "وقائع الدعوى" }), "وقائع الدعوى");
  assert.equal(runQuestion({ case: { claim: "مطالبة مالية" } }), "مطالبة مالية", "one level down");
  assert.equal(runQuestion(null), "");
  assert.equal(runQuestion({ pages: 3 }), "");
  const long = runQuestion({ message: "كلمة ".repeat(200) });
  assert.ok(long.length <= 301 && long.endsWith("…"));
  assert.equal(runAnswer({ reply: "الجواب [S1] هنا" }), "الجواب هنا", "source markers stripped");
  assert.equal(runAnswer({ answer: "ج" }), "ج");
  assert.equal(runAnswer("نص"), "نص");
});

test("historyItem: date, tool, question, answer, points; refunded = 0; a review row shows no answer", () => {
  const row = {
    id: RUN, tool: "quick-answer", status: "succeeded", charged: true, charged_points: 5, refunded_at: null,
    input: { message: "س" }, output: { reply: "ج" }, created_at: "2026-11-20T10:00:00Z",
  };
  const item = historyItem(row)!;
  assert.equal(item.toolLabel, "المستشار القانوني الذكي — سؤال سريع", "l28 (owner ٩): the merged page's name");
  assert.equal(item.points, 5);
  assert.equal(item.question, "س");
  assert.equal(item.answer, "ج");
  assert.equal(item.href, `/ai/runs/${RUN}`);
  assert.equal(item.toolHref, "/ai/assistant?mode=quick", "l28 (owner ٩): the quick question's new address");
  assert.equal(historyItem({ ...row, refunded_at: "2026-11-20T10:01:00Z" })!.points, 0);
  assert.equal(historyItem({ ...row, status: "review" })!.answer, "", "a held row's answer is not its owner's");
  assert.equal(historyItem({ ...row, tool: "library-assistant" })!.toolHref, "/laws");
  assert.equal(historyItem({ ...row, id: "x" }), null);
});

test("filters: only a labelled tool, never the test echo tools; the cursor is a time", () => {
  assert.equal(historyToolFilter("legal-drafter"), "legal-drafter");
  assert.equal(historyToolFilter("echo-fast"), null);
  assert.equal(historyToolFilter("x'; drop"), null);
  assert.equal(historyToolFilter(null), null);
  assert.ok(AI_HISTORY_TOOLS.every((t) => !t.id.startsWith("echo-")));
  assert.equal(historyCursor("2026-11-20T10:00:00Z"), "2026-11-20T10:00:00.000Z");
  assert.equal(historyCursor("not a date"), null);
});

test("retention setting: 1–60 months, anything else 12", () => {
  assert.equal(parseRetentionMonths({ months: 6 }), 6);
  assert.equal(parseRetentionMonths({ months: 0 }), 12);
  assert.equal(parseRetentionMonths({ months: 61 }), 12);
  assert.equal(parseRetentionMonths({ months: "6" }), 12);
  assert.equal(parseRetentionMonths(null), 12);
  assert.equal(retentionSettingIssue({ months: 12 }), null);
  assert.ok(retentionSettingIssue({ months: 0 }));
  assert.ok(retentionSettingIssue({ months: 12, extra: 1 }));
  assert.ok(retentionSettingIssue(12));
});

test("the delete clears the question, the answer and the sources, never the money facts", () => {
  assert.deepEqual(Object.keys(AI_RUN_HIDE_CLEARS).sort(), ["citations", "error_message", "input", "output", "source_ids"]);
  for (const kept of ["price_points", "charged_points", "charged", "refunded_at", "created_at"]) {
    assert.ok(!(kept in AI_RUN_HIDE_CLEARS), kept);
  }
  assert.ok(isMissingHiddenColumn({ code: "42703", message: 'column ai_runs.user_hidden_at does not exist' }));
  assert.ok(!isMissingHiddenColumn({ code: "42703", message: "column ai_runs.other does not exist" }));
  assert.ok(!isMissingHiddenColumn({ code: "42501", message: "permission denied" }));
});

test("the history columns never include usage / model / source_ids", () => {
  assert.doesNotMatch(AI_HISTORY_COLUMNS, /usage|model|source_ids|error_message/);
});

test("«سجلّي» route: every query is the SESSION user's own rows; no user id is taken from the request", () => {
  const src = readFileSync(join(APP, "api/v1/ai/history/route.ts"), "utf8");
  assert.ok(src.includes("requireApiUser(supabase, SIGN_IN)"));
  // both verbs pin the owner to the verified session
  assert.equal((src.match(/const userId = auth\.user\.id;/g) ?? []).length, 2);
  assert.equal((src.match(/\.eq\("user_id", userId\)/g) ?? []).length, 4, "the GET read, the DELETE update, and a staged memo's conversation and its stage at work");
  assert.doesNotMatch(src, /searchParams\.get\("user/, "no user id from the query");
  assert.doesNotMatch(src, /request\.json\(/, "no body is read (no user id from a body)");
  // the delete never touches a running run and keeps money facts
  assert.ok(src.includes('.neq("status", "running")'));
  assert.ok(src.includes("...AI_RUN_HIDE_CLEARS"));
});

test("a memo written stage by stage is one line: its first, paid stage, which opens the memo and takes the others with it when deleted", async () => {
  const { historyItem: item, HISTORY_ONE_LINE_A_MEMO } = await import("./aiHistory.ts");
  const conversation = "22222222-2222-4333-8444-555555555555";
  const row = { id: "11111111-2222-4333-8444-555555555555", tool: "sayegh-v2", status: "succeeded", created_at: "2026-12-22T10:00:00Z", conversation_id: conversation };
  const typed = item({ ...row, input: { path: "staged", stage: "issues", kind: "appeal", facts: "وقائع الدعوى" }, output: { path: "staged", stage: "issues", facts_summary: "ملخص الوقائع" } })!;
  assert.deepEqual([typed.question, typed.answer, typed.href], ["وقائع الدعوى", "ملخص الوقائع", `/ai/draft/stages?c=${conversation}`]);
  const read = item({ ...row, input: { path: "staged", stage: "intake", kind: "appeal" }, output: { path: "staged", stage: "intake", lawyer_notes: { intake: { brief: "الأطراف: سالم" } } } })!;
  assert.deepEqual([read.question, read.answer], ["لائحة اعتراض بالاستئناف من ملف مرفق", "الأطراف: سالم"]);
  assert.equal(item({ ...row, conversation_id: null, input: { facts: "وقائع" }, output: { title: "مذكرة" } })!.href, `/ai/runs/${row.id}`);
  assert.equal(HISTORY_ONE_LINE_A_MEMO, "and(tool.neq.sayegh-v2,tool.neq.brief-check,tool.neq.contract-negotiator),conversation_id.is.null,price_points.gt.0");
  const src = readFileSync(join(APP, "api/v1/ai/history/route.ts"), "utf8");
  assert.ok(src.includes("if (!one) q = q.or(HISTORY_ONE_LINE_A_MEMO);"));
  assert.match(src, /memo \? \w+\.eq\("conversation_id", memo\) : \w+\.eq\("id", id\)/);
  assert.ok(src.includes('.in("tool", MEMO_TOOLS)'), "either kind of memo is deleted whole");
});

test("a memo reviewed paragraph by paragraph is one line too, and opens in its page; a one-run review does not", async () => {
  const { historyItem: item } = await import("./aiHistory.ts");
  const conversation = "22222222-2222-4333-8444-555555555555";
  const row = { id: "11111111-2222-4333-8444-555555555555", tool: "brief-check", status: "succeeded", created_at: "2026-12-22T10:00:00Z", conversation_id: conversation };
  const frame = { path: "paragraphs", client_capacity: "المدعي", notes: "ركّز على الطلبات" };
  const read = item({ ...row, input: { ...frame, stage: "read" }, output: { path: "paragraphs", stage: "read", paragraphs: ["أولاً", "ثانياً"], unreadable: [] } })!;
  assert.deepEqual([read.question, read.answer, read.href], ["مذكرة من ملف مرفق", "قُرئت المذكرة من ملفها — افتحها لترى فقراتها ومراجعتها.", `/ai/draft/review?c=${conversation}`]);
  const pasted = item({ ...row, input: { ...frame, stage: "review", paragraphs: ["لائحة دعوى", "الوقائع"] }, output: { path: "paragraphs", stage: "review", summary: "خلاصة", findings: [] } })!;
  assert.deepEqual([pasted.question, pasted.answer], ["لائحة دعوى الوقائع", "خلاصة"]);
  assert.equal(item({ ...row, conversation_id: null, input: { client_capacity: "المدعي", notes: "ملاحظة" }, output: { summary: "خلاصة" } })!.href, `/ai/runs/${row.id}`);
});

test("a deleted run is gone from its owner's run page too", () => {
  const src = readFileSync(join(APP, "api/v1/ai/runs/[id]/route.ts"), "utf8");
  assert.ok(src.includes('q.is("user_hidden_at", null)'));
  assert.ok(src.includes('.eq("user_id", auth.user.id)'));
});

test("L11-log (l12 integration): the single-screen lawyer tools show their own last five runs", () => {
  // l28 (owner ٩): a merged tool's screen is where its runs list lives now.
  // l28 item D (owner ٩): «مفاوض العقود» is deleted (308 to /ai/contracts?mode=review): no screen, so no list; its old runs
  // stay in «سجلّي» and open /ai/runs/[id].
  const SCREEN: Record<string, string> = {
    // l28 item F (owner ٩): the review tab of «الصائغ القانوني».
    "brief-check": "draft/_BriefReviewTab.tsx",
    communicate: "legal-opinion/_components/ShortMessagePanel.tsx",
  };
  for (const tool of ["brief-check", "communicate"]) {
    const page = readFileSync(new URL(`../../app/ai/${SCREEN[tool]}`, import.meta.url), "utf8");
    assert.ok(page.includes(`<AiHistoryList isDark={isDark} tool="${tool}" recent />`), tool);
  }
});


test("L11-log (l12 integration): /privacy states the AI history retention the setting defaults to (12 months at most)", async () => {
  const { AI_RETENTION_DEFAULT_MONTHS } = await import("./aiHistory.ts");
  assert.equal(AI_RETENTION_DEFAULT_MONTHS, 12);
  const privacy = readFileSync(new URL("../../app/privacy/page.tsx", import.meta.url), "utf8");
  assert.ok(privacy.includes("أسئلتك إلى أدوات الذكاء الاصطناعي وأجوبتها تُحفظ في «سجلّي» مدة أقصاها ١٢ شهراً، ولك حذف أي منها قبل ذلك، ثم يُمسح نصها ولا يبقى إلا قيد العملية وتاريخها ونقاطها."));
  assert.ok(privacy.includes("kept in «My history» for 12 months at most"));
  const sql = readFileSync(new URL("../../../supabase/migrations/20261202_40_l12_ai_history_draft_limits.sql", import.meta.url), "utf8");
  assert.match(sql, /v_months int := 12;/, "the SQL default the page states");
});

// ── v3 item 3 follow-up (13 Dec 2026): a contract-draft run's question and answer ──
// «صائغ العقد المبسّط» stores {type, fields:[{label,value}]} and answers {title, preamble, sections}. The
// summary attached to a request (?id=) carried the English type id as the question and the title as the answer.

const CONTRACT_RUN = {
  id: "11111111-1111-4111-8111-111111111111",
  tool: "simple-contract",
  created_at: "2026-12-13T00:00:00Z",
  status: "succeeded",
  input: { type: "rent", fields: [{ label: "المؤجر", value: "أحمد" }, { label: "المستأجر", value: "سالم" }, { label: "مدة الإيجار", value: "سنة" }] },
  output: {
    title: "عقد إيجار شقة سكنية",
    preamble: "إنه في يوم ... اتفق الطرفان",
    sections: [{ heading: "البند الأول", body: "يؤجر الطرف الأول الشقة" }, { heading: "البند الثاني", body: "الأجرة السنوية" }],
    notice: "سطر الإرشاد",
    practical: true,
  },
};

test("a contract-draft run: the request in words (type name + every field) and the contract's text, not the id or the title alone", async () => {
  const m = await import("./aiHistory.ts");
  const d = m.historyDetail(CONTRACT_RUN);
  assert.ok(d);
  assert.equal(d.question, "صياغة عقد إيجار\nالمؤجر: أحمد\nالمستأجر: سالم\nمدة الإيجار: سنة");
  assert.equal(d.answer, "عقد إيجار شقة سكنية\n\nإنه في يوم ... اتفق الطرفان\n\nالبند الأول\nيؤجر الطرف الأول الشقة\n\nالبند الثاني\nالأجرة السنوية");
  assert.doesNotMatch(d.answer, /سطر الإرشاد/);
  // The list's excerpts follow the same text.
  const item = m.historyItem(CONTRACT_RUN);
  assert.ok(item && item.question.startsWith("صياغة عقد إيجار المؤجر: أحمد"));
  assert.ok(item && item.answer.startsWith("عقد إيجار شقة سكنية إنه في يوم"));
  // A run still running has no answer yet; any other tool keeps the old rule.
  assert.equal(m.historyDetail({ ...CONTRACT_RUN, status: "running" })?.answer, "");
  assert.equal(m.historyDetail({ ...CONTRACT_RUN, tool: "quick-answer", input: { question: "سؤال" }, output: { answer: "جواب" } })?.question, "سؤال");
  // An unknown type or a broken shape falls back to the old rule (never throws).
  assert.equal(m.runQuestion({ type: "martian", fields: [] }), "martian");
  assert.equal(m.runAnswer({ title: "عنوان", sections: "x" }), "عنوان");
});

test("the contract types' Arabic names match the drafter's own list (contractTypes.ts)", async () => {
  const m = await import("./aiHistory.ts");
  const src = readFileSync(join(APP, "ai/contract-drafter/_components/contractTypes.ts"), "utf8");
  const pairs = [...src.matchAll(/id: "([a-z]+)",\s*\n\s*icon: \w+,\s*\n\s*labelAr: "([^"]+)"/g)].map((x) => [x[1], x[2]]);
  assert.equal(pairs.length, 6);
  assert.deepEqual(Object.fromEntries(pairs), { ...m.CONTRACT_TYPE_NAMES_AR });
});

test("the request summary he consents to attach carries the contract's details and its text (the form's path, ?id= → aiContextForRequest)", async () => {
  const m = await import("./aiHistory.ts");
  const ctx = await import("../services/requestAiContext.ts");
  const d = m.historyDetail(CONTRACT_RUN);
  assert.ok(d);
  const attached = ctx.aiContextForRequest(true, d);
  assert.ok(attached);
  assert.match(attached.question, /^صياغة عقد إيجار\nالمؤجر: أحمد\n/);
  assert.match(attached.answer, /البند الأول\nيؤجر الطرف الأول الشقة/);
  assert.equal(ctx.aiContextForRequest(false, d), null);
  // A long contract is cut at the summary's limit, never refused.
  const long = { ...CONTRACT_RUN, output: { ...CONTRACT_RUN.output, sections: Array.from({ length: 30 }, (_, i) => ({ heading: `البند ${i + 1}`, body: "نص ".repeat(60) })) } };
  const cut = ctx.aiContextForRequest(true, m.historyDetail(long));
  assert.ok(cut && cut.answer.length <= ctx.AI_CONTEXT_ANSWER_MAX + 1 && cut.answer.endsWith("…"));
});

test("a negotiation is one line, opens in its page and takes its sheet with it when deleted; a one-shot one does not", async () => {
  const { historyItem: item } = await import("./aiHistory.ts");
  const row = { id: "11111111-2222-4333-8444-555555555555", tool: "contract-negotiator", status: "succeeded", created_at: "2026-12-22T10:00:00Z", conversation_id: "22222222-2222-4333-8444-555555555555" };
  const input = { path: "rounds", round: 1, our_party: "العميل", other_party: "المورّد", issues: [{ title: "السقف" }, { title: "المدة" }] };
  const line = item({ ...row, input, output: { path: "rounds", round: 1, summary: "ابدأ بالسقف", issues: [] } })!;
  assert.deepEqual([line.question, line.answer, line.href], ["تفاوض العميل مع المورّد: السقف، المدة", "ابدأ بالسقف", `/ai/contracts/negotiate?c=${row.conversation_id}`]);
  assert.equal(item({ ...row, conversation_id: null, input: { our_party: "العميل", clauses: [] }, output: { summary: "خلاصة" } })!.href, `/ai/runs/${row.id}`);
  const route = readFileSync(new URL("../../app/api/v1/ai/history/route.ts", import.meta.url), "utf8");
  assert.ok(route.indexOf("deleteSheet(") > route.indexOf('"running").limit(1)') && route.indexOf("deleteSheet(") < route.indexOf("user_hidden_at: new Date()"), "after no round is at work, before the words go");
});

test("a work done in several runs is named for what it is", () => {
  assert.deepEqual(["contract-negotiator", "brief-check", "sayegh-v2"].map((t) => memoWords(t).open), ["افتح المفاوضة", "افتح المذكرة", "افتح المذكرة"]);
  assert.equal(new Set(["contract-negotiator", "brief-check", "sayegh-v2"].map((t) => memoWords(t).part)).size, 3);
});
