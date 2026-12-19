/**
 * accountHistory.test.ts — owner v9 OWN15-02 / ENH-13 / L-32 (16 Dec 2026):
 * one history of everything given to or taken from an account, with who, when
 * and why.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { EMPTY_HISTORY_ROWS, buildAccountHistory, historyActorIds, type HistoryRows } from "./accountHistory.ts";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const NAMES = new Map([[ADMIN, "سارة"]]);
const build = (rows: Partial<HistoryRows>) => buildAccountHistory({ ...EMPTY_HISTORY_ROWS, ...rows }, NAMES);
const ORDER = {
  id: "o1", item_id: "lib-m1", kind: "library", billing: "once", status: "paid", total_halalas: 11500, vat_halalas: 1500, refunded_halalas: 0,
  receipt_number: "NZ-1", paid_at: "2026-12-01T09:00:00Z", refunded_at: null, live: true, source: "checkout",
};
const audit = (over: Record<string, unknown>) => ({ id: "a", actor_id: ADMIN, action: "x", target_id: "u", before: null, after: null, metadata: null, created_at: "2026-12-02T09:00:00Z", ...over });

test("a paid order and its refund: amounts with VAT, receipt, credit note, who and why", () => {
  const [refund, order] = build({
    orders: [{ ...ORDER, status: "refunded", refunded_halalas: 11500, refunded_at: "2026-12-02T09:00:05Z" }],
    creditNotes: [{ order_id: "o1", number: "CN-7", total_halalas: 11500, vat_halalas: 1500, issued_at: "2026-12-02T09:00:06Z" }],
    audits: [audit({ action: "payment_refund_requested", target_id: "o1", metadata: { reason: "طلب العميل" } })],
  });
  assert.deepEqual([order.kind, order.sign, refund.kind, refund.sign], ["order", "in", "refund", "out"]);
  assert.match(order.detailAr ?? "", /١١٥٫٠٠ ر\.س شاملة الضريبة.*NZ-1/);
  assert.match(refund.detailAr ?? "", /١١٥٫٠٠ ر\.س شاملة الضريبة.*CN-7/);
  assert.deepEqual([refund.by, refund.reasonAr], ["سارة", "طلب العميل"]);
  assert.equal(order.by, "صاحب الحساب");
});

test("a refund with no credit note is still in the history; an order never paid is not", () => {
  const out = build({ orders: [{ ...ORDER, status: "refunded", refunded_halalas: 11500, refunded_at: "2026-12-02T09:00:05Z" }, { ...ORDER, id: "o2", status: "failed", paid_at: null }] });
  assert.deepEqual(out.map((e) => e.kind), ["refund", "order"]);
});

test("an ordinary refund names the admin from the refund's own audit row, which every refund writes", () => {
  const [refund] = build({
    orders: [{ ...ORDER, status: "voided", refunded_halalas: 11500, refunded_at: "2026-12-02T09:00:05Z" }],
    audits: [audit({ action: "payment_refunded", target_id: "o1", metadata: { method: "void" } })],
  });
  assert.deepEqual([refund.by, refund.reasonAr], ["سارة", null]);
});

test("an amount always says whether it holds VAT", () => {
  const link = { id: "l1", title: "استشارة", status: "paid", total_halalas: 20000, vat_halalas: 0, receipt_number: "PL-1", paid_at: "2026-12-02T09:00:00Z", refunded_at: "2026-12-03T09:00:00Z", mode: "live" };
  const out = build({ links: [link, { ...link, id: "l2", vat_halalas: 2609, refunded_at: null }], orders: [{ ...ORDER, vat_halalas: 0 }] });
  for (const e of out) assert.match(e.detailAr ?? "", /ر\.س (شاملة الضريبة|بلا ضريبة مضافة)/, e.id);
  assert.match(out.find((e) => e.id === "link:l2")?.detailAr ?? "", /شاملة الضريبة/);
});

test("owner v10: a payment link refunded at the provider says why, or that no reason is recorded", () => {
  const link = { id: "l1", title: "استشارة", status: "refunded", total_halalas: 20000, vat_halalas: 0, receipt_number: "PL-1", paid_at: "2026-12-02T09:00:00Z", refunded_at: "2026-12-03T09:00:00Z", mode: "live" };
  const why = (audits: Parameters<typeof build>[0]["audits"]) => build({ links: [link], audits }).find((e) => e.id === "link-refund:l1")?.reasonAr;
  assert.equal(why([]), "السبب غير مسجّل");
  assert.equal(why([audit({ action: "payment_refund_reason_recorded", target_id: "l1", metadata: { reason: "بطلب العميل من المحاسب" } })]), "بطلب العميل من المحاسب");
});

test("a test payment is marked", () => {
  assert.match(build({ orders: [{ ...ORDER, live: false }] })[0].detailAr ?? "", /تجريبي/);
});

test("a plan given by the management: who, why (from its audit row) and until when; its cancellation apart", () => {
  const sub = { id: "s1", plan_id: "lawyer-pro", tier: "pro", status: "cancelled", started_at: "2026-12-02T08:59:58Z", current_period_end: "2027-01-02T08:59:58Z", cancelled_at: "2026-12-10T10:00:00Z", metadata: { method: "admin_grant", granted_by: ADMIN } };
  const out = build({
    subscriptions: [sub],
    audits: [
      audit({ action: "entitlement_granted", after: { action: "plan", tier: "pro" }, metadata: { description: "تكريم" } }),
      audit({ id: "b", action: "subscription_revoked", target_id: "s1", created_at: "2026-12-10T10:00:00Z" }),
    ],
  });
  assert.deepEqual(out.map((e) => [e.kind, e.sign]), [["plan", "out"], ["plan", "in"]], "the audit row is not a second grant");
  assert.deepEqual([out[1].by, out[1].reasonAr], ["سارة", "تكريم"]);
  assert.equal(out[0].by, "سارة");
});

test("a plan replaced by another says so", () => {
  const at = "2026-12-05T10:00:00Z";
  const base = { plan_id: null, current_period_end: "2027-01-02T00:00:00Z", metadata: null };
  const out = build({
    subscriptions: [
      { ...base, id: "s1", tier: "ai", status: "cancelled", started_at: "2026-11-05T10:00:00Z", cancelled_at: at },
      { ...base, id: "s2", tier: "pro", status: "active", started_at: "2026-12-05T10:00:02Z", cancelled_at: null },
    ],
  });
  assert.match(out.find((e) => e.sign === "out")?.reasonAr ?? "", /باقة أخرى/);
});

test("library days: the days first given even after a revoke, with both reasons", () => {
  const out = build({
    libraryGrants: [{ id: "g1", plan_ref: "lib-admin", source: "admin", starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-05T00:00:00Z", granted_by: ADMIN, revoked_at: "2026-12-05T00:00:00Z", revoked_by: ADMIN, created_at: "2026-12-01T00:00:00Z" }],
    libraryNotes: [{ grant_id: "g1", reason: "شراكة", revoke_reason: "انتهت الشراكة", original_starts_at: "2026-12-01T00:00:00Z", original_ends_at: "2026-12-31T00:00:00Z", adjusted_at: null, adjusted_by: null, adjust_reason: null }],
  });
  assert.deepEqual(out.map((e) => e.sign), ["out", "in"]);
  assert.match(out[1].titleAr, /٣٠ يومًا/);
  assert.deepEqual([out[1].reasonAr, out[0].reasonAr], ["شراكة", "انتهت الشراكة"]);
});

test("points: one line for one movement over several lots; the management's reason is read, a raw reference never shown", () => {
  const at = "2026-12-03T10:00:00Z";
  const row = (id: number, delta: number, reason: string, ref: string | null, created_at = at) => ({ id, delta, reason, ref, created_at });
  const out = build({
    points: [
      row(1, -30, "admin_adjustment", `admin:${ADMIN}:تصحيح: رصيد مكرر`),
      row(2, -20, "admin_adjustment", `admin:${ADMIN}:تصحيح: رصيد مكرر`),
      row(3, 100, "credit", "order:o1", "2026-12-02T10:00:00Z"),
      row(4, -5, "expiry", null, "2026-12-01T10:00:00Z"),
      row(5, 7, "credit", "something:new", "2026-11-30T10:00:00Z"),
    ],
  });
  assert.equal(out.length, 4);
  assert.match(out[0].titleAr, /٥٠ نقطة/);
  assert.deepEqual([out[0].sign, out[0].by, out[0].reasonAr], ["out", "سارة", "تصحيح: رصيد مكرر"]);
  assert.match(out[1].reasonAr ?? "", /طلب مدفوع/);
  assert.match(out[2].reasonAr ?? "", /صلاحي/);
  assert.doesNotMatch(JSON.stringify(out.map(({ id: _id, ...e }) => e)), /something|order:|admin:|[0-9a-f]{8}-/);
});

test("a code's name is shown only to a role that manages codes", () => {
  const rows = {
    redemptions: [{ id: "r1", coupon_code: "GIFT", kind: "points", item_id: null, points: 40, library_days: null, status: "granted", receipt_number: "F-1", granted_at: "2026-12-01T10:00:00Z", created_at: "2026-12-01T10:00:00Z" }],
    couponUses: [{ id: 1, discount_applied: "17.25", created_at: "2026-12-02T10:00:00Z", code: "LAWYER30" }],
  };
  const hidden = buildAccountHistory({ ...EMPTY_HISTORY_ROWS, ...rows }, NAMES, { codes: false });
  assert.equal(hidden.length, 2);
  assert.doesNotMatch(JSON.stringify(hidden), /GIFT|LAWYER30/);
  assert.doesNotMatch(JSON.stringify(buildAccountHistory({ ...EMPTY_HISTORY_ROWS, ...rows }, NAMES)), /GIFT|LAWYER30/, "hidden unless asked");
  assert.match(JSON.stringify(buildAccountHistory({ ...EMPTY_HISTORY_ROWS, ...rows }, NAMES, { codes: true })), /GIFT[\s\S]*LAWYER30|LAWYER30[\s\S]*GIFT/);
});

test("codes used, management offers and the account's own decisions are in it", () => {
  // a role that manages codes (settings.write) reads their names
  const out = buildAccountHistory({
    ...EMPTY_HISTORY_ROWS,
    redemptions: [{ id: "r1", coupon_code: "GIFT", kind: "points", item_id: null, points: 40, library_days: null, status: "granted", receipt_number: "F-1", granted_at: "2026-12-01T10:00:00Z", created_at: "2026-12-01T10:00:00Z" }, { id: "r2", coupon_code: "NO", kind: "points", item_id: null, points: 40, library_days: null, status: "void", receipt_number: "F-2", granted_at: null, created_at: "2026-12-01T10:00:00Z" }],
    couponUses: [{ id: 1, discount_applied: "17.25", created_at: "2026-12-02T10:00:00Z", code: "LAWYER30" }],
    offers: [{ id: "x", title: "هدية", giftLineAr: "٣٠ يومًا من المكتبة", createdAt: "2026-12-03T10:00:00Z", endsAt: "2026-12-30T10:00:00Z", reason: "مؤتمر", grantedByName: "خالد", stateAr: "لم تُستلم بعد" }],
    audits: [audit({ action: "staff_role_updated", before: { staff_role: "auditor" }, after: { staff_role: "operations" }, metadata: { reason: "تكليف" }, created_at: "2026-12-04T10:00:00Z" })],
  }, NAMES, { codes: true });
  assert.deepEqual(out.map((e) => e.kind), ["account", "offer", "coupon", "coupon"]);
  assert.match(out[0].detailAr ?? "", /مراجع.*عمليات/);
  assert.deepEqual([out[0].reasonAr, out[1].by, out[1].reasonAr], ["تكليف", "خالد", "مؤتمر"]);
  assert.match(out[2].titleAr, /LAWYER30/);
});

test("an audit action with no line here is left to the audit log, and an admin no longer known is «مسؤول سابق»", () => {
  assert.equal(build({ audits: [audit({ action: "admin_view_as_page" })] }).length, 0);
  const [e] = buildAccountHistory({ ...EMPTY_HISTORY_ROWS, audits: [audit({ action: "user_suspended" })] }, new Map());
  assert.equal(e.by, "مسؤول سابق");
});

test("every admin named in the rows is asked for once, in one read", () => {
  const rows = { ...EMPTY_HISTORY_ROWS, points: [{ id: 1, delta: 5, reason: "credit", ref: `grant:${ADMIN}:x`, created_at: "2026-12-01T00:00:00Z" }], audits: [audit({ action: "user_suspended" })] };
  assert.deepEqual(historyActorIds(rows), [ADMIN]);
});

// ── the wiring ──────────────────────────────────────────────────────────────

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8");

test("money lines are read only for a role that reads payments, and a failed source is named", () => {
  const server = read("lib/admin/accountHistoryServer.ts");
  assert.ok(server.includes("if (money)") || /money \?/.test(server));
  assert.ok(server.includes("failed"));
  assert.ok(server.includes("before:before_state") && server.includes("after:after_state"), "the audit table names them _state");
  const route = read("app/api/v1/admin/users/[id]/history/route.ts");
  assert.ok(route.includes('requireStaff("read")') && route.includes('staffCan(gate.access, "payments.read")'));
  assert.ok(route.includes('staffCan(gate.access, "settings.write")'), "code names: the coupon pages' own permission");
  assert.doesNotMatch(route + server, /\.(insert|update|upsert|delete)\(/, "a history writes nothing");
});
