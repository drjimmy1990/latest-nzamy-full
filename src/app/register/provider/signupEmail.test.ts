/**
 * signupEmail.test.ts — L-36 / QA13-01 (release 18): the lawyer's e-mail is
 * optional while the WhatsApp sign-up is on. Which card may leave it empty,
 * and the address signUp then sends (the no-email placeholder, made at submit
 * time from a random id and nothing else).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/register/provider/signupEmail.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";

import {
  EMAIL_OPTIONAL_HINT_AR,
  EMAIL_OPTIONAL_LABEL_AR,
  NO_EMAIL_NOTICE_AR,
  NO_EMAIL_SIGNUP_REFUSED_AR,
  emailOptionalFor,
  signupEmailFor,
} from "./signupEmail.ts";
import { PROVIDER_TYPE_IDS, providerSignupMetadata } from "./signupMetadata.ts";
import { isNoEmailAddress } from "../../../lib/auth/noEmail.ts";

const UUID = "6F1C2A9E-1B2C-4D3E-9F00-AA11BB22CC33";
const PLACEHOLDER = "6f1c2a9e-1b2c-4d3e-9f00-aa11bb22cc33@no-email.invalid";

test("the Arabic copy is the brief's, verbatim", () => {
  assert.equal(EMAIL_OPTIONAL_LABEL_AR, "البريد الإلكتروني (اختياري)");
  assert.equal(EMAIL_OPTIONAL_HINT_AR, "يمكنك تركه فارغاً والدخول برقم جوالك وكلمة المرور، وإضافته لاحقاً من الإعدادات.");
  assert.equal(NO_EMAIL_NOTICE_AR, "سنبلغك في لوحة التحكم وعلى واتساب عند الحاجة.");
  assert.equal(NO_EMAIL_SIGNUP_REFUSED_AR, "تعذّر إنشاء الحساب بلا بريد لهذا الرقم. أضف بريدك الإلكتروني وأعد المحاولة، أو تواصل مع الدعم.");
});

test("D-4: only the lawyer card, and only while the option is on", () => {
  assert.equal(emailOptionalFor("lawyer", true), true);
  assert.equal(emailOptionalFor("lawyer", false), false);
  for (const card of PROVIDER_TYPE_IDS.filter((c) => c !== "lawyer")) {
    assert.equal(emailOptionalFor(card, true), false, card);
    assert.equal(emailOptionalFor(card, false), false, card);
  }
  assert.equal(emailOptionalFor(null, true), false, "no card yet");
  // The consultant card is a lawyer account too (user_type 'lawyer'), but not the lawyer card.
  assert.equal(providerSignupMetadata("consultant").user_type, "lawyer");
  assert.equal(emailOptionalFor("consultant", true), false);
});

test("an empty or spaces-only e-mail on the lawyer card becomes the placeholder (review focus #2)", () => {
  for (const typed of ["", "   ", " \t ", undefined, null]) {
    const r = signupEmailFor({ typed, emailOptional: true, mobileOk: true }, () => UUID);
    assert.equal(r.email, PLACEHOLDER, JSON.stringify(typed));
    assert.equal(r.noEmail, true);
    assert.ok(isNoEmailAddress(r.email));
  }
});

test("the placeholder comes from the random id only, a fresh one each time, never from the phone", () => {
  let calls = 0;
  const a = signupEmailFor({ typed: "", emailOptional: true, mobileOk: true }, () => {
    calls++;
    return randomUUID();
  });
  const b = signupEmailFor({ typed: "", emailOptional: true, mobileOk: true }, () => randomUUID());
  assert.equal(calls, 1);
  assert.notEqual(a.email, b.email);
  assert.match(a.email, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}@no-email\.invalid$/);
  assert.throws(() => signupEmailFor({ typed: "", emailOptional: true, mobileOk: true }, () => "+966512345678"), "a phone is not a random id");
});

test("a typed e-mail is sent as typed (trimmed) — no placeholder, no random id asked", () => {
  const never = () => {
    throw new Error("no random id for a typed e-mail");
  };
  assert.deepEqual(signupEmailFor({ typed: "salem@firm.sa", emailOptional: true, mobileOk: true }, never), { email: "salem@firm.sa", noEmail: false });
  assert.deepEqual(signupEmailFor({ typed: "  salem@firm.sa ", emailOptional: true, mobileOk: true }, never), { email: "salem@firm.sa", noEmail: false });
});

test("otherwise exactly as today: the typed e-mail, untouched", () => {
  const never = () => {
    throw new Error("no random id when the e-mail is required");
  };
  for (const typed of ["salem@firm.sa", " salem@firm.sa ", "", "   "]) {
    // the option is off, or another card (emailOptionalFor is false for it)
    assert.deepEqual(signupEmailFor({ typed, emailOptional: false, mobileOk: true }, never), { email: typed, noEmail: false });
    // the mobile is not usable: the database guard would refuse the placeholder
    assert.deepEqual(signupEmailFor({ typed, emailOptional: true, mobileOk: false }, never), { email: typed, noEmail: false });
  }
  for (const card of PROVIDER_TYPE_IDS.filter((c) => c !== "lawyer")) {
    const r = signupEmailFor({ typed: "", emailOptional: emailOptionalFor(card, true), mobileOk: true }, never);
    assert.deepEqual(r, { email: "", noEmail: false }, card);
  }
});
