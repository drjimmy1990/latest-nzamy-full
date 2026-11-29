/**
 * Batch seo3 (polish, item 1): the first HTML of /ai carries the public hub
 * (heading, intro, capabilities), and a browser holding a session cookie is
 * shown the layout's wait instead until the session is known — so a
 * signed-in user sees what he saw before, and every other /ai/* path keeps
 * the plain wait.
 *
 * The built ai.html is the real check (seo3-polish report: <h1> and the six
 * capability headings present; before, only «جارٍ التحميل...»).
 *
 * Negative control: on eea5914a aiFirstPaint.ts does not exist, page.tsx
 * renders <AiHub /> bare, and the layout returns <AILoading /> for "loading"
 * on every path — the source tests below fail there.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/_hub/aiFirstPaint.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import {
  AI_FIRST_PAINT_CSS,
  AI_FIRST_PAINT_SCRIPT,
  AI_GUEST_ATTR,
  AI_SESSION_COOKIE_RE,
  AI_WAIT_ATTR,
  AI_WAIT_SLOT_ATTR,
} from "./aiFirstPaint.ts";
import { hasSupabaseSessionCookie } from "../../laws/components/sessionCookie.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

/** Runs the inline script against a fake document; returns the attributes it set on <html>. */
function runScript(cookie: string | (() => string)): Map<string, string> {
  const attrs = new Map<string, string>();
  const document = {
    get cookie() {
      return typeof cookie === "function" ? cookie() : cookie;
    },
    documentElement: { setAttribute: (k: string, v: string) => void attrs.set(k, v) },
  };
  vm.runInNewContext(AI_FIRST_PAINT_SCRIPT, { document });
  return attrs;
}

test("the cookie test is the one /laws uses (sessionCookie.ts)", () => {
  const laws = read("../../laws/components/sessionCookie.ts");
  const m = laws.match(/const SESSION_COOKIE = (\/.+\/);/);
  assert.ok(m, "SESSION_COOKIE in sessionCookie.ts");
  assert.equal(AI_SESSION_COOKIE_RE.toString(), m[1]);
  for (const c of ["", "sb-abc-auth-token=x", "a=1; sb-abc-auth-token.0=x", "sb-abc-auth-token-code-verifier=x", "xsb-abc-auth-token=1"]) {
    assert.equal(AI_SESSION_COOKIE_RE.test(c), hasSupabaseSessionCookie(c), c);
  }
});

test("the script marks <html> only when a session cookie is present, and never throws", () => {
  assert.equal(runScript("sb-ref-auth-token=abc").get(AI_WAIT_ATTR), "");
  assert.equal(runScript("theme=dark; sb-ref-auth-token.1=abc").has(AI_WAIT_ATTR), true);
  assert.equal(runScript("").has(AI_WAIT_ATTR), false);
  assert.equal(runScript("nzamy_theme=dark").has(AI_WAIT_ATTR), false);
  assert.doesNotThrow(() => runScript(() => { throw new Error("blocked"); }));
  assert.doesNotMatch(AI_FIRST_PAINT_SCRIPT, /<\/script/i);
});

test("the CSS: the wait is hidden by default; with the mark the hub is hidden and the wait shown", () => {
  assert.equal(AI_GUEST_ATTR, "data-ai-guest");
  assert.equal(AI_WAIT_SLOT_ATTR, "data-ai-wait");
  assert.ok(AI_FIRST_PAINT_CSS.includes("[data-ai-wait]{display:none}"));
  assert.ok(AI_FIRST_PAINT_CSS.includes(`html[${AI_WAIT_ATTR}] [data-ai-wait]{display:block}`));
  assert.ok(AI_FIRST_PAINT_CSS.includes(`html[${AI_WAIT_ATTR}] [data-ai-guest]{display:none}`));
  // While the route's loading fallback (a Suspense boundary, marked by React's
  // <template id="B:…">) is on screen, the wait stays hidden: one spinner.
  assert.ok(AI_FIRST_PAINT_CSS.includes(`html[${AI_WAIT_ATTR}] template[id^="B:"]~[data-ai-wait]{display:none}`));
});

test("/ai page: the hub sits in the guest wrapper; its own head is kept", () => {
  const page = strip(read("../page.tsx"));
  assert.match(page, /<div data-ai-guest="">\s*<AiHub \/>\s*<\/div>/);
  assert.match(page, /export const metadata = buildMetadata\(\{[\s\S]*path: "\/ai"/);
});

test("/ai layout: only the hub path draws the page while loading (style and script first); every other path keeps the plain wait", () => {
  const layout = strip(read("../layout.tsx"));
  assert.match(
    layout,
    /if \(pathname === "\/ai" && \(shell === "loading" \|\| shell === "none"\)\) \{\s*return \(\s*<>\s*<style dangerouslySetInnerHTML=\{\{ __html: AI_FIRST_PAINT_CSS \}\} \/>\s*<script dangerouslySetInnerHTML=\{\{ __html: AI_FIRST_PAINT_SCRIPT \}\} \/>\s*\{children\}\s*\{shell === "loading" && \(\s*<div data-ai-wait="">\s*<AILoading \/>\s*<\/div>\s*\)\}\s*<\/>/,
  );
  assert.match(layout, /case "loading":\s*return <AILoading \/>;/, "the other paths");
  assert.match(layout, /useLayoutEffect\(\(\) => \{\s*if \(!user\.loading\) document\.documentElement\.removeAttribute\(AI_WAIT_ATTR\);\s*\}, \[user\.loading\]\);/);
  // The hook runs on every render, before any return.
  assert.ok(layout.indexOf("useLayoutEffect(() =>") < layout.indexOf('if (pathname === "/ai" &&'));
});

test("/ai landing hero: badge, h1, p, demo box and the sign-up link are drawn by the server", () => {
  const hub = strip(read("./AiHub.tsx"));
  const a = hub.indexOf('<div className="relative mx-auto max-w-[1200px] px-4 text-center">');
  const b = hub.indexOf("</section>", a);
  const hero = hub.slice(a, b);
  assert.doesNotMatch(hero, /initial=\{\{\s*opacity/, "nothing in the hero starts hidden");
  assert.equal((hero.match(/initial=\{false\}/g) ?? []).length, 5);
  assert.match(hero, /<motion\.h1/);
});
