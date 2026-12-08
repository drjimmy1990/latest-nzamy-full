/**
 * The LAWYER30 card at the top of /dashboard/admin/offers (owner 2026-12-07
 * §١ item 7): activations and the stage, from the campaign's own rows, with no
 * way to create a second code. Client components: this reads their sources.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CARD = readFileSync(join(import.meta.dirname, "Lawyer30Card.tsx"), "utf8");
const PAGE = readFileSync(join(import.meta.dirname, "..", "page.tsx"), "utf8");

test("the offers page shows the card above the offers", () => {
  assert.match(PAGE, /import Lawyer30Card from "\.\/_components\/Lawyer30Card";/);
  assert.match(PAGE, /<Lawyer30Card \/>/);
  assert.ok(PAGE.indexOf("<Lawyer30Card />") < PAGE.indexOf("OFFER_GUIDE_TITLE_AR}"));
});

test("it reads the campaign route and shows the code's state apart from the stage", () => {
  assert.match(CARD, /fetch\("\/api\/v1\/admin\/campaigns\/lawyer30"/);
  assert.match(CARD, /phase\.codeAr/);
  assert.match(CARD, /phase\.stageAr/);
  assert.match(CARD, /stats\.activated/);
  assert.match(CARD, /stats\.activeNow/);
});

test("it only reads: no form, no POST, and it says the code is the campaign's", () => {
  assert.doesNotMatch(CARD, /method: "POST"|<form|<input/);
  assert.match(CARD, /لا يُنشأ له كوبون/);
});

test("it links to memo usage and the library passes, and flags test-account gaps and truncation", () => {
  assert.match(CARD, /href="\/dashboard\/admin\/memo-usage"/);
  assert.match(CARD, /href="\/dashboard\/admin\/library-subscriptions"/);
  assert.match(CARD, /testFilterComplete\s*\?/);
  assert.match(CARD, /truncated\s*\?/);
});
