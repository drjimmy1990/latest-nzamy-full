/**
 * consultantLibraryPrice.test.ts — release 30 track B, OWN16-26 (owner v9,
 * 16 Dec 2026): an independent legal consultant buys the library at the
 * lawyer's prices — 1,199 / 1,990 / 3,790 / 6,990 SAR before VAT. Already so
 * in the code; this locks it. The consultant is a `lawyer` account (practice
 * kind 'consultant'): the library's buyers include lawyer, the consultant's
 * refused list holds the office plans only, and one book prices everyone.
 *
 * Run: node --test src/lib/pricing/consultantLibraryPrice.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { PRICE_BOOK } from "./priceBook.ts";
import { CONSULTANT_REFUSED_PLAN_ID_LIST } from "./audienceForUserType.ts";
import { LIBRARY_ELIGIBLE_USER_TYPES } from "../library/libraryPurchaseEligibility.ts";
import { buyerAllowed, PAYABLE_ITEMS, quote } from "../payments/catalog.ts";

const LAWYER_LIBRARY: Record<string, number> = { "lib-m1": 1199, "lib-q1": 1990, "lib-q2": 3790, "lib-annual": 6990 };

test("OWN16-26: the consultant's library is the lawyer's — same items, same prices, the lawyer account may buy them", () => {
  assert.ok(LIBRARY_ELIGIBLE_USER_TYPES.includes("lawyer"));
  for (const [id, sar] of Object.entries(LAWYER_LIBRARY)) {
    assert.equal(PRICE_BOOK[id].prices.once?.sar, sar, id);
    assert.equal(buyerAllowed(PAYABLE_ITEMS[id], "lawyer"), true, id);
    assert.ok(!CONSULTANT_REFUSED_PLAN_ID_LIST.includes(id), `${id} is not refused to a consultant`);
    const q = quote(id, "once", undefined, new Date("2027-01-05T08:00:00Z"));
    assert.equal(q.ok && q.netHalalas, sar * 100, id);
  }
  // what the consultant IS refused: the office plans only
  assert.deepEqual([...CONSULTANT_REFUSED_PLAN_ID_LIST], ["lawyer-pro", "lawyer-bundle"]);
});
