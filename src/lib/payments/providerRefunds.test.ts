import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeDb, has, type FakeQuery } from "./fakeDb.test-helper.ts";
import { PROVIDER_REFUND_REASON_ACTION, readProviderRefundsWith, recordProviderRefundReasonWith } from "./providerRefunds.ts";

const ORDER = "11111111-1111-4111-8111-111111111111";
const OURS = "22222222-2222-4222-8222-222222222222";
const LINK = "33333333-3333-4333-8333-333333333333";
const WHY = "رده المحاسب من لوحة ميسّر بطلب العميل";

const order = (over: Record<string, unknown> = {}) => ({
  id: ORDER, item_id: "lib-m1", status: "paid", total_halalas: 11500, receipt_number: "NZ-1", live: true, moyasar_payment_id: "pay-1", metadata: {}, ...over,
});
interface World { orders?: unknown[]; audits?: unknown[]; fail?: string; linksMissing?: boolean }
const world = (w: World = {}) =>
  fakeDb((q: FakeQuery) => {
    if (q.table === w.fail) return { error: { code: "57014" } };
    if (q.table === "payment_webhook_events") {
      return { data: [
        { type: "payment_refunded", payment_id: "pay-1", received_at: "2026-12-18T10:00:00Z" },
        { type: "payment_refunded", payment_id: "pay-1", received_at: "2026-12-18T09:59:00Z" },
        { type: "payment_refunded", payment_id: "pay-2", received_at: "2026-12-17T10:00:00Z" },
        { type: "payment_voided", payment_id: "unknown", received_at: "2026-12-16T10:00:00Z" },
      ] };
    }
    if (q.table === "payment_orders") return { data: w.orders ?? [order(), order({ id: OURS, moyasar_payment_id: "pay-2", status: "refunded", metadata: { refund_job: { state: "done" } } })] };
    if (q.table === "admin_payment_links") {
      return w.linksMissing ? { error: { code: "42P01" } } : { data: [{ id: LINK, title: "استشارة", total_halalas: 20000, receipt_number: "PL-1", mode: "live", refunded_at: "2026-12-15T10:00:00Z" }] };
    }
    if (q.table === "admin_audit_events" && q.op === "select") return { data: w.audits ?? [] };
    return {};
  });

test("a refund made at the provider is listed once with no reason; one the platform ran is not listed", async () => {
  const rows = await readProviderRefundsWith(world().client);
  assert.deepEqual(rows?.map((r) => [r.kind, r.id, r.at, r.reason]), [
    ["order", ORDER, "2026-12-18T10:00:00Z", null],
    ["link", LINK, "2026-12-15T10:00:00Z", null],
  ]);
  for (const state of ["processing", "done"]) {
    const ours = await readProviderRefundsWith(world({ orders: [order({ metadata: { refund_job: { state } } })] }).client);
    assert.deepEqual(ours?.map((r) => r.kind), ["link"], state);
  }
  const released = await readProviderRefundsWith(world({ orders: [order({ metadata: { refund_job: { state: "retryable" } } })] }).client);
  assert.deepEqual(released?.map((r) => r.kind), ["order", "link"], "a claim the provider refused, then refunded from its dashboard");
});

test("the recorded reason is shown; a failed read is null, never «nothing was refunded»", async () => {
  const rows = await readProviderRefundsWith(world({ audits: [{ target_id: ORDER, metadata: { reason: WHY } }] }).client);
  assert.deepEqual(rows?.map((r) => r.reason), [WHY, null]);
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const fail of ["payment_webhook_events", "payment_orders", "admin_payment_links", "admin_audit_events"]) {
      assert.equal(await readProviderRefundsWith(world({ fail }).client), null, fail);
    }
  } finally {
    console.error = quiet;
  }
  assert.deepEqual((await readProviderRefundsWith(world({ linksMissing: true }).client))?.map((r) => r.kind), ["order"], "no links table: the orders alone");
});

test("writing the reason: one audit row, nothing else changes", async () => {
  const db = world();
  const r = await recordProviderRefundReasonWith(db.client, { id: ORDER, actorId: "admin", reason: `  ${WHY} ` });
  assert.equal(r.status, 200);
  const writes = db.log.filter((q) => q.op !== "select");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].table, "admin_audit_events");
  const row = writes[0].payload as { actor_id: string; action: string; target_type: string; target_id: string; metadata: { reason: string } };
  assert.deepEqual([row.actor_id, row.action, row.target_type, row.target_id, row.metadata.reason], ["admin", PROVIDER_REFUND_REASON_ACTION, "payment_order", ORDER, WHY]);
  const link = world();
  assert.equal((await recordProviderRefundReasonWith(link.client, { id: LINK, actorId: "admin", reason: WHY })).status, 200);
  assert.equal((link.log.find((q) => q.op === "insert")?.payload as { target_type: string }).target_type, "admin_payment_link");
});

test("refused: no reason, a refund the platform ran, a reason already written, an unread list", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    for (const [status, w, input] of [
      [400, {}, { id: ORDER, actorId: "admin", reason: "قصير" }],
      [400, {}, { id: ORDER, actorId: "admin", reason: undefined }],
      [404, {}, { id: OURS, actorId: "admin", reason: WHY }],
      [409, { audits: [{ target_id: ORDER, metadata: { reason: WHY } }] }, { id: ORDER, actorId: "admin", reason: WHY }],
      [503, { fail: "admin_payment_links" }, { id: ORDER, actorId: "admin", reason: WHY }],
    ] as const) {
      const db = world(w as World);
      assert.equal((await recordProviderRefundReasonWith(db.client, input)).status, status);
      assert.equal(db.log.some((q) => q.op !== "select"), false, String(status));
    }
  } finally {
    console.error = quiet;
  }
});

test("the reads are bounded and look only at refunds and voids", async () => {
  const db = world();
  await readProviderRefundsWith(db.client);
  const events = db.log.find((q) => q.table === "payment_webhook_events");
  assert.ok(events && has(events, "in", "type"));
  const audits = db.log.find((q) => q.table === "admin_audit_events");
  assert.ok(audits && has(audits, "eq", "action", PROVIDER_REFUND_REASON_ACTION));
});

test("wiring: the payments page lists them; the box and the route are the super admin's", () => {
  const src = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8");
  assert.match(src("app/api/v1/admin/payments/orders/route.ts"), /providerRefunds/);
  const route = src("app/api/v1/admin/payments/provider-refunds/[id]/route.ts");
  assert.match(route, /requireStaff\("payments\.refund"\)/);
  const list = src("app/dashboard/admin/subscriptions/orders/_components/ProviderRefunds.tsx");
  assert.ok(list.includes("السبب غير مسجّل"));
  assert.match(list, /canRefund \?/);
});

// Release 33 (MONEY-review R7 and R8, 19 Dec 2026)
test("every notice is read: a refund older than a thousand notices is still listed, and its reason can be written", async () => {
  const total = 1203;
  const notices = Array.from({ length: total }, (_, i) => ({ payment_id: `pay-${i}`, received_at: new Date(Date.UTC(2026, 11, 18) - i * 60_000).toISOString() }));
  const db = () => fakeDb((q: FakeQuery) => {
    const range = q.filters.find(([k]) => k === "range")?.[2] as [number, number] | undefined;
    if (q.table === "payment_webhook_events") return { data: range ? notices.slice(range[0], range[1] + 1) : notices.slice(0, 100) };
    if (q.table === "payment_orders") {
      const ids = q.filters.find(([k, c]) => k === "in" && c === "moyasar_payment_id")?.[2] as string[];
      assert.ok(ids.length <= 100, "a short address for every read");
      // the platform ran every refund but the oldest one
      return { data: ids.map((p) => (p === `pay-${total - 1}` ? order({ moyasar_payment_id: p }) : order({ id: p, moyasar_payment_id: p, status: "refunded" }))) };
    }
    if (q.table === "admin_audit_events" && q.op === "insert") return {};
    return { data: [] };
  });
  assert.deepEqual((await readProviderRefundsWith(db().client))?.map((r) => r.id), [ORDER]);
  assert.equal((await recordProviderRefundReasonWith(db().client, { id: ORDER, actorId: "admin", reason: WHY })).status, 200);
});

test("two saves at the same moment: the table keeps the first, the second reads «already recorded»", async () => {
  const db = fakeDb((q: FakeQuery) => {
    if (q.op === "insert") return { error: { code: "23505" } };
    if (q.table === "payment_webhook_events") return { data: [{ payment_id: "pay-1", received_at: "2026-12-18T10:00:00Z" }] };
    if (q.table === "payment_orders") return { data: [order()] };
    return { data: [] };
  });
  const r = await recordProviderRefundReasonWith(db.client, { id: ORDER, actorId: "admin", reason: WHY });
  assert.equal(r.status, 409);
  assert.match(String(r.body.error), /سُجّل سبب هذا الاسترداد من قبل/);
});

test("a refund that already has two reasons shows the first", async () => {
  const rows = await readProviderRefundsWith(world({ audits: [{ target_id: ORDER, metadata: { reason: WHY } }, { target_id: ORDER, metadata: { reason: "سبب ثانٍ كُتب في اللحظة نفسها" } }] }).client);
  assert.equal(rows?.[0].reason, WHY);
});

test("a long list says how many are still hidden and opens them", () => {
  const list = readFileSync(join(import.meta.dirname, "..", "..", "app/dashboard/admin/subscriptions/orders/_components/ProviderRefunds.tsx"), "utf8");
  assert.match(list, /rows\.slice\(0, shown\)/);
  assert.match(list, /rows\.length - shown/);
});
