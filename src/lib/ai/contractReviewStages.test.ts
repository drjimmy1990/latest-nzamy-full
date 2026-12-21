/**
 * contractReviewStages.test.ts — C2 (owner 20 Dec 2026, his preview contracts.html):
 * the contract review in two runs of one conversation. The money (250 on the map, the
 * clauses free and once), what the second run reads (the first one's contract, never
 * the browser's), the day's limit, both outputs, and the citation gate.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/contractReviewStages.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { fakeRun, RUN as SETTLED } from "./citationGate.test-helper.ts";
import { callbackWith, startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import { documentQuestion } from "./draftingSources.ts";
import { AI_TOOLS } from "./tools.ts";
import { REVIEW_STAGE_COPY } from "../contracts/reviewStaging.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const CONV = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const F1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const F2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOOL = AI_TOOLS["contract-review"];
const LAWYER: RunActor = { userId: "u-1", userType: "lawyer", practiceKind: "advocate", displayName: null };
const TEXT = "عقد خدمات بين المورد والعميل. البند ٤: لا يتحمل المورد أي مسؤولية ولو عن الغش. البند ٩: للمورد الإنهاء دون إشعار. غرامة التأخير ٥٪ من القيمة.";

const map = [
  { ref: "البند ٤", title: "المسؤولية", category: "liability", mandatory: { status: "breach", basis: "المادة ١٧٣ من نظام المعاملات المدنية", note: "إعفاء من الغش" } },
  { ref: "البند ٩", title: "الإنهاء", category: "termination" },
];
const CHECKED = [{ cited: "المادة ١٧٣", law: "نظام المعاملات المدنية", article: 173, status: "ok" }];
const first = { stage: "map", mode: "full", represented_party: "العميل", concerns: null, other_party: null, contract_type: "خدمات" };
const mapRow = (over: Record<string, unknown> = {}) => ({
  input: first, output: { stage: "map", summary: "عقد خدمات", map, citation_check: CHECKED }, status: "succeeded", price_points: 250, file_ids: [F1], ...over,
});
const review = (over: Record<string, unknown> = {}) => ({
  summary: "ملخص", overall_risk: "high", missing: [], cited: [],
  clauses: [{ ref: "البند ٩", quote: "", category: "termination", risk: "high", level: "high", issue: "إنهاء دون إشعار", defensive_edit: "بإشعار", negotiating_edit: "بإشعار متبادل" }],
  ...over,
});

// ── the registry ─────────────────────────────────────────────────────────────

test("one price for the two stages: 250 on the map, nothing on the clauses", () => {
  assert.equal(TOOL.price({}, { pages: 3, turn: 0 }), 250);
  assert.equal(TOOL.price({}, { pages: 3, turn: 1 }), 0);
});

test("the input: the map takes the mode and the review's fields; the clauses take the user's decisions alone", () => {
  const v = TOOL.validateInput;
  assert.deepEqual(v({ stage: "map", mode: "focused", focus: ["liability"], represented_party: "العميل" }), {
    ok: true, input: { stage: "map", mode: "focused", focus: ["liability"], represented_party: "العميل", concerns: null, other_party: null, contract_type: null },
  });
  assert.equal(v({ stage: "map", mode: "focused", represented_party: "العميل" }).ok, false);
  assert.equal(v({ stage: "map" }).ok, false, "the represented party is still required");
  assert.deepEqual(v({ stage: "clauses", skip: [1], note: "ركّز", represented_party: "المورد", contract_text: TEXT }), {
    ok: true, input: { stage: "clauses", skip: [1], note: "ركّز" },
  });
  assert.equal(v({ stage: "report", represented_party: "العميل" }).ok, false);
});

// ── through startRunWith ─────────────────────────────────────────────────────

function db(prior: unknown[]) {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { "contract-review": { mode: "live", daily_limit: 5 } } } };
    if (q.table === "ai_runs" && q.op === "select") return { data: prior };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      const price = (q.payload as Record<string, unknown>).p_price as number;
      return { data: [{ run_id: RUN, created: true, status: "running", charged: price > 0, charged_points: price }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id: RUN }] };
    return {};
  });
}
function deps() {
  const seen: { files: unknown[]; packages: Array<Record<string, unknown>> } = { files: [], packages: [] };
  const d: StartRunDeps = {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) => {
      seen.packages.push((call as { body: Record<string, unknown> }).body);
      return { kind: "accepted" };
    },
    resolveFiles: async (_user, ids) => {
      seen.files.push(ids);
      return { ok: true, pages: 3, files: [{ id: F1, name: "عقد.pdf", mime: "application/pdf", bytes: 10, pages: 3, url: "https://s/f", url_expires_at: "2099-01-01T00:00:00.000Z" }] };
    },
    pastedFileUrl: () => "https://app.test/paste",
  };
  return { d, seen };
}
const body = (input: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ tool: "contract-review", input, idempotencyKey: "key-stage-0001", ...over });
const start = (log: FakeQuery[]) => log.find((q) => q.op === "rpc" && q.table === "ai_start_run")?.payload as Record<string, unknown> | undefined;

test("the map: 250 points, a conversation of its own, and a day's limit that counts reviews, not runs", async () => {
  const { client, log } = db([]);
  const { d } = deps();
  const r = await startRunWith(client as never, d, LAWYER, body({ ...first }, { fileIds: [F1] }));
  assert.equal(r.status, 202);
  assert.equal(start(log)!.p_price, 250);
  assert.match(String(start(log)!.p_conversation), /^[0-9a-f-]{36}$/);
  assert.equal(start(log)!.p_daily_limit, 10, "five reviews of two runs each");
});

test("21 Dec: an uploaded contract is read as a contract before the library search, and what it says leads it", async () => {
  const { client } = db([]);
  const { d } = deps();
  const kinds: unknown[] = [];
  const searched: string[] = [];
  const r = await startRunWith(client as never, {
    ...d,
    n8n: async (call) => {
      const sent = (call as { body: { tool: string; input: { text?: string } } }).body;
      if (sent.tool === "lib-queries") searched.push(String(sent.input.text));
      return { kind: "accepted" };
    },
    libraryAccess: async () => null,
    retrieve: async () => ({ sources: [], map: {} }),
    readFilesFacts: async (_files, kind) => (kinds.push(kind), { ok: true as const, text: "عقد خدمات؛ تحديد مقدار التعويض مقدماً" }),
  }, LAWYER, body({ ...first }, { fileIds: [F1] }));
  assert.equal(r.status, 202);
  assert.deepEqual(kinds, ["contract"]);
  assert.ok(searched[0].startsWith("عقد خدمات؛ تحديد مقدار التعويض مقدماً"), searched[0]);
});

test("the clauses: free, and read from the stored contract, party and file — whatever the browser sends", async () => {
  const { client, log } = db([mapRow()]);
  const { d, seen } = deps();
  const r = await startRunWith(client as never, d, LAWYER, body(
    { stage: "clauses", skip: [1], note: "ركّز على المسؤولية", represented_party: "المورد", contract_text: "عقد آخر ".repeat(40) },
    { conversationId: CONV, fileIds: [F2] },
  ));
  assert.equal(r.status, 202);
  assert.deepEqual(seen.files, [[F1]], "the first run's file, not the browser's");
  const p = start(log)!;
  assert.equal(p.p_price, 0);
  assert.equal(p.p_conversation, CONV);
  assert.deepEqual(p.p_file_ids, [F1]);
  const input = p.p_input as Record<string, unknown>;
  assert.equal(input.represented_party, "العميل");
  assert.equal(input.contract_text, undefined);
  assert.equal(input.stage, "clauses");
  assert.deepEqual(input.approved, [map[0]]);
  assert.deepEqual(input.skipped, ["البند ٩ — الإنهاء"]);
  const sent = seen.packages.at(-1)!;
  assert.deepEqual((sent.input as Record<string, unknown>).approved, [map[0]], "the workflow gets the approved map");
  assert.equal(sent.history === undefined || (sent.history as unknown[]).length === 0, true, "and no chat history");
  const read = log.find((q) => q.table === "ai_runs" && q.op === "select")!;
  assert.match(String(read.columns), /file_ids/);
});

test("a pasted contract comes back from the first run too", async () => {
  const { client, log } = db([mapRow({ input: { ...first, contract_text: TEXT }, file_ids: [] })]);
  const { d, seen } = deps();
  const r = await startRunWith(client as never, d, LAWYER, body({ stage: "clauses" }, { conversationId: CONV, fileIds: [F2] }));
  assert.equal(r.status, 202);
  assert.deepEqual(seen.files, [], "no file is read");
  assert.equal((start(log)!.p_input as Record<string, unknown>).contract_text, TEXT);
});

test("refused before anything starts: clauses with no map, twice, while running, or after a one-run report", async () => {
  const cases: Array<[unknown[], string]> = [
    [[], REVIEW_STAGE_COPY.firstStep],
    [[mapRow({ status: "running", output: null })], REVIEW_STAGE_COPY.waitMap],
    [[mapRow(), { input: { stage: "clauses" }, output: { stage: "clauses" }, status: "succeeded" }], REVIEW_STAGE_COPY.done],
    [[mapRow(), { input: { stage: "clauses" }, output: null, status: "running" }], REVIEW_STAGE_COPY.running],
    [[mapRow({ output: review() })], REVIEW_STAGE_COPY.done],
  ];
  for (const [prior, error] of cases) {
    const { client, log } = db(prior);
    const r = await startRunWith(client as never, deps().d, LAWYER, body({ stage: "clauses" }, { conversationId: CONV }));
    assert.equal(r.status, 409, error);
    assert.equal(r.body.error, error);
    assert.equal(start(log), undefined);
  }
});

test("another conversation tool reads the columns it read before, and its day's limit is not multiplied", async () => {
  const { client, log } = fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { assistant: { mode: "live", daily_limit: 7 } } } };
    if (q.op === "rpc" && q.table === "ai_start_run") return { data: [{ run_id: RUN, created: true, status: "running", charged: false, charged_points: 0 }] };
    if (q.table === "ai_runs" && q.op === "select") return { data: [{ input: { message: "س" }, output: { reply: "ج" }, status: "succeeded", price_points: 30 }] };
    return {};
  });
  const d: StartRunDeps = { ...deps().d, retrieve: async () => ({ sources: [], map: {} }), libraryAccess: async () => null };
  await startRunWith(client as never, d, LAWYER, { tool: "assistant", idempotencyKey: "key-stage-0002", conversationId: CONV, input: { message: "ما مدة الإشعار في عقد العمل؟" } });
  const read = log.find((q) => q.table === "ai_runs" && q.op === "select");
  assert.ok(read, "the conversation is read");
  assert.equal(String(read.columns), "input, output, status, price_points");
  assert.equal(start(log)?.p_daily_limit, 7);
});

// ── the outputs ──────────────────────────────────────────────────────────────

const mapReply = (over: Record<string, unknown> = {}) => ({ contract_type: "عقد خدمات", summary: "عقد بين طرفين", map, cited: [], citation_passages: ["المادة ١٧٣"], ...over });

test("the map's output: the clauses in order with their flags; a loose row is named, an empty map refuses", () => {
  const out = TOOL.validateOutput(mapReply(), first) as Record<string, unknown>;
  assert.equal(out.stage, "map");
  assert.equal(out.contract_type, "عقد خدمات");
  assert.deepEqual(out.map, map);
  const loose = TOOL.validateOutput(mapReply({ map: [{ title: "التمهيد", category: "x" }, { category: "payment" }, { ref: "٣", title: "غرامة 7%" }] }), first) as { map: Array<Record<string, unknown>> };
  assert.deepEqual(loose.map, [
    { ref: "التمهيد", title: "التمهيد", category: "other" },
    { ref: "بند ٢", title: "", category: "payment" },
    { ref: "٣", title: "", category: "other" },
  ], "a rate the app cannot find in the contract is not repeated");
  assert.equal(TOOL.validateOutput(mapReply({ map: [] }), first), null);
  assert.equal(TOOL.validateOutput(mapReply({ map: ["البند ١"] }), first), null);
  assert.equal(TOOL.validateOutput(mapReply({ map: Array.from({ length: 81 }, (_, n) => ({ ref: String(n) })) }), first), null);
  assert.equal(TOOL.validateOutput(mapReply({ summary: "" }), first), null);
});

test("either order of update: a workflow without stages answers the map with the whole report, and it is delivered", () => {
  const out = TOOL.validateOutput(review(), first) as Record<string, unknown>;
  assert.equal(out.stage, undefined);
  assert.equal((out.clauses as unknown[]).length, 1);
});

test("the clauses' output: the first stage's flag is never lost, and the user is told what the report skips", () => {
  const input = { ...first, stage: "clauses", approved: [map[0], { ref: "البند ١", title: "التعريفات", category: "other" }], skipped: ["البند ١٢ — الإشعارات"] };
  const out = TOOL.validateOutput(review(), input) as { stage: string; clauses: Array<Record<string, unknown>>; skipped: string[]; unmentioned: string[] };
  assert.equal(out.stage, "clauses");
  assert.deepEqual(out.clauses.map((c) => [c.ref, c.level, (c.mandatory as { status: string } | undefined)?.status]), [["البند ٩", "high", undefined], ["البند ٤", "high", "breach"]]);
  assert.deepEqual(out.skipped, ["البند ١٢ — الإشعارات"]);
  assert.deepEqual(out.unmentioned, ["البند ١ — التعريفات"]);
});

test("a remark's article: kept when it fits, dropped when it does not, and never a refusal", () => {
  const withBasis = (basis: unknown) => (TOOL.validateOutput(review({ clauses: [{ ...review().clauses[0], basis }] }), first) as { clauses: Array<Record<string, unknown>> }).clauses[0].basis;
  assert.equal(withBasis("المادة ٧٥ من نظام العمل"), "المادة ٧٥ من نظام العمل");
  for (const bad of ["", 5, null, "س".repeat(301)]) assert.equal(withBasis(bad), undefined);
});

// ── the library ──────────────────────────────────────────────────────────────

test("the second stage searches with the clauses and their flags, not with the contract's first pages", () => {
  const input = { ...first, stage: "clauses", contract_text: TEXT, approved: map };
  const q = documentQuestion("contract-review", input, "");
  assert.match(q, /المسؤولية المادة ١٧٣ من نظام المعاملات المدنية إعفاء من الغش/);
  assert.doesNotMatch(q, /عقد خدمات بين المورد/);
  assert.match(documentQuestion("contract-review", { ...first, contract_text: TEXT }, ""), /عقد خدمات بين المورد/);
  assert.equal(TOOL.retrieval!.seedFromFiles!(input), false);
  assert.equal(TOOL.retrieval!.seedFromFiles!(first), true, "the file's own facts are read once, for the map");
  assert.deepEqual(TOOL.retrieval!.limitsFor!(input), { laws: 8, principles: 0 });
});

async function settle(input: Record<string, unknown>, output: Record<string, unknown>) {
  const run = fakeRun("contract-review", input);
  const r = await callbackWith(run.admin, { run_id: SETTLED, status: "succeeded", output, citations: [] });
  return { final: r.body.final, code: run.failed[0]?.p_code, stored: run.saved[0]?.output as Record<string, unknown> | undefined };
}

test("the gate: the approved map is the tool's words — an article only it names is not taken for the client's", async () => {
  const invented = "يخالف المادة ٩٩٩ من نظام العمل";
  const input = { ...first, stage: "clauses", approved: [{ ref: "البند ٤", title: invented, category: "other" }], skipped: [invented] };
  const reply = review({ clauses: [{ ...review().clauses[0], ref: "البند ٤", issue: invented }] });
  assert.equal((await settle({ ...input, contract_text: TEXT }, reply)).code, "citation_invented");
  const own = await settle({ ...input, contract_text: `${TEXT} ${invented}` }, reply);
  assert.equal(own.final, "succeeded", "the contract's own reference is still the client's");
});

test("both stages are stored with the library's verdict on their articles", async () => {
  const flagged = [{ ...map[0], mandatory: { status: "breach", basis: "المادة ٨٠ من نظام العمل" } }];
  const one = await settle({ ...first, contract_text: TEXT }, mapReply({ map: flagged }));
  assert.equal(one.final, "succeeded");
  assert.equal(one.stored!.stage, "map");
  assert.equal(one.stored!.cited, undefined);
  assert.deepEqual((one.stored!.citation_check as Array<Record<string, unknown>>).map((c) => [c.article, c.status]), [[80, "ok"]]);
  const two = await settle({ ...first, stage: "clauses", contract_text: TEXT, approved: flagged }, review());
  assert.equal(two.final, "succeeded");
  assert.deepEqual((two.stored!.citation_check as Array<Record<string, unknown>>).map((c) => [c.article, c.status]), [[80, "ok"]], "the carried flag is checked again, with no word of it in the reply");
});
