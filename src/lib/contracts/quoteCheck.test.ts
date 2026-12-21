/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/contracts/quoteCheck.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { quoteFinder } from "./quoteCheck.ts";

const CONTRACT = `البند الرابع: المسؤولية.
لا يتحمّل المورّد أي مسؤولية عن الأضرار مهما كان سببها،
ولا تتجاوز مسؤوليته قيمة آخر فاتورة. البند ٥: السداد خلال 30 يوماً.`;

test("a quote is found whatever its tashkeel, line breaks, punctuation and digits", () => {
  const found = quoteFinder(CONTRACT);
  for (const q of ["لا يتحمل المورد أي مسؤولية عن الأضرار", "مهما كان سببها، ولا تتجاوز مسؤوليته", "«السداد خلال ٣٠ يوماً»", "لا يتحمّل المورّد ... قيمة آخر فاتورة", "المسؤولية […] السداد"]) {
    assert.equal(found(q), true, q);
  }
});

test("a quote the contract does not have is not found, and half a word is no match", () => {
  const found = quoteFinder(CONTRACT);
  for (const q of ["يتحمل المورد كامل المسؤولية", "لا يتحمّل المورّد ... غرامة يومية", "المور", "", "...", "السداد خلال 60 يوماً"]) {
    assert.equal(found(q), false, q);
  }
});
