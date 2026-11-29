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
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/homeRedirect.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  PUBLIC_HOME_MARK_KEY,
  isHomeHref,
  markPublicHomeVisit,
  searchAsksPublicHome,
  shouldRedirectHome,
  takePublicHomeMark,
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
  assert.match(nav, /<motion\.a href="\/" onClick=\{\(\) => onHomeLinkClick\("\/"\)\}/, "the logo");
  assert.match(nav, /onHomeLinkClick\(link\.href\);/, "desktop top-level links");
  assert.match(nav, /onClick=\{\(\) => onHomeLinkClick\(link\.href\)\}/, "phone drawer links");
  const home = PUBLIC_NAV.find((i) => i.labelEn === "Home");
  assert.equal(home?.href, "/");
});

test("the guard reads the mark once per page view (its effect runs again when the session resolves)", () => {
  const guard = strip(read("./HomeRedirectGuard.tsx"));
  assert.match(guard, /const askedPublic = useRef<boolean \| null>\(null\);/);
  assert.match(guard, /if \(askedPublic\.current === null\) \{[\s\S]*takePublicHomeMark\(storage\)[\s\S]*searchAsksPublicHome\(window\.location\.search\)/);
  assert.match(guard, /shouldRedirectHome\(\{ isLoggedIn: user\.isLoggedIn, userType: user\.userType, askedPublic: askedPublic\.current \}\)/);
});
