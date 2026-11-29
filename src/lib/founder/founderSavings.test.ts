/**
 * l20 (LAWYER30 spec v3.4 §7.2 item ٣, T-LIB30-21): the /founder stand-alone
 * prices and the «٧٥٪ إلى ٨٥٪» saving come from the price book and the
 * drafter's prices — never typed by hand.
 *
 * Negative control (run by hand, 2026-11-29): dropping the office
 * management from the basis (library + works only) gives 63 % → the first
 * test fails. (Dropping the 100 points alone still floors to 75 / 85.)
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/founder/founderSavings.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { PAYABLE_ITEMS, type PayableItem } from "../payments/catalog.ts";
import { founderSavings, founderStandaloneGroups, DEFAULT_DRAFT_KINDS_VIEW } from "./founderSavings.ts";

test("the owner's «توفير ٧٥٪–٨٥٪» reproduces from today's book (floored)", () => {
  const s = founderSavings();
  assert.ok(s);
  assert.equal(s.minPct, 75);
  assert.equal(s.maxPct, 85);
  assert.equal(s.minPctAr, "٧٥٪");
  assert.equal(s.maxPctAr, "٨٥٪");
  assert.equal(s.libraryYearAr, "٦٬٩٩٠");
  assert.equal(s.officeYearAr, "٣٬٩٩٠");
  assert.equal(s.worksMinAr, "٢٠٠");
  assert.equal(s.worksMaxAr, "١٬٥٠٠");
  assert.equal(s.worksCountAr, "٦");
  assert.equal(s.pointsAr, "١٠٠");
});

test("no founder price (or no yearly library) → no figure at all", () => {
  const noFounder = Object.fromEntries(Object.entries(PAYABLE_ITEMS).filter(([id]) => id !== "lawyer-founder-2026"));
  assert.equal(founderSavings(noFounder), null);
  const noLibrary = Object.fromEntries(Object.entries(PAYABLE_ITEMS).filter(([id]) => id !== "lib-annual"));
  assert.equal(founderSavings(noLibrary), null);
  assert.equal(founderSavings(PAYABLE_ITEMS, []), null);
});

test("the table: library, office, bundle, drafter points, founder points — from the book", () => {
  const groups = founderStandaloneGroups();
  const flat = Object.fromEntries(groups.map((g) => [g.title, g.rows.map((r) => `${r.label}=${r.amount}`)]));
  // l20: the campaign's lib-m1 (1,199 SAR, 30 days) is on sale, so it leads the library row
  assert.deepEqual(flat["المكتبة القانونية"], ["شهري=١٬١٩٩ ر.س", "ربع سنوي=١٬٩٩٠ ر.س", "نصف سنوي=٣٬٧٩٠ ر.س", "سنوي=٦٬٩٩٠ ر.س"]);
  assert.deepEqual(flat["إدارة المكتب"], ["ربع سنوي=١٬٢٠٠ ر.س", "نصف سنوي=٢٬١٩٠ ر.س", "سنوي=٣٬٩٩٠ ر.س"]);
  assert.deepEqual(flat["إدارة المكتب مع المكتبة القانونية"], ["سنوي=٩٬٣٣٣ ر.س"]);
  assert.deepEqual(
    flat["أعمال الصائغ القانوني بالنقاط"].map((r) => r.split("=")[1]),
    ["٢٠٠ نقطة", "٥٠٠ نقطة", "٨٠٠ نقطة", "١٬٥٠٠ نقطة"],
  );
  assert.deepEqual(flat["مساعد المكتبة الذكي"], ["نقاط باقة المؤسس=١٠٠ نقطة"]);
  assert.equal(DEFAULT_DRAFT_KINDS_VIEW.length, 8, "every founder drafter kind");
});

test("lib-m1 (1,199 SAR) joins the library row by itself once the book sells it", () => {
  const q1 = PAYABLE_ITEMS["lib-q1"];
  const m1: PayableItem = Object.freeze({ ...q1, id: "lib-m1", prices: { once: 119_900 }, listedPrices: { once: 119_900 } });
  const groups = founderStandaloneGroups({ ...PAYABLE_ITEMS, "lib-m1": m1 });
  assert.deepEqual(groups[0].rows[0], { label: "شهري", amount: "١٬١٩٩ ر.س" });
  assert.equal(founderStandaloneGroups()[0].rows.some((r) => r.label === "شهري"), "lib-m1" in PAYABLE_ITEMS);
});
