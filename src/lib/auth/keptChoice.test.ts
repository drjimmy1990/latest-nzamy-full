/**
 * Owner 11-Dec: the choice survives an interruption — the tab closed before
 * the WhatsApp code, or the e-mail confirmation opened in another tab. The
 * sign-up pages keep `next` in localStorage for KEPT_CHOICE_TTL_MS; /login
 * and /verify-phone pick it up when their URL carries none.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KEPT_CHOICE_KEY,
  KEPT_CHOICE_TTL_MS,
  forgetKeptChoice,
  forgetKeptChoiceAt,
  keepChoice,
  readKeptChoice,
  type ChoiceStorage,
} from "./keptChoice.ts";

function memory(): ChoiceStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k)! : null),
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const CHECKOUT = "/checkout?item=ind-ai&billing=yearly&coupon=WELCOME10";
const T0 = 1_800_000_000_000;

test("a kept choice reads back as it was, code included, until it expires", () => {
  const s = memory();
  assert.equal(keepChoice(s, CHECKOUT, T0), true);
  assert.equal(readKeptChoice(s, T0 + 1000), CHECKOUT);
  assert.equal(readKeptChoice(s, T0 + KEPT_CHOICE_TTL_MS), CHECKOUT);
  assert.equal(readKeptChoice(s, T0 + KEPT_CHOICE_TTL_MS + 1), null, "expired");
  assert.equal(readKeptChoice(s, T0 - 1), null, "from the future");
});

test("only the return path and its time are stored — no password, code, OTP or card field", () => {
  const s = memory();
  keepChoice(s, CHECKOUT, T0);
  assert.deepEqual(Object.keys(JSON.parse(s.data.get(KEPT_CHOICE_KEY)!)).sort(), ["at", "next"]);
});

test("an outside URL or a sign-in page is never kept, and never read back", () => {
  const s = memory();
  for (const v of ["https://evil.example", "//evil.example", "/\\evil.example", "/login", "/register/client", "/verify-phone", "", null]) {
    assert.equal(keepChoice(s, v, T0), false, String(v));
  }
  assert.equal(s.data.size, 0);
  // A value planted by hand is checked again on the way out.
  s.setItem(KEPT_CHOICE_KEY, JSON.stringify({ next: "//evil.example", at: T0 }));
  assert.equal(readKeptChoice(s, T0), null);
  s.setItem(KEPT_CHOICE_KEY, "not json");
  assert.equal(readKeptChoice(s, T0), null);
  s.setItem(KEPT_CHOICE_KEY, JSON.stringify({ next: CHECKOUT }));
  assert.equal(readKeptChoice(s, T0), null, "no time stamp");
});

test("only a choice is kept — a checkout, the lawyers' offer, a library plan — not any page a sign-in returns to", () => {
  const s = memory();
  for (const v of [CHECKOUT, "/laws-offer", "/laws/subscribe?plan=lib-m1", "/checkout/", "/redeem?code=ABC1"]) {
    assert.equal(keepChoice(s, v, T0), true, v);
  }
  for (const v of ["/dashboard/client", "/settings", "/", "/checkouts", "/laws", "/laws-offer-old", "/redeemed"]) {
    assert.equal(keepChoice(s, v, T0), false, v);
  }
  // A page stored by an older build is not read back either.
  s.data.set(KEPT_CHOICE_KEY, JSON.stringify({ next: "/dashboard/client", at: T0 }));
  assert.equal(readKeptChoice(s, T0 + 1), null);
});

test("forget removes it; a newer choice replaces the older", () => {
  const s = memory();
  keepChoice(s, "/laws-offer", T0);
  keepChoice(s, CHECKOUT, T0 + 5);
  assert.equal(readKeptChoice(s, T0 + 10), CHECKOUT);
  forgetKeptChoice(s);
  assert.equal(readKeptChoice(s, T0 + 10), null);
});

test("forgetKeptChoiceAt forgets it only when the visitor is sent to that very choice", () => {
  const s = memory();
  keepChoice(s, CHECKOUT, Date.now());
  forgetKeptChoiceAt(s, "/dashboard/client");
  assert.equal(readKeptChoice(s), CHECKOUT, "another destination keeps it");
  forgetKeptChoiceAt(s, null);
  assert.equal(readKeptChoice(s), CHECKOUT);
  forgetKeptChoiceAt(s, CHECKOUT);
  assert.equal(readKeptChoice(s), null);
  forgetKeptChoiceAt(null, CHECKOUT);
});

test("no storage, or storage that throws, keeps nothing and breaks nothing", () => {
  assert.equal(keepChoice(null, CHECKOUT, T0), false);
  assert.equal(readKeptChoice(null, T0), null);
  forgetKeptChoice(null);
  const throwing: ChoiceStorage = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(keepChoice(throwing, CHECKOUT, T0), false);
  assert.equal(readKeptChoice(throwing, T0), null);
  forgetKeptChoice(throwing);
});

// ── where it is written and read ────────────────────────────────────────────

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the sign-up pages keep the choice they carry", () => {
  for (const p of ["../../app/register/page.tsx", "../../app/register/client/page.tsx", "../../app/register/provider/page.tsx"]) {
    assert.match(read(p), /keepChoice\(localStorageOrNull\(\)/, p);
  }
});

test("/login keeps the choice its own URL carries (a guest checkout starts here)", () => {
  assert.match(read("../../app/login/page.tsx"), /keepChoice\(localStorageOrNull\(\), carriedNext\(nextFromUrl\(\)\)\)/);
});

test("/login's Google start does not forget the kept choice (a new Google account lands on /onboarding, not on it)", () => {
  const page = read("../../app/login/page.tsx");
  const start = page.indexOf("async function handleGoogleSignIn(");
  const google = page.slice(start, page.indexOf("signInWithOAuth(", start));
  assert.ok(start > 0 && google.length > 0);
  assert.doesNotMatch(google, /forgetKeptChoice/);
});

test("/login lands on the kept choice when its URL has no next, says so, and can forget it", () => {
  const page = read("../../app/login/page.tsx");
  assert.match(page, /readKeptChoice\(localStorageOrNull\(\)\)/);
  assert.match(page, /postLoginPath\(\s*nextFromUrl\(\) \?\? keptNext,/);
  assert.match(page, /forgetKeptChoiceAt\(localStorageOrNull\(\), dest\)/);
  assert.match(page, /forgetKeptChoice\(localStorageOrNull\(\)\)/);
  assert.match(page, /KEPT_CHOICE_NOTICE_AR/);
});

test("a NEW Google account: the choice kept before Google is what /onboarding offers at the end", () => {
  // /login?next=<checkout> keeps it; the auth callback sends a needsOnboarding
  // account to /onboarding and clears the cookie — localStorage still has it.
  const s = memory();
  keepChoice(s, CHECKOUT, T0);
  assert.equal(readKeptChoice(s, T0 + 60_000), CHECKOUT);
  // A page that is not a choice (or a foreign one) is never offered.
  s.data.set(KEPT_CHOICE_KEY, JSON.stringify({ next: "https://evil.example/checkout", at: T0 }));
  assert.equal(readKeptChoice(s, T0 + 1), null);
});

test("/onboarding: reads the kept choice once, offers «أكمل اختيارك» on the last step, then forgets it", () => {
  const page = read("../../app/onboarding/page.tsx");
  assert.match(page, /useState<string \| null>\(\(\) =>\s*isSupabaseMode \? readKeptChoice\(localStorageOrNull\(\)\) : null,?\s*\)/);
  assert.match(page, /if \(step === 5\) \{\s*clearPendingPlan\(sessionStorageOrNull\(\)\);\s*forgetKeptChoice\(localStorageOrNull\(\)\);/);
  assert.match(page, /keptNext=\{keptNext\}/);
  // S5 links to the kept path as read (vetted by readKeptChoice); /checkout re-checks the buyer.
  assert.match(page, /\{keptNext && \(\s*<a\s+href=\{keptNext\}/);
  assert.match(page, /isAr \? "أكمل اختيارك" : "Continue your choice"/);
});

test("/verify-phone: its own next first, then the plan of this tab, then the kept choice", () => {
  const page = read("../../app/verify-phone/page.tsx");
  const next = page.indexOf("if (next)");
  const plan = page.indexOf("readPendingPlanChoice(");
  const kept = page.indexOf("readKeptChoice(");
  assert.ok(next > 0 && plan > next && kept > plan, "order: next → pending plan → kept choice");
});
