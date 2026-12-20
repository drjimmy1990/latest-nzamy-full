/**
 * AddDeadlineModal's day counts (owner v10, 19 Dec 2026, track D item 5):
 * «يوم واحد», «يومان», «٣–١٠ أيام», «١١ يوماً فأكثر» — one helper, daysAr.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { daysAr } from "../../../../lib/payments/accountCouponView.ts";

const src = readFileSync(new URL("./AddDeadlineModal.tsx", import.meta.url), "utf8");

test("daysAr: 1, 2, 3–10, 11 and more", () => {
  assert.equal(daysAr(1), "يوم واحد");
  assert.equal(daysAr(2), "يومان");
  assert.equal(daysAr(3), "٣ أيام");
  assert.equal(daysAr(10), "١٠ أيام");
  assert.equal(daysAr(11), "١١ يوماً");
  assert.equal(daysAr(15), "١٥ يوماً");
});

test("the deadline form counts days with daysAr, never «١ أيام» or «١٠ يوماً»", () => {
  assert.match(src, /import \{ daysAr \} from "@\/lib\/payments\/accountCouponView";/);
  assert.match(src, /\{r\.titleAr\} — \{daysAr\(r\.periodDays\)\}/);
  assert.match(src, /\{daysAr\(n\)\}\s*\n/);
  assert.match(src, /رُحِّلت \{daysAr\(result\.computation\.rolledPast\.length\)\} بسبب/);
  assert.doesNotMatch(src, /\)\} يوماً/);
  assert.doesNotMatch(src, /\)\} أيام/);
  assert.doesNotMatch(src, /\)\} يوم /);
});
