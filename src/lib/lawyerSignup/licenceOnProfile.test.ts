/**
 * licenceOnProfile.test.ts — S1-c (owner package 12-10): a lawyer who
 * uploaded his licence photo only on the profile page (not during sign-up)
 * saw the verification panel ask for the photo as if none were on file, and
 * thought the upload was lost. The panel now says where it is: in his
 * profile, but the verification needs it uploaded here, where it is checked
 * automatically.
 *
 * Hard rule: the decision is NOT changed. It counts only the sign-up photo
 * (the one the AI checks); only the panel's text changes.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/licenceOnProfile.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { licenceOnProfileOnly } from "./licencePhoto.ts";
import { LICENCE_ON_PROFILE_ONLY_AR, LICENCE_ON_PROFILE_ONLY_EN } from "./afterVerify.ts";
import { decideLawyerSignup } from "./decision.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

test("S1-c: the profile photo is named only when there is no sign-up photo", () => {
  const path = "user-1/licence.jpg";
  assert.equal(licenceOnProfileOnly(false, path), true, "profile photo, no sign-up photo");
  assert.equal(licenceOnProfileOnly(true, path), false, "a sign-up photo: the panel speaks of that one");
  assert.equal(licenceOnProfileOnly(false, null), false, "no photo anywhere");
  assert.equal(licenceOnProfileOnly(false, ""), false);
  assert.equal(licenceOnProfileOnly(false, "   "), false);
  assert.equal(licenceOnProfileOnly(false, undefined), false);
  assert.equal(licenceOnProfileOnly(false, 42), false);
});

test("S1-c: the line is short plain Arabic — the photo is in the profile, the verification needs it here", () => {
  assert.equal(LICENCE_ON_PROFILE_ONLY_AR, "صورة ترخيصك موجودة في ملفك الشخصي، لكن التوثيق يحتاج رفعها هنا لتُفحص تلقائياً.");
  assert.ok(LICENCE_ON_PROFILE_ONLY_AR.length < 100, "short");
  assert.ok(!/[A-Za-z]/.test(LICENCE_ON_PROFILE_ONLY_AR), "Arabic only");
  assert.match(LICENCE_ON_PROFILE_ONLY_EN, /profile/);
  assert.match(LICENCE_ON_PROFILE_ONLY_EN, /here/);
});

test("S1-c: the state says so from the profile row evaluate() already reads; the decision is unchanged", () => {
  const svc = read("src/lib/lawyerSignup/service.ts");
  assert.ok(svc.includes("licenceOnProfileOnly: boolean;"), "PublicState.licenceOnProfileOnly");
  assert.ok(
    /licenceOnProfileOnly: licenceOnProfileOnly\(image !== null, profile\.licence_image_path\),/.test(svc),
    "no sign-up photo row + the profile upload path",
  );
  // the decision still counts only the sign-up photo (S1-b's checked photo)
  const call = svc.slice(svc.indexOf("decideLawyerSignup({"), svc.indexOf("});", svc.indexOf("decideLawyerSignup({")));
  assert.ok(call.includes("licenceImageUploaded: photo.uploaded,"), "the decision's photo flag is the sign-up photo");
  assert.ok(!/licence_image_path|licenceOnProfileOnly/.test(call), "the profile photo never reaches the decision");
  assert.ok(/licenceUploaded: photo\.uploaded,/.test(svc), "the panel's «uploaded» is unchanged");
  // no sign-up photo → the decision asks for one, whatever is on the profile
  const d = decideLawyerSignup({
    alreadyVerified: false,
    accountBlocked: false,
    practiceKind: "advocate",
    registryStatus: "valid",
    nameMatch: "exact",
    otherVerifiedClaims: 0,
    licenceImageUploaded: false,
    aiStatus: null,
    emailOtpVerified: true,
    phoneOtpVerified: true,
    emailChannelAvailable: true,
    mobileChangeRequested: false,
    emailThrowaway: false,
    instantApprovalEnabled: true,
  });
  assert.deepEqual([d.outcome, d.next], ["pending", "upload_licence"]);
});

test("S1-c: the panel shows the line in the upload step instead of the bare ask", () => {
  const p = read("src/components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.ok(p.includes("licenceOnProfileOnly?: boolean;"), "optional: absent from an older server = false");
  const step = p.slice(p.indexOf('{state.next === "upload_licence" && ('));
  assert.ok(step.length > 0);
  assert.ok(
    /\{state\.licenceOnProfileOnly\s*\?\s*\(isAr \? LICENCE_ON_PROFILE_ONLY_AR : LICENCE_ON_PROFILE_ONLY_EN\)/.test(step.slice(0, 900)),
    "the profile line inside the upload step",
  );
  // L-36 (owner v3): the usual ask otherwise — the photo is still needed to complete verification
  assert.ok(step.slice(0, 900).includes("(isAr ? LICENCE_STILL_NEEDED_AR : LICENCE_STILL_NEEDED_EN)"), "the usual ask otherwise");
});
