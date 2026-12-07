/**
 * urlSync.test.ts — l28 Track M fix round 1, finding M3 («المحاكي الشامل للقضايا»).
 *
 * The path follows the address while the page is mounted: a link to
 * ?path=strength from «سجلّي» or a notification switches the screen, as
 * /ai/contracts re-applies ?mode=review. In-page switches (the two tabs, and a
 * strength draft back from a top-up) go through choose(), which writes the
 * address with router.replace, so the two never disagree.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/wargaming/urlSync.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const page = readFileSync(join(process.cwd(), "src", "app", "ai", "wargaming", "page.tsx"), "utf8").replace(/\r\n/g, "\n");
const route = page.slice(page.indexOf("function SimulatorRoute()"), page.indexOf("function AIWargamingPage()"));

test("M3: the path is read again from the address when it changes, and the path drawn", () => {
  assert.ok(route.includes('const urlPath = simPathFor(params.get("path"));'));
  const effect = route.slice(route.indexOf("useEffect(() => {"));
  const body = effect.slice(0, effect.indexOf("}, [urlPath]);") + 14);
  assert.ok(body.endsWith("}, [urlPath]);"), "an effect keyed on the address's path");
  assert.ok(body.includes("setPath(urlPath)"), body);
  assert.ok(body.includes("[urlPath]: true"), "a path opened by a link is drawn");
});

test("M3: a strength draft opens its path through choose(), so the address says ?path=strength", () => {
  const draft = route.slice(route.indexOf('useToolDraft("analyze-strength"'));
  const call = draft.slice(0, draft.indexOf("});") + 3);
  assert.ok(call.includes('if (params.get("path")) return;'), "an explicit ?path= still wins over the draft");
  assert.ok(call.includes('choose("strength")'), call);
  assert.equal(call.includes("setPath("), false, call);
  assert.ok(route.includes("router.replace(simPathHref(pathname, next), { scroll: false })"));
});
