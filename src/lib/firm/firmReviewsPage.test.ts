/**
 * Owner v9 (16 Dec 2026), rule ح١١: «تعرض «تقييماتي» للمعطيات الشخصية فقط حتى تتوفر
 * بيانات مكتب حقيقية». The page reads the reader's own reviews
 * (/api/v1/reviews/mine), so neither its title nor its menu row calls them the
 * firm's, and the publish switch is offered only to the two who may move it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRM_SIDEBAR } from "../../constants/navigation.sidebars.legal.ts";

const page = readFileSync(new URL("../../app/dashboard/firm/reviews/page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const mine = readFileSync(new URL("../../app/api/v1/reviews/mine/route.ts", import.meta.url), "utf8");

test("the menu row and the page title say «تقييماتي»", () => {
  const row = FIRM_SIDEBAR.flatMap((g) => g.items).find((i) => i.href === "/dashboard/firm/reviews");
  assert.equal(row?.label, "تقييماتي");
  assert.match(page, /\n\s*تقييماتي\n\s*<\/h1>/);
  assert.match(page, /لا تُجمع هنا تقييمات أعضاء المكتب/);
});

test("the rows are the reader's own", () => {
  assert.match(page, /<ReviewsPanel isDark=\{isDark\} \/>/);
  assert.match(mine, /\.eq\("reviewee_id", user\.id\)/);
});

test("the publish switch is drawn for the firm account and the managing partner only (set_firm_public_reviews)", () => {
  assert.match(page, /const canSwitch = user\.userType === "firm" \|\| user\.affiliation\?\.role === "managing_partner";/);
  assert.match(page, /\{canSwitch && \(\n\s*<div className=\{`\$\{card\} p-5`\}>/);
  assert.match(page, /if \(!isSupabaseMode \|\| !canSwitch\) return;/);
});
