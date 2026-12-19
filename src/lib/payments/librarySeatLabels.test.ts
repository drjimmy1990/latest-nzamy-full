/**
 * librarySeatLabels.test.ts — release 30 track B: receipts, order lists and
 * the payment result name the count of named library seats; a paid firm bundle
 * says where its seat is assigned.
 *
 * Run: node --test src/lib/payments/librarySeatLabels.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { billingOrderItemAr, receiptView, type BillingOrder } from "./billingView.ts";
import { paymentResultView } from "./resultView.ts";
import { FIRM_BUNDLE_SEAT_SENTENCE_AR, LIBRARY_SEAT_ENTITY_NOTICE_AR } from "../pricing/librarySeats.ts";

const ORDER: BillingOrder = {
  id: "00000000-0000-0000-0000-00000000b0c1", item_id: "library-seats", billing: "yearly",
  net_halalas: 2695000, vat_halalas: 404250, total_halalas: 3099250, currency: "SAR", status: "paid",
  receipt_number: "NZ-7", paid_at: "2027-01-05T08:00:00.000Z", refunded_halalas: 0,
};

test("a seat order's receipt and order line name the count; without a read count, the plain name", () => {
  assert.equal(billingOrderItemAr({ ...ORDER, seat_count: 5 }), "مقاعد المكتبة القانونية بالاسم — سنوي (٥ مقاعد للمكتبة بالاسم)");
  assert.equal(billingOrderItemAr(ORDER), "مقاعد المكتبة القانونية بالاسم — سنوي");
  assert.match(String(receiptView({ ...ORDER, seat_count: 2 }, null)?.item), /مقعدان للمكتبة بالاسم/);
  // bundles name their one / two seats in the book's own label
  assert.match(billingOrderItemAr({ item_id: "firm-bundle-5" }), /مقعد مكتبة واحد بالاسم/);
  assert.match(billingOrderItemAr({ item_id: "firm-bundle-15" }), /مقعدان للمكتبة بالاسم/);
});

test("payment result: a seat order names count + seat page (+ the entity notice); a bundle adds the seat line", () => {
  const seats = paymentResultView({ outcome: "granted" }, { id: ORDER.id, kind: "seats", item_id: "library-seats", billing: "yearly", status: "paid", receipt_number: "NZ-7", seat_count: 3, seat_entity: "government" });
  assert.equal(seats.tone, "success");
  assert.equal(seats.title, "تم الدفع وأُضيفت مقاعد المكتبة");
  assert.match(seats.body, /٣ مقاعد للمكتبة بالاسم/);
  assert.ok(seats.body.includes(LIBRARY_SEAT_ENTITY_NOTICE_AR));
  const bundle = paymentResultView({ outcome: "granted" }, { id: ORDER.id, kind: "plan", item_id: "firm-bundle-5", billing: "yearly", status: "paid", receipt_number: null });
  assert.ok(bundle.body.endsWith(FIRM_BUNDLE_SEAT_SENTENCE_AR));
  const firmPlan = paymentResultView({ outcome: "granted" }, { id: ORDER.id, kind: "plan", item_id: "firm-basic", billing: "yearly", status: "paid", receipt_number: null });
  assert.ok(!firmPlan.body.includes(FIRM_BUNDLE_SEAT_SENTENCE_AR));
  // a refund review is never told the seats were added
  const review = paymentResultView({ outcome: "already_done", reason: "already_entitled" }, { id: ORDER.id, kind: "plan", item_id: "firm-bundle-5", billing: "yearly", status: "paid", receipt_number: null });
  assert.ok(!review.body.includes(FIRM_BUNDLE_SEAT_SENTENCE_AR));
});

test("payment result: a seat order whose card was refused, or that was closed, offers «حاول مرة أخرى» for the same count", () => {
  const order = { id: ORDER.id, kind: "seats", item_id: "library-seats", billing: "yearly", status: "pending", receipt_number: null, seat_count: 3, seat_entity: "firm" };
  assert.equal(paymentResultView({ outcome: "failed", reason: "declined" }, order).retryHref, "/checkout?item=library-seats&billing=yearly&seats=3");
  assert.equal(paymentResultView({ outcome: "already_done", reason: "order_cancelled" }, order).retryHref, "/checkout?item=library-seats&billing=yearly&seats=3");
  // no count on the order: no link to a checkout that would refuse it
  for (const seat_count of [null, undefined, 0, 1.5]) {
    assert.equal(paymentResultView({ outcome: "failed" }, { ...order, seat_count }).retryHref, undefined);
  }
});

test("wiring: the receipt and the result page read the seat count from the order (service client)", () => {
  const core = readFileSync(new URL("./billingCore.ts", import.meta.url), "utf8");
  assert.equal(core.match(/seat_count:metadata->library_seats->count/g)?.length, 2, "the user's receipt and the staff invoice");
  const page = readFileSync(new URL("../../app/payments/result/page.tsx", import.meta.url), "utf8");
  assert.match(page, /seat_count:metadata->library_seats->count, seat_entity:metadata->library_seats->>entity_kind/);
  const fulfil = readFileSync(new URL("./fulfillCore.ts", import.meta.url), "utf8");
  assert.match(fulfil, /item\.kind === "seats" \? librarySeatsPaidNoticeAr\(/);
});
