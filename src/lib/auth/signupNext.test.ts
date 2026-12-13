/**
 * Owner 11-Dec («keep the choice through sign-up»): a visitor who chose a
 * plan or an offer (often with a code) and has to sign up, sign in or confirm
 * his mobile comes back to the same choice. `next` is carried on every hop;
 * these are the hops, one by one, then the whole chain.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  carriedNext,
  chooserHrefs,
  nextForPlan,
  nextFromSearch,
  signInHrefForNext,
  signupFormForNext,
  signupHrefForNext,
  verifyPhoneHrefForNext,
  withNext,
} from "./signupNext.ts";
import { postLoginPath } from "./postLoginPath.ts";
import { safePhoneNext } from "../phoneOtp/phoneOtpRules.ts";
import { afterVerifiedHref, signupNextFrom, verifyHrefWithNext, verifyLoginHref } from "../lawyerSignup/afterVerify.ts";
import { providerQueryChoice, stepOnQueryRole } from "../../app/register/provider/queryStart.ts";

const BASE = "https://same-origin.invalid";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
/** The query string of a local href. */
const searchOf = (href: string) => new URL(href, BASE).search;
const pathOf = (href: string) => new URL(href, BASE).pathname;

// ── next in, next out ───────────────────────────────────────────────────────

test("a local next is carried as it is, query and code included", () => {
  const checkout = "/checkout?item=ind-ai&billing=yearly&coupon=WELCOME10";
  assert.equal(carriedNext(checkout), checkout);
  assert.equal(carriedNext("/laws/subscribe?plan=lib-q1"), "/laws/subscribe?plan=lib-q1");
  assert.equal(carriedNext("/laws-offer"), "/laws-offer");
});

test("an outside URL is refused, in every disguise", () => {
  for (const v of [
    "https://evil.example/checkout",
    "http://evil.example",
    "//evil.example/x",
    "/\\evil.example",
    "/\t/evil.example",
    "/%2e//evil.example",
    "javascript:alert(1)",
    "checkout?item=x",
    "",
    null,
    undefined,
  ]) {
    assert.equal(carriedNext(v), null, String(v));
  }
});

test("a sign-in / sign-up page or the code page itself is never a next (no loop)", () => {
  for (const v of ["/login", "/login?next=/x", "/register", "/register/client?type=individual", "/register/provider", "/auth/callback", "/onboarding", "/verify-phone", "/verify-phone?next=/x", "/VERIFY-PHONE"]) {
    assert.equal(carriedNext(v), null, v);
  }
});

test("nextFromSearch reads ?next= (or the proxy's ?from=), decoded once", () => {
  const checkout = "/checkout?item=lawyer-pro&billing=yearly&coupon=LAWYER30";
  assert.equal(nextFromSearch(`?next=${encodeURIComponent(checkout)}`), checkout);
  assert.equal(nextFromSearch(`?type=individual&next=${encodeURIComponent(checkout)}`), checkout);
  assert.equal(nextFromSearch(`?from=${encodeURIComponent("/dashboard/client?tab=x")}`), "/dashboard/client?tab=x");
  assert.equal(nextFromSearch(`?next=${encodeURIComponent("/a")}&from=${encodeURIComponent("/b")}`), "/a", "next wins over from");
  assert.equal(nextFromSearch(`?next=${encodeURIComponent("https://evil.example")}`), null);
  assert.equal(nextFromSearch(""), null);
  assert.equal(nextFromSearch(null), null);
});

test("withNext adds next once, encoded, after ? or &; no next leaves the link alone", () => {
  assert.equal(withNext("/register", null), "/register");
  assert.equal(withNext("/register", "/laws-offer"), "/register?next=%2Flaws-offer");
  assert.equal(withNext("/register/client?type=individual", "/checkout?item=ind-ai&billing=yearly"), "/register/client?type=individual&next=%2Fcheckout%3Fitem%3Dind-ai%26billing%3Dyearly");
});

// ── which form: decided by the catalog alone, never guessed ─────────────────

test("a checkout of an item sold to one account type opens that type's form", () => {
  assert.deepEqual(signupFormForNext("/checkout?item=lawyer-pro&billing=yearly"), { form: "provider", type: "lawyer" });
  assert.deepEqual(signupFormForNext("/checkout?item=lawyer-bundle&billing=quarterly&coupon=X"), { form: "provider", type: "lawyer" });
  assert.deepEqual(signupFormForNext("/checkout?item=lawyer-founder-2026&billing=once"), { form: "provider", type: "lawyer" });
  assert.deepEqual(signupFormForNext("/checkout?item=firm-basic&billing=yearly"), { form: "provider", type: "firm" });
  assert.deepEqual(signupFormForNext("/checkout?item=ind-ai&billing=yearly"), { form: "client", type: "individual" });
  assert.deepEqual(signupFormForNext("/checkout?item=topup-100&billing=once"), { form: "client", type: "individual" });
});

test("the LAWYER30 link (the lawyers' library month) opens the lawyer card: the campaign is sold to lawyers only", () => {
  // libraryTrialOffer.ts LIBRARY_TRIAL_ACTIVATE_HREF; the item alone (lib-m1) has several buyers.
  assert.deepEqual(signupFormForNext("/checkout?item=lib-m1&billing=once&coupon=LAWYER30"), { form: "provider", type: "lawyer" });
  assert.deepEqual(signupFormForNext("/checkout?item=lib-m1&billing=once&coupon=lawyer30"), { form: "provider", type: "lawyer" });
  // Another code, or the code on an item no lawyer buys: no pick.
  assert.equal(signupFormForNext("/checkout?item=lib-m1&billing=once&coupon=OTHER"), null);
  assert.equal(signupFormForNext("/checkout?item=ind-ai&billing=yearly&coupon=LAWYER30")?.type, "individual", "the item decides first");
  // The whole way: sign-in → the lawyer card on step 2 → verified → the same link, code included.
  const link = "/checkout?item=lib-m1&billing=once&coupon=LAWYER30";
  const signup = signupHrefForNext(nextFromSearch(`?next=${encodeURIComponent(link)}`));
  assert.equal(providerQueryChoice(new URLSearchParams(new URL(signup, BASE).search)).role, "lawyer");
  assert.equal(afterVerifiedHref(signupNextFrom(new URL(signup, BASE).search)), link);
});

test("no pick when the catalog does not decide it: several buyers, an unknown item, or not a checkout", () => {
  for (const v of [
    "/checkout?item=lib-q1&billing=once", // the library: several professional types
    "/checkout?item=consultant-independent&billing=yearly", // lawyer or provider
    "/checkout?item=topup-500&billing=once", // every professional type
    "/checkout?item=no-such-item&billing=yearly",
    "/checkout?billing=yearly",
    "/laws/subscribe?plan=lib-q1",
    "/laws-offer",
    "/pricing",
    null,
  ]) {
    assert.equal(signupFormForNext(v), null, String(v));
  }
});

// ── the hops ────────────────────────────────────────────────────────────────

test("/login «إنشاء حساب»: straight to the decided form, else the chooser — next on both", () => {
  const lawyer = "/checkout?item=lawyer-pro&billing=yearly&coupon=LAWYER30";
  assert.equal(signupHrefForNext(lawyer), `/register/provider?type=lawyer&next=${encodeURIComponent(lawyer)}`);
  const ind = "/checkout?item=ind-ai&billing=yearly";
  assert.equal(signupHrefForNext(ind), `/register/client?type=individual&next=${encodeURIComponent(ind)}`);
  assert.equal(signupHrefForNext("/laws/subscribe?plan=lib-q1"), `/register?next=${encodeURIComponent("/laws/subscribe?plan=lib-q1")}`);
  assert.equal(signupHrefForNext(null), "/register");
});

test("the chooser's cards carry next, and the decided card its type", () => {
  const lawyer = "/checkout?item=firm-basic&billing=yearly";
  assert.deepEqual(chooserHrefs(lawyer), {
    client: `/register/client?next=${encodeURIComponent(lawyer)}`,
    provider: `/register/provider?type=firm&next=${encodeURIComponent(lawyer)}`,
  });
  const lib = "/laws/subscribe?plan=lib-q1";
  assert.deepEqual(chooserHrefs(lib), {
    client: `/register/client?next=${encodeURIComponent(lib)}`,
    provider: `/register/provider?next=${encodeURIComponent(lib)}`,
  });
  assert.deepEqual(chooserHrefs(null), { client: "/register/client", provider: "/register/provider" });
});

test("a sign-up page's «سجّل دخولك» and the code page carry next", () => {
  const c = "/checkout?item=ind-ai&billing=yearly&coupon=A1";
  assert.equal(signInHrefForNext(c), `/login?next=${encodeURIComponent(c)}`);
  assert.equal(signInHrefForNext(null), "/login");
  assert.equal(verifyPhoneHrefForNext(c), `/verify-phone?next=${encodeURIComponent(c)}`);
  assert.equal(verifyPhoneHrefForNext(null), "/verify-phone");
});

test("a plan from /pricing (no next) gives the sign-in link its checkout; nothing for the free card or an unknown id", () => {
  assert.equal(nextForPlan("ind-ai", "yearly"), "/checkout?item=ind-ai&billing=yearly");
  assert.equal(nextForPlan("lawyer-pro", "quarterly"), "/checkout?item=lawyer-pro&billing=quarterly");
  assert.equal(nextForPlan("topup-100", null), "/checkout?item=topup-100&billing=once");
  assert.equal(nextForPlan("free", null), null);
  assert.equal(nextForPlan("no-such-plan", "yearly"), null);
  assert.equal(nextForPlan(null, null), null);
  assert.equal(nextForPlan("  ", "yearly"), null);
});

// ── the whole chain: checkout → sign-in → sign-up → code → the same checkout ──

/** What src/app/checkout/page.tsx sends a guest to (pinned below). */
const checkoutSignIn = (selfHref: string) => `/login?next=${encodeURIComponent(selfHref)}`;

test("chain (client): checkout → sign-in → sign-up → WhatsApp code → the same checkout, byte for byte", () => {
  const selfHref = "/checkout?item=ind-ai&billing=yearly&coupon=WELCOME10";
  // /checkout → /login
  const login = checkoutSignIn(selfHref);
  // /login reads it, «إنشاء حساب» carries it
  const onLogin = nextFromSearch(searchOf(login));
  assert.equal(onLogin, selfHref);
  const signup = signupHrefForNext(onLogin);
  assert.equal(pathOf(signup), "/register/client");
  assert.equal(new URLSearchParams(searchOf(signup)).get("type"), "individual");
  // /register/client reads it, sends the code page
  const onSignup = nextFromSearch(searchOf(signup));
  assert.equal(onSignup, selfHref);
  const verify = verifyPhoneHrefForNext(onSignup);
  // /verify-phone sends it on
  assert.equal(safePhoneNext(new URLSearchParams(searchOf(verify)).get("next")), selfHref);
});

test("chain (client, through the chooser): the same checkout comes back", () => {
  const selfHref = "/checkout?item=topup-250&billing=once&coupon=CODE-9";
  const onLogin = nextFromSearch(searchOf(checkoutSignIn(selfHref)));
  // A visitor who opens the chooser from a sign-up page («تغيير نوع المستخدم»)
  const chooser = withNext("/register", onLogin);
  const card = chooserHrefs(nextFromSearch(searchOf(chooser))).client;
  const onSignup = nextFromSearch(searchOf(card));
  assert.equal(safePhoneNext(new URLSearchParams(searchOf(verifyPhoneHrefForNext(onSignup))).get("next")), selfHref);
});

test("chain (lawyer): checkout → sign-in → provider sign-up on step 2 → verified → the same checkout", () => {
  const selfHref = "/checkout?item=lawyer-pro&billing=yearly&coupon=LAWYER30";
  const onLogin = nextFromSearch(searchOf(checkoutSignIn(selfHref)));
  const signup = signupHrefForNext(onLogin);
  assert.equal(pathOf(signup), "/register/provider");
  // The provider page: the lawyer card, opened on step 2 (L-26)
  const params = new URLSearchParams(searchOf(signup));
  const choice = providerQueryChoice(params);
  assert.equal(choice.role, "lawyer");
  assert.equal(choice.planId, null, "no plan preselected: next stays the one source of the choice");
  assert.equal(stepOnQueryRole(1, choice.role), 2);
  // …which keeps next for the verification panel
  const signupNext = signupNextFrom(searchOf(signup));
  assert.equal(signupNext, selfHref);
  // Signed in at once: the panel sends him there once verified
  assert.equal(afterVerifiedHref(signupNext), selfHref);
  // No session (e-mail first): verify page → its sign-in → back to the verify page → there
  const verifyPage = verifyHrefWithNext(signupNext);
  const loginBack = postLoginPath(nextFromSearch(searchOf(verifyLoginHref(signupNext))) ?? null, "/dashboard/lawyer");
  assert.equal(loginBack, verifyPage);
  assert.equal(afterVerifiedHref(signupNextFrom(searchOf(loginBack))), selfHref);
});

test("chain (firm): the WhatsApp code page of a non-lawyer provider sends the same checkout back", () => {
  const selfHref = "/checkout?item=firm-basic&billing=yearly&coupon=FIRM10";
  const signup = signupHrefForNext(nextFromSearch(searchOf(checkoutSignIn(selfHref))));
  assert.equal(providerQueryChoice(new URLSearchParams(searchOf(signup))).role, "firm");
  const verify = verifyPhoneHrefForNext(signupNextFrom(searchOf(signup)));
  assert.equal(safePhoneNext(new URLSearchParams(searchOf(verify)).get("next")), selfHref);
});

// ── the pages call these helpers (otherwise the chain proves nothing) ───────

test("/checkout still sends a guest to /login?next=<itself, coupon included>", () => {
  const page = read("../../app/checkout/page.tsx");
  assert.match(page, /redirect\(`\/login\?next=\$\{encodeURIComponent\(selfHref\)\}`\)/);
  assert.match(page, /coupon=\$\{encodeURIComponent\(initialCoupon\)\}/);
});

test("/login: «إنشاء حساب» is signupHrefForNext(next), not a bare /register", () => {
  const page = read("../../app/login/page.tsx");
  assert.match(page, /signupHrefForNext\(/);
  assert.doesNotMatch(page, /href="\/register"/);
});

test("/register: the cards and the sign-in link carry next", () => {
  const page = read("../../app/register/page.tsx");
  assert.match(page, /chooserHrefs\(/);
  assert.match(page, /signInHrefForNext\(/);
  assert.doesNotMatch(page, /href="\/register\/client"|href="\/register\/provider"|href="\/login"/);
});

test("/register/client: reads next, sends it to /verify-phone, to its sign-in links and back to the chooser", () => {
  const page = read("../../app/register/client/page.tsx");
  assert.match(page, /nextFromSearch\(/);
  // L-31 phase 2: handoffNext — nextParam itself for every type but the individual, whose plans step may change it.
  assert.match(page, /const handoffNext = plansCategory && plansChoice \? plansHandoffNext\(nextParam, plansChoice, plansEntryChoice, plansCategory\) : nextParam;/);
  assert.match(page, /window\.location\.assign\(verifyPhoneHrefForNext\(handoffNext\)\)/);
  assert.doesNotMatch(page, /assign\("\/verify-phone"\)/);
  assert.doesNotMatch(page, /href="\/login"|href="\/register"/);
  // Signed in at once with no code due: straight back to the choice.
  assert.match(page, /if \(signUpData\.session && handoffNext\) \{\s*window\.location\.assign\(handoffNext\);/);
  // Signed out (e-mail first): the last step offers «أكمل اختيارك».
  assert.match(page, /next=\{handoffNext\}/);
  const steps = read("../../app/register/client/components/Steps.tsx");
  assert.match(steps, /أكمل اختيارك/);
  // A /pricing plan (no next) still reaches the sign-in link as its checkout.
  assert.match(page, /nextParam \?\? nextForPlan\(planParam, billingParam\)/);
  // Google: the stash cookie, redirectTo still bare (pendingPlan.test.ts pins it)
  assert.match(page, /postLoginCookieAssignment\(/);
});

test("/register/provider: a non-lawyer's WhatsApp code page keeps next; its links and Google carry it", () => {
  const page = read("../../app/register/provider/page.tsx");
  assert.match(page, /window\.location\.assign\(verifyPhoneHrefForNext\(signupNext\)\)/);
  assert.doesNotMatch(page, /assign\("\/verify-phone"\)/);
  assert.doesNotMatch(page, /href="\/login"|href="\/register"|href="\/register\/client"/);
  assert.match(page, /postLoginCookieAssignment\(/);
  // A /pricing plan (no next) reaches the sign-in link as its checkout, as on /register/client.
  assert.match(page, /signInHrefForNext\(linkNext\.signIn\)/);
});
