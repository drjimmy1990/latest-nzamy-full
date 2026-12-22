/**
 * A round of «مفاوض العقود» through the real start and callback of a run (runCore): who may, what is charged,
 * searched, sent and stored. And the one-shot negotiator beside it, as it was.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/negotiationRuns.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { callbackWith, startRunWith } from "./runCore.ts";
import { AI_TOOLS } from "./tools.ts";
import { readNegotiation } from "./negotiationStore.ts";
import { BLANK_SHEET, NEGOTIATION_COPY, roundInput, ROUNDS_MAX, type Issue, type RoundIssue, type Sheet } from "../contracts/negotiation.ts";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { fakeLibrary, LAWS, ARTICLES } from "./citationGate.test-helper.ts";

type Row = Record<string, unknown> & { id: string; status: string; output?: Record<string, unknown>; citations?: Array<{ sid: string }> };
const USER = "00000000-0000-4000-8000-0000000000aa";
const SHEET_ID = "00000000-0000-4000-8000-00000000f001";
const issue = (id: string, more: Partial<Issue> = {}): Issue => ({
  id, title: `مسألة ${id}`, text: "يتحمل المورّد المسؤولية في حدود أتعاب شهر واحد، وغرامة التأخير 5% من القيمة", ours: "رفع السقف إلى أتعاب سنة", theirs: "", priority: "important", status: "open", owner: "", agreed_text: "", barred: false, ...more,
});
const SHEET: Sheet = { ...BLANK_SHEET, party: "العميل", other: "المورّد", contract_type: "خدمات", mandate: "لا أقل من أتعاب ستة أشهر", issues: [issue("a", { priority: "critical" }), issue("b", { barred: true })] };
const art = (n: number) => ({ kind: "article" as const, id: `labor__art-${n}`, title: `نظام العمل — المادة ${n}`, url: `/laws/labor#${n}`, text: `نص المادة ${n}` });

function platform({ staffRole = "super_admin", userType = "admin" }: { staffRole?: string; userType?: string } = {}) {
  const runs: Row[] = [];
  const limits: unknown[] = [];
  const sent: Array<{ path: string; body: Record<string, any> }> = [];
  const searched: string[] = [];
  const asked: string[] = [];
  const { client } = fakeDb((q: FakeQuery) => {
    const eq = Object.fromEntries(q.filters.filter(([k]) => k === "eq").map(([, c, v]) => [c, v]));
    const p = q.payload as Record<string, unknown>;
    if (q.table === "ai_start_run") {
      limits.push(p.p_daily_limit);
      const row: Row = { id: randomUUID(), status: "running", class: "job", user_id: p.p_user, tool: p.p_tool, price_points: p.p_price, conversation_id: p.p_conversation, input: p.p_input as never, file_ids: null, output: undefined, deadline_at: "2099-01-01", user_hidden_at: null };
      runs.push(row);
      return { data: [{ run_id: row.id, created: true, status: "running", charged: false, charged_points: 0 }] };
    }
    if (q.table === "ai_fail_run") {
      Object.assign(runs.find((r) => r.id === p.p_run_id || r.id === p.p_run) ?? {}, { status: "failed", error_code: p.p_code, error_message: p.p_message });
      return { data: true };
    }
    if (q.table === "contract_negotiations") return { data: eq.id === SHEET_ID && eq.user_id === USER ? [{ id: SHEET_ID, sheet: SHEET, rev: 1 }] : [] };
    if (q.table === "platform_settings") return { data: { value: { "contract-negotiator": { mode: "live", daily_limit: 5 } } } };
    if (q.table === "platform_staff") return { data: staffRole ? { staff_role: staffRole } : null };
    if (q.table !== "ai_runs") return { data: null };
    const match = runs.filter((r) => Object.entries(eq).every(([c, v]) => r[c] === v) && q.filters.every(([k, c, v]) => k !== "in" || (v as unknown[]).includes(r[c])));
    if (q.op === "update") {
      match.forEach((r) => Object.assign(r, JSON.parse(JSON.stringify(q.payload))));
      return { data: match.map((r) => ({ id: r.id })) };
    }
    return { data: eq.id ? (match[0] ?? null) : match };
  });
  const admin = Object.assign(client, { schema: fakeLibrary(LAWS, ARTICLES).schema }) as never;
  const library = [art(77), art(80)];
  const deps = {
    callbackUrl: "https://nezamy.test/api/v1/ai/callback",
    libraryAccess: async (tool: string) => { asked.push(tool); return null; },
    verifiedProvider: async () => ({ ok: true }),
    officeLocked: async () => "open",
    n8n: async (call: { path: string; body: unknown }) => {
      const body = call.body as Record<string, any>;
      if (call.path === "nzamy-ai/lib-queries") {
        searched.push(body.input.text);
        return { kind: "result", result: { run_id: body.run_id, status: "succeeded", output: { queries: ["تحديد المسؤولية"] } } };
      }
      sent.push({ path: call.path, body });
      return { kind: "accepted" };
    },
    retrieve: async () => ({
      sources: library.map((a, i) => ({ sid: `S${i + 1}`, kind: a.kind, title: a.title, text: a.text })),
      map: Object.fromEntries(library.map(({ text: _text, ...a }, i) => { void _text; return [`S${i + 1}`, a]; })),
    }),
  } as never;
  async function start(round: number, sheet = SHEET, more: Record<string, unknown> = {}) {
    const r = await startRunWith(admin, deps, { userId: USER, userType, practiceKind: userType === "lawyer" ? "lawyer" : null, displayName: null } as never, {
      tool: "contract-negotiator", input: roundInput(sheet, round, null), idempotencyKey: randomUUID(), conversationId: SHEET_ID, ...more,
    });
    return { ...r, run: runs.at(-1)!, pkg: sent.at(-1)?.body };
  }
  async function finish(output: Record<string, unknown>) {
    const run = runs.at(-1)!;
    await callbackWith(admin, { run_id: run.id, status: "succeeded", output, citations: [] });
    return run;
  }
  return { admin, runs, limits, sent, searched, asked, start, finish };
}
const limit = (wording: string) => ({ wording, effect: "أثره" });
const answer = (n: number, more: Record<string, unknown> = {}) => ({
  n, limits: { opening: limit("لا سقف للمسؤولية"), target: limit("سقف بأتعاب سنة"), fallback: limit("سقف بأتعاب ستة أشهر"), walk_away: limit("سقف بأتعاب شهر") },
  objections: [{ says: "السعر لا يحتمل", answer: "نستثني الغش والخطأ الجسيم" }], moved: "", basis: ["S1"], ...more,
});
const reply = (...issues: unknown[]) => ({ summary: "ابدأ بالسقف", issues, packages: [] });
const done = async (...issues: unknown[]) => {
  const p = platform();
  const started = await p.start(1);
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const run = await p.finish(reply(...issues));
  return { ...p, run, issues: (run.output?.issues ?? []) as RoundIssue[] };
};

test("the negotiation is paid with its first round, and the rounds after it are part of it", async () => {
  const p = platform();
  const first = await p.start(1);
  assert.equal(first.status, 202, JSON.stringify(first.body));
  assert.deepEqual([first.run.price_points, first.run.conversation_id, p.sent[0].path], [150, SHEET_ID, "nzamy-ai/contract-negotiator-rounds"]);
  assert.deepEqual(first.pkg!.input.issues.map((i: Issue) => i.id), ["a", "b"]);
  assert.match(p.searched[0], /المسؤولية/);
  assert.deepEqual(p.asked, ["contract-negotiator"]);
  assert.equal((await p.start(2)).body.error, NEGOTIATION_COPY.wait);
  await p.finish(reply(answer(1), answer(2)));
  assert.equal((await p.start(1)).body.error, NEGOTIATION_COPY.again, "a second tab cannot pay for it again");
  const second = await p.start(2);
  assert.equal(second.status, 202, JSON.stringify(second.body));
  assert.equal(second.run.price_points, 0);
  assert.equal(p.searched[1], p.searched[0], "each round searches for its issues and nothing else");
  assert.equal(second.pkg!.prior.limits[0].walk_away, "سقف بأتعاب شهر");
  assert.deepEqual(p.limits, [5 * ROUNDS_MAX, 5 * ROUNDS_MAX], "the day counts negotiations");
});

test("a round that failed is asked again at the same price", async () => {
  const p = platform();
  await p.start(1);
  assert.equal((await p.finish(reply(answer(1)))).status, "failed", "an issue left unanswered");
  const again = await p.start(1);
  assert.deepEqual([again.status, again.run.price_points], [202, 150]);
});

test("the last round ends it, and says so", async () => {
  const p = platform();
  for (let n = 1; n <= ROUNDS_MAX; n += 1) {
    assert.equal((await p.start(n)).status, 202, String(n));
    await p.finish(reply(answer(1), answer(2)));
  }
  const over = await p.start(ROUNDS_MAX);
  assert.deepEqual([over.status, over.body.error], [409, NEGOTIATION_COPY.rounds]);
});

test("the super admin alone, though the tool itself were open", async () => {
  for (const who of [{ userType: "lawyer", staffRole: "" }, { userType: "admin", staffRole: "support" }]) {
    const p = platform(who);
    assert.equal((await p.start(1)).status, 423, JSON.stringify(who));
    assert.equal(p.runs.length, 0);
  }
});

test("a basis is a text this run was sent, and an article nobody sent is named as doubtful", async () => {
  const { run, issues } = await done(
    answer(1, { basis: ["S1", "S9"], objections: [{ says: "x", answer: "المادة 77 من نظام العمل تكفل ذلك" }] }),
    answer(2, { basis: [], objections: [{ says: "x", answer: "تمنع ذلك المادة 9 من نظام العمل" }] }),
  );
  assert.equal(run.status, "succeeded", `${run.error_code} ${run.error_message}`);
  assert.deepEqual([issues[0].basis, issues[0].doubtful], [["S1"], undefined]);
  assert.equal(issues[1].doubtful?.length, 1);
  assert.deepEqual(run.citations!.map((c) => c.sid), ["S1"]);
});

test("a rate he never gave is left for his client to set; the one in his contract stays", async () => {
  const { issues } = await done(answer(1, { limits: { ...answer(1).limits, target: limit("غرامة ٥٪ لا تتجاوز 10 % من القيمة") } }), answer(2));
  assert.equal(issues[0].limits.target.wording, "غرامة ٥٪ لا تتجاوز [نسبة يحددها الموكّل] من القيمة");
});

test("a source's mark never stays inside a wording he would copy", async () => {
  const { issues } = await done(answer(1, { limits: { ...answer(1).limits, target: limit("سقف بأتعاب سنة [S1]") } }), answer(2));
  assert.equal(issues[0].limits.target.wording, "سقف بأتعاب سنة");
});

test("a wording that carries the model's working words refuses the round, and it is refunded", async () => {
  const { run } = await done(answer(1, { limits: { ...answer(1).limits, target: limit("<thinking>أفكر</thinking> سقف") } }), answer(2));
  assert.deepEqual([run.status, run.error_code], ["failed", "purity_blocked"]);
});

test("the page opens on what the run stored", async () => {
  const p = await done(answer(1), answer(2));
  const { status, body } = await readNegotiation(p.admin, USER, SHEET_ID);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([(body as any).rounds.length, (body as any).nextRound, (body as any).rounds[0].output.issues[1].limits.fallback], [1, 2, null]);
});

test("the one-shot negotiator is as it was", () => {
  const tool = AI_TOOLS["contract-negotiator"];
  const input = { our_party: "العميل", clauses: [{ text: "يتحمل المورّد المسؤولية في حدود أتعاب شهر واحد" }] };
  const checked = tool.validateInput(input);
  assert.ok(checked.ok);
  assert.equal(tool.variant!(checked.input), null);
  assert.deepEqual([tool.n8nPath, tool.superAdminOnly, tool.conversation], ["nzamy-ai/contract-negotiator", undefined, undefined]);
  const clause = { index: 0, issue: "x", risk: "high", alternatives: [{ stance: "firm", text: "غرامة 9%", rationale: "" }], fallback: "" };
  assert.equal(tool.validateOutput({ summary: "x", clauses: [clause] }, checked.input), null, "a rate from outside still refuses it");
});
