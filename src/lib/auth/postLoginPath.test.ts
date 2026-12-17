import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { postLoginPath, signInReturnPath } from "./postLoginPath.ts";

const DASHBOARD = "/dashboard/client";

test("a local ?next= is where the sign-in lands, query included", () => {
  assert.equal(postLoginPath("/laws/subscribe?plan=lib-q1", DASHBOARD), "/laws/subscribe?plan=lib-q1");
  assert.equal(postLoginPath("/pricing", DASHBOARD), "/pricing");
});

test("no next, or one that leaves the site, falls back to the dashboard", () => {
  for (const v of [null, undefined, "", "https://evil.example/", "//evil.example", "/\\evil.example", "/\t/evil.example"]) {
    assert.equal(postLoginPath(v, DASHBOARD), DASHBOARD, String(v));
  }
});

test("the sign-in flow's own pages are refused (no redirect loop)", () => {
  for (const v of ["/login", "/login?next=/x", "/LOGIN", "/register/client?plan=x", "/auth/callback", "/onboarding", "/onboarding?step=2"]) {
    assert.equal(postLoginPath(v, DASHBOARD), DASHBOARD, v);
  }
  // A path that only starts with the same letters is an ordinary page.
  assert.equal(postLoginPath("/loginhelp", DASHBOARD), "/loginhelp");
});

// L-26 (owner package 12-10): the licence verify page is where a signed-in
// lawyer goes (its «تسجيل الدخول» link sends /login?next=/register/provider/verify…),
// so it is not refused with the sign-up pages around it — exactly that path only.
test("the licence verify page is a landing after sign-in, with its own next; no other /register page", () => {
  assert.equal(postLoginPath("/register/provider/verify", DASHBOARD), "/register/provider/verify");
  assert.equal(postLoginPath("/register/provider/verify?next=%2Flaws-offer", DASHBOARD), "/register/provider/verify?next=%2Flaws-offer");
  for (const v of [
    "/register",
    "/register/provider",
    "/register/provider?type=lawyer",
    "/register/client?plan=x",
    "/register/provider/verify/x",
    "/register/provider/verifyx",
    "/register/provider/verify/",
    "/Register/Provider/Verify",
    "//register/provider/verify",
  ]) {
    assert.equal(postLoginPath(v, DASHBOARD), DASHBOARD, v);
  }
});

// N5 (fix plan 2026-10-16): /login ignored ?next=, so a guest sent to sign in
// from /laws/subscribe came back to a dashboard and lost the plan.
test("/login reads ?next= through postLoginPath on every success path", () => {
  const src = readFileSync(new URL("../../app/login/page.tsx", import.meta.url), "utf8");
  assert.match(src, /import \{ postLoginPath \} from "@\/lib\/auth\/postLoginPath";/);
  // Already signed in and password sign-in. Demo mode has no password
  // sign-in any more (ticket S13): it sends the user to /demo-login.
  // N01-25/26/27: the fallback is the firm dashboard for an active firm
  // member, else getDashboardRoute — `?next=` still wins on both paths.
  // Owner 11-Dec: the password sign-in falls back to the kept choice (keptChoice.ts) when the URL has no next.
  assert.equal((src.match(/postLoginPath\(\s*nextFromUrl\(\)(?: \?\? keptNext)?,/g) || []).length, 2);
  // Rule ح١٧ (owner v9, 16 Dec 2026): the company dashboard for an active company member.
  assert.match(src, /memberLandingFor\(user\.userType, hasFirmMembership, hasCompanyMembership\) \?\? getDashboardRoute\(user\.userType\)/);
  assert.match(src, /memberLandingFrom\(session\.defaultDashboardPath\) \?\? getDashboardRoute\(session\.userType\)/);
  assert.match(src, /router\.push\("\/demo-login"\);/);
  assert.doesNotMatch(src, /test-credentials|authenticateTest/);
  // A signed-in account with no usable type still goes to /onboarding.
  assert.match(src, /: "\/onboarding";/);
  // No useSearchParams: it would need a Suspense boundary for `next build`.
  assert.doesNotMatch(src, /useSearchParams\(|import[^;]*useSearchParams/);
});

// The proxy and ServerSessionGate bounce a guest with `?from=<path>`, not
// `?next=`; /login read only `next`, so the guest landed on a dashboard.
test("/login also reads the proxy's ?from=, with ?next= first", () => {
  const src = readFileSync(new URL("../../app/login/page.tsx", import.meta.url), "utf8");
  assert.match(src, /params\.get\("next"\) \?\? params\.get\("from"\)/);
  const proxy = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");
  // l24 (owner ١٦): the page's query rides inside `from`, and nothing of it is left beside it.
  // negative control (noted): put back `searchParams.set("from", pathname)` → red.
  assert.match(proxy, /loginUrl\.search = "";\s*loginUrl\.searchParams\.set\("from", signInReturnPath\(pathname, req\.nextUrl\.search\)\);/);
  assert.equal((proxy.match(/searchParams\.set\("from", pathname\)/g) ?? []).length, 1, "only the demo-mode branch (never production) keeps the bare path");
});

test("l24: a deep link keeps its query through sign-in (?tab=graph opens the map, not the overview)", () => {
  assert.equal(signInReturnPath("/dashboard/lawyer/cases/abc", "?tab=graph"), "/dashboard/lawyer/cases/abc?tab=graph");
  assert.equal(signInReturnPath("/dashboard/lawyer/cases/abc", "tab=graph&map=quick"), "/dashboard/lawyer/cases/abc?tab=graph&map=quick");
  assert.equal(signInReturnPath("/dashboard/lawyer", ""), "/dashboard/lawyer");
  assert.equal(signInReturnPath("/dashboard/lawyer", "?"), "/dashboard/lawyer");
  assert.equal(signInReturnPath("/dashboard/lawyer", null), "/dashboard/lawyer");
  // the round trip /login makes: URLSearchParams encodes it, postLoginPath vets it
  const login = new URL("https://nezamy.example/login");
  login.searchParams.set("from", signInReturnPath("/dashboard/lawyer/cases/abc", "?tab=graph&map=quick"));
  const back = new URLSearchParams(login.search).get("from");
  assert.equal(postLoginPath(back, DASHBOARD), "/dashboard/lawyer/cases/abc?tab=graph&map=quick");
  // a query cannot turn the value into another site
  assert.equal(postLoginPath(signInReturnPath("//evil.example", "?x=1"), DASHBOARD), DASHBOARD);
});

test("a ?from= path goes through the same postLoginPath rules", () => {
  assert.equal(postLoginPath("/dashboard/lawyer/cases?tab=open", DASHBOARD), "/dashboard/lawyer/cases?tab=open");
  assert.equal(postLoginPath("//evil.example", DASHBOARD), DASHBOARD);
});

// l18 review B1: the proxy's signed-in redirect from /login uses this value
// in a Location header.
test("?next= values that normalise to //host fall back", () => {
  for (const v of ["/.//evil.example/login", "/..//evil.example", "/%2e//evil.example", "/.///evil.example", "/\\evil.example"]) {
    assert.equal(postLoginPath(v, DASHBOARD), DASHBOARD, v);
  }
  assert.equal(postLoginPath(decodeURIComponent("/%5cevil.example"), DASHBOARD), DASHBOARD);
});
