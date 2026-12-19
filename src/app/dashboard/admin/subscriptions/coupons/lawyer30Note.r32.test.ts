/**
 * Owner v10 (19 Dec 2026, A 1.9 / live note 2): the coupons page says, in one
 * read-only line at its top, that LAWYER30 is an offer and not a coupon, and
 * links to its card on the offers page.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/subscriptions/coupons/lawyer30Note.r32.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = read("./page.tsx");
const at = page.indexOf('data-note="lawyer30"');
const note = page.slice(page.lastIndexOf("<p", at), page.indexOf("</p>", at));

test("one read-only line under the title, before the coupons: LAWYER30 is an offer, not a coupon", () => {
  assert.ok(at > 0, "the line is on the page");
  assert.ok(at > page.indexOf("الكوبونات والخصومات</h1>") && at < page.indexOf("مراجعة نطاق كوبونات الخصم"), "at the top");
  assert.match(note, /LAWYER30/);
  assert.match(note, /عرض وليس كوبوناً/);
  assert.doesNotMatch(note, /<button|<input|onClick/, "it changes nothing");
});

test("its link opens the LAWYER30 card, which the offers page always draws", () => {
  assert.match(note, /<Link href="\/dashboard\/admin\/offers#lawyer30-title"/);
  assert.match(read("../../offers/_components/Lawyer30Card.tsx"), /id="lawyer30-title"/);
  assert.match(read("../../offers/page.tsx"), /\n {6}<Lawyer30Card \/>/);
});
