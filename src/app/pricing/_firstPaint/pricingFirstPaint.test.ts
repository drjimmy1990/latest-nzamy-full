/**
 * Release 30, track F, review M3 (18 Dec 2026): the first HTML of /pricing
 * draws its first row of cards again (seo1, commit 1285e47e). F had hidden the
 * whole plan area while the session loads, and the server has no session,
 * so the server HTML hid it from every guest. Now:
 *   - a guest (no Supabase session cookie) sees the plan area at once;
 *   - a browser holding a session cookie runs the layout's small script
 *     before the plans are parsed: it marks <html>, and the CSS keeps the plan
 *     area unseen while the session is unknown (no flash of another family);
 *   - once the session is known, a member's area stays unseen only while his
 *     plan is read (the `invisible` class, which also covers a client-side
 *     visit, where the inline script does not run).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/pricing/_firstPaint/pricingFirstPaint.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {
  PRICING_FIRST_PAINT_CSS,
  PRICING_FIRST_PAINT_SCRIPT,
  PRICING_PLANS_ATTR,
  PRICING_SESSION_ATTR,
  PRICING_SESSION_COOKIE_RE,
  PRICING_SESSION_PENDING_ATTR,
} from "./pricingFirstPaint.ts";
import { AI_SESSION_COOKIE_RE } from "../../ai/_hub/aiFirstPaint.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

function runScript(cookie: string | (() => string)): Map<string, string> {
  const attrs = new Map<string, string>();
  const document = {
    get cookie() {
      return typeof cookie === "function" ? cookie() : cookie;
    },
    documentElement: { setAttribute: (k: string, v: string) => attrs.set(k, v) },
  };
  vm.runInNewContext(PRICING_FIRST_PAINT_SCRIPT, { document });
  return attrs;
}

test("the session cookie test is the one /ai and /laws use", () => {
  assert.equal(PRICING_SESSION_COOKIE_RE.source, AI_SESSION_COOKIE_RE.source);
});

test("the script marks <html> only for a browser holding a Supabase session cookie, and never throws", () => {
  assert.ok(runScript("sb-auth-auth-token=abc").has(PRICING_SESSION_ATTR));
  assert.ok(runScript("theme=dark; sb-auth-auth-token.0=abc").has(PRICING_SESSION_ATTR), "a chunked cookie");
  assert.equal(runScript("theme=dark").size, 0, "a guest: no mark");
  assert.equal(runScript("").size, 0);
  assert.equal(runScript(() => { throw new Error("blocked"); }).size, 0, "cookies blocked: no mark, no error");
});

test("the CSS hides the plan area only under the mark and only while the session is unknown", () => {
  assert.equal(PRICING_FIRST_PAINT_CSS, `html[${PRICING_SESSION_ATTR}] [${PRICING_PLANS_ATTR}][${PRICING_SESSION_PENDING_ATTR}]{visibility:hidden}`);
});

test("wiring: the layout draws the style and the script before the page; the page marks its plan area, hides it by class only for a known member", () => {
  const layout = strip(read("../layout.tsx"));
  const style = layout.indexOf("<style dangerouslySetInnerHTML={{ __html: PRICING_FIRST_PAINT_CSS }} />");
  const script = layout.indexOf("<script dangerouslySetInnerHTML={{ __html: PRICING_FIRST_PAINT_SCRIPT }} />");
  const children = layout.indexOf("{children}");
  assert.ok(style > -1 && script > style && children > script, "style, script, then the page");

  const page = strip(read("../page.tsx"));
  assert.match(page, /const sessionPending = tabsView\.kind === "pending";/);
  assert.match(page, /const memberPending = isLoggedIn && memberView\.plan\.kind === "loading";/);
  assert.match(page, /\{\.\.\.\{ \[PRICING_PLANS_ATTR\]: "" \}\}/);
  assert.match(page, /\{\.\.\.\(sessionPending \? \{ \[PRICING_SESSION_PENDING_ATTR\]: "" \} : \{\}\)\}/);
  assert.match(page, /className=\{memberPending \? "invisible" : undefined\}/);
  assert.doesNotMatch(page, /className=\{plansPending \? "invisible" : undefined\}/, "no longer hidden for every visitor");
  // the mark goes once the session is known
  assert.match(page, /if \(!userLoading\) document\.documentElement\.removeAttribute\(PRICING_SESSION_ATTR\);/);
});
