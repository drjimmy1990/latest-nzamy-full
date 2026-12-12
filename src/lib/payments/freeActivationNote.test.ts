/**
 * freeActivationNote.test.ts — the line under a free activation's figures at
 * /checkout says the condition the server will apply (owner package v3 12-11,
 * §8 row 7). The owner's test account (licence under review) saw «يُفعَّل
 * فوراً» and the free-activation button on the library month, while the
 * redemption refuses an unverified licence (the SQL; checkoutCore 2t) and a
 * free code refuses a held licence on a professional plan
 * (licenceFreeCodeDecision, couponRedeemCore).
 *
 * Never «فوراً» to an account the server will refuse: each note is the
 * server's own answer for that account. The server rules are not changed.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/payments/freeActivationNote.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  freeActivationNoteFor,
  freeCodeNoteFromDecision,
  LIBRARY_TRIAL_CONDITION_AR,
  libraryTrialNoteFor,
} from "./freeActivationNote.ts";
import {
  LIBRARY_TRIAL_ACTIVE_AR,
  LIBRARY_TRIAL_ARTICLE18_AR,
  LIBRARY_TRIAL_NOTE_AR,
  LIBRARY_TRIAL_VERIFY_AR,
  LIBRARY_TRIAL_VERIFY_HREF,
  LIBRARY_TRIAL_VERIFY_PENDING_AR,
  libraryTrialReplyFromAnswer,
} from "../library/libraryTrialCore.ts";
import { FREE_ACTIVATION_NOTE_AR } from "./checkoutView.ts";
import { LAWS_OFFER_ALREADY_AR } from "../campaigns/lawsOfferCheckout.ts";
import {
  LICENCE_FREE_CODE_PENDING_AR,
  LICENCE_UNVERIFIED_FIRM_PURCHASE_AR,
  LICENCE_UNVERIFIED_PURCHASE_AR,
  licenceFreeCodeDecision,
  type LicenceFacts,
} from "./licenceGate.ts";
import { LICENCE_VERIFY_HREF } from "../auth/verifiedProvider.ts";

const NOW_WORD = /فوراً|فورًا|فورا/;

// ── the free library month (LAWYER30) ───────────────────────────────────────

test("§8.7: a verified advocate keeps the free month's note — activated now", () => {
  const n = libraryTrialNoteFor("lawyer", { practice_kind: "advocate", verification_status: "verified" }, { claimed: false, libraryOpen: false });
  assert.deepEqual(n, { text: LIBRARY_TRIAL_NOTE_AR, verifyHref: null, now: true });
});

// v3b (owner package v3, N-07): «يُفعَّل فوراً» only to whom the redemption will grant it — the
// redemption's order after the licence: once per lawyer (a LAWYER30 redemption or the paid claim), then
// a running library.
test("v3b: a verified advocate who already used the welcome offer is told so — never «فوراً»", () => {
  const verified = { practice_kind: "advocate", verification_status: "verified" };
  const used = libraryTrialNoteFor("lawyer", verified, { claimed: true, libraryOpen: false });
  assert.deepEqual(used, { text: LAWS_OFFER_ALREADY_AR, verifyHref: null, now: false });
  // his welcome month still running: still «once», not «you have a library»
  assert.deepEqual(libraryTrialNoteFor("lawyer", verified, { claimed: true, libraryOpen: true }), used);
  const subscriber = libraryTrialNoteFor("lawyer", verified, { claimed: false, libraryOpen: true });
  assert.deepEqual(subscriber, { text: LIBRARY_TRIAL_ACTIVE_AR, verifyHref: null, now: false });
  for (const n of [used, subscriber]) assert.doesNotMatch(n.text, NOW_WORD);
});

test("v3b: without the claim facts (a failed read) a verified advocate gets the condition only", () => {
  const verified = { practice_kind: "advocate", verification_status: "verified" };
  for (const facts of [null, undefined]) {
    assert.deepEqual(libraryTrialNoteFor("lawyer", verified, facts), { text: LIBRARY_TRIAL_CONDITION_AR, verifyHref: null, now: false });
  }
});

test("v3b: Article 18 and the licence come first, as in the redemption — a claim never hides them", () => {
  const claimed = { claimed: true, libraryOpen: true };
  assert.equal(libraryTrialNoteFor("lawyer", { practice_kind: "consultant", verification_status: "verified" }, claimed).text, LIBRARY_TRIAL_ARTICLE18_AR);
  assert.equal(libraryTrialNoteFor("lawyer", { practice_kind: "advocate", verification_status: "pending" }, claimed).text, LIBRARY_TRIAL_VERIFY_PENDING_AR);
});

test("§8.7: a licence under review is told it activates after the approval — no «فوراً», no link (nothing to do but wait)", () => {
  const n = libraryTrialNoteFor("lawyer", { practice_kind: "advocate", verification_status: "pending" });
  assert.deepEqual(n, { text: LIBRARY_TRIAL_VERIFY_PENDING_AR, verifyHref: null, now: false });
  assert.doesNotMatch(n.text, NOW_WORD);
  assert.match(n.text, /فور اعتماد التوثيق/);
});

test("§8.7: a licence not submitted / rejected / unknown is told the step, with the verification link", () => {
  for (const status of [null, "unverified", "rejected", "suspended"]) {
    const n = libraryTrialNoteFor("lawyer", { practice_kind: "advocate", verification_status: status });
    assert.deepEqual(n, { text: LIBRARY_TRIAL_VERIFY_AR, verifyHref: LIBRARY_TRIAL_VERIFY_HREF, now: false }, String(status));
    assert.doesNotMatch(n.text, NOW_WORD);
  }
  // a lawyer account with no lawyer row: the SQL's licence check refuses it the same way
  assert.deepEqual(libraryTrialNoteFor("lawyer", null), { text: LIBRARY_TRIAL_VERIFY_AR, verifyHref: LIBRARY_TRIAL_VERIFY_HREF, now: false });
});

test("§8.7: not a practising lawyer (a consultant, any other account) — no free-activation offer, the Article 18 sentence", () => {
  const consultant = libraryTrialNoteFor("lawyer", { practice_kind: "consultant", verification_status: "verified" });
  assert.deepEqual(consultant, { text: LIBRARY_TRIAL_ARTICLE18_AR, verifyHref: null, now: false });
  for (const type of ["client", "firm", "company", "provider", "ngo", "government"]) {
    assert.deepEqual(libraryTrialNoteFor(type, null), { text: LIBRARY_TRIAL_ARTICLE18_AR, verifyHref: null, now: false }, type);
  }
});

test("§8.7: each trial note is the redemption's own answer for that account (libraryTrialReplyFromAnswer)", () => {
  const ctx = { userType: "lawyer", labelAr: "المكتبة القانونية — شهري", listNet: 119900 };
  const answer = (a: Record<string, unknown>) => {
    const r = libraryTrialReplyFromAnswer({ ok: false, ...a }, ctx);
    assert.ok(r.status !== 201);
    return r.body as { error: string; verifyHref?: string };
  };
  const pending = answer({ error: "license_verification_required", verification_status: "pending" });
  assert.equal(libraryTrialNoteFor("lawyer", { practice_kind: "advocate", verification_status: "pending" }).text, pending.error);
  const none = answer({ error: "license_verification_required", verification_status: "unverified" });
  const noneNote = libraryTrialNoteFor("lawyer", { practice_kind: "advocate", verification_status: "unverified" });
  assert.equal(noneNote.text, none.error);
  assert.equal(noneNote.verifyHref, none.verifyHref);
  assert.equal(libraryTrialNoteFor("lawyer", { practice_kind: "consultant" }).text, answer({ error: "not_advocate_lawyer" }).error);
});

// ── a 100 % code on a licence-gated plan ────────────────────────────────────

const facts = (over: Partial<LicenceFacts>): LicenceFacts => ({
  userType: "lawyer",
  lawyerStatus: "verified",
  ownedFirmStatuses: [],
  memberFirmStatuses: [],
  licenceSubmitted: true,
  ...over,
});

test("§8.7: a free code on a gated plan says what licenceFreeCodeDecision will answer", () => {
  assert.equal(freeCodeNoteFromDecision(licenceFreeCodeDecision("lawyer", facts({}))), null, "verified: the default note");
  assert.deepEqual(freeCodeNoteFromDecision(licenceFreeCodeDecision("lawyer", facts({ lawyerStatus: "pending" }))), {
    text: LICENCE_FREE_CODE_PENDING_AR,
    verifyHref: null,
    now: false,
  });
  assert.deepEqual(freeCodeNoteFromDecision(licenceFreeCodeDecision("lawyer", facts({ lawyerStatus: "pending", licenceSubmitted: false }))), {
    text: LICENCE_UNVERIFIED_PURCHASE_AR,
    verifyHref: LICENCE_VERIFY_HREF,
    now: false,
  });
  assert.deepEqual(freeCodeNoteFromDecision(licenceFreeCodeDecision("firm", facts({ userType: "firm", lawyerStatus: null, ownedFirmStatuses: [] }))), {
    text: LICENCE_UNVERIFIED_FIRM_PURCHASE_AR,
    verifyHref: null,
    now: false,
  });
});

// ── which note the code box shows ───────────────────────────────────────────

test("the code box: nothing for a code that is not a free activation", () => {
  assert.equal(freeActivationNoteFor(null, null), null);
  assert.equal(freeActivationNoteFor({}, { trial: null, code: null }), null);
});

test("the code box: the page's note for this account; without one, never «فوراً» for the month", () => {
  const verify = { text: LIBRARY_TRIAL_VERIFY_AR, verifyHref: LIBRARY_TRIAL_VERIFY_HREF, now: false };
  assert.deepEqual(freeActivationNoteFor({ freeActivation: true, trial: true }, { trial: verify, code: null }), verify);
  // the page could not read the licence (or did not pass it): the condition, not a promise
  const fallback = freeActivationNoteFor({ freeActivation: true, trial: true }, null);
  assert.deepEqual(fallback, { text: LIBRARY_TRIAL_CONDITION_AR, verifyHref: null, now: false });
  assert.doesNotMatch(LIBRARY_TRIAL_CONDITION_AR, NOW_WORD);
  assert.match(LIBRARY_TRIAL_CONDITION_AR, /بعد اعتماد/);
});

test("the code box: a 100 % code keeps its note unless the page knows the licence holds it", () => {
  assert.deepEqual(freeActivationNoteFor({ freeActivation: true }, null), { text: FREE_ACTIVATION_NOTE_AR, verifyHref: null, now: true });
  assert.deepEqual(freeActivationNoteFor({ freeActivation: true }, { trial: null, code: null }), { text: FREE_ACTIVATION_NOTE_AR, verifyHref: null, now: true });
  const held = { text: LICENCE_FREE_CODE_PENDING_AR, verifyHref: null, now: false };
  assert.deepEqual(freeActivationNoteFor({ freeActivation: true }, { trial: null, code: held }), held);
});

// ── the wiring (source) ─────────────────────────────────────────────────────

const SRC = join(import.meta.dirname, "..", "..");
const codeOnly = (s: string) =>
  s
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");
const form = codeOnly(readFileSync(join(SRC, "components", "payments", "MoyasarCheckout.tsx"), "utf8"));
const page = codeOnly(readFileSync(join(SRC, "app", "checkout", "page.tsx"), "utf8"));

test("wiring: the code box shows freeActivationNoteFor's note (and its link), never the month's note unconditionally", () => {
  assert.doesNotMatch(form, /coupon\.trial \? LIBRARY_TRIAL_NOTE_AR : FREE_ACTIVATION_NOTE_AR/);
  assert.doesNotMatch(form, /LIBRARY_TRIAL_NOTE_AR/);
  assert.match(form, /const freeNote = freeActivationNoteFor\(coupon, freeActivationNotes\);/);
  assert.match(form, /\{freeNote && phase\.kind !== "ready" \? \(/);
  assert.match(form, /\{freeNote\.verifyHref \? \(/);
  assert.match(form, /freeActivationNotes = null,/);
});

test("wiring: /checkout reads the licence the free month needs only for a lawyer on a library item with the code field, and passes both notes", () => {
  assert.match(page, /\.from\("lawyer_profiles"\)\s*\.select\("practice_kind, verification_status"\)\s*\.eq\("user_id", user\.id\)\s*\.maybeSingle\(\)/);
  const at = page.indexOf('.from("lawyer_profiles")');
  const guard = page.slice(page.lastIndexOf("if (", at) - 200, at);
  assert.match(guard, /item\.kind === "library" && couponFieldShown\(item, couponsReady\)/);
  assert.match(page, /freeCodeNote = freeCodeNoteFromDecision\(licenceFreeCodeDecision\(userType, facts\)\);/);
  assert.match(page, /freeActivationNotes=\{\{ trial: trialNote, code: freeCodeNote \}\}/);
});

test("v3b wiring: /checkout reads the welcome offer's claim facts with the licence and passes them to the note", () => {
  assert.match(page, /import \{ readWelcomeOfferFacts \} from "@\/lib\/campaigns\/campaignLadderServer";/);
  assert.match(page, /readWelcomeOfferFacts\(admin, user\.id, new Date\(\)\)/);
  assert.match(page, /libraryTrialNoteFor\(userType, lawyerRow as \{[^}]*\} \| null, welcomeFacts\)/);
  // the facts are read only where the licence is (a lawyer, a library item with the code field)
  const at = page.indexOf("readWelcomeOfferFacts(admin");
  assert.ok(at > page.indexOf('item.kind === "library" && couponFieldShown(item, couponsReady)'));
});
