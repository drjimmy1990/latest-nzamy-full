/**
 * navigation.marketplaceLabel.test.ts — profile review 2026-12-10, item A-43
 * (the legal-menu piece).
 *
 * The lawyer's and the firm's menu rows opened a page whose own heading is
 * «سوق الطلبات» (OpenRequestsList) under the name «طلباتي في السوق», which is
 * only the section below it. The rows carry the page's name.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.marketplaceLabel.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRM_SIDEBAR, LAWYER_SIDEBAR } from "./navigation.sidebars.legal.ts";

const rows = (groups: { items: { href: string; label: string; labelEn?: string; badge?: string }[] }[], href: string) =>
  groups.flatMap((g) => g.items).filter((i) => i.href === href);

test("A-43: the marketplace rows are named as the page they open", () => {
  const heading = readFileSync(new URL("../components/marketplace/OpenRequestsList.tsx", import.meta.url), "utf8");
  assert.match(heading, /id="open-requests-heading"[^>]*>سوق الطلبات</);
  for (const [groups, href] of [[LAWYER_SIDEBAR, "/dashboard/lawyer/marketplace"], [FIRM_SIDEBAR, "/dashboard/firm/marketplace"]] as const) {
    const found = rows(groups as never, href);
    assert.equal(found.length, 1, href);
    assert.equal(found[0].label, "سوق الطلبات", href);
    assert.equal(found[0].labelEn, "My Requests", `${href}: labelEn is an allow-list key and stays`);
  }
});
