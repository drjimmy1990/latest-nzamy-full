/**
 * licenceCorrection.test.ts — L-18 (owner package 12-10): the waiting card
 * names the channel («عبر واتساب على رقمك المؤكَّد، وإلا فبالبريد») instead of
 * a bare «سنتواصل معك», and a lawyer held because his name or licence number
 * is missing or does not match can correct both himself — and have them
 * checked again — without being shown anything from the registry.
 *
 * The correction is built on what the sign-up already has: the licence POST
 * (photo + four-part name) now also takes the licence number, written to
 * lawyer_profiles.license_number (the field the registry check reads) BEFORE
 * the photo is stored, so the photo check and the registry check both run
 * against the corrected values; the photo is asked again on purpose — an old
 * photo verdict must never count for a changed number or name.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/licenceCorrection.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CORRECTION_BODY_AR,
  CORRECTION_SUBMIT_AR,
  CORRECTION_TITLE_AR,
  correctableHold,
  correctionNameOk,
  correctionReady,
  licenceCorrectionValue,
} from "./licenceCorrection.ts";
import {
  CONTACT_CHANNEL_AR,
  HOLD_WITH_CHANNEL_AR,
  REVIEW_BODY_AR,
  REVIEW_BODY_UPLOADED_AR,
} from "./afterVerify.ts";
import { HOLD_MESSAGE_AR } from "./decision.ts";
import { LICENCE_FORMAT_ERROR_AR } from "./licenceFormat.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

const NAME = "سالم أحمد إبراهيم الاختباري";

test("the channel, in the owner's words, in every waiting sentence (and decision ٢١'s hold sentence kept)", () => {
  assert.equal(CONTACT_CHANNEL_AR, "عبر واتساب على رقمك المؤكَّد، وإلا فبالبريد");
  for (const t of [REVIEW_BODY_AR, REVIEW_BODY_UPLOADED_AR, HOLD_WITH_CHANNEL_AR]) {
    assert.ok(t.includes(CONTACT_CHANNEL_AR), t);
    assert.ok(t.includes(HOLD_MESSAGE_AR), t);
  }
  // the panel's own hold line is the one with the channel
  const p = read("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.match(p, /const HOLD_AR = HOLD_WITH_CHANNEL_AR;/);
  assert.equal(p.includes('const HOLD_AR = "سجّلنا بياناتك وسنتواصل معك";'), false);
});

test("correctable: something missing or not matching — never a reason a correction cannot change", () => {
  for (const r of ["name_mismatch", "registry_not_found", "registry_no_licence", "ai_mismatch"]) {
    assert.equal(correctableHold([r]), true, r);
    assert.equal(correctableHold(["instant_approval_off", r]), true, `${r} among others`);
  }
  for (const r of [
    "registry_expired",
    "registry_unverifiable",
    "registry_unavailable",
    "licence_claimed",
    "licence_fake_test",
    "account_not_pending",
    "consultant_not_in_registry",
    "throwaway_email",
    "ai_doubt",
    "ai_error",
    "ai_skipped",
    "email_unavailable",
    "instant_approval_off",
    "approval_error",
  ]) {
    assert.equal(correctableHold([r]), false, r);
  }
  assert.equal(correctableHold([]), false);
});

test("the licence number sent with a correction: the same rules as the profile (advocates' shape; consultants free)", () => {
  assert.deepEqual(licenceCorrectionValue(undefined, "advocate"), { kind: "none" });
  assert.deepEqual(licenceCorrectionValue(null, "advocate"), { kind: "none" });
  assert.deepEqual(licenceCorrectionValue("   ", "advocate"), { kind: "none" });
  assert.deepEqual(licenceCorrectionValue(" 12/3456 ", "advocate"), { kind: "value", value: "12/3456" });
  assert.deepEqual(licenceCorrectionValue("12a45", "advocate"), { kind: "invalid", error: LICENCE_FORMAT_ERROR_AR });
  assert.deepEqual(licenceCorrectionValue("CONS-77", "consultant"), { kind: "value", value: "CONS-77" });
  const long = licenceCorrectionValue("x".repeat(200), "consultant");
  assert.equal(long.kind, "invalid");
});

test("the form is ready with a four-part name, a licence number of the right shape and a photo", () => {
  const ok = { fullName: NAME, licenceNumber: "12345", hasFile: true, practiceKind: "advocate" as const };
  assert.equal(correctionReady(ok), true);
  assert.equal(correctionReady({ ...ok, hasFile: false }), false, "the photo is asked again: the photo check reruns");
  assert.equal(correctionReady({ ...ok, fullName: "سالم أحمد" }), false);
  assert.equal(correctionReady({ ...ok, licenceNumber: "  " }), false);
  assert.equal(correctionReady({ ...ok, licenceNumber: "12a45" }), false);
  assert.equal(correctionReady({ ...ok, licenceNumber: "CONS-77", practiceKind: "consultant" }), true);
  // the name on file, unchanged, passes even when shorter (the registry lookup's own spelling)
  assert.equal(correctionReady({ ...ok, fullName: "سالم أحمد", storedName: "سالم أحمد" }), true);
  assert.equal(correctionReady({ ...ok, fullName: "سالم", storedName: "سالم أحمد" }), false);
  assert.equal(correctionNameOk(" ", ""), false);
});

test("the words: a step, no registry data, no internal word", () => {
  for (const t of [CORRECTION_TITLE_AR, CORRECTION_BODY_AR, CORRECTION_SUBMIT_AR]) {
    assert.ok(t.trim().length > 0);
    assert.doesNotMatch(t, /gemini|vertex|google|الذكاء|آلي|السجل|n8n/i, t);
  }
});

test("server: the licence POST writes the corrected number before the photo, and puts it back when the photo fails", () => {
  const route = read("src/app/api/v1/lawyer/signup-verification/licence/route.ts");
  const fix = route.indexOf("await correctLicenceNumber(");
  const store = route.indexOf("await storeLicenceImage(");
  assert.ok(fix > 0 && store > fix, "the number first: the registry check inside storeLicenceImage reads it");
  assert.match(route, /if \(!stored\.ok\) \{\s*await licence\.revert\(\);/);
  // a throw while storing the photo puts the old number back too
  assert.match(route, /\} catch \(err\) \{\s*await licence\.revert\(\);\s*throw err;\s*\}/);
  const svc = read("src/lib/lawyerSignup/service.ts");
  assert.match(svc, /export async function correctLicenceNumber\(/);
  // only while the account waits: never a verified, rejected or suspended licence
  assert.match(svc, /\.eq\("verification_status", "pending"\)/);
  // what the browser sees: his own typed values, only when the hold is correctable
  assert.match(svc, /correction: status === "review" && correctableHold\(reasons\)/);
});

test("panel: the correction sits in the held card and resubmits through the same upload", () => {
  const p = read("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.match(p, /\{held && state\.correction && \(/);
  assert.match(p, /correctionReady\(\{/);
  assert.match(p, /storedName: state\.correction\?\.fullName/);
  assert.match(p, /CORRECTION_NAME_ERROR_AR/, "the disabled button says why when the name is not valid");
  assert.match(p, /form\.append\("licenceNumber", correction\.licenceNumber\)/);
});
