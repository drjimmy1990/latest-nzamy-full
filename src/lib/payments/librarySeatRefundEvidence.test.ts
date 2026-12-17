/**
 * librarySeatRefundEvidence.test.ts — release 30 review (18 Dec 2026): the
 * admin's refund verdict for a firm bundle or an extra-seat order counts the
 * use of the seats' named holders since payment (their library-assistant runs,
 * the points the seats gave them, their full-text reads), not only the buying
 * account's.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readRefundEvidence } from "./refundEvidence.ts";
import { orderIncludesLibrary, refundEligibility } from "./refundEligibility.ts";
import { fakeDb, type FakeQuery } from "./fakeDb.test-helper.ts";

const BUYER = "00000000-0000-0000-0000-0000000000b1";
const H1 = "00000000-0000-0000-0000-0000000000c1";
const H2 = "00000000-0000-0000-0000-0000000000c2";
const PAID = "2026-12-01T10:00:00.000Z";
const has = (q: FakeQuery, op: string, col: string) => q.filters.some(([o, c]) => o === op && c === col);
const inList = (q: FakeQuery, col: string) => (q.filters.find(([o, c]) => o === "in" && c === col)?.[2] ?? []) as unknown[];

function db(opts: { seatsErr?: string; holderRuns?: number; holderReads?: string[] } = {}) {
  return fakeDb((q) => {
    if (q.table === "library_seats") return opts.seatsErr ? { error: { code: opts.seatsErr } } : { data: [{ id: "s1" }, { id: "s2" }] };
    if (q.table === "library_seat_events") return { data: [{ holder_after: H1 }, { holder_after: H2 }, { holder_after: H1 }, { holder_after: BUYER }] };
    if (q.table === "ai_runs") {
      if (has(q, "in", "user_id")) {
        return { data: Array.from({ length: opts.holderRuns ?? 1 }, () => ({ tool: "library-assistant", created_at: "2026-12-02T10:00:00.000Z" })) };
      }
      return { data: [] };
    }
    if (q.table === "points_ledger") {
      if (has(q, "in", "ref")) return { data: [{ lot_id: "lot-1" }, { lot_id: "lot-2" }] };
      if (has(q, "in", "lot_id")) return { data: [{ delta: -20 }, { delta: -10 }, { delta: 5 }] };
      return { data: [] };
    }
    if (q.table === "full_text_reads") {
      if (has(q, "in", "user_id")) return { data: (opts.holderReads ?? ["d1", "d2"]).map((doc_key) => ({ doc_key })) };
      return { data: [{ doc_key: "d1" }] };
    }
    return { data: [] };
  });
}

const seatOrder = { id: "o1", user_id: BUYER, kind: "seats", paid_at: PAID, item_id: "library-seats" };
const bundleOrder = { id: "o2", user_id: BUYER, kind: "plan", paid_at: PAID, item_id: "firm-bundle-5" };
const NO_LOTS = { total: 0, used: 0, readFailed: false };

test("an extra-seat order includes the library (the full-text rule applies to it)", () => {
  assert.equal(orderIncludesLibrary({ kind: "seats", item_id: "library-seats" }), true);
  assert.equal(orderIncludesLibrary({ kind: "topup", item_id: "topup-500" }), false);
});

test("the seats' holders' assistant runs, seat points and full-text reads are counted", async () => {
  const d = db({ holderRuns: 2, holderReads: ["d1", "d2", "d3"] });
  const ev = await readRefundEvidence(d.client, seatOrder, NO_LOTS);
  assert.equal(ev.readFailed, false);
  assert.equal(ev.aiRuns.length, 2);
  assert.equal(ev.pointsDebited, 25); // 20 + 10 used, 5 given back
  assert.equal(ev.fullTextReads, 3); // the buyer's d1 and the holders' d1, d2, d3: three documents
  const runs = d.log.find((q) => q.table === "ai_runs" && has(q, "in", "user_id"));
  assert.deepEqual([...inList(runs!, "user_id")].sort(), [H1, H2].sort()); // distinct, the buyer is read on his own
  assert.deepEqual(inList(runs!, "tool"), ["library-assistant"]);
  const refs = d.log.find((q) => q.table === "points_ledger" && has(q, "in", "ref"));
  assert.deepEqual(inList(refs!, "ref"), ["library_seat:s1", "library_seat:s2"]);
});

test("a firm bundle reads its seats' holders too, and the verdict is no longer «eligible»", async () => {
  const ev = await readRefundEvidence(db().client, bundleOrder, NO_LOTS);
  assert.equal(ev.aiRuns.length, 1);
  const v = refundEligibility(bundleOrder, new Date("2026-12-03T10:00:00.000Z"), ev);
  assert.notEqual(v?.state, "eligible");
});

test("a failed seat read marks the evidence unverified (never «eligible»); before the seats SQL ran, there are no seats", async () => {
  assert.equal((await readRefundEvidence(db({ seatsErr: "XX000" }).client, seatOrder, NO_LOTS)).readFailed, true);
  const before = await readRefundEvidence(db({ seatsErr: "42P01" }).client, seatOrder, NO_LOTS);
  assert.equal(before.readFailed, false);
  assert.equal(before.aiRuns.length, 0);
});

test("any other order reads no seats", async () => {
  const d = db();
  await readRefundEvidence(d.client, { id: "o3", user_id: BUYER, kind: "plan", paid_at: PAID, item_id: "firm-basic" }, NO_LOTS);
  assert.equal(d.log.some((q) => q.table === "library_seats"), false);
});
