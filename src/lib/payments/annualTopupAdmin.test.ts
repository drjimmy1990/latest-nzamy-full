/**
 * annualTopupAdmin.test.ts — release 32 track B (owner v10, 19 Dec 2026): the
 * admin edits the yearly discount of every plan of the map, by its Arabic name,
 * and saving one line never changes or drops another — nor writes zeros for a
 * plan nobody set (SQL 20270121_20 would then keep the zeros as the admin's word).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/annualTopupAdmin.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { annualAdminFields, annualAdminMap, annualAdminRows } from "./annualTopupAdmin.ts";
import { annualTopupDiscountIssue, DEFAULT_ANNUAL_TOPUP_DISCOUNT, OWNER_V10_TOPUP_DISCOUNT } from "./annualTopupDiscount.ts";

const LIVE = { ...DEFAULT_ANNUAL_TOPUP_DISCOUNT, ...OWNER_V10_TOPUP_DISCOUNT };
const PRO = ["topup-500", "topup-1000", "topup-2500", "topup-5000", "topup-10000"];

test("every plan of the map has a line with its Arabic name and the packs it may discount", () => {
  assert.deepEqual(annualAdminRows(LIVE).map((r) => [r.planId, r.nameAr]), [
    ["ind-ai", "الباقة الذكية"],
    ["lawyer-pro", "إدارة المكتب"],
    ["firm-basic", "مكتب المحاماة (٥ مستخدمين)"],
    ["lawyer-bundle", "إدارة المكتب + المكتبة القانونية"],
    ["firm-enterprise", "شركة المحاماة (١٥ مستخدماً)"],
    ["lib-annual", "المكتبة القانونية — سنوي"],
    ["lawyer-founder-2026", "باقة المحامي المؤسس"],
  ]);
  const packs = Object.fromEntries(annualAdminRows(LIVE).map((r) => [r.planId, r.packs]));
  assert.deepEqual(packs["ind-ai"], ["topup-100", "topup-250"]);
  for (const id of Object.keys(OWNER_V10_TOPUP_DISCOUNT)) assert.deepEqual(packs[id], PRO, id);
  // the lines are there before the new setting is stored, and a plan someone added later gets one too
  assert.equal(annualAdminRows(DEFAULT_ANNUAL_TOPUP_DISCOUNT).length, 7);
  const more = annualAdminRows({ ...LIVE, "consultant-independent": { "topup-500": 3 } });
  assert.deepEqual([more.length, more.at(-1)?.nameAr, more.at(-1)?.packs], [8, "المستشار القانوني المستقل", PRO]);
});

test("a saved form gives the same map back; one changed number changes that number only", () => {
  const fields = annualAdminFields(LIVE);
  assert.equal(fields["lawyer-pro"]["topup-500"], "5");
  assert.deepEqual(annualAdminMap(LIVE, fields), LIVE);
  const next = annualAdminMap(LIVE, { ...fields, "lib-annual": { ...fields["lib-annual"], "topup-1000": " 12 " } });
  assert.deepEqual(next, { ...LIVE, "lib-annual": { ...LIVE["lib-annual"], "topup-1000": 12 } });
  assert.equal(annualTopupDiscountIssue(next), null);
});

test("before the plans are in the setting: their fields are empty, and saving the smart plan adds none of them", () => {
  const stored = DEFAULT_ANNUAL_TOPUP_DISCOUNT;
  const fields = annualAdminFields(stored);
  assert.deepEqual(Object.values(fields["lawyer-pro"]), ["", "", "", "", ""]);
  assert.deepEqual(annualAdminMap(stored, { ...fields, "ind-ai": { "topup-100": "6", "topup-250": "15" } }), { "ind-ai": { "topup-100": 6, "topup-250": 15 } });
  // typing one of them adds that plan; its empty packs are «no discount»
  assert.deepEqual(annualAdminMap(stored, { ...fields, "lawyer-pro": { ...fields["lawyer-pro"], "topup-500": "4" } }), {
    ...stored, "lawyer-pro": { "topup-500": 4, "topup-1000": 0, "topup-2500": 0, "topup-5000": 0, "topup-10000": 0 },
  });
});

test("clearing a stored plan writes 0, so the plan is named as «no discount» and stays so; a percent no field shows is kept", () => {
  const fields = annualAdminFields(LIVE);
  const cleared = annualAdminMap(LIVE, { ...fields, "firm-basic": Object.fromEntries(PRO.map((id) => [id, ""])) });
  assert.deepEqual(cleared?.["firm-basic"], Object.fromEntries(PRO.map((id) => [id, 0])));
  const odd = { "ind-ai": { "topup-100": 5, "topup-250": 15, "topup-500": 2 } };
  assert.deepEqual(annualAdminMap(odd, annualAdminFields(odd))?.["ind-ai"], odd["ind-ai"]);
});

test("a number that is not a whole percent from 0 to 50 saves nothing", () => {
  const fields = annualAdminFields(LIVE);
  for (const bad of ["51", "-1", "2.5", "x", "5%"]) assert.equal(annualAdminMap(LIVE, { ...fields, "lib-annual": { ...fields["lib-annual"], "topup-500": bad } }), null, bad);
});

test("the admin card draws the rows and saves through them", () => {
  const card = readFileSync(new URL("../../app/dashboard/admin/settings/_components/PaymentRulesCard.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(card, /annualAdminRows\(annualStored\)\.map\(/);
  assert.match(card, /const value = annualAdminMap\(annualStored, annualPct\);/);
  assert.match(card, /save\(ANNUAL_TOPUP_DISCOUNT_KEY, value\)/);
  assert.doesNotMatch(card, /لم تُحدَّد بعد نسب لمشتركي باقات المحامين/);
  assert.match(card, /«شركة مؤسسة» تحصل دائماً على الخصم والنقاط الإضافية معاً/);
});
