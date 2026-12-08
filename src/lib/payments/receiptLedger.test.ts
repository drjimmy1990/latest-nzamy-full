/**
 * receiptLedger.ts — every NZ receipt number in one list, in sequence (owner
 * package 2026-12-07 §١ item 8: the free-activation receipts NZ-2026-000005/6
 * must show beside the paid ones so the admin sees the numbers in order).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/receiptLedger.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReceiptLedger,
  filterLedger,
  freeActivationEntry,
  orderEntry,
  paymentLinkEntry,
  receiptSeq,
  redactPaymentLinks,
  type ReceiptEntry,
  type ReceiptPage,
} from "./receiptLedger.ts";

const e = (seq: number, source: ReceiptEntry["source"] = "order", extra: Partial<ReceiptEntry> = {}): ReceiptEntry => ({
  number: `NZ-2026-${String(seq).padStart(6, "0")}`,
  seq,
  source,
  id: `${source}-${seq}`,
  status: "paid",
  totalHalalas: source === "free_activation" ? 0 : 100,
  at: "2026-12-01T10:00:00.000Z",
  userId: null,
  label: "x",
  live: true,
  ...extra,
});
const seqs = (rows: ReturnType<typeof buildReceiptLedger>["rows"]) =>
  rows.map((r) => (r.kind === "receipt" ? r.entry.seq : `gap ${r.fromSeq}-${r.toSeq}`));

test("receiptSeq: the numeric part of NZ-<year>-<6+ digits>, null for anything else", () => {
  assert.equal(receiptSeq("NZ-2026-000005"), 5);
  assert.equal(receiptSeq("NZ-2027-1000000"), 1_000_000);
  for (const bad of [null, undefined, "", "REC-2026-00001", "CN-2026-000001", "NZ-2026-12", "NZ-26-000001", 5]) {
    assert.equal(receiptSeq(bad), null, String(bad));
  }
});

test("the prod case: paid 1–4 and free activations 5–6 read as one list, newest first, no gap", () => {
  const out = buildReceiptLedger([
    { source: "order", entries: [e(1), e(2), e(3), e(4)], full: false },
    { source: "free_activation", entries: [e(5, "free_activation"), e(6, "free_activation")], full: false },
    { source: "payment_link", entries: [], full: false },
  ]);
  assert.deepEqual(seqs(out.rows), [6, 5, 4, 3, 2, 1]);
  assert.equal(out.truncated, false);
  assert.equal(out.floorSeq, null);
});

test("a number no table holds is a gap row, between its neighbours and below the lowest down to 1", () => {
  const out = buildReceiptLedger([
    { source: "order", entries: [e(9), e(4), e(3)], full: false },
    { source: "free_activation", entries: [e(6, "free_activation", { status: "void" })], full: false },
  ]);
  assert.deepEqual(seqs(out.rows), [9, "gap 7-8", 6, "gap 5-5", 4, 3, "gap 1-2"]);
  // a void redemption keeps its number and its row
  const six = out.rows.find((r) => r.kind === "receipt" && r.entry.seq === 6);
  assert.equal(six?.kind === "receipt" && six.entry.status, "void");
});

test("a full page cuts the window at the highest of the full pages' lowest numbers: older rows and gaps are not claimed", () => {
  const pages: ReceiptPage[] = [
    // full: the table has older rows than these
    { source: "order", entries: [e(20), e(18), e(15)], full: true },
    // short: complete
    { source: "free_activation", entries: [e(19, "free_activation"), e(12, "free_activation"), e(2, "free_activation")], full: false },
  ];
  const out = buildReceiptLedger(pages);
  assert.equal(out.floorSeq, 15);
  assert.equal(out.truncated, true);
  assert.deepEqual(seqs(out.rows), [20, 19, 18, "gap 16-17", 15]);
});

test("duplicates (the same number twice) are kept and never read as a gap", () => {
  const out = buildReceiptLedger([
    { source: "order", entries: [e(3)], full: false },
    { source: "payment_link", entries: [e(3, "payment_link"), e(2, "payment_link"), e(1, "payment_link")], full: false },
  ]);
  assert.deepEqual(seqs(out.rows), [3, 3, 2, 1]);
});

test("filterLedger: one source drops the gap rows and the other sources; «all» keeps everything", () => {
  const ledger = buildReceiptLedger([
    { source: "order", entries: [e(4), e(1)], full: false },
    { source: "free_activation", entries: [e(3, "free_activation")], full: false },
  ]);
  assert.deepEqual(seqs(filterLedger(ledger, "all")), [4, 3, "gap 2-2", 1]);
  assert.deepEqual(seqs(filterLedger(ledger, "free_activation")), [3]);
  assert.deepEqual(seqs(filterLedger(ledger, "order")), [4, 1]);
});

test("review I1: one full page and nothing older elsewhere still says older receipts may exist, and claims no gap under it", () => {
  const out = buildReceiptLedger([
    { source: "order", entries: [e(500), e(499), e(201)], full: true },
    { source: "free_activation", entries: [], full: false },
    { source: "payment_link", entries: [], full: false },
  ]);
  assert.equal(out.floorSeq, 201);
  assert.equal(out.truncated, true);
  assert.deepEqual(seqs(out.rows), [500, 499, "gap 202-498", 201]);
});

test("review m2: a source's own filter keeps the rows it read under another table's floor", () => {
  const ledger = buildReceiptLedger([
    { source: "order", entries: [e(20), e(18), e(15)], full: true },
    { source: "free_activation", entries: [e(19, "free_activation"), e(12, "free_activation"), e(2, "free_activation")], full: false },
  ]);
  assert.deepEqual(seqs(filterLedger(ledger, "all")), [20, 19, 18, "gap 16-17", 15]);
  assert.deepEqual(seqs(filterLedger(ledger, "free_activation")), [19, 12, 2]);
  assert.deepEqual(seqs(filterLedger(ledger, "order")), [20, 18, 15]);
});

test("review I5: payment links lose their title and account for a role that does not manage them; the rest stays", () => {
  const out = redactPaymentLinks([
    e(3, "payment_link", { label: "استشارة للسيد فلان", userId: "u9" }),
    e(2, "order", { label: "library-monthly", userId: "u2" }),
  ]);
  assert.equal(out[0].label, "");
  assert.equal(out[0].userId, null);
  assert.equal(out[0].redacted, true);
  assert.equal(out[0].number, "NZ-2026-000003");
  assert.equal(out[0].totalHalalas, 100);
  assert.equal(out[1].label, "library-monthly");
  assert.equal(out[1].userId, "u2");
  assert.equal(out[1].redacted, undefined);
});

test("row mappers: each table's row → an entry; no parseable number → null", () => {
  const order = orderEntry({ id: "o1", user_id: "u1", item_id: "library-monthly", status: "paid", total_halalas: 11500, receipt_number: "NZ-2026-000004", created_at: "2026-12-01T00:00:00Z", paid_at: "2026-12-01T00:05:00Z", live: false });
  assert.deepEqual(order, { number: "NZ-2026-000004", seq: 4, source: "order", id: "o1", status: "paid", totalHalalas: 11500, at: "2026-12-01T00:05:00Z", userId: "u1", label: "library-monthly", live: false });
  const free = freeActivationEntry({ id: "r1", user_id: null, coupon_code: "FREE100", status: "granted", net_halalas: 0, receipt_number: "NZ-2026-000005", created_at: "2026-12-02T00:00:00Z", granted_at: null });
  assert.equal(free?.seq, 5);
  assert.equal(free?.source, "free_activation");
  assert.equal(free?.totalHalalas, 0);
  assert.equal(free?.label, "FREE100");
  assert.equal(free?.at, "2026-12-02T00:00:00Z");
  assert.equal(free?.live, null);
  assert.equal(free?.freeItem, undefined, "no item columns read: no item");
  const plan = freeActivationEntry({ id: "r3", coupon_code: "LAW100", status: "granted", net_halalas: 0, receipt_number: "NZ-2026-000006", created_at: "2026-12-02T00:00:00Z", kind: "plan", item_id: "lawyer-pro", billing: "monthly", points: null, library_days: null });
  assert.deepEqual(plan?.freeItem, { kind: "plan", item_id: "lawyer-pro", billing: "monthly", points: null, library_days: null });
  const link = paymentLinkEntry({ id: "l1", user_id: null, title: "استشارة", status: "paid", total_halalas: 57500, receipt_number: "NZ-2026-000007", created_at: "2026-12-03T00:00:00Z", paid_at: "2026-12-03T01:00:00Z", mode: "test" });
  assert.equal(link?.seq, 7);
  assert.equal(link?.label, "استشارة");
  assert.equal(link?.live, false);
  assert.equal(orderEntry({ id: "o2", receipt_number: null }), null);
  assert.equal(freeActivationEntry({ id: "r2", receipt_number: "REC-2026-00001" }), null);
});
