/**
 * serviceRequestRateLimit.test.ts — owner q٦٦ (batch l27, 6 Dec 2026): a
 * server-side limit on service requests — 3 every 15 minutes and 10 a day per
 * account — with a polite Arabic message (429 + Retry-After). Counted from
 * the account's own service_requests rows (survives restarts and several
 * processes), never an in-memory bucket. «A day» is the Riyadh day: the
 * convention of the platform's other per-account daily limits
 * (20261108_41_drafter_daily_limit: date_trunc('day', now() at time zone
 * 'Asia/Riyadh')).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/serviceRequestRateLimit.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SERVICE_REQUEST_BURST_MAX,
  SERVICE_REQUEST_BURST_WINDOW_MS,
  SERVICE_REQUEST_DAILY_MAX,
  SERVICE_REQUEST_LIMIT_CODE,
  isServiceRequestLimitDbError,
  isServiceRequestLimitMessage,
  riyadhDayStartMs,
  serviceRequestLimitFallback,
  serviceRequestLimitDecision,
  serviceRequestLimitMessageAr,
  serviceRequestLimitNotice,
  serviceRequestLimitRefusal,
} from "./serviceRequestRateLimit.ts";

const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);

test("the owner's numbers: 3 per 15 minutes, 10 a day", () => {
  assert.equal(SERVICE_REQUEST_BURST_MAX, 3);
  assert.equal(SERVICE_REQUEST_BURST_WINDOW_MS, 15 * MIN);
  assert.equal(SERVICE_REQUEST_DAILY_MAX, 10);
  assert.equal(SERVICE_REQUEST_LIMIT_CODE, "service_request_rate_limited");
});

test("the Riyadh day starts at 21:00 UTC the evening before", () => {
  assert.equal(riyadhDayStartMs(at("2026-12-06T20:59:59Z")), at("2026-12-05T21:00:00Z"), "23:59:59 Riyadh");
  assert.equal(riyadhDayStartMs(at("2026-12-06T21:00:00Z")), at("2026-12-06T21:00:00Z"), "00:00 Riyadh");
  assert.equal(riyadhDayStartMs(at("2026-12-06T09:00:00Z")), at("2026-12-05T21:00:00Z"));
});

test("burst: two in the last 15 minutes pass; the third in the window is the limit; a row exactly 15 minutes old has left it", () => {
  const now = at("2026-12-06T10:00:00Z");
  assert.deepEqual(serviceRequestLimitDecision([now - 1 * MIN, now - 5 * MIN], now), { ok: true });
  assert.deepEqual(serviceRequestLimitDecision([], now), { ok: true });
  const d = serviceRequestLimitDecision([now - 1 * MIN, now - 4 * MIN, now - 10 * MIN], now);
  assert.equal(d.ok, false);
  if (d.ok) return;
  assert.equal(d.scope, "burst");
  // the oldest of the three leaves the window 5 minutes from now
  assert.equal(d.retryAfterSec, 5 * 60);
  assert.deepEqual(serviceRequestLimitDecision([now - 1 * MIN, now - 4 * MIN, now - 15 * MIN], now), { ok: true });
  // four in the window (from before the limit): free again only when the third newest leaves
  const four = serviceRequestLimitDecision([now - 1 * MIN, now - 2 * MIN, now - 3 * MIN, now - 14 * MIN], now);
  assert.equal(!four.ok && four.retryAfterSec, 12 * 60);
});

test("daily: the tenth of the Riyadh day is the limit, until the next Riyadh midnight; yesterday's do not count", () => {
  const now = at("2026-12-06T18:00:00Z"); // 21:00 Riyadh; the day ends in 3 hours
  const today = Array.from({ length: 10 }, (_, i) => at("2026-12-05T21:30:00Z") + i * 60 * MIN);
  const d = serviceRequestLimitDecision(today, now);
  assert.equal(d.ok, false);
  if (d.ok) return;
  assert.equal(d.scope, "daily");
  assert.equal(d.retryAfterSec, 3 * 60 * 60);
  assert.deepEqual(serviceRequestLimitDecision(today.slice(1), now), { ok: true }, "nine pass");
  // nine late yesterday (Riyadh) + one today → passes
  const yesterday = Array.from({ length: 9 }, (_, i) => at("2026-12-05T20:00:00Z") + i * MIN);
  assert.deepEqual(serviceRequestLimitDecision([...yesterday, at("2026-12-06T08:00:00Z")], now), { ok: true });
});

test("both limits at once: the daily one is named, and the wait is the longer", () => {
  const now = at("2026-12-06T18:00:00Z");
  const rows = [
    ...Array.from({ length: 7 }, (_, i) => at("2026-12-06T06:00:00Z") + i * MIN),
    now - 1 * MIN, now - 2 * MIN, now - 3 * MIN,
  ];
  const d = serviceRequestLimitDecision(rows, now);
  assert.ok(!d.ok && d.scope === "daily" && d.retryAfterSec === 3 * 60 * 60);
});

test("the messages: polite fusha, the numbers in Arabic digits, the wait in minutes; recognisable on the client", () => {
  const burst = serviceRequestLimitMessageAr({ ok: false, scope: "burst", retryAfterSec: 5 * 60 });
  assert.match(burst, /٣ طلبات/);
  assert.match(burst, /١٥ دقيقة/);
  assert.match(burst, /بعد ٥ دقائق/);
  assert.match(serviceRequestLimitMessageAr({ ok: false, scope: "burst", retryAfterSec: 30 }), /بعد دقيقة واحدة/);
  assert.match(serviceRequestLimitMessageAr({ ok: false, scope: "burst", retryAfterSec: 120 }), /بعد دقيقتين/);
  assert.match(serviceRequestLimitMessageAr({ ok: false, scope: "burst", retryAfterSec: 14 * 60 }), /بعد ١٤ دقيقة/);
  const daily = serviceRequestLimitMessageAr({ ok: false, scope: "daily", retryAfterSec: 3600 });
  assert.match(daily, /١٠ طلبات/);
  assert.match(daily, /منتصف الليل بتوقيت الرياض/);
  for (const m of [burst, daily]) {
    assert.doesNotMatch(m, /[A-Za-z]/, "no English, no code");
    assert.equal(isServiceRequestLimitMessage(m), true);
  }
  assert.equal(isServiceRequestLimitMessage("تعذّر إرسال الطلب"), false);
  // the client: a thrown Error (apiMutate) or a WorkflowApiError carrying the server's text
  assert.equal(serviceRequestLimitNotice(new Error(burst)), burst);
  assert.equal(serviceRequestLimitNotice(Object.assign(new Error("Workflow API failed: 429"), { status: 429, serverMessage: daily })), daily);
  assert.equal(serviceRequestLimitNotice(new Error("Unauthorized")), null);
  assert.equal(serviceRequestLimitNotice(null), null);
});

type Op = [string, ...unknown[]];
function fakeAdmin(reply: { data?: unknown; error?: { code?: string } | null } | (() => never)) {
  const ops: Op[] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "gte", "or", "order", "limit"]) {
    builder[m] = (...args: unknown[]) => { ops.push([m, ...args]); return builder; };
  }
  builder.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
    try {
      if (typeof reply === "function") reply();
      return Promise.resolve({ data: (reply as { data?: unknown }).data ?? null, error: (reply as { error?: unknown }).error ?? null }).then(resolve, reject);
    } catch (e) {
      return Promise.reject(e).then(resolve, reject);
    }
  };
  const admin = { from: (table: string) => { ops.push(["from", table]); return builder; } };
  return { admin: admin as never, ops };
}

const USER = "11111111-1111-4111-8111-111111111111";

test("the count: the account's own rows since the earlier of Riyadh midnight and 15 minutes ago — a lawyer's own records (assigned to himself) not counted, anyone else's are", async () => {
  const now = at("2026-12-06T21:05:00Z"); // 00:05 Riyadh: the 15-minute window reaches into yesterday
  const rows = [
    { created_at: "2026-12-06T21:04:00Z" },
    { created_at: "2026-12-06T21:01:00Z" },
    { created_at: "2026-12-06T20:55:00Z" },
  ];
  const { admin, ops } = fakeAdmin({ data: rows });
  const r = await serviceRequestLimitRefusal(admin, USER, now, false);
  assert.equal(r?.status, 429);
  assert.equal(r?.scope, "burst");
  assert.equal(r?.retryAfterSec, 5 * 60);
  assert.ok(r && isServiceRequestLimitMessage(r.error));
  assert.deepEqual(ops[0], ["from", "service_requests"]);
  assert.deepEqual(ops.find((o) => o[0] === "eq"), ["eq", "requester_user_id", USER]);
  assert.deepEqual(ops.find((o) => o[0] === "gte"), ["gte", "created_at", new Date(now - 15 * MIN).toISOString()]);
  // a client's row assigned to himself is still his request: counted (no bypass by sending his own id)
  assert.equal(ops.find((o) => o[0] === "or"), undefined);
  // a lawyer's or a firm's own records (assigned to himself) are not requests to the team
  const lawyer = fakeAdmin({ data: rows });
  assert.equal((await serviceRequestLimitRefusal(lawyer.admin, USER, now, true))?.status, 429);
  assert.deepEqual(lawyer.ops.find((o) => o[0] === "or"), ["or", `assigned_to.is.null,assigned_to.neq.${USER}`]);
  assert.deepEqual(ops.find((o) => o[0] === "order"), ["order", "created_at", { ascending: false }]);
  const lim = ops.find((o) => o[0] === "limit");
  assert.ok(lim && (lim[1] as number) >= SERVICE_REQUEST_DAILY_MAX + SERVICE_REQUEST_BURST_MAX);

  // midday: since Riyadh midnight
  const noon = at("2026-12-06T09:00:00Z");
  const second = fakeAdmin({ data: [] });
  assert.equal(await serviceRequestLimitRefusal(second.admin, USER, noon, false), null);
  assert.deepEqual(second.ops.find((o) => o[0] === "gte"), ["gte", "created_at", "2026-12-05T21:00:00.000Z"]);
});

test("a failed count never refuses a request (logged; the edge's per-IP write limit still stands)", async () => {
  assert.equal(await serviceRequestLimitRefusal(fakeAdmin({ error: { code: "57014" } }).admin, USER, Date.now(), false), null);
  assert.equal(await serviceRequestLimitRefusal(fakeAdmin(() => { throw new Error("network"); }).admin, USER, Date.now(), false), null);
  assert.equal(await serviceRequestLimitRefusal(fakeAdmin({ data: [{ created_at: "not a date" }] }).admin, USER, Date.now(), false), null);
});

test("POST /api/v1/service-requests wiring: limited before the insert; own records, admins and an idempotent retry are never refused", () => {
  const src = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "v1", "service-requests", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  const post = src.slice(src.indexOf("export async function POST("));
  const limitAt = post.indexOf("const limited = ");
  const insertAt = post.indexOf('.from("service_requests")\n      .insert(');
  assert.ok(limitAt > 0 && insertAt > 0 && limitAt < insertAt, "the limit is checked before the row is written");
  const block = post.slice(limitAt, insertAt);
  // only a lawyer's / a firm's own record passes: any requester may send his
  // own id as assignedTo (the N16 guard allows it), so that alone is no pass.
  // A firm member is the lawyer side whatever his account type (final review
  // I2): an active firm_members row or an owned firm — resolveActiveEntityIds,
  // the same test as the database's (20261228_30), not the requested scope.
  assert.ok(post.includes('const lawyerSide = actorType === "lawyer" || actorType === "firm" || entityIds.firmId != null;'));
  assert.ok(post.includes("const ownRecord = selfFiled && lawyerSide;"));
  // marketing role unlock (2026-12-07): an admin passes only as platform staff (20261231_10 likewise)
  assert.ok(block.includes("ownRecord || (actorType === \"admin\" && (await staffMayActAsPlatformStaff(user.id, \"admin\")))"), "a lawyer's own record and platform staff pass");
  assert.ok(block.includes("await serviceRequestLimitRefusal(await createServiceClient(), user.id, Date.now(), lawyerSide)"), "counted with the service role on the session's id");
  // the replay of a create already stored answers with that row
  assert.ok(block.includes('if (typeof requestData.id === "string")'));
  assert.ok(block.includes('.eq("requester_user_id", user.id)'));
  assert.ok(block.includes("replayed: true"));
  assert.ok(block.includes("{ status: 429, headers: { \"Retry-After\": String(refusal.retryAfterSec) } }"));
  assert.ok(block.includes("code: SERVICE_REQUEST_LIMIT_CODE"));
  assert.ok(block.includes("if (limited) return refuseOverLimit(limited);"));
  // the selfFiled test is the insert's own rule
  assert.ok(post.includes("const selfFiled = (requestData.assignedTo ?? requestData.assigned_to ?? null) === user.id;"));
});

test("the database's own count (20261228_30) refuses with the 429's code; the route answers it with the same 429", () => {
  // the trigger raises exactly the code; nothing else matches
  assert.equal(isServiceRequestLimitDbError({ message: SERVICE_REQUEST_LIMIT_CODE, code: "P0001" }), true);
  assert.equal(isServiceRequestLimitDbError({ message: ` ${SERVICE_REQUEST_LIMIT_CODE}\n` }), true);
  assert.equal(isServiceRequestLimitDbError({ message: `x ${SERVICE_REQUEST_LIMIT_CODE}` }), false);
  assert.equal(isServiceRequestLimitDbError({ message: "plan_limit:cases" }), false);
  assert.equal(isServiceRequestLimitDbError(null), false);
  assert.equal(isServiceRequestLimitDbError("service_request_rate_limited"), false);
  // the database refused, the re-read found no reason (a race): the burst wording, one minute
  const fb = serviceRequestLimitFallback();
  assert.deepEqual({ status: fb.status, scope: fb.scope, retryAfterSec: fb.retryAfterSec }, { status: 429, scope: "burst", retryAfterSec: 60 });
  assert.equal(isServiceRequestLimitMessage(fb.error), true);
  assert.match(fb.error, /دقيقة واحدة/);

  const src = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "v1", "service-requests", "route.ts"), "utf8").replace(/\r\n/g, "\n");
  const post = src.slice(src.indexOf("export async function POST("));
  const insertAt = post.indexOf('.from("service_requests")\n      .insert(');
  const dbAt = post.indexOf("if (isServiceRequestLimitDbError(reqError)) {");
  const genericAt = post.indexOf("if (reqError) {");
  assert.ok(insertAt > 0 && dbAt > insertAt && dbAt < genericAt, "after the insert, before the generic 500");
  const branch = post.slice(dbAt, genericAt);
  assert.ok(branch.includes("return refuseOverLimit("), "the stored-row replay, then the 429 — the route's own answer");
  assert.ok(branch.includes("(await serviceRequestLimitRefusal(await createServiceClient(), user.id, Date.now(), lawyerSide)) ?? serviceRequestLimitFallback()"));
  assert.doesNotMatch(branch, /reqError\.message/, "the database's text is never echoed");
});

test("the client screens show the refusal's own sentence (never «تحقق من اتصالك» for a 429)", () => {
  const SRC = join(import.meta.dirname, "..", "..");
  const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");
  // WorkflowApiError carries the server's `error` text
  const repo = read("lib/clientWorkflowRepository.ts");
  assert.ok(repo.includes("constructor(status: number, serverMessage?: string)"));
  assert.ok(repo.includes("throw new WorkflowApiError(response.status, serverMessage);"));
  for (const rel of [
    "app/dashboard/client/requests/new/page.tsx",
    "app/dashboard/client/consultation/new/page.tsx",
    "app/dashboard/client/_components/ClientLetterWorkflow.tsx",
    "app/dashboard/business/_components/AddCaseModal.tsx",
    "components/BetaReviewGate.tsx",
    "app/ai/legal-opinion/page.tsx",
    "app/ai/legal-opinion/_components/LetterWorkflow.tsx",
    "app/ai/wargaming/page.tsx",
    "hooks/useContractsState.ts",
    "hooks/useDraftState.ts",
  ]) {
    assert.ok(read(rel).includes("serviceRequestLimitNotice(err)"), `${rel} shows the limit's sentence`);
  }
});
