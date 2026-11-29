/**
 * Batch seo3 (polish, item 5): the navbar's logo and «الرئيسية» link to `/`,
 * not `/?noredirect=true` (a second address for the home page). A click marks
 * the tab, so a signed-in visitor who clicks them still stays on the home page;
 * typing `/` still takes him to his dashboard; the old addresses still work.
 *
 * Negative control: on eea5914a the module does not exist, the logo's href is
 * "/?noredirect=true" and the guard reads only the query string — the source
 * tests below fail there.
 *
 * Review fixes (S4): only a plain left click marks; the taken mark is copied
 * into the history entry so reload and Back/Forward keep the home page.
 * Negative controls: on f95eaed6 (before them) the helpers do not exist and
 * the navbar handlers take no event, so "only a plain left click…", "the
 * history entry…" and the updated navbar/guard source tests fail; with
 * `isPlainPrimaryClick` ignoring `shiftKey`, or the guard not reading
 * `historyAsksPublicHome`, the matching test failed.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/homeRedirect.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PUBLIC_HOME_HISTORY_KEY,
  PUBLIC_HOME_MARK_KEY,
  historyAsksPublicHome,
  isHomeHref,
  isPlainPrimaryClick,
  markPublicHomeVisit,
  searchAsksPublicHome,
  shouldRedirectHome,
  takePublicHomeMark,
  withPublicHomeState,
  type MarkStorage,
} from "./homeRedirect.ts";
import { PUBLIC_NAV } from "../constants/navigation.navbar.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

function fakeStorage(): MarkStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

test("a click mark is read once: the view after the click stays, the next one redirects", () => {
  const s = fakeStorage();
  assert.equal(takePublicHomeMark(s), false, "no mark yet");
  markPublicHomeVisit(s);
  assert.equal(s.map.get(PUBLIC_HOME_MARK_KEY), "1");
  assert.equal(takePublicHomeMark(s), true, "the view after the click");
  assert.equal(takePublicHomeMark(s), false, "removed: a later visit is a plain visit");
});

test("blocked or missing storage never throws and never keeps the page public", () => {
  const broken: MarkStorage = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
  };
  assert.doesNotThrow(() => markPublicHomeVisit(broken));
  assert.equal(takePublicHomeMark(broken), false);
  assert.equal(takePublicHomeMark(null), false);
  assert.doesNotThrow(() => markPublicHomeVisit(undefined));
});

test("the old addresses still ask for the public home page", () => {
  assert.equal(searchAsksPublicHome("?noredirect=true"), true);
  assert.equal(searchAsksPublicHome("?public=true"), true);
  assert.equal(searchAsksPublicHome(""), false);
  assert.equal(searchAsksPublicHome("?noredirect=false"), false);
});

test("only a resolved signed-in session with a type is redirected, and never after a click", () => {
  assert.equal(shouldRedirectHome({ isLoggedIn: true, userType: "lawyer", askedPublic: false }), true);
  assert.equal(shouldRedirectHome({ isLoggedIn: true, userType: "lawyer", askedPublic: true }), false);
  assert.equal(shouldRedirectHome({ isLoggedIn: false, userType: null, askedPublic: false }), false);
  assert.equal(shouldRedirectHome({ isLoggedIn: true, userType: null, askedPublic: false }), false);
});

test("home hrefs", () => {
  for (const h of ["/", "/?noredirect=true", "/#faq"]) assert.equal(isHomeHref(h), true, h);
  for (const h of ["/laws", "/ai", "#services", "/blog?x=1"]) assert.equal(isHomeHref(h), false, h);
});

test("the navbar logo and «الرئيسية» link to / and mark the click", () => {
  const nav = strip(read("./Navbar.tsx"));
  assert.doesNotMatch(nav, /noredirect/, "no ?noredirect link left in the navbar");
  assert.match(nav, /<motion\.a href="\/" onClick=\{\(e\) => onHomeLinkClick\("\/", e\)\}/, "the logo");
  assert.match(nav, /onHomeLinkClick\(link\.href, e\);/, "desktop top-level links");
  assert.match(nav, /onClick=\{\(e\) => onHomeLinkClick\(link\.href, e\)\}/, "phone drawer links");
  assert.doesNotMatch(nav, /onHomeLinkClick\([^,)]*\)/, "every call passes the click");
  assert.match(nav, /if \(!isHomeHref\(href\) \|\| !isPlainPrimaryClick\(e\)\) return;/, "a modified click marks nothing");
  const home = PUBLIC_NAV.find((i) => i.labelEn === "Home");
  assert.equal(home?.href, "/");
});

test("the guard reads the mark once per page view (its effect runs again when the session resolves)", () => {
  const guard = strip(read("./HomeRedirectGuard.tsx"));
  assert.match(guard, /const askedPublic = useRef<boolean \| null>\(null\);/);
  assert.match(guard, /if \(askedPublic\.current === null\) \{[\s\S]*takePublicHomeMark\(storage\)[\s\S]*searchAsksPublicHome\(window\.location\.search\)/);
  // The history entry: read on every page view, written once the mark is taken (no address change).
  assert.match(guard, /fromHistory = historyAsksPublicHome\(window\.history\.state\)/);
  assert.match(guard, /if \(marked && !fromHistory\) \{[\s\S]*?window\.history\.replaceState\(withPublicHomeState\(window\.history\.state\), ""\)/);
  assert.doesNotMatch(guard, /replaceState\([^)]*\), "[^"]/, "replaceState never changes the address");
  assert.match(guard, /askedPublic\.current = marked \|\| fromHistory \|\| searchAsksPublicHome\(window\.location\.search\);/);
  assert.doesNotMatch(guard, /router\.(push|replace)\(["'`]\/["'`?]/, "never sends anyone to / (no loop)");
  assert.match(guard, /shouldRedirectHome\(\{ isLoggedIn: user\.isLoggedIn, userType: user\.userType, askedPublic: askedPublic\.current \}\)/);
});

test("only a plain left click marks: modified and middle clicks open another tab and set nothing", () => {
  const plain = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
  assert.equal(isPlainPrimaryClick(plain), true);
  for (const k of ["ctrlKey", "metaKey", "shiftKey", "altKey"] as const) {
    assert.equal(isPlainPrimaryClick({ ...plain, [k]: true }), false, k);
  }
  assert.equal(isPlainPrimaryClick({ ...plain, button: 1 }), false, "middle click");
  assert.equal(isPlainPrimaryClick({ ...plain, button: 2 }), false, "right click");
});

test("the history entry keeps the answer (reload, Back/Forward) and keeps the router's own keys", () => {
  assert.equal(historyAsksPublicHome(null), false);
  assert.equal(historyAsksPublicHome(undefined), false);
  assert.equal(historyAsksPublicHome({ __NA: true }), false, "a plain entry (a typed / or bookmark) redirects");
  const router = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ["x"] } };
  const marked = withPublicHomeState(router);
  assert.equal(historyAsksPublicHome(marked), true);
  assert.equal(marked.__NA, true);
  assert.deepEqual(marked.__PRIVATE_NEXTJS_INTERNALS_TREE, router.__PRIVATE_NEXTJS_INTERNALS_TREE);
  assert.equal(marked[PUBLIC_HOME_HISTORY_KEY], 1);
  assert.deepEqual(router, { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: ["x"] } }, "the input is not mutated");
  assert.deepEqual(withPublicHomeState(null), { [PUBLIC_HOME_HISTORY_KEY]: 1 });
  // The guard's answer: the mark, the entry or the old address — never a redirect after any of them.
  assert.equal(shouldRedirectHome({ isLoggedIn: true, userType: "lawyer", askedPublic: historyAsksPublicHome(marked) }), false);
  assert.equal(shouldRedirectHome({ isLoggedIn: true, userType: "lawyer", askedPublic: historyAsksPublicHome(router) }), true);
});
