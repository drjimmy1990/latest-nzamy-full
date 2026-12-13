/**
 * profileLinkTargets.test.ts — profile review 2026-12-10, items G-12, G-13 (= E-07)
 * and G-14: three links that led to the wrong page.
 *   - G-12: the public quiz's back link opened the «قريباً» academy; it opens
 *     the legal library now — and, R2-2, the account's own dashboard where the
 *     library is locked for its type.
 *   - G-13: the provider's old promotions address redirected to a «قريباً»
 *     page; it redirects to the provider's home now.
 *   - G-14: the top bar's «لوحة التحكم» for a signed-in account is /dashboard,
 *     which sends each account to its own home (dashboard/route.ts) — a firm
 *     member to the firm dashboard. The admin keeps the dashboard of the view
 *     he is in.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/profileLinkTargets.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isDeadHref } from "../../constants/navigation.deadRoutes.ts";
import { quizBackLink } from "../../app/academy/quiz/quizBackLink.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("G-12: the quiz's back link opens the library, not the «قريباً» academy", () => {
  const quiz = read("../../app/academy/quiz/page.tsx");
  assert.doesNotMatch(quiz, /<Link href="\/academy"/);
  assert.doesNotMatch(quiz, /العودة للأكاديمية/);
  assert.equal(quizBackLink({ signedIn: false, libraryLocked: false }).href, "/laws");
  assert.equal(isDeadHref("/laws", null), false);
});

// R2-2 (our 12-11 notes): /laws is a lock screen for an account the library is
// closed to (an individual, a company…). That account goes back to its own
// dashboard; a visitor (the free preview) and an open account keep the library.
test("R2-2: the quiz's back link is the library only where the library opens", () => {
  assert.deepEqual(quizBackLink({ signedIn: false, libraryLocked: false }), { href: "/laws", label: "المكتبة القانونية" });
  assert.deepEqual(quizBackLink({ signedIn: true, libraryLocked: false }), { href: "/laws", label: "المكتبة القانونية" });
  assert.deepEqual(quizBackLink({ signedIn: true, libraryLocked: true }), { href: "/dashboard", label: "لوحة التحكم" });
  assert.deepEqual(quizBackLink({ signedIn: false, libraryLocked: true }), { href: "/laws", label: "المكتبة القانونية" }, "a visitor is never locked");
  const quiz = read("../../app/academy/quiz/page.tsx");
  assert.match(quiz, /const libraryLock = useLibraryAccountLocked\(user\.isLoggedIn\);/);
  assert.match(quiz, /const back = quizBackLink\(\{ signedIn: user\.isLoggedIn, libraryLocked: libraryLock\.locked \}\);/);
  assert.match(quiz, /<Link href=\{back\.href\} [^>]*>\s*<ArrowRight size=\{16\} \/> \{back\.label\}\s*<\/Link>/);
  assert.doesNotMatch(quiz, /<Link href="\/laws"/, "no fixed library link left");
});

test("G-13: the provider's old promotions addresses redirect to the provider's home", () => {
  const config = read("../../../next.config.ts");
  assert.match(config, /\{ source: "\/dashboard\/provider\/promotions", destination: "\/dashboard\/provider", permanent: true \}/);
  assert.match(config, /\{ source: "\/dashboard\/provider\/promotions\/:path\*", destination: "\/dashboard\/provider", permanent: true \}/);
  assert.doesNotMatch(config, /destination: "\/dashboard\/provider\/profile"/);
});

test("G-14: the top bar's dashboard link is /dashboard for every signed-in account but the admin", () => {
  const navbar = read("../../components/Navbar.tsx");
  assert.match(navbar, /const dashboardHref = !isDemoMode && isLoggedIn && userType !== "admin" \? "\/dashboard" : getDashboardRoute\(navUserType\);/);
  assert.match(navbar, /import \{ isDemoMode \} from "@\/lib\/runtimeMode";/);
});
