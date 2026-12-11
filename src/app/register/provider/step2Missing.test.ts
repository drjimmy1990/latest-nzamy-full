/**
 * step2Missing.test.ts — L-17 (owner package 12-10): step 2 of the provider
 * sign-up says what it still lacks, so «التالي» is never disabled with no
 * word. The rule is the old canNext() for step 2, unchanged; this only names
 * what is missing, and the page's canNext() is "nothing missing".
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/register/provider/step2Missing.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { signupNameOk, step2AsksLicencePhoto, step2AsksProfile, step2GapLabel, step2Missing, type Step2Gap } from "./step2Missing.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const NAME = "سالم أحمد إبراهيم الاختباري";
const FULL = { registryFullName: NAME, licenseNumber: "12345", experience: "٣-٧ سنوات", city: "الرياض" };

test("an empty lawyer form lists every gap, in the order of the fields on screen", () => {
  // L-36 (owner v3): the lawyer's step 2 is the four-part name and the licence
  // number; the photo is asked right after the account is created.
  assert.deepEqual(step2Missing({ providerType: "lawyer", needsProof: true, data: {}, hasLicenceFile: false }), [
    "name",
    "licence",
  ]);
  // the consultant (who shares the name and the photo) still gives the years and the city
  assert.deepEqual(step2Missing({ providerType: "consultant", needsProof: true, data: {}, hasLicenceFile: false }), [
    "name",
    "licence",
    "photo",
    "experience",
    "city",
  ]);
});

test("a complete lawyer form lists nothing (the button is enabled)", () => {
  assert.deepEqual(step2Missing({ providerType: "lawyer", needsProof: true, data: FULL, hasLicenceFile: true }), []);
  // L-36: the years and the city are «أكمل ملفك» now, and the photo the
  // verification step — none of them asked of the lawyer here
  const nameAndLicence = { registryFullName: NAME, licenseNumber: "12345" };
  assert.deepEqual(step2Missing({ providerType: "lawyer", needsProof: true, data: nameAndLicence, hasLicenceFile: false }), []);
});

test("each gap alone is named alone", () => {
  const base = { providerType: "lawyer" as const, needsProof: true, hasLicenceFile: true };
  assert.deepEqual(step2Missing({ ...base, data: { ...FULL, registryFullName: "سالم أحمد" } }), ["name"]);
  assert.deepEqual(step2Missing({ ...base, data: { ...FULL, licenseNumber: "   " } }), ["licence"], "spaces only is not a licence (BUG-09)");
  assert.deepEqual(step2Missing({ ...base, data: { ...FULL, licenseNumber: "12a45" } }), ["licenceShape"], "R9a: an advocate's number must look like one");
  const consultant = { ...base, providerType: "consultant" as const };
  assert.deepEqual(step2Missing({ ...consultant, hasLicenceFile: false, data: FULL }), ["photo"]);
  assert.deepEqual(step2Missing({ ...consultant, data: { ...FULL, experience: "" } }), ["experience"]);
  assert.deepEqual(step2Missing({ ...consultant, data: { ...FULL, city: "" } }), ["city"]);
});

test("L-36: only the lawyer's step 2 leaves the profile to «أكمل ملفك»; every other card still asks it", () => {
  assert.equal(step2AsksProfile("lawyer"), false);
  for (const t of ["firm", "notary", "tracker", "arbitrator", "consultant", null] as const) {
    assert.equal(step2AsksProfile(t), true, String(t));
    assert.deepEqual(step2Missing({ providerType: t, needsProof: false, data: { licenseNumber: "NOT-1" }, hasLicenceFile: false }), ["experience", "city"], String(t));
  }
});

test("L-36 (owner v3): the lawyer's licence photo is asked after the account exists; the consultant's still on step 2", () => {
  assert.equal(step2AsksLicencePhoto("lawyer", true), false);
  assert.equal(step2AsksLicencePhoto("consultant", true), true);
  // demo mode, or a card that needs no proof: never
  assert.equal(step2AsksLicencePhoto("consultant", false), false);
  for (const t of ["firm", "notary", "tracker", "arbitrator", null] as const) assert.equal(step2AsksLicencePhoto(t, false), false, String(t));
});

test("the licence shape is an advocate's rule only; name and photo only when proof is needed", () => {
  const data = { licenseNumber: "NOT-1234", experience: "x", city: "جدة" };
  for (const t of ["firm", "notary", "tracker", "arbitrator"] as const) {
    assert.deepEqual(step2Missing({ providerType: t, needsProof: false, data, hasLicenceFile: false }), [], t);
  }
  // a consultant gives the name and the photo, but his number is not held to the advocate's shape
  assert.deepEqual(
    step2Missing({ providerType: "consultant", needsProof: true, data: { ...data, registryFullName: NAME }, hasLicenceFile: true }),
    [],
  );
  // demo mode (needsProof false): the lawyer's name and photo are not asked
  assert.deepEqual(step2Missing({ providerType: "lawyer", needsProof: false, data: { licenseNumber: "12345", experience: "x", city: "x" }, hasLicenceFile: false }), []);
});

test("the name rule is unchanged: four Arabic words, or exactly the name the registry lookup filled in", () => {
  assert.equal(signupNameOk({ registryFullName: NAME }), true);
  assert.equal(signupNameOk({ registryFullName: "سالم أحمد" }), false);
  assert.equal(signupNameOk({ registryFullName: "سالم أحمد", registryNameFromLookup: "سالم أحمد" }), true);
  assert.equal(signupNameOk({ registryFullName: "", registryNameFromLookup: "" }), false);
});

test("every gap has a short label in both languages; the licence is named per account type", () => {
  const gaps: Step2Gap[] = ["name", "licence", "licenceShape", "photo", "experience", "city"];
  for (const g of gaps) {
    for (const isAr of [true, false]) {
      const l = step2GapLabel(g, "lawyer", isAr);
      assert.ok(l.trim().length > 0, `${g} ${isAr}`);
      if (isAr) assert.match(l, /[ء-ي]/, g);
    }
  }
  assert.equal(step2GapLabel("licence", "lawyer", true), "رقم الترخيص");
  assert.equal(step2GapLabel("licence", "firm", true), "رقم السجل التجاري");
  assert.notEqual(step2GapLabel("licence", "tracker", true), "رقم الترخيص");
  assert.equal(step2GapLabel("photo", "lawyer", true), "صورة الترخيص");
});

test("page: canNext() for step 2 is step2Missing(...) being empty, and the list sits under the button", () => {
  const page = read("./page.tsx");
  assert.match(page, /if \(step === 2\) return step2Gaps\.length === 0;/);
  assert.match(page, /const step2Gaps = step2Missing\(\{/);
  assert.match(page, /needsProof: needsLicenceProofFor\(providerType\)/);
  assert.match(page, /hasLicenceFile: licenceFile !== null/);
  // the pinned disabled rule is untouched (l20WhatsAppSendGuard.test.ts)
  assert.match(page, /disabled=\{!canNext\(\) \|\| authLoading \|\| phoneCheck\.checking\}/);
  const button = page.indexOf("disabled={!canNext() || authLoading || phoneCheck.checking}");
  const list = page.indexOf('id="step2-missing"');
  assert.ok(button > 0 && list > button, "the list is under the button");
  assert.match(page, /step === 2 && step2Gaps\.length > 0/);
  assert.match(page, /aria-live="polite"/);
});
