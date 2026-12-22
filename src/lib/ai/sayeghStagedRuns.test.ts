/**
 * «الصائغ المرحلي» through the real start and callback of a run (runCore), stage by stage:
 * what is charged, searched, sent to the workflow, stored and refused.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sayeghStagedRuns.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { callbackWith, startRunWith } from "./runCore.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { fakeLibrary, LAWS, ARTICLES } from "./citationGate.test-helper.ts";
import { openSealedTexts, sealText } from "./sealedTexts.ts";
import type { Retrieved } from "./retrieval.ts";

type Row = Record<string, unknown> & { id: string; status: string };
const USER = "00000000-0000-4000-8000-0000000000aa";
const KEY = "test-key-not-a-secret";
const FACTS = "عمل سالم لدى الشركة خمس سنوات ثم أُنهي عقده بلا سبب ولم تُصرف مكافأته.";
const art = (n: number, text = `نص المادة ${n}`) => ({ kind: "article" as const, id: `labor__art-${n}`, title: `نظام العمل — المادة ${n}`, url: `/laws/labor#${n}`, text });
const found = (...list: ReturnType<typeof art>[]): Retrieved => ({
  sources: list.map((a, i) => ({ sid: `S${i + 1}`, kind: a.kind, title: a.title, text: a.text })),
  map: Object.fromEntries(list.map(({ text: _t, ...a }, i) => [`S${i + 1}`, a])),
});

function platform() {
  const runs: Row[] = [];
  const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
  const searched: string[] = [];
  const fills: Row[] = [];
  let library = found(art(74), art(77), art(80));
  const { client } = fakeDb((q: FakeQuery) => {
    const eq = Object.fromEntries(q.filters.filter(([k]) => k === "eq").map(([, c, v]) => [c, v]));
    if (q.table === "ai_start_run") {
      const p = q.payload as Record<string, unknown>;
      const row: Row = { id: randomUUID(), status: "running", class: "job", user_id: p.p_user, tool: p.p_tool, price_points: p.p_price, conversation_id: p.p_conversation, input: p.p_input, file_ids: p.p_file_ids, source_ids: {}, output: null, daily: p.p_daily_limit };
      runs.push(row);
      return { data: [{ run_id: row.id, created: true, status: "running", charged: false, charged_points: 0 }] };
    }
    if (q.table === "ai_fail_run") {
      const p = q.payload as Record<string, unknown>;
      const row = runs.find((r) => r.id === p.p_run_id || r.id === p.p_run);
      Object.assign(row ?? {}, { status: "failed", error_code: p.p_code, error_message: p.p_message });
      return { data: true };
    }
    if (q.table === "ai_run_blank_fills") return broken.fills ? { error: { code: "57014" } } : { data: fills.filter((f) => f.user_id === eq.user_id) };
    if (q.table !== "ai_runs") return q.table === "platform_staff" ? { data: { staff_role: "super_admin" } } : { data: null };
    const match = runs.filter((r) => Object.entries(eq).every(([c, v]) => r[c] === v) && q.filters.every(([k, c, v]) => k !== "in" || (v as unknown[]).includes(r[c])));
    if (q.op === "update") {
      match.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(q.payload))));
      return { data: match.map((r) => ({ id: r.id })) };
    }
    return { data: eq.id ? (match[0] ?? null) : match };
  });
  const admin = Object.assign(client, { schema: fakeLibrary(LAWS, ARTICLES).schema, storage: { from: () => ({ download: async () => ({ data: null, error: {} }) }) } }) as never;
  const files = [{ id: "file-1", name: "الحكم.pdf", mime: "application/pdf", bytes: 1, pages: 3, url: "https://x", url_expires_at: "" }];
  const deps = {
    callbackUrl: "https://nezamy.test/api/v1/ai/callback",
    libraryAccess: async () => null,
    n8n: async (call: { path: string; body: unknown }) => {
      const body = call.body as Record<string, unknown>;
      if (call.path === "nzamy-ai/lib-queries") {
        searched.push((body.input as { text: string }).text);
        return { kind: "result", result: { run_id: body.run_id, status: "succeeded", output: { queries: ["إنهاء العقد"] } } };
      }
      sent.push({ path: call.path, body });
      return { kind: "accepted" };
    },
    retrieve: async () => library,
    resolveFiles: async (_u: string, ids: unknown) => ({ ok: true, files: files.filter((f) => (ids as string[]).includes(f.id)), pages: 3 }),
    openTexts: (tokens: unknown, user: string) => openSealedTexts(tokens, user, KEY),
  } as never;
  const conversationId = { now: undefined as string | undefined };
  const broken = { fills: false };
  async function start(input: Record<string, unknown>, more: Record<string, unknown> = {}) {
    const r = await startRunWith(admin, deps, { userId: USER, userType: "admin", practiceKind: null, displayName: null } as never, {
      tool: "sayegh-v2", input: { path: "staged", ...input }, idempotencyKey: randomUUID(), ...(conversationId.now ? { conversationId: conversationId.now } : {}), ...more,
    });
    if (typeof r.body.conversationId === "string") conversationId.now = r.body.conversationId;
    return { ...r, run: runs.at(-1)!, pkg: sent.at(-1)?.body as Record<string, unknown> & { input: Record<string, unknown>; sources: Array<{ sid: string; title: string; text: string; kind: string }>; prior?: Record<string, unknown> } };
  }
  async function finish(output: Record<string, unknown>, citations: string[] = []) {
    const run = runs.at(-1)!;
    await callbackWith(admin, { run_id: run.id, status: "succeeded", output, citations });
    return run;
  }
  return { runs, fills, broken, sent, searched, start, finish, conversationId, find: (r: Retrieved) => { library = r; } };
}

const CASE = { kind: "appeal", client_role: "plaintiff", branch: "عمالي", facts: FACTS };
const ANALYSIS = {
  facts_summary: "عمل خمس سنوات ثم أُنهي عقده.", issues: [{ title: "سبب الإنهاء", detail: "لم يُذكر" }],
  defenses: [{ title: "الإنهاء غير مشروع", basis: "لا سبب مشروعاً [S2]", issue: 1 }, { title: "لا إشعار", basis: "بلا إشعار [S3]", issue: 1 }],
  requests: ["التعويض"], missing: ["تاريخ الإنهاء"], cited: [],
};
const APPROVED = { issues: ANALYSIS.issues, defenses: [ANALYSIS.defenses[1], ANALYSIS.defenses[0]], requests: ["التعويض"] };
const memo = (body: string, title = "لائحة اعتراضية") => ({ title, sections: [{ heading: "الوقائع", body: "عمل خمس سنوات." }, { heading: "الوجه الأول", body }], requests: ["التعويض"], cited: [] });

async function toWrite(p: ReturnType<typeof platform>) {
  await p.start({ stage: "issues", ...CASE });
  await p.finish(ANALYSIS, ["S2", "S3"]);
  p.find(found(art(80), art(81), art(5)));
  await p.start({ stage: "sources", ...APPROVED });
  await p.finish({ lawyer_notes: { sources: { uses: [{ sid: "S1", defenses: [1], why: "الإشعار" }], missing: [{ what: "المادة 999 من نظام العمل", defense: 1 }] } } });
}

test("one price for the memo, paid with its first stage; the stages after it are free", async () => {
  const p = platform();
  const first = await p.start({ stage: "issues", ...CASE });
  assert.equal(first.status, 202, JSON.stringify(first.body));
  assert.equal(first.run.price_points, 800);
  assert.equal(p.sent[0].path, "nzamy-ai/legal-drafter-stages");
  assert.equal(p.searched[0], FACTS, "the analysis is searched from the facts");
  const early = await p.start({ stage: "sources", ...APPROVED });
  assert.equal(early.status, 409, "not before the analysis is done");
  assert.equal((await p.finish(ANALYSIS, ["S2", "S3"])).status, "succeeded");
  const second = await p.start({ stage: "sources", ...APPROVED });
  assert.equal(second.status, 202);
  assert.equal(second.run.price_points, 0);
  assert.equal(second.run.conversation_id, first.run.conversation_id);
});

test("the approved defences keep their texts, first and in his order; the new search follows, and no text is sent twice", async () => {
  const p = platform();
  await p.start({ stage: "issues", ...CASE });
  await p.finish(ANALYSIS, ["S2", "S3"]);
  p.find(found(art(80), art(81), art(5)));
  // 22 Dec 2026: an issue that a law does not apply led the search to that law.
  const { pkg, run } = await p.start({ stage: "sources", ...APPROVED, issues: [...APPROVED.issues, { title: "عدم انطباق نظام التجارة الإلكترونية", detail: "" }] });
  const words = String((run.input as { search_text?: unknown }).search_text);
  assert.ok(words.includes(APPROVED.issues[0].title) && !/التجارة/.test(words), words);
  assert.deepEqual(pkg.sources.map((s) => [s.sid, s.title]), [["S1", "نظام العمل — المادة 80"], ["S2", "نظام العمل — المادة 77"], ["S3", "نظام العمل — المادة 81"], ["S4", "نظام العمل — المادة 5"]]);
  assert.deepEqual((pkg.input.defenses as Array<{ basis: string }>).map((d) => d.basis), ["بلا إشعار [S1]", "لا سبب مشروعاً [S2]"]);
  assert.ok(!/\[S/.test(p.searched[1]));
  const done = await p.finish({ lawyer_notes: { sources: { uses: [], missing: [{ what: "المادة 999 من نظام العمل", defense: 1 }] } } });
  assert.equal(done.status, "succeeded", `${done.error_code} ${done.error_message}: a missing text is what the stage is asked for`);
  assert.equal(run.status, "succeeded");
});

test("the memo is written from the approved texts and his own, with no new search and no files read again", async () => {
  const p = platform();
  await toWrite(p);
  const searches = p.searched.length;
  const { pkg, run } = await p.start({ stage: "write", dropped_sids: ["S3"], own_texts: [{ title: "تعميم الوزارة", text: "يلتزم صاحب العمل بالصرف خلال أسبوع." }] });
  assert.equal(p.searched.length, searches);
  assert.deepEqual(pkg.sources.map((s) => s.sid), ["S1", "S2", "S4", "S101"]);
  assert.equal(pkg.sources[0].text, "نص المادة 80");
  assert.equal(pkg.sources[3].text, "يلتزم صاحب العمل بالصرف خلال أسبوع.");
  assert.deepEqual(Object.keys(run.source_ids as object), ["S1", "S2", "S4", "S101"], "its own citations are read from its own row");
  assert.ok(!JSON.stringify(run.source_ids).includes("نص المادة"), "the texts are kept once, on the approved search");
  const done = await p.finish(memo("نص [S1] و[S101]"), ["S1", "S101"]);
  assert.equal(done.status, "succeeded", `${done.error_code}`);
  assert.deepEqual((done.citations as Array<{ sid: string }>).map((c) => c.sid), ["S1", "S101"]);
  assert.ok(!JSON.stringify(done.citations).includes("نص المادة"));
  assert.equal((done.output as { pipeline: string }).pipeline, "v2", "the memo's page, its blanks and its Word file read it as the integrated one");
});

test("a memo that cites a removed text, or nothing at all, is not delivered", async () => {
  const p = platform();
  await toWrite(p);
  await p.start({ stage: "write", dropped_sids: ["S3"], own_texts: [] });
  assert.equal((await p.finish(memo("نص [S3]"), ["S3"])).error_code, "citation_invented");
  const again = await p.start({ stage: "write", dropped_sids: [], own_texts: [] });
  assert.equal(again.status, 202, "a stage that failed is simply started again");
  assert.equal(again.run.price_points, 0);
  assert.equal((await p.finish(memo("بلا سند"))).error_code, "ungrounded");
});

test("an article only the adversary named never passes into the memo as the client's own", async () => {
  const p = platform();
  await toWrite(p);
  await p.start({ stage: "write", dropped_sids: [], own_texts: [] });
  await p.finish(memo("نص [S1]"), ["S1"]);
  await p.start({ stage: "extraction" });
  assert.equal((await p.finish({ lawyer_notes: { extraction: { items: [{ sid: "S1", law: "نظام العمل", article: 80, verbatim: "نص المادة 80", supports: "الوجه الأول", verified: true }, { sid: "S2", law: "نظام العمل", article: 77, verbatim: "نص المادة 77", supports: "الوجه الأول", verified: true }], gaps: ["المادة 81 من نظام العمل"], conflicts: [] } } })).status, "succeeded");
  const token = sealText({ ...art(5), sent: "نظام العمل — المادة 5 (مادة ملغاة)" }, USER, KEY)!;
  const adversary = await p.start({ stage: "adversary", dropped_items: [1], gap_texts: [], library_texts: [token] });
  assert.equal(adversary.status, 202, JSON.stringify(adversary.body));
  assert.deepEqual([adversary.pkg.sources.at(-1)!.sid, adversary.pkg.sources.at(-1)!.title], ["S201", "نظام العمل — المادة 5 (مادة ملغاة)"]);
  assert.equal((adversary.pkg.prior!.memo as { title: string }).title, "لائحة اعتراضية");
  assert.deepEqual((adversary.pkg.prior!.extraction as { items: Array<{ article: number }> }).items.map((x) => x.article), [80], "a text he set aside does not reach the adversary");
  const finding = "الوجه الأول ضعيف، وتنظمه المادة 998 من نظام العمل";
  assert.equal((await p.finish({ lawyer_notes: { adversary: { verdict: "تحتاج عملاً", findings: [{ severity: "high", where: "الوجه الأول", issue: finding, suggestion: "" }] } } })).status, "succeeded");
  const undecided = await p.start({ stage: "refine", decisions: [] });
  assert.equal(undecided.status, 409);
  const refine = await p.start({ stage: "refine", decisions: [{ n: 0, accept: true, reason: "" }] });
  assert.equal((refine.pkg.prior!.accepted as Array<{ issue: string }>)[0].issue, finding);
  assert.ok(!JSON.stringify(refine.run.input).includes("المادة 998"));
  const refused = await p.finish({ ...memo("استناداً إلى المادة 998 من نظام العمل [S1]"), lawyer_notes: { refine: { changes: [] } } }, ["S1"]);
  assert.equal(refused.error_code, "citation_invented");
});

test("the Najiz copy is written from the memo with its blanks as he filled them", async () => {
  const p = platform();
  await toWrite(p);
  await p.start({ stage: "write", dropped_sids: [], own_texts: [] });
  await p.finish(memo("نص [S1]"), ["S1"]);
  await p.start({ stage: "extraction" });
  await p.finish({ lawyer_notes: { extraction: { items: [], gaps: [], conflicts: [] } } });
  await p.start({ stage: "adversary", dropped_items: [], gap_texts: [], library_texts: [] });
  await p.finish({ lawyer_notes: { adversary: { verdict: "سليمة", findings: [] } } });
  await p.start({ stage: "refine", decisions: [] });
  const refined = await p.finish({ ...memo("أُنهي العقد في [....] [S1]"), lawyer_notes: { refine: { changes: [] } } }, ["S1"]);
  assert.equal(refined.status, "succeeded", `${refined.error_code}`);
  p.broken.fills = true;
  assert.equal((await p.start({ stage: "najiz" })).status, 503, "never written from the blanks when his values cannot be read");
  p.broken.fills = false;
  p.fills.push({ id: "f", status: "", run_id: refined.id, user_id: USER, filled: { title: "لائحة اعتراضية", sections: [{ heading: "الوجه الأول", body: "أُنهي العقد في 1/2/1448 [S1]" }], requests: ["التعويض"] } });
  const { pkg, status } = await p.start({ stage: "najiz" });
  assert.equal(status, 202);
  assert.match(JSON.stringify(pkg.prior!.memo), /1\/2\/1448/);
  assert.ok(!JSON.stringify(refined.output).includes("1/2/1448"), "the stored memo stays as written");
});

test("a case read from its files: they are read once, and what the judgment cites stays the client's", async () => {
  const p = platform();
  const none = await p.start({ stage: "intake", kind: "appeal", client_role: "plaintiff" });
  assert.equal(none.status, 422, "the reading stage needs files");
  const read = await p.start({ stage: "intake", kind: "appeal", client_role: "plaintiff" }, { fileIds: ["file-1"] });
  assert.equal(read.status, 202, JSON.stringify(read.body));
  assert.equal((read.pkg.files as unknown[]).length, 1);
  assert.deepEqual(read.pkg.sources, []);
  const done = await p.finish({ lawyer_notes: { intake: { brief: "استند الحكم إلى المادة 997 من نظام العمل", facts: [], case_facts: FACTS, case: { plaintiff_name: "سالم" } } } });
  assert.equal(done.status, "succeeded", `${done.error_code}`);
  const issues = await p.start({ stage: "issues", ...CASE });
  assert.equal(issues.run.price_points, 0);
  assert.deepEqual(issues.pkg.files, []);
  assert.deepEqual(issues.run.file_ids, ["file-1"], "the check of the references still reads the client's own files");
  const analysed = await p.finish({ ...ANALYSIS, defenses: [{ title: "ردّ على الحكم", basis: "أخطأ الحكم في تطبيق المادة 997 من نظام العمل [S2]", issue: 1 }] }, ["S2"]);
  assert.equal(analysed.status, "succeeded", `${analysed.error_code}`);
  const other = await p.start({ stage: "issues", ...CASE, kind: "claim" });
  assert.equal(other.status, 409, "another kind of pleading is another memo");
});

test("the one-run path is as it was: no conversation, its own workflow and its own search", async () => {
  const p = platform();
  const r = await p.start({ path: undefined, kind: "appeal", client_role: "plaintiff", facts: FACTS });
  assert.equal(r.status, 202, JSON.stringify(r.body));
  assert.equal(p.sent[0].path, "nzamy-ai/legal-drafter-v2");
  assert.equal(r.run.conversation_id, null);
  assert.ok(!("conversationId" in r.body));
  assert.ok(!("prior" in p.sent[0].body));
  assert.deepEqual(Object.keys((r.run.source_ids as Record<string, object>).S1).sort(), ["id", "kind", "title", "url"], "its texts are not kept");
});
