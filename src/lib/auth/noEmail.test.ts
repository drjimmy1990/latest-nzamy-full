/**
 * noEmail.test.ts — release 18 (optional lawyer e-mail), Task 1: the no-email
 * placeholder identity. A lawyer who signs up without an e-mail gets a random
 * `<uuid>@no-email.invalid` address for GoTrue; nothing may ever send to it.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { isPlainEmail } from "../email/emailAddress.ts";
import { PHONE_SIGN_IN_SINK_DOMAIN } from "./phoneSignIn.ts";
import { NO_EMAIL_DOMAIN, isNoEmailAddress, noEmailAddress, realEmailOrNull } from "./noEmail.ts";
import * as noEmail from "./noEmail.ts";

const PLACEHOLDER = "6f1c2a9e-1b2c-4d3e-9f00-aa11bb22cc33@no-email.invalid";

test("NO_EMAIL_DOMAIN is the reserved «.invalid» domain", () => {
  assert.equal(NO_EMAIL_DOMAIN, "no-email.invalid");
});

test("noEmailAddress: a lower-cased random id under the reserved domain", () => {
  assert.equal(noEmailAddress("6F1C2A9E-1B2C-4D3E-9F00-AA11BB22CC33"), PLACEHOLDER);
});

test("noEmailAddress: refuses anything that is not a random id", () => {
  assert.throws(() => noEmailAddress("x"));
  assert.throws(() => noEmailAddress(""));
  assert.throws(() => noEmailAddress("0123456789abcdef")); // 16 hex characters
  assert.throws(() => noEmailAddress("-".repeat(40))); // no hex at all
  assert.throws(() => noEmailAddress("+966500000000")); // never derived from a phone
});

test("noEmailAddress: a fresh crypto.randomUUID() makes a placeholder", () => {
  const addr = noEmailAddress(randomUUID());
  assert.match(addr, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@no-email\.invalid$/);
  assert.equal(isNoEmailAddress(addr), true);
});

test("isNoEmailAddress: trimmed and case-insensitive", () => {
  assert.equal(isNoEmailAddress(PLACEHOLDER), true);
  assert.equal(isNoEmailAddress(" A@No-Email.Invalid "), true);
  assert.equal(isNoEmailAddress("A@NO-EMAIL.INVALID"), true);
});

test("isNoEmailAddress: the exact domain only", () => {
  assert.equal(isNoEmailAddress("a@no-email.invalid.com"), false);
  assert.equal(isNoEmailAddress("a@x-no-email.invalid"), false);
  assert.equal(isNoEmailAddress("a@sub.no-email.invalid"), false);
  assert.equal(isNoEmailAddress("no-email.invalid"), false);
  assert.equal(isNoEmailAddress("a@b.sa"), false);
  assert.equal(isNoEmailAddress(`u@${PHONE_SIGN_IN_SINK_DOMAIN}`), false);
});

test("isNoEmailAddress: anything that is not a string is not a placeholder", () => {
  for (const v of [null, undefined, 0, {}, [], true]) assert.equal(isNoEmailAddress(v), false);
});

test("realEmailOrNull: null for empty, the placeholder and the phone sign-in sink", () => {
  assert.equal(realEmailOrNull(""), null);
  assert.equal(realEmailOrNull("   "), null);
  assert.equal(realEmailOrNull(null), null);
  assert.equal(realEmailOrNull(undefined), null);
  assert.equal(realEmailOrNull(PLACEHOLDER), null);
  assert.equal(realEmailOrNull(" A@No-Email.Invalid "), null);
  assert.equal(realEmailOrNull("u@phone-sign-in.invalid"), null);
  assert.equal(realEmailOrNull("U@Phone-Sign-In.Invalid"), null);
});

test("realEmailOrNull: null for anything that is not one plain address", () => {
  assert.equal(realEmailOrNull("not an email"), null);
  assert.equal(realEmailOrNull("a@b.sa, c@d.sa"), null);
  assert.equal(realEmailOrNull("Name <a@b.sa>"), null);
  assert.equal(realEmailOrNull(42), null);
});

test("realEmailOrNull: a real address comes back trimmed, its case kept", () => {
  assert.equal(realEmailOrNull(" a@b.sa "), "a@b.sa");
  assert.equal(realEmailOrNull("A.Lawyer@Example.SA"), "A.Lawyer@Example.SA");
  assert.equal(realEmailOrNull("a@no-email.invalid.com"), "a@no-email.invalid.com");
});

test("drift guard: no sender accepts a generated placeholder (isPlainEmail)", () => {
  assert.equal(isPlainEmail(noEmailAddress(randomUUID())), false);
  assert.equal(isPlainEmail(noEmailAddress(randomUUID()).toUpperCase()), false);
});

test("NO_EMAIL_LABEL_AR: the admin and settings label of an e-mail-less account (Task 5), exact", () => {
  assert.equal((noEmail as Record<string, unknown>).NO_EMAIL_LABEL_AR, "بلا بريد — يدخل برقم الجوال");
});
