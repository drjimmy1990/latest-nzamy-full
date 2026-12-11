/**
 * photoVerdict.test.ts — S1-b (owner package 12-10): a licence-photo verdict
 * counts only for the licence number it was checked against.
 *
 * A lawyer whose verification still waits can change his licence number
 * (PATCH /api/v1/profile, or L-18's correction). The next decision used to
 * reuse the stored photo verdict, checked against the OLD number — so a photo
 * checked for number A could approve number B. Now a «match» is reused only
 * while the number it read off the photo is the number on file; otherwise the
 * decision asks for a fresh photo, as after an L-18 correction.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/photoVerdict.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { compareExtracted } from "./aiLicenceCheck.ts";
import { decideLawyerSignup, type AiStatus, type RegistryStatus } from "./decision.ts";
import { signupPhotoInput, verdictLicence, type SignupPhotoInput } from "./photoVerdict.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, ...rel.split("/")), "utf8").replace(/\r\n/g, "\n");

const NAME = "محمد أحمد علي سالم";

/**
 * The photo row as storeLicenceImage stores it: the AI read `printed` off the
 * photo, compared with `onFile` (the registry check's normalised licence).
 */
function storedPhoto(printed: string | null, onFile: string) {
  const cmp = compareExtracted(
    { isLicence: true, name: NAME, licenceNumber: printed, expiry: null },
    { typedName: NAME, licenceNo: onFile, registryName: NAME, registryExpiry: null, today: "2026-12-11" },
  );
  return {
    ai_status: cmp.verdict as AiStatus,
    ai_result: { verdict: cmp.verdict, checks: cmp.checks, extracted: cmp.extracted, model: "test-model" },
  };
}

/** Everything else green: only the photo can stop the instant approval. */
function decide(photo: SignupPhotoInput, registryStatus: RegistryStatus = "valid") {
  return decideLawyerSignup({
    alreadyVerified: false,
    accountBlocked: false,
    practiceKind: "advocate",
    registryStatus,
    nameMatch: "exact",
    otherVerifiedClaims: 0,
    licenceImageUploaded: photo.uploaded,
    aiStatus: photo.aiStatus,
    emailOtpVerified: true,
    phoneOtpVerified: false,
    emailChannelAvailable: true,
    mobileChangeRequested: false,
    emailThrowaway: false,
    instantApprovalEnabled: true,
  });
}

const A = "12/3456";
const B = "99/0001";

test("S1-b: photo A + number A is approved; after the number changes to B the old verdict does not approve B", () => {
  const photoA = storedPhoto(A, A);
  assert.equal(photoA.ai_status, "match", "the photo was checked as a match for number A");

  // Number A on file: the verdict counts.
  assert.deepEqual(signupPhotoInput(photoA, A), { uploaded: true, aiStatus: "match" });
  assert.equal(decide(signupPhotoInput(photoA, A)).outcome, "approve");

  // He changes his licence number to B (profile page or correction): the same photo row.
  const afterChange = decide(signupPhotoInput(photoA, B));
  assert.notEqual(afterChange.outcome, "approve", "a photo checked for A never approves B");
  assert.deepEqual(signupPhotoInput(photoA, B), { uploaded: false, aiStatus: null });
  assert.equal(afterChange.outcome, "pending");
  assert.equal(afterChange.next, "upload_licence", "a fresh photo is asked, as after an L-18 correction");
});

test("S1-b: the same number written another way still counts (compared normalised)", () => {
  const photo = storedPhoto("١٢ - ٣٤٥٦", A);
  assert.equal(photo.ai_status, "match");
  assert.deepEqual(signupPhotoInput(photo, "12/3456"), { uploaded: true, aiStatus: "match" });
  assert.deepEqual(signupPhotoInput(photo, "12-3456"), { uploaded: true, aiStatus: "match" });
  // and back to the number the photo shows: it counts again
  const photoA = storedPhoto(A, A);
  assert.deepEqual(signupPhotoInput(photoA, B).uploaded, false);
  assert.deepEqual(signupPhotoInput(photoA, A).uploaded, true);
});

test("S1-b ruling: a match with no readable number recorded is never reused", () => {
  for (const ai_result of [null, undefined, {}, { skipped: true }, { extracted: null }, { extracted: {} }, { extracted: { licenceNumber: "  " } }, { extracted: { licenceNumber: 12 } }]) {
    const input = signupPhotoInput({ ai_status: "match", ai_result }, A);
    assert.deepEqual(input, { uploaded: false, aiStatus: null }, JSON.stringify(ai_result));
    assert.equal(decide(input).next, "upload_licence");
  }
});

test("S1-b ruling: the number on file unknown (registry check failed / no licence) keeps the verdict — the registry status holds the account", () => {
  const photoA = storedPhoto(A, A);
  assert.deepEqual(signupPhotoInput(photoA, null), { uploaded: true, aiStatus: "match" });
  for (const status of ["unavailable", "no_licence"] as const) {
    const d = decide(signupPhotoInput(photoA, null), status);
    assert.equal(d.outcome, "review", `${status}: held for a human, not asked for a new photo`);
  }
});

test("S1-b ruling: verdicts that cannot approve are kept as they are, whatever the number", () => {
  const rows: { ai_status: AiStatus; ai_result: unknown }[] = [
    storedPhoto("55/5555", A), // mismatch: another number printed
    storedPhoto(null, A), // doubt: number unread
    { ai_status: "skipped", ai_result: { skipped: true } },
    { ai_status: "error", ai_result: { error: "timeout" } },
    { ai_status: "pending", ai_result: null },
  ];
  assert.equal(rows[0].ai_status, "mismatch");
  assert.equal(rows[1].ai_status, "doubt");
  for (const row of rows) {
    const input = signupPhotoInput(row, B);
    assert.deepEqual(input, { uploaded: true, aiStatus: row.ai_status }, row.ai_status);
    assert.notEqual(decide(input).outcome, "approve", row.ai_status);
    assert.equal(decide(input).outcome, "review", `${row.ai_status}: still held for a human`);
  }
});

test("S1-b: no photo stays no photo", () => {
  assert.deepEqual(signupPhotoInput(null, A), { uploaded: false, aiStatus: null });
  assert.deepEqual(signupPhotoInput(null, null), { uploaded: false, aiStatus: null });
});

test("S1-b: verdictLicence reads ai_result.extracted.licenceNumber, normalised like compareExtracted", () => {
  assert.equal(verdictLicence({ extracted: { licenceNumber: "١٢-٣٤٥٦" } }), "12/3456");
  assert.equal(verdictLicence({ extracted: { licenceNumber: " 12 / 3456 " } }), "12/3456");
  assert.equal(verdictLicence({ extracted: { licenceNumber: null } }), null);
  assert.equal(verdictLicence("12/3456"), null);
  assert.equal(verdictLicence(null), null);
});

test("S1-b: evaluate() feeds the checked photo to the decision AND to the panel's «uploaded»", () => {
  const svc = read("src/lib/lawyerSignup/service.ts");
  const has = (re: RegExp, msg: string) => assert.ok(re.test(svc), msg);
  has(/\.select\("id, ai_status, ai_result, purpose, created_at"\)/, "latestImage reads the stored verdict");
  has(/const photo = signupPhotoInput\(image, reg\.licence\);/, "checked against the number on file now");
  has(/licenceImageUploaded: photo\.uploaded,/, "the decision's photo flag");
  has(/aiStatus: photo\.aiStatus,/, "the decision's verdict");
  has(/licenceUploaded: photo\.uploaded,/, "the panel does not say «uploaded» while it asks for a fresh photo");
  assert.ok(!/licenceImageUploaded: image !== null/.test(svc), "no raw image flag in the decision");
  assert.ok(!/aiStatus: image\?\.ai_status/.test(svc), "no raw verdict in the decision");
  // the profile route is left alone: the decision protects every path that writes the licence
  assert.ok(!/signupPhotoInput|photoVerdict/.test(read("src/app/api/v1/profile/route.ts")));
});
