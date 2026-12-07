/**
 * urlSync.test.ts — l28 Track M fix round 1, findings M2 and M3 («الرأي الفصل»).
 *
 * M2: a short message refused for lack of points leaves a communicate draft for
 * two hours. It reopens the short message only when the address names no
 * `type`/`style` (a bare return to the page) or names `style=short` (the top-up's
 * own return address) — never over another view the address asked for.
 *
 * M3: the view follows the address while the page is mounted: a link to another
 * view of this page (the sidebar's «الرأي الفصل», the firm's short-message row)
 * switches the screen, as /ai/contracts re-applies ?mode=review. In-page switches
 * keep writing the address (router.replace), so the two never disagree.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/legal-opinion/urlSync.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shortDraftApplies } from "./_letters.ts";

const page = readFileSync(join(process.cwd(), "src", "app", "ai", "legal-opinion", "page.tsx"), "utf8").replace(/\r\n/g, "\n");
const route = page.slice(page.indexOf("function LegalOpinionRoute()"), page.indexOf("function ReservedOpinion("));

test("M2: the communicate draft reopens the short message only for a bare address or style=short", () => {
  assert.equal(shortDraftApplies(null, null), true, "a bare return to the page");
  assert.equal(shortDraftApplies("letter", "short"), true, "the top-up's own return address");
  assert.equal(shortDraftApplies(null, "short"), true);
  for (const [type, style] of [["consult", null], ["letter", null], ["letter", "notice"], ["letter", "legal"], ["letter", "reply"], [null, "notice"], ["", "x"]] as const) {
    assert.equal(shortDraftApplies(type, style), false, `${type}/${style}`);
  }
});

test("M2: the page guards the draft and opens the panel through openView (the address follows)", () => {
  const draft = route.slice(route.indexOf('useToolDraft("communicate"'));
  const call = draft.slice(0, draft.indexOf("});") + 3);
  assert.ok(call.includes('shortDraftApplies(params.get("type"), params.get("style"))'), call);
  assert.ok(call.includes('openView("short")'), call);
  assert.equal(call.includes("setView("), false, "not around openView: the address must say short too");
});

test("M3: the view is read again from the address when it changes", () => {
  assert.ok(route.includes('const urlView = lettersViewFor(params.get("type"), params.get("style"));'));
  const effect = route.slice(route.indexOf("useEffect(() => {"));
  const body = effect.slice(0, effect.indexOf("}, [urlView]);") + 14);
  assert.ok(body.endsWith("}, [urlView]);"), "an effect keyed on the address's view");
  assert.ok(body.includes("setView(urlView)"), body);
  // in-page switches still write the address
  assert.ok(route.includes("router.replace(next ? lettersViewHref(next) : LETTERS_PATH, { scroll: false })"));
});
