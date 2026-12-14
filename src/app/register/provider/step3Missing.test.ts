/**
 * step3Missing.test.ts — S1-a (owner package 12-10, found in Step 1): step 3
 * of the provider sign-up («الحساب والوثائق») kept «التالي» disabled with no
 * word when the password was under 8 characters or the e-mail malformed.
 * Same pattern as L-17 (step2Missing): a short list of what is missing or
 * wrong, under the disabled button. The rule is the old canNext() for step 3,
 * unchanged; the page's canNext() is "nothing missing".
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/register/provider/step3Missing.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { step3GapLabel, step3Missing, type Step3Gap } from "./step3Missing.ts";
import { isThrowawayEmail } from "../../../lib/lawyerSignup/throwawayEmail.ts";
import { normalizeSaudiMobile } from "../../../lib/services/saudiMobile.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const FULL = { email: "salem@firm.sa", phone: "0512345678", password: "12345678" };

/** The old canNext() for step 3, verbatim (page.tsx before S1-a). */
function oldRule(formData: Record<string, string>): boolean {
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email || "");
  return emailValid && !isThrowawayEmail(formData.email) && normalizeSaudiMobile(formData.phone).ok && (formData.password?.length ?? 0) >= 8;
}

test("an empty form lists every gap, in the order of the fields on screen", () => {
  assert.deepEqual(step3Missing({}), ["email", "phone", "password"]);
});

test("a complete form lists nothing (the button is enabled)", () => {
  assert.deepEqual(step3Missing(FULL), []);
});

test("each gap alone is named alone, at its boundary", () => {
  assert.deepEqual(step3Missing({ ...FULL, password: "1234567" }), ["password"], "7 characters");
  assert.deepEqual(step3Missing({ ...FULL, password: "12345678" }), [], "8 characters");
  assert.deepEqual(step3Missing({ ...FULL, password: "" }), ["password"]);
  for (const bad of ["", "salem", "salem@firm", "salem@ firm.sa", "@firm.sa", "salem@firm."]) {
    assert.deepEqual(step3Missing({ ...FULL, email: bad }), ["email"], bad);
  }
  assert.deepEqual(step3Missing({ ...FULL, email: "x@mailinator.com" }), ["emailThrowaway"]);
  for (const bad of ["", "05123", "0112345678", "abc", "920012345"]) {
    assert.deepEqual(step3Missing({ ...FULL, phone: bad }), ["phone"], bad);
  }
  assert.deepEqual(step3Missing({ ...FULL, phone: "+966 51 234 5678" }), [], "the same mobile in another form");
});

test("the rule is unchanged: empty list ⇔ the old canNext() for step 3", () => {
  const emails = ["", "a", "a@b", "a@b.c", "salem@firm.sa", "x@mailinator.com", "x@MOHMAL.COM", "a b@c.d", "x@inbox.yopmail.com"];
  const phones = ["", "0512345678", "512345678", "0112345678", "05123", "٠٥١٢٣٤٥٦٧٨", "+966512345678", "9200"];
  const passwords = ["", "1234567", "12345678", "a very long password"];
  for (const email of emails)
    for (const phone of phones)
      for (const password of passwords) {
        const d = { email, phone, password };
        assert.equal(step3Missing(d).length === 0, oldRule(d), JSON.stringify(d));
      }
  assert.equal(step3Missing({ email: undefined as unknown as string }).includes("email"), true, "a missing field is a gap, not a crash");
});

// L-36 / QA13-01 (release 18): the lawyer card while the WhatsApp sign-up is
// on — the e-mail may be left empty (a placeholder is made at sign-up), but a
// typed address is still checked exactly as before.
test("emailOptional: an empty or spaces-only e-mail is not a gap", () => {
  for (const email of ["", "   ", " \t "]) {
    assert.deepEqual(step3Missing({ ...FULL, email }, { emailOptional: true }), [], JSON.stringify(email));
  }
  assert.deepEqual(step3Missing({ ...FULL, email: undefined as unknown as string }, { emailOptional: true }), [], "a missing field too");
  assert.deepEqual(step3Missing({ email: "" }, { emailOptional: true }), ["phone", "password"], "the mobile and the password are still required");
});

test("emailOptional: a typed bad address is still a gap", () => {
  for (const bad of ["salem", "salem@firm", "salem@ firm.sa", "@firm.sa", "salem@firm.", " salem@firm.sa"]) {
    assert.deepEqual(step3Missing({ ...FULL, email: bad }, { emailOptional: true }), ["email"], bad);
  }
});

test("emailOptional: a throwaway domain is still a gap", () => {
  for (const t of ["x@mailinator.com", "x@MOHMAL.COM", "x@inbox.yopmail.com"]) {
    assert.deepEqual(step3Missing({ ...FULL, email: t }, { emailOptional: true }), ["emailThrowaway"], t);
  }
  assert.deepEqual(step3Missing({ ...FULL, email: "salem@firm.sa" }, { emailOptional: true }), []);
});

// L-36 review: a typed address on the reserved no-email domain is never a
// usable e-mail (Task 1: isPlainEmail refuses it). Without this, a consultant
// (user_type 'lawyer') could type one and the 20270113_10 guard would make him
// e-mail-less — the option is the lawyer card's only, and only empty.
test("a typed no-email placeholder address is a gap on every card, with or without the option", () => {
  for (const typed of ["abc@no-email.invalid", "6f1c2a9e-1b2c-4d3e-9f00-aa11bb22cc33@No-Email.Invalid"]) {
    for (const opts of [undefined, { emailOptional: false }, { emailOptional: true }]) {
      assert.deepEqual(step3Missing({ ...FULL, email: typed }, opts), ["email"], `${typed} ${JSON.stringify(opts)}`);
    }
  }
  assert.deepEqual(step3Missing({ ...FULL, email: "abc@no-email.invalid.com" }), [], "the exact domain only");
});

test("emailOptional false, or absent: unchanged — empty list ⇔ the old canNext()", () => {
  const emails = ["", "   ", "a", "a@b", "a@b.c", "salem@firm.sa", "x@mailinator.com", "a b@c.d"];
  const phones = ["", "0512345678", "05123"];
  const passwords = ["", "12345678"];
  for (const email of emails)
    for (const phone of phones)
      for (const password of passwords) {
        const d = { email, phone, password };
        assert.deepEqual(step3Missing(d, { emailOptional: false }), step3Missing(d), JSON.stringify(d));
        assert.deepEqual(step3Missing(d, {}), step3Missing(d), JSON.stringify(d));
        assert.equal(step3Missing(d, { emailOptional: false }).length === 0, oldRule(d), JSON.stringify(d));
      }
  assert.deepEqual(step3Missing({ ...FULL, email: "" }, { emailOptional: false }), ["email"]);
  assert.deepEqual(step3Missing({ ...FULL, email: "   " }), ["email"]);
});

test("every gap has a short label in both languages", () => {
  const gaps: Step3Gap[] = ["email", "emailThrowaway", "phone", "password"];
  for (const g of gaps) {
    for (const isAr of [true, false]) {
      const l = step3GapLabel(g, isAr);
      assert.ok(l.trim().length > 0, `${g} ${isAr}`);
      if (isAr) assert.match(l, /[ء-ي]/, g);
    }
  }
  assert.match(step3GapLabel("password", true), /٨ أحرف على الأقل/);
  assert.match(step3GapLabel("email", true), /بريد إلكتروني/);
  assert.match(step3GapLabel("phone", true), /رقم جوال/);
});

test("page: canNext() for step 3 is step3Missing(...) being empty, and the list sits under the button", () => {
  const page = read("./page.tsx");
  assert.match(page, /if \(step === 3\) return step3Gaps\.length === 0;/);
  // L-36 (release 18): the e-mail is optional for the lawyer card while WhatsApp sign-up is on
  assert.match(page, /const step3Gaps = step3Missing\(formData, \{ emailOptional \}\);/);
  // the pinned disabled rule is untouched (l20WhatsAppSendGuard.test.ts)
  assert.match(page, /disabled=\{!canNext\(\) \|\| authLoading \|\| phoneCheck\.checking\}/);
  const button = page.indexOf("disabled={!canNext() || authLoading || phoneCheck.checking}");
  const list = page.indexOf('id="step3-missing"');
  assert.ok(button > 0 && list > button, "the list is under the button");
  assert.match(page, /step === 3 && step3Gaps\.length > 0 && \(/);
  assert.match(page, /step === 3 && step3Gaps\.length > 0 \? "step3-missing"/);
  // step 2's list (L-17) is kept as it was
  assert.match(page, /step === 2 && step2Gaps\.length > 0 && \(/);
});
