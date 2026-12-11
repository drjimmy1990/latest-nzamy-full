/**
 * signupProfile.test.ts — L-36 (owner package 12-11): the lawyer's sign-up
 * keeps one name field (the four-part name, first and last derived from it)
 * and leaves the city, the years and the specialties to «أكمل ملفك». What
 * the sign-up sends must still carry everything the instant approval
 * (decideLawyerSignup) and the registry / name check read; the decision code
 * itself is unchanged.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/register/provider/signupProfile.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { fourPartNameParts, signupDisplayName, signupProfileMetadata } from "./signupProfile.ts";
import { providerSignupMetadata } from "./signupMetadata.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const NAME = "سالم أحمد إبراهيم الاختباري";

test("first and last name are the first and the last word of the four-part name", () => {
  assert.deepEqual(fourPartNameParts(NAME), { firstName: "سالم", lastName: "الاختباري" });
  assert.deepEqual(fourPartNameParts("  سالم   أحمد  إبراهيم   الاختباري "), { firstName: "سالم", lastName: "الاختباري" });
  // a registry spelling of five parts: still the first and the last
  assert.deepEqual(fourPartNameParts("سالم أحمد إبراهيم محمد الاختباري"), { firstName: "سالم", lastName: "الاختباري" });
  assert.deepEqual(fourPartNameParts("سالم"), { firstName: "سالم", lastName: "" });
  assert.deepEqual(fourPartNameParts(""), { firstName: "", lastName: "" });
  assert.deepEqual(fourPartNameParts(undefined), { firstName: "", lastName: "" });
});

test("merge review I-4: compound Saudi first and family names keep their parts", () => {
  const cases: [string, string, string][] = [
    // «عبد» / «أبو» open the first name with the next word
    ["عبد الله محمد سعد القحطاني", "عبد الله", "القحطاني"],
    ["عبدالله محمد سعد القحطاني", "عبدالله", "القحطاني"],
    ["عبد الرحمن خالد فهد العتيبي", "عبد الرحمن", "العتيبي"],
    ["عبدال رحمن خالد فهد العتيبي", "عبدال رحمن", "العتيبي"],
    ["أبو بكر سالم أحمد الحربي", "أبو بكر", "الحربي"],
    ["ابو بكر سالم أحمد الحربي", "ابو بكر", "الحربي"],
    ["أبو عبد الله محمد سعد القحطاني", "أبو عبد الله", "القحطاني"],
    // the family name keeps its particle
    ["فهد محمد عبد العزيز آل سعود", "فهد", "آل سعود"],
    ["محمد بن سلمان بن عبد العزيز آل سعود", "محمد", "آل سعود"],
    ["سارة أحمد علي ال الشيخ", "سارة", "ال الشيخ"],
    ["أسامة محمد عوض بن لادن", "أسامة", "بن لادن"],
    ["عمر خالد سعيد ابن خلدون", "عمر", "ابن خلدون"],
    ["عائشة عبد الرحمن علي بنت الشاطئ", "عائشة", "بنت الشاطئ"],
    ["خالد سعد عبد الرحمن أبو زيد", "خالد", "أبو زيد"],
    ["محمد علي حسن عبد الله", "محمد", "عبد الله"],
    ["فيصل محمد سعد بن عبد العزيز", "فيصل", "بن عبد العزيز"],
    // both at once, and never overlapping
    ["عبد الله فهد محمد آل الشيخ", "عبد الله", "آل الشيخ"],
    ["عبد الله آل سعود", "عبد الله", "آل سعود"],
    ["عبد الله", "عبد الله", ""],
    ["عبد", "عبد", ""],
  ];
  for (const [full, firstName, lastName] of cases) {
    assert.deepEqual(fourPartNameParts(full), { firstName, lastName }, full);
    assert.equal(signupDisplayName("lawyer", { registryFullName: full }), `${firstName} ${lastName}`.trim(), full);
  }
});

test("the display name: the lawyer's from the four-part name; the other cards as before", () => {
  assert.equal(signupDisplayName("lawyer", { registryFullName: NAME }), "سالم الاختباري");
  // first/last left in the form (a registry lookup, another card) are not the lawyer's name any more
  assert.equal(signupDisplayName("lawyer", { registryFullName: NAME, firstName: "x", lastName: "y", firmName: "z" }), "سالم الاختباري");
  assert.equal(signupDisplayName("lawyer", {}), "شريك نظامي");
  // unchanged for the others
  assert.equal(signupDisplayName("consultant", { firstName: "سالم", lastName: "الاختباري", registryFullName: NAME }), "سالم الاختباري");
  assert.equal(signupDisplayName("firm", { firmName: "مكتب الاختبار" }), "مكتب الاختبار");
  assert.equal(signupDisplayName("notary", { firstName: "سالم" }), "سالم");
  assert.equal(signupDisplayName("notary", {}), "شريك نظامي");
});

const lawyerForm = {
  registryFullName: `  ${NAME} `,
  licenseNumber: " 45/00001 ",
  // left over from another card picked first — never sent for the lawyer
  city: "جدة",
  country: "AE",
  experience: "٣-٧ سنوات",
  firstName: "x",
  lastName: "y",
};

test("the lawyer's payload: the name, the licence and the four-part name — no city, years, specialties or chosen country", () => {
  const meta = signupProfileMetadata({ providerType: "lawyer", data: lawyerForm, selectedSpecs: ["عمالي"], needsProof: true });
  assert.deepEqual(meta, {
    display_name: "سالم الاختباري",
    full_name: "سالم الاختباري",
    country_code: "SA",
    license_number: "45/00001",
    registry_full_name: NAME,
  });
  for (const k of ["city", "experience_years", "provider_specialties"]) assert.equal(k in meta, false, k);
});

test("everything the instant approval and the registry / name check read is still in the lawyer's sign-up", () => {
  const sent = {
    ...providerSignupMetadata("lawyer"),
    ...signupProfileMetadata({ providerType: "lawyer", data: lawyerForm, selectedSpecs: [], needsProof: true }),
  };
  // an advocate: user_type lawyer, no practice_kind (the 20261019_20 trigger keeps 'advocate')
  assert.equal(sent.user_type, "lawyer");
  assert.equal("practice_kind" in sent, false);
  // the licence number: trg_lawyer_profiles_from_signup copies metadata license_number onto
  // lawyer_profiles.license_number, which lawyer_signup_registry_check reads
  assert.equal(sent.license_number, "45/00001");
  const trigger = read("../../../../supabase/migrations/20261019_20_lawyer_practice_kind.sql");
  assert.match(trigger, /v_meta -> 'license_number'/);
  // the four-part name: typedName() passes metadata registry_full_name to the registry check (name match)
  assert.equal(sent.registry_full_name, NAME);
  const service = read("../../../lib/lawyerSignup/service.ts");
  assert.match(service, /meta\?\.registry_full_name/);
  assert.match(service, /lawyer_signup_registry_check", \{ p_user: userId, p_full_name: name \}/);
});

test("the decision reads none of the fields moved to «أكمل ملفك» (decision.ts is unchanged)", () => {
  const decision = read("../../../lib/lawyerSignup/decision.ts");
  const input = decision.slice(decision.indexOf("export type DecisionInput"), decision.indexOf("export type ReasonCode"));
  for (const k of ["registryStatus", "nameMatch", "licenceImageUploaded", "emailOtpVerified", "phoneOtpVerified", "emailThrowaway"]) {
    assert.match(input, new RegExp(`\\b${k}\\b`), k);
  }
  assert.doesNotMatch(decision, /city|experience|specialt/i);
});

test("the other cards send what they sent before", () => {
  const consultant = signupProfileMetadata({
    providerType: "consultant",
    data: { firstName: "سالم", lastName: "الاختباري", registryFullName: NAME, licenseNumber: "C-1", city: "الرياض", experience: "١-٣ سنوات", country: "AE" },
    selectedSpecs: ["تجاري"],
    needsProof: true,
  });
  assert.deepEqual(consultant, {
    display_name: "سالم الاختباري",
    full_name: "سالم الاختباري",
    country_code: "SA",
    city: "الرياض",
    provider_specialties: ["تجاري"],
    experience_years: "١-٣ سنوات",
    license_number: "C-1",
    registry_full_name: NAME,
  });
  const notary = signupProfileMetadata({
    providerType: "notary",
    data: { firstName: "سالم", lastName: "الاختباري", licenseNumber: "NOT-1", country: "EG", city: "القاهرة" },
    selectedSpecs: [],
    needsProof: false,
  });
  assert.deepEqual(notary, {
    display_name: "سالم الاختباري",
    full_name: "سالم الاختباري",
    country_code: "EG",
    city: "القاهرة",
    provider_specialties: [],
    experience_years: undefined,
    license_number: "NOT-1",
  });
  // demo mode (needsProof false): no registry name is sent, as before
  assert.equal("registry_full_name" in signupProfileMetadata({ providerType: "lawyer", data: lawyerForm, selectedSpecs: [], needsProof: false }), false);
});

test("page: the step-4 submit sends signupProfileMetadata(...) and no longer the inline name, city, years or specialties", () => {
  const page = read("./page.tsx");
  assert.match(page, /const profileMeta = signupProfileMetadata\(\{ providerType, data: formData, selectedSpecs, needsProof: needsLicenceProofFor\(providerType\) \}\);/);
  assert.match(page, /\.\.\.profileMeta,/);
  for (const gone of ["city: formData.city", "experience_years: formData.experience", "provider_specialties: selectedSpecs", "`${formData.firstName"]) {
    assert.equal(page.includes(gone), false, gone);
  }
  // the plan lines stay where they were
  assert.match(page, /selected_plan: selectedPlan,/);
  assert.match(page, /\.\.\.\(selectedBilling \? \{ selected_billing: selectedBilling \} : \{\}\),/);
});

test("Steps: the lawyer's step 2 has no first/last, photo, years, country, city or specialties — and says where they went", () => {
  const steps = read("./components/Steps.tsx");
  assert.match(steps, /const asksProfile = step2AsksProfile\(providerType\);/);
  assert.match(steps, /\{asksProfile && \(\s*<>/);
  // the four-part name is the lawyer's only name field, in both modes
  assert.match(steps, /const asksFourPartName = needsLicenceProof \|\| providerType === "lawyer";/);
  assert.match(steps, /\) : providerType !== "lawyer" \? \(/);
  assert.match(steps, /\{asksFourPartName && \(/);
  // owner v3: the photo block only where step 2 still asks it (the consultant)
  assert.match(steps, /\{step2AsksLicencePhoto\(providerType, needsLicenceProof\) && \(/);
  // where the moved fields went, in the lawyer's own step
  assert.match(steps, /ستُطلب صورة الترخيص بعد إنشاء الحساب لإكمال التوثيق/);
  assert.match(steps, /المدينة والتخصصات وسنوات الخبرة تُضاف من «أكمل ملفك»/);
});

test("owner v3: the lawyer's photo is asked on the same page once the account exists, so the kept choice (?next=) survives", () => {
  const page = read("./page.tsx");
  // with a session: the WhatsApp code, then the verification panel right here on step 5 —
  // the panel reads ?next= from this page's address and goes there once verified
  assert.match(page, /\{step === 5 && needsLicenceProofFor\(providerType\) && \(/);
  assert.match(page, /<LawyerVerificationPanel isAr=\{isAr\} initialFile=\{licenceFile\}/);
  // without a session: the verify page keeps next, and the line says the photo is still to come
  assert.match(page, /href=\{verifyHrefWithNext\(signupNext\)\}/);
  assert.ok(page.includes("ثم سجّل الدخول وارفع صورة الترخيص لإكمال التوثيق."));
  const panel = read("../../../components/lawyerSignup/LawyerVerificationPanel.tsx");
  assert.match(panel, /signupNextFrom\(window\.location\.search\)/);
  assert.match(panel, /window\.location\.assign\(afterVerifiedHref\(next\)\)/);
  assert.match(panel, /state\.next === "upload_licence" && \(/);
});
