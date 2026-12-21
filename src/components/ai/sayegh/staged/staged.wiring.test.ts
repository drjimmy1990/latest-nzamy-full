/**
 * What a test of the pure view cannot see: the address a memo keeps, and the way in to it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/sayegh/staged/staged.wiring.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the memo's address is handed to the router: given its own state back, it would restore the address without the memo", () => {
  const drafter = read("./StagedDrafter.tsx");
  assert.match(drafter, /window\.history\.replaceState\(null, "", `\$\{STAGED_PAGE\}\?c=\$\{ai\.conversationId\}`\)/);
  assert.doesNotMatch(drafter, /replaceState\(window\.history\.state/);
});

test("another memo opened on the page starts it afresh; the memo that begins on it does not", () => {
  assert.match(read("../../../../app/ai/draft/stages/page.tsx"), /key=\{conversation && conversation !== begun \? conversation : "here"\}/);
});

test("the way in is shown to those the page serves, and the page asks the same question", () => {
  assert.match(read("../../../../app/ai/draft/page.tsx"), /\{v2Shown && !consultantBlocked && \(\s*<Link href=\{STAGED_PAGE\}/);
  assert.match(read("../../../../app/ai/draft/stages/page.tsx"), /sayeghV2StudioShown\(\{ usable, userType: user\.userType, staffRole: user\.staffRole, adminShowAll: showAll \}\)/);
});
