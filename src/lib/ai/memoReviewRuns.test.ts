/**
 * «مراجعة المذكرة فقرة فقرة» through the real start and callback of a run (runCore): who may, what is charged,
 * searched, sent, stored and withheld. And the one-run review beside it, as it was.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/memoReviewRuns.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { callbackWith, startRunWith } from "./runCore.ts";
import { AI_TOOLS } from "./tools.ts";
import { MEMO_EDITS_MAX, MEMO_REVIEW_COPY } from "./memoReview.ts";
import { memoReviewWith } from "./memoReviewRead.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { fakeLibrary, LAWS, ARTICLES } from "./citationGate.test-helper.ts";

type Row = Record<string, unknown> & { id: string; status: string; output?: Record<string, unknown>; citations?: Array<{ sid: string }> };
const USER = "00000000-0000-4000-8000-0000000000aa";
const LINES = [
  "صاحب الفضيلة رئيس الدائرة العمالية وفقه الله",
  "الوقائع: عمل موكلي لدى المدعى عليها خمس سنوات ثم أُنهي عقده دون سبب مشروع ولم تُصرف مستحقاته حتى تاريخه.",
  "وحيث إن الإنهاء وقع بلا سبب مشروع، فإنه يستحق التعويض وفق المادة 77 من نظام العمل.",
  "الطلبات: إلزام المدعى عليها بالتعويض ومكافأة نهاية الخدمة.",
];
const FRAME = { client_capacity: "المدعي", court: "المحكمة العمالية", case_type: "عمالي" };
const REVIEW = { stage: "review", ...FRAME, text: LINES.join("\n") };
const EDIT = { stage: "edit", paragraph: LINES[2], before: LINES[1], after: LINES[3] };
const art = (n: number) => ({ kind: "article" as const, id: `labor__art-${n}`, title: `نظام العمل — المادة ${n}`, url: `/laws/labor#${n}`, text: `نص المادة ${n}` });

function platform({ staffRole = "super_admin", userType = "admin", denied = false, writerFails = false }: { staffRole?: string; userType?: string; denied?: boolean; writerFails?: boolean } = {}) {
  const runs: Row[] = [];
  const limits: unknown[] = [];
  const sent: Array<{ path: string; body: Record<string, unknown> & { input: Record<string, unknown>; files: unknown[]; sources: Array<{ sid: string; title: string }> } }> = [];
  const searched: string[] = [];
  const asked: string[] = [];
  let library = [art(77), art(80)];
  const { client } = fakeDb((q: FakeQuery) => {
    const eq = Object.fromEntries(q.filters.filter(([k]) => k === "eq").map(([, c, v]) => [c, v]));
    const p = q.payload as Record<string, unknown>;
    if (q.table === "ai_start_run") {
      limits.push(p.p_daily_limit);
      const row: Row = { id: randomUUID(), status: "running", class: "job", user_id: p.p_user, tool: p.p_tool, price_points: p.p_price, conversation_id: p.p_conversation, input: p.p_input as never, file_ids: p.p_file_ids ?? [], source_ids: {} };
      runs.push(row);
      return { data: [{ run_id: row.id, created: true, status: "running", charged: false, charged_points: 0 }] };
    }
    if (q.table === "ai_fail_run") {
      Object.assign(runs.find((r) => r.id === p.p_run_id || r.id === p.p_run) ?? {}, { status: "failed", error_code: p.p_code, error_message: p.p_message });
      return { data: true };
    }
    if (q.table === "platform_settings") return { data: { value: { "brief-check": { mode: "live", daily_limit: 5 } } } };
    if (q.table === "platform_staff") return { data: staffRole ? { staff_role: staffRole } : null };
    if (q.table !== "ai_runs") return { data: null };
    const match = runs.filter((r) => Object.entries(eq).every(([c, v]) => r[c] === v) && q.filters.every(([k, c, v]) => k !== "in" || (v as unknown[]).includes(r[c])));
    if (q.op === "update") {
      match.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(q.payload))));
      return { data: match.map((r) => ({ id: r.id })) };
    }
    return { data: eq.id ? (match[0] ?? null) : match };
  });
  const admin = Object.assign(client, { schema: fakeLibrary(LAWS, ARTICLES).schema, storage: { from: () => ({ download: async () => ({ data: null, error: {} }) }) } }) as never;
  const files = [{ id: "file-1", name: "المذكرة.pdf", mime: "application/pdf", bytes: 1, pages: 3, url: "https://x", url_expires_at: "" }];
  const deps = {
    callbackUrl: "https://nezamy.test/api/v1/ai/callback",
    libraryAccess: async (tool: string) => { asked.push(tool); return denied ? { status: 403, body: { error: "اشترك", code: "upgrade" } } : null; },
    verifiedProvider: async () => ({ ok: true }),
    officeLocked: async () => "open",
    n8n: async (call: { path: string; body: unknown }) => {
      const body = call.body as (typeof sent)[number]["body"];
      if (call.path === "nzamy-ai/lib-queries") {
        searched.push((body.input as { text: string }).text);
        return writerFails ? { kind: "failed", code: "timeout", detail: "slow" } : { kind: "result", result: { run_id: body.run_id, status: "succeeded", output: { queries: ["إنهاء العقد"] } } };
      }
      sent.push({ path: call.path, body });
      return { kind: "accepted" };
    },
    retrieve: async () => ({
      sources: library.map((a, i) => ({ sid: `S${i + 1}`, kind: a.kind, title: a.title, text: a.text })),
      map: Object.fromEntries(library.map(({ text: _text, ...a }, i) => { void _text; return [`S${i + 1}`, a]; })),
    }),
    resolveFiles: async (_u: string, ids: unknown) => ({ ok: true, files: files.filter((f) => (ids as string[]).includes(f.id)), pages: 3 }),
  } as never;
  let conversationId: string | undefined;
  async function start(input: Record<string, unknown>, more: Record<string, unknown> = {}) {
    const r = await startRunWith(admin, deps, { userId: USER, userType, practiceKind: userType === "lawyer" ? "lawyer" : null, displayName: null } as never, {
      tool: "brief-check", input: { path: "paragraphs", ...input }, idempotencyKey: randomUUID(), ...(conversationId ? { conversationId } : {}), ...more,
    });
    if (typeof r.body.conversationId === "string") conversationId = r.body.conversationId;
    return { ...r, run: runs.at(-1)!, pkg: sent.at(-1)?.body };
  }
  async function finish(output: Record<string, unknown>) {
    const run = runs.at(-1)!;
    await callbackWith(admin, { run_id: run.id, status: "succeeded", output, citations: [] });
    return run;
  }
  const open = (user = USER) => memoReviewWith(admin, user, String(conversationId));
  return { open, runs, limits, sent, searched, asked, start, finish, find: (...list: ReturnType<typeof art>[]) => { library = list; }, fresh: () => { conversationId = undefined; } };
}

const note = (f: Record<string, unknown>) => ({ paragraph: 3, quote: "يستحق التعويض", severity: "high", title: "سند ناقص", why: "لا يكفي", basis: ["S1"], replacement: "يستحق تعويضاً عادلاً", ...f });
type MemoView = Exclude<Awaited<ReturnType<typeof memoReviewWith>>["body"], { error: string }>;
type Note = { action: string; text: string; withheld?: string; basis: string[]; doubtful?: string[] };
async function reviewed(...notes: unknown[]) {
  const p = platform();
  await p.start(REVIEW);
  const run = await p.finish({ summary: "خلاصة المراجعة", findings: notes });
  assert.equal(run.status, "succeeded", `${run.error_code} ${run.error_message}`);
  return { ...p, run, notes: run.output!.findings as Note[] };
}

test("a file: read, then reviewed from the text he confirmed, for one price", async () => {
  const p = platform();
  const read = await p.start({ stage: "read", ...FRAME }, { fileIds: ["file-1"] });
  assert.equal(read.status, 202, JSON.stringify(read.body));
  assert.equal(read.run.price_points, 200);
  assert.equal(p.sent[0].path, "nzamy-ai/brief-check-stages");
  assert.equal(p.sent[0].body.files.length, 1);
  assert.deepEqual(p.searched, [], "reading searches nothing");
  assert.deepEqual(p.asked, ["brief-check"], "and asks the library's gate before the price");
  const kept = await p.finish({ paragraphs: LINES, unreadable: [] });
  assert.deepEqual(kept.output, { path: "paragraphs", stage: "read", paragraphs: LINES, unreadable: [] });

  const text = LINES.join("\n").replace("خمس سنوات", "ست سنوات");
  const review = await p.start({ ...REVIEW, text });
  assert.equal(review.status, 202, JSON.stringify(review.body));
  assert.equal(review.run.price_points, 0);
  assert.equal(review.run.conversation_id, read.run.conversation_id);
  assert.deepEqual(review.pkg!.files, []);
  assert.ok((review.pkg!.input.paragraphs as string[])[1].includes("ست سنوات"));
  assert.match(String(p.searched[0]), /^المادة 77 من نظام العمل/);
  assert.deepEqual(review.pkg!.sources.map((s) => s.sid), ["S1", "S2"]);
});

test("a pasted memo pays with its review, and its edits are free", async () => {
  const p = platform();
  const first = await p.start(REVIEW);
  assert.equal(first.status, 202, JSON.stringify(first.body));
  assert.equal(first.run.price_points, 200);
  assert.equal((await p.start({ ...EDIT, way: "formal" })).status, 409, "not before the review is there");
  await p.finish({ summary: "خلاصة", findings: [] });
  assert.equal((await p.start(REVIEW)).body.error, MEMO_REVIEW_COPY.again);
  const searches = p.searched.length;
  const edit = await p.start({ ...EDIT, way: "formal", client_capacity: "غيره" });
  assert.equal(edit.status, 202, JSON.stringify(edit.body));
  assert.equal(edit.run.price_points, 0);
  assert.equal(edit.pkg!.input.client_capacity, "المدعي");
  assert.equal(p.searched.length, searches, "rewording searches nothing");
  await p.finish({ text: "نص أقوم", note: "" });
  await p.start({ ...EDIT, way: "basis" });
  assert.equal(p.searched.length, searches + 1);
});

test("the articles of the memo are read from its text and checked in the library", async () => {
  const { run } = await reviewed();
  assert.deepEqual((run.output!.citation_check as Array<{ article: number; status: string }>).map((c) => [c.article, c.status]), [[77, "ok"]]);
  assert.equal(run.output!.summary, "خلاصة المراجعة");
});

test("a note keeps the basis it was sent, and the run cites it", async () => {
  const { run, notes } = await reviewed(note({ basis: ["S1", "S9"] }), note({ basis: ["S7"] }));
  assert.deepEqual(notes.map((n) => n.basis), [["S1"], []]);
  assert.deepEqual(run.citations!.map((c) => c.sid), ["S1"]);
});

test("a wording may name an article of the memo or of the texts sent, and no other", async () => {
  const { notes } = await reviewed(
    note({ replacement: "يستحق التعويض وفق المادة 77 من نظام العمل" }),
    note({ replacement: "يستحق التعويض وفق المادة 80 من نظام العمل" }),
    note({ replacement: "يستحق التعويض وفق المادة 74 من نظام العمل" }),
    note({ replacement: "يستحق التعويض وفق المادة 999 من نظام العمل" }),
    note({ replacement: "يستحق التعويض وفق المادة 81" }),
  );
  assert.deepEqual(notes.map((n) => [n.action, n.withheld ?? null]), [["replace", null], ["replace", null], ["none", "basis"], ["none", "basis"], ["none", "basis"]]);
});

test("a note that speaks of an article nobody sent says so", async () => {
  const { notes, run } = await reviewed(note({ why: "والصحيح المادة 74 من نظام العمل" }), note({}));
  assert.equal(notes[0].action, "replace");
  assert.equal(notes[0].doubtful?.length, 1);
  assert.match(notes[0].doubtful![0], /74/);
  assert.equal(notes[1].doubtful, undefined);
  assert.equal(run.output!.doubtful, undefined);
});

test("a wording that carries the model's own words is never put in the memo", async () => {
  const { notes } = await reviewed(note({ replacement: "<thinking>يستحق</thinking> تعويضاً" }));
  assert.deepEqual([notes[0].action, notes[0].withheld, notes[0].text], ["none", "purity", ""]);
});

test("a rewritten paragraph with an article from memory is refused, and costs nothing", async () => {
  const p = await reviewed();
  await p.start({ ...EDIT, way: "basis" });
  const bad = await p.finish({ text: "يستحق التعويض وفق المادة 74 من نظام العمل", note: "", basis: ["S1"] });
  assert.equal(bad.status, "failed");
  assert.equal(bad.error_code, "citation_invented");
  await p.start({ ...EDIT, way: "basis" });
  const good = await p.finish({ text: "يستحق التعويض وفق المادة 80 من نظام العمل", note: "", basis: ["S2"] });
  assert.equal(good.status, "succeeded", `${good.error_code}`);
  assert.deepEqual(good.citations!.map((c) => c.sid), ["S2"]);
});

test("a search that broke down fails the review; a library that holds nothing does not", async () => {
  const broken = platform({ writerFails: true });
  broken.find();
  const r = await broken.start(REVIEW);
  assert.equal(r.status, 422);
  assert.equal(r.run.status, "failed");
  const empty = platform();
  empty.find();
  assert.equal((await empty.start(REVIEW)).status, 202);
  const run = await empty.finish({ summary: "خلاصة", findings: [note({})] });
  assert.equal(run.status, "succeeded", `${run.error_code}`);
  assert.deepEqual((run.output!.findings as Note[])[0].basis, []);
});

test("the page opens a memo where it stopped, for its owner alone", async () => {
  const p = platform();
  await p.start({ stage: "read", ...FRAME }, { fileIds: ["file-1"] });
  const reading = (await p.open()).body as MemoView;
  assert.deepEqual([reading.running?.stage, reading.read, reading.review], ["read", null, null]);
  assert.equal(reading.case.client_capacity, "المدعي");
  await p.finish({ paragraphs: LINES, unreadable: ["الختم"] });
  assert.deepEqual(((await p.open()).body as MemoView).read, { paragraphs: LINES, unreadable: ["الختم"] });
  await p.start(REVIEW);
  const reviewRun = await p.finish({ summary: "خلاصة", findings: [note({})] });
  await p.start({ ...EDIT, way: "formal" });
  await p.finish({ text: "نص أقوم", note: "" });
  const view = (await p.open()).body as MemoView;
  assert.equal(view.running, null);
  assert.equal(view.review!.runId, reviewRun.id);
  assert.deepEqual(view.review!.paragraphs, LINES);
  assert.equal((view.review!.output.findings as unknown[]).length, 1);
  assert.deepEqual(view.review!.citations.map((c) => (c as { sid: string }).sid), ["S1"]);
  assert.equal(view.editsLeft, MEMO_EDITS_MAX - 1);
  assert.deepEqual([view.edit?.runId, view.edit?.paragraph, view.edit?.text], [p.runs.at(-1)!.id, LINES[2], "نص أقوم"], "a rewriting he has not answered outlives a reload");
  assert.equal((await p.open("00000000-0000-4000-8000-0000000000bb")).status, 404);
});

test("nobody but the super admin sends a stage, though the tool itself is open", async () => {
  for (const who of [{ userType: "lawyer" }, { userType: "firm" }, { staffRole: "operations" }, { staffRole: "" }]) {
    for (const input of [REVIEW, { stage: "read", ...FRAME }]) {
      const p = platform(who);
      const r = await p.start(input, input === REVIEW ? {} : { fileIds: ["file-1"] });
      assert.equal(r.status, 423, `${JSON.stringify(who)}: ${JSON.stringify(r.body)}`);
      assert.equal(p.runs.length, 0, "before any charge");
      assert.equal(p.sent.length, 0);
    }
  }
});

test("an account the library refuses is refused before the price, whichever stage it starts with", async () => {
  const p = platform({ denied: true });
  assert.equal((await p.start(REVIEW)).status, 403);
  assert.equal((await p.start({ stage: "read", ...FRAME }, { fileIds: ["file-1"] })).status, 403);
  assert.equal(p.runs.length, 0);
});

test("the day's limit is raised for the stages alone", async () => {
  const p = platform();
  await p.start(REVIEW);
  assert.ok(Number(p.limits[0]) > 5);
  const lawyer = platform({ userType: "lawyer" });
  await lawyer.start({ path: undefined, client_capacity: "المدعي" }, { fileIds: ["file-1"] });
  assert.deepEqual(lawyer.limits, [5]);
  assert.equal(AI_TOOLS["brief-check"].runsPerUse, undefined);
});

test("the one-run review is as it was: its workflow, no library, its price each time", async () => {
  const p = platform({ userType: "lawyer", denied: true });
  const r = await p.start({ path: undefined, client_capacity: "المدعي" }, { fileIds: ["file-1"] });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  assert.equal(p.sent[0].path, "nzamy-ai/brief-check");
  assert.deepEqual([p.searched.length, p.asked.length, r.run.price_points, r.run.conversation_id ?? null], [0, 0, 200, null]);
  const run = await p.finish({ summary: "خلاصة", findings: [{ severity: "high", location: "الصفحة ٢", issue: "نقص", fix: "أضف" }], citation_passages: ["المادة 77 من نظام العمل"], cited: [] });
  assert.equal(run.status, "succeeded");
  assert.match(String(run.output!.summary), /^خلاصة\nتعذّرت القراءة النصية/);
  assert.deepEqual((run.output!.citation_check as Array<{ article: number }>).map((c) => c.article), [77]);
});
