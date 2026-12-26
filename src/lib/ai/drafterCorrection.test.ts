/**
 * The old drafter's one second try (stagedCorrection.ts) through the real start and callback of a run: an analysis,
 * a draft or a section edit refused only for its references is sent back once, with what is wrong and what it wrote.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/drafterCorrection.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { callbackWith, startRunWith } from "./runCore.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { ARTICLES, fakeLibrary, LAWS } from "./citationGate.test-helper.ts";
import type { Retrieved } from "./retrieval.ts";

type Row = Record<string, unknown> & { id: string; status: string; error_code?: string; usage?: Record<string, unknown> | null };
type Json = Record<string, unknown>;
const FACTS = "عمل سالم لدى الشركة خمس سنوات ثم أُنهي عقده بلا سبب ولم تُصرف مكافأته.";
const FRAME = { kind: "claim", client_role: "plaintiff", branch: "عمالي", facts: FACTS };
const FOUND: Retrieved = {
  sources: [],
  map: Object.fromEntries([77, 80].map((n, i) => [`S${i + 1}`, { kind: "article", id: `labor__art-${n}`, title: `نظام العمل — المادة ${n}`, url: `/laws/labor#${n}` }])),
};
const cite = (article: unknown, law = "نظام العمل") => ({ law, article, as_written: `المادة ${article}` });
const analysis = (basis: string, cited: unknown[] = []): Json => ({
  facts_summary: "عمل المدعي خمس سنوات ثم فُصل.", issues: [{ title: "مشروعية الفصل", detail: "دون إنذار" }],
  defenses: [{ title: "الفصل دون سبب مشروع", basis, issue: 1 }], requests: ["مكافأة نهاية الخدمة"], missing: [], cited,
});
const memo = (body: string, cited: unknown[] = []): Json => ({
  title: "لائحة دعوى عمالية", sections: [{ heading: "الوقائع", body: "عمل المدعي لدى الشركة." }, { heading: "الأسانيد", body }],
  requests: ["إلزام المدعى عليها بمكافأة نهاية الخدمة"], cited,
});
const GOOD = "تنص المادة 77 من نظام العمل على التعويض [S1].";
const DRAFT = { phase: "draft", ...FRAME, issues: [{ title: "مشروعية الفصل", detail: "" }], defenses: [{ title: "الفصل دون سبب", basis: "" }], requests: ["مكافأة نهاية الخدمة"] };

function platform(texts: Array<{ kind: string; id: string; title: string }> = Object.values(FOUND.map)) {
  const runs: Row[] = [], sent: Array<{ path: string; body: Json }> = [];
  let conversation: string | undefined;
  const { client } = fakeDb((q: FakeQuery) => {
    const eq = Object.fromEntries(q.filters.filter(([k]) => k === "eq").map(([, c, v]) => [c, v]));
    const p = q.payload as Json;
    if (q.table === "ai_start_run" || q.table === "ai_start_section_edit") {
      const row: Row = { id: randomUUID(), status: "running", class: "job", user_id: p.p_user, tool: p.p_tool ?? "legal-drafter", conversation_id: p.p_conversation, input: p.p_input, file_ids: p.p_file_ids ?? [], deadline_at: p.p_deadline, source_ids: {}, output: null };
      runs.push(row);
      return { data: [{ run_id: row.id, created: true, status: "running", charged: false, charged_points: 0 }] };
    }
    if (q.table === "ai_fail_run") {
      Object.assign(runs.find((r) => r.id === p.p_run_id || r.id === p.p_run) ?? {}, { status: "failed", error_code: p.p_code, error_message: p.p_message });
      return { data: true };
    }
    if (q.table === "platform_staff") return { data: { staff_role: "super_admin" } };
    if (q.table !== "ai_runs") return { data: null };
    const match = runs.filter((r) => Object.entries(eq).every(([c, v]) => r[c] === v)
      && q.filters.every(([k, c, v]) => k !== "in" || (v as unknown[]).includes(r[c]))
      && q.filters.every(([k, c]) => k !== "is" || (c === "usage->>corrected" && !r.usage?.corrected)));
    if (q.op === "update") {
      match.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(q.payload))));
      return { data: match.map((r) => ({ id: r.id })) };
    }
    return { data: eq.id ? (match[0] ?? null) : match };
  });
  const admin = Object.assign(client, { schema: fakeLibrary(LAWS, ARTICLES).schema, storage: { from: () => ({ download: async () => ({ data: null, error: {} }) }) } }) as never;
  const deps = {
    callbackUrl: "https://nezamy.test/api/v1/ai/callback",
    libraryAccess: async () => null,
    n8n: async (call: { path: string; body: Json }) => {
      if (call.path === "nzamy-ai/lib-queries") return { kind: "result", result: { run_id: call.body.run_id, status: "succeeded", output: { queries: ["إنهاء العقد"] } } };
      sent.push(call);
      return { kind: "accepted" };
    },
    retrieve: async () => ({
      sources: texts.map((t, i) => ({ sid: `S${i + 1}`, kind: t.kind, title: t.title, text: `متن ${i + 1}` })),
      map: Object.fromEntries(texts.map((t, i) => [`S${i + 1}`, { url: "/laws/x", ...t }])),
    }),
    resolveFiles: async () => ({ ok: true, files: [{ id: "file-1", name: "العقد.pdf", mime: "application/pdf", bytes: 1, pages: 1, url: "https://x", url_expires_at: "" }], pages: 1 }),
  } as never;
  async function start(input: Json, more: Json = {}) {
    const r = await startRunWith(admin, deps, { userId: "u", userType: "admin", practiceKind: null, displayName: null } as never, {
      tool: "legal-drafter", input, idempotencyKey: randomUUID(), ...(conversation ? { conversationId: conversation } : {}), ...more,
    });
    assert.equal(r.status, 202, JSON.stringify(r.body));
    conversation = r.body.conversationId as string;
    return sent.at(-1)!.body;
  }
  /** The callback as its route calls it. `mins`: how long before the run's deadline. */
  async function answer(output: Json, over: { n8n?: string; mins?: number; citations?: string[]; plain?: true } = {}) {
    const run = runs.at(-1)!;
    const citations = over.citations ?? [...new Set(JSON.stringify(output).match(/S\d+(?=\])/g) ?? [])];
    await callbackWith(admin, { run_id: run.id, status: "succeeded", output, citations, usage: { model: "m", input_tokens: 100, output_tokens: 50, cache_read_tokens: 0 } }, over.plain ? {} : {
      correct: { callbackUrl: "https://nezamy.test/api/v1/ai/callback", now: () => new Date(Date.parse(String(run.deadline_at)) - (over.mins ?? 12) * 60_000), n8n: async (call: { path: string; body: unknown }) => {
        if (over.n8n) return { kind: "failed", code: "n8n_unreachable", detail: over.n8n };
        sent.push(call as never);
        return { kind: "accepted" };
      } },
    } as never);
    return run;
  }
  return { runs, sent, start, answer };
}
const STEPS: Array<[string, (p: ReturnType<typeof platform>) => Promise<Json>, (body: string, cited?: unknown[]) => Json]> = [
  ["analysis", (p) => p.start({ phase: "issues", ...FRAME }), analysis],
  ["draft", async (p) => { await p.start({ phase: "issues", ...FRAME }); await p.answer(analysis(GOOD)); return p.start(DRAFT); }, memo],
  ["section edit", async (p) => {
    await p.start({ phase: "issues", ...FRAME }); await p.answer(analysis(GOOD)); await p.start(DRAFT); await p.answer(memo(GOOD));
    return p.start({ phase: "section", ...FRAME, section_index: 1, instruction: "اختصر القسم" });
  }, (body, cited = []) => ({ heading: "الأسانيد", body, cited })],
];

for (const [name, open, write] of STEPS) {
  test(`${name}: an article the library does not hold is sent back once with the answer, and the corrected one is delivered`, async () => {
    const p = platform();
    const first = await open(p);
    const calls = p.sent.length, kept = structuredClone(p.runs.at(-1)!.input);
    const wrong = write("تنص المادة 1077 من نظام العمل على التعويض [S1].", [cite(1077)]);
    const run = await p.answer(wrong);
    assert.equal(run.status, "running", `${run.error_code}: ${run.error_message}`);
    assert.equal(p.sent.length, calls + 1);
    const { path, body } = p.sent.at(-1)!;
    assert.equal(path, "nzamy-ai/legal-drafter");
    assert.equal(body.run_id, run.id);
    assert.deepEqual(body.input, first.input, "the same request");
    assert.deepEqual(body.sources, first.sources, "the same texts, under the same numbers");
    assert.deepEqual([body.deadline_at, body.files], [first.deadline_at, []]);
    const fix = body.correction as { unconfirmed: string[]; rows: string[]; markers: string[]; previous: Json };
    assert.deepEqual([fix.unconfirmed, fix.rows, fix.markers], [["المادة 1077 من نظام العمل"], [], []]);
    assert.deepEqual(fix.previous, { ...wrong, cited: wrong.cited }, "its own answer, with its markers, and no field of the app's");
    assert.deepEqual(run.input, kept, "nothing of it is stored as the lawyer's words");

    await p.answer(write(GOOD, [cite(77)]));
    assert.equal(run.status, "succeeded", `${run.error_code}: ${run.error_message}`);
    const { citation_check: checks, ...document } = run.output as { citation_check: Array<Record<string, unknown>> };
    assert.doesNotMatch(JSON.stringify(document), /1077/);
    assert.deepEqual(checks.map((c) => [c.law, c.article, c.status, c.origin]), [["نظام العمل", 77, "ok", name === "section edit" ? "document" : undefined], ["نظام العمل", 1077, "not_found", "removed"]], "the lawyer is told what was changed");
    assert.equal(run.usage?.input_tokens, 200, "both answers are counted");
    assert.equal(p.sent.length, calls + 1);
  });
}

test("a listed row with no article number, a marker never sent and an unknown article go out together, in one correction", async () => {
  const p = platform();
  await STEPS[1][1](p);
  const calls = p.sent.length;
  const run = await p.answer(memo("تنص المادة 1077 من نظام العمل [S1] وما بعدها [S9].", [cite(1077), { law: "نظام العمل", article: "غير معلوم", as_written: "أحكام المكافأة" }, { law: "", article: 5, as_written: "المادة الخامسة" }]));
  assert.equal(run.status, "running", `${run.error_code}: ${run.error_message}`);
  const fix = p.sent.at(-1)!.body.correction as { unconfirmed: string[]; rows: string[]; markers: string[] };
  assert.deepEqual(fix.unconfirmed, ["المادة 1077 من نظام العمل"]);
  assert.deepEqual(fix.markers, ["S9"]);
  assert.equal(fix.rows.length, 2);
  assert.match(fix.rows[0], /نظام العمل.*غير معلوم.*أحكام المكافأة/);
  assert.match(fix.rows[1], /بلا اسم نظام.*5.*المادة الخامسة/);
  await p.answer(memo(GOOD, [cite(77)]));
  assert.equal(run.status, "succeeded");
  assert.equal(p.sent.length, calls + 1);
});

test("a malformed row alone is corrected too, and a text confirmed by its marker needs nothing", async () => {
  const p = platform();
  await STEPS[1][1](p);
  const run = await p.answer(memo(GOOD, [cite(77), { law: "نظام العمل", article: "", as_written: "نظام العمل" }]));
  assert.equal(run.status, "running", `${run.error_code}`);
  const fix = p.sent.at(-1)!.body.correction as { unconfirmed: string[]; rows: string[] };
  assert.deepEqual([fix.unconfirmed.length, fix.rows.length], [0, 1]);
});

test("a second wrong answer refuses the run with its own cause, and the first one delivered twice is not the second", async () => {
  const p = platform();
  await STEPS[1][1](p);
  const wrong = memo("تنص المادة 1077 من نظام العمل على التعويض [S1].");
  const run = await p.answer(wrong);
  const calls = p.sent.length;
  await p.answer(wrong);
  assert.deepEqual([run.status, p.sent.length], ["running", calls], "n8n may deliver one answer twice");
  await p.answer(memo(GOOD, [{ law: "نظام العمل", article: "غير معلوم", as_written: "" }]));
  assert.deepEqual([run.status, run.error_code], ["failed", "citation_malformed"]);
  assert.equal(p.sent.length, calls, "never a third");
});

test("an article struck out is no loss where the answer still stands on an article's own text", async () => {
  for (const [, open, write] of STEPS) {
    const p = platform();
    await open(p);
    const run = await p.answer(write("تنص المادة 231 من اللائحة التنفيذية لنظام الخدمة المدنية على التعويض [S1]."));
    assert.equal(run.status, "running", `${run.error_code}`);
    await p.answer(write("يستحق العامل التعويض عن إنهاء عقده بلا سبب مشروع [S1]."));
    assert.equal(run.status, "succeeded", `${run.error_code}: ${run.error_message}`);
    const { citation_check: checks } = run.output as { citation_check: Array<Record<string, unknown>> };
    assert.deepEqual(checks.map((c) => [c.article, c.origin]), [[231, "removed"]]);
  }
});

test("a section that cited nothing before its edit may cite nothing after a wrong name is struck out of it", async () => {
  const p = platform();
  await STEPS[1][1](p);
  await p.answer(memo(GOOD));
  await p.start({ phase: "section", ...FRAME, section_index: 0, instruction: "اختصر القسم" });
  const facts = (body: string) => ({ heading: "الوقائع", body, cited: [] });
  const run = await p.answer(facts("عمل المدعي لدى الشركة وفق المادة 231 من اللائحة التنفيذية لنظام الخدمة المدنية."));
  assert.equal(run.status, "running", `${run.error_code}`);
  await p.answer(facts("عمل المدعي لدى الشركة."));
  assert.equal(run.status, "succeeded", `${run.error_code}: ${run.error_message}`);
});

test("a second answer that only struck its articles out is refused: a memo with no law behind it is not the memo asked for", async () => {
  const p = platform([1, 2].map((n) => ({ kind: "principle", id: `p-${n}`, title: `مجموعة الأحكام القضائية — المبدأ رقم ${n}` })));
  await STEPS[1][1](p);
  const run = await p.answer(memo("تنص المادة 419 من [....] على الإصلاح، والمادة 421 من [....] على إنقاص الأجرة [S1].", [{ law: "[....]", article: 419, as_written: "" }, { law: "[....]", article: 421, as_written: "" }]));
  assert.equal(run.status, "running", `${run.error_code}: ${run.error_message}`);
  await p.answer(memo("يلتزم المؤجر بالإصلاح، وللمستأجر إنقاص الأجرة [S1]."));
  assert.deepEqual([run.status, run.error_code], ["failed", "citation_invented"]);
});

test("refused at once, with today's cause: no time left, not taken by n8n, no route's means, texts not kept, too many references", async () => {
  const wrong = memo("تنص المادة 1077 من نظام العمل على التعويض [S1]."), malformed = memo(GOOD, [{ law: "نظام العمل", article: "غير معلوم", as_written: "" }]);
  for (const over of [{ mins: 3 }, { n8n: "down" }, { plain: true as const }]) {
    for (const [out, code] of [[wrong, "citation_invented"], [malformed, "citation_malformed"]] as const) {
      const p = platform();
      await STEPS[1][1](p);
      const run = await p.answer(out, over);
      assert.deepEqual([run.status, run.error_code], ["failed", code], JSON.stringify(over));
    }
  }
  const old = platform();
  await STEPS[1][1](old);
  old.runs.at(-1)!.source_ids = FOUND.map; // a run sent before the texts were kept
  assert.equal((await old.answer(wrong)).error_code, "citation_invented");
  const many = platform();
  await STEPS[1][1](many);
  const run = await many.answer(memo(GOOD, [...Array.from({ length: 31 }, (_, i) => cite(i + 100)), { law: "", article: 5, as_written: "س" }]));
  assert.deepEqual([run.status, run.error_code], ["failed", "citation_limit"]);
});

test("an analysis made from the client's files is corrected without them: they are read once", async () => {
  const p = platform();
  await p.start({ phase: "issues", ...FRAME, facts: "", facts_in_files: true }, { fileIds: ["file-1"] });
  const run = await p.answer(analysis("تنص المادة 1077 من نظام العمل على التعويض [S1]."));
  assert.equal(run.status, "running", `${run.error_code}`);
  assert.deepEqual(p.sent.at(-1)!.body.files, []);
});

test("the texts kept for the second try never reach the user", async () => {
  const p = platform();
  await p.start({ phase: "issues", ...FRAME });
  const run = await p.answer(analysis(GOOD));
  assert.equal(run.status, "succeeded", `${run.error_code}`);
  assert.doesNotMatch(JSON.stringify([run.output, run.citations]), /متن 1|given/);
});
