/**
 * queryStart.test.ts — L-26 (owner package 12-10): the /laws-offer button
 * «سجّل كمحامٍ مرخّص وابدأ» opens the provider sign-up on step 2 (the
 * professional details), not on step 1 with «محامي» already ticked; and its
 * `next=/laws-offer` brings the lawyer back to the offer once verified.
 *
 *   - a link that names the role (a valid ?type=, or a ?plan= of one role)
 *     opens on step 2; an unknown or missing type stays on step 1;
 *   - only step 1 is ever moved, once, so «السابق» goes back to step 1 with
 *     the role kept;
 *   - the first render is still step 1 (server and client agree): the move
 *     is the query child's effect, the way the page reads ?type= already;
 *   - next: sign-up page → verification (inline, or the verify page, or the
 *     sign-in detour) → /laws-offer.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/register/provider/queryStart.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { providerQueryChoice, stepOnQueryRole } from "./queryStart.ts";
import { LIBRARY_TRIAL_REGISTER_HREF } from "../../../lib/campaigns/libraryTrialOffer.ts";
import {
  LAWYER_DASHBOARD_HREF,
  LICENCE_VERIFY_PATH,
  afterVerifiedHref,
  signupNextFrom,
  verifyHrefWithNext,
  verifyLoginHref,
} from "../../../lib/lawyerSignup/afterVerify.ts";
import { postLoginPath } from "../../../lib/auth/postLoginPath.ts";
import { isSignedInHomePath } from "../../../lib/phoneOtp/phoneOtpRules.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const q = (search: string) => new URLSearchParams(search);
const startStep = (search: string) => stepOnQueryRole(1, providerQueryChoice(q(search)).role);

test("a valid ?type= opens on step 2 with that role", () => {
  assert.deepEqual(providerQueryChoice(q("?type=lawyer&next=/laws-offer")), { role: "lawyer", planId: null, cycle: null });
  assert.equal(startStep("?type=lawyer&next=/laws-offer"), 2);
  for (const t of ["firm", "notary", "tracker", "arbitrator", "consultant"]) assert.equal(startStep(`?type=${t}`), 2, t);
});

test("a role taken from ?plan= (no type) opens on step 2, with the plan and its cycle", () => {
  assert.deepEqual(providerQueryChoice(q("?plan=lawyer-pro&billing=quarterly")), { role: "lawyer", planId: "lawyer-pro", cycle: "quarterly" });
  assert.equal(startStep("?plan=lawyer-pro"), 2);
  // an unknown type does not block the plan's role (as before)
  assert.equal(providerQueryChoice(q("?type=service&plan=firm-enterprise")).role, "firm");
  assert.equal(startStep("?type=service&plan=firm-enterprise"), 2);
});

test("an invalid or missing type (and no plan of one role) stays on step 1", () => {
  for (const s of ["", "?", "?type=service", "?type=admin", "?type=Lawyer", "?type=", "?next=/laws-offer", "?plan=ind-ai", "?plan=pro&type=service"]) {
    assert.equal(providerQueryChoice(q(s)).role, null, s);
    assert.equal(startStep(s), 1, s);
  }
});

test("only step 1 moves: a later step is never sent back to 2", () => {
  assert.equal(stepOnQueryRole(1, "lawyer"), 2);
  assert.equal(stepOnQueryRole(1, null), 1);
  for (const s of [2, 3, 4, 5] as const) assert.equal(stepOnQueryRole(s, "lawyer"), s);
});

test("the /laws-offer button's link is exactly type=lawyer&next=/laws-offer, and opens on step 2", () => {
  assert.equal(LIBRARY_TRIAL_REGISTER_HREF, "/register/provider?type=lawyer&next=/laws-offer");
  const u = new URL(LIBRARY_TRIAL_REGISTER_HREF, "https://x.invalid");
  assert.equal(stepOnQueryRole(1, providerQueryChoice(u.searchParams).role), 2);
});

test("next survives the whole path: sign-up page → verification → /laws-offer", () => {
  const signup = new URL(LIBRARY_TRIAL_REGISTER_HREF, "https://x.invalid");
  const next = signupNextFrom(signup.search);
  assert.equal(next, "/laws-offer");

  // (a) signUp gave a session: the panel runs inline on step 5 and reads the
  // sign-up page's own query (the page never rewrites its URL).
  assert.equal(afterVerifiedHref(signupNextFrom(signup.search)), "/laws-offer");

  // (b) no session (e-mail confirmation): step 5's link to the verify page.
  const verify = new URL(verifyHrefWithNext(next), "https://x.invalid");
  assert.equal(verify.pathname, LICENCE_VERIFY_PATH);
  assert.equal(afterVerifiedHref(signupNextFrom(verify.search)), "/laws-offer");

  // (c) the verify page signed out: its «تسجيل الدخول» link, then /login's
  // own rule for ?next= (postLoginPath, the page and the proxy) — it must
  // land on the verify page with next, not on the dashboard.
  const login = new URL(verifyLoginHref(next), "https://x.invalid");
  assert.equal(login.pathname, "/login");
  const landed = postLoginPath(login.searchParams.get("next"), LAWYER_DASHBOARD_HREF);
  assert.equal(landed, verifyHrefWithNext("/laws-offer"), "sign-in lands on the verify page");
  // …and the proxy does not send a signed-in visitor away from it (a full load)
  assert.equal(isSignedInHomePath(LICENCE_VERIFY_PATH), false);
  assert.equal(isSignedInHomePath("/register/provider"), true, "the sign-up form itself still is");
  assert.equal(afterVerifiedHref(signupNextFrom(new URL(landed, "https://x.invalid").search)), "/laws-offer");

  // without next: sign-in still lands on the verify page, and verified → the dashboard
  const bare = new URL(verifyLoginHref(null), "https://x.invalid");
  assert.equal(postLoginPath(bare.searchParams.get("next"), LAWYER_DASHBOARD_HREF), LICENCE_VERIFY_PATH);
  assert.equal(afterVerifiedHref(signupNextFrom("")), LAWYER_DASHBOARD_HREF);
});

test("page: first render on step 1, the query's role moves it to step 2 once, «السابق» unchanged, URL untouched", () => {
  const page = read("./page.tsx");
  // hydration: the server and the first client render agree on step 1
  assert.match(page, /const \[step, setStep\] = useState<Step>\(1\);/);
  // the query child reads the link through the pure helper
  assert.match(page, /const \{ role: planType, planId, cycle \} = providerQueryChoice\(params\);/);
  assert.match(page, /<ProviderTypeFromQuery onType=\{selectProviderTypeFromQuery\} onPlan=\{choosePlanFromQuery\} \/>/);
  // once, from step 1 only, in a stable callback
  assert.match(page, /const selectProviderTypeFromQuery = useCallback\(/);
  assert.match(page, /if \(startedFromQuery\.current\) return;\s*startedFromQuery\.current = true;\s*setStep\(\(s\) => stepOnQueryRole\(s, t\)\);/);
  // «السابق» still steps back one (step 2 → step 1, the role kept)
  assert.match(page, /onClick=\{\(\) => setStep\(s => \(s - 1\) as Step\)\}/);
  // the inline verification panel reads next from this page's URL: never rewritten
  assert.doesNotMatch(page, /router\.replace|history\.replaceState|history\.pushState/);
});
