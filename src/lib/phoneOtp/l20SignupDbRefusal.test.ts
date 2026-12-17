/**
 * l20SignupDbRefusal.test.ts — l20 fixer, review F3. When the database
 * refuses a sign-up (the 20261215_41 phone guard raises inside
 * handle_new_user; GoTrue answers «Database error saving new user»), the
 * register pages ask the mobile check once more with a fresh Turnstile token
 * and show the owner's ٢٣٥ sentence (PhoneTakenNotice) for a taken number —
 * never «حدث خطأ في الخادم» for that case. Any other answer keeps the server
 * error as before.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/phoneOtp/l20SignupDbRefusal.test.ts
 *
 * NEGATIVE CONTROLS (in the tests): a non-database GoTrue error, the check
 * switched off (demo mode) or no valid mobile → the error is shown as it is;
 * a recheck that finds the number free → the server error, not the notice.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDatabaseSignupError, signupFailureNext, signupRecheckOutcome } from "./signupPhoneCheck.ts";
import { PHONE_TAKEN_AR } from "./confirmedPhone.ts";
import { translateAuthError } from "../auth/translateAuthError.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").split(String.fromCharCode(13)).join("");
const DB_REFUSAL = { name: "AuthApiError", status: 500, code: "unexpected_failure", message: "Database error saving new user" };

test("F3: GoTrue's database refusal is recognised; other sign-up errors are not", () => {
  assert.equal(isDatabaseSignupError(DB_REFUSAL), true);
  assert.equal(isDatabaseSignupError({ message: "database error checking email" }), true);
  for (const other of [
    { status: 422, code: "weak_password", message: "Password should be at least 8 characters" },
    { status: 400, code: "captcha_failed", message: "captcha protection: request disallowed" },
    { status: 422, code: "user_already_exists", message: "User already registered" },
    { status: 0, name: "AuthRetryableFetchError", message: "Failed to fetch" },
    null,
    "Database error",
  ]) {
    assert.equal(isDatabaseSignupError(other), false, JSON.stringify(other));
  }
  // what the page showed before the fix for the database refusal (the review's finding)
  assert.match(translateAuthError(DB_REFUSAL, { context: "signup", isAr: true }), /حدث خطأ في الخادم/);
});

test("F3: after a database refusal with a valid mobile the form asks the number again; otherwise it shows the error", () => {
  assert.equal(signupFailureNext(DB_REFUSAL, true, "+966512345678"), "recheck_phone");
  assert.equal(signupFailureNext(DB_REFUSAL, true, "0512345678"), "recheck_phone");
  // negative controls
  assert.equal(signupFailureNext(DB_REFUSAL, false, "+966512345678"), "show_error", "demo mode: no check route");
  assert.equal(signupFailureNext(DB_REFUSAL, true, ""), "show_error");
  assert.equal(signupFailureNext(DB_REFUSAL, true, null), "show_error");
  assert.equal(signupFailureNext({ status: 422, code: "weak_password", message: "weak" }, true, "+966512345678"), "show_error");
});

test("F3: the recheck's answer — taken → the owner's notice; free, unanswered, refused or network → the server error", () => {
  assert.equal(signupRecheckOutcome("taken"), "taken");
  for (const v of ["ok", "skip", "captcha", "too_many", "invalid", "network"] as const) assert.equal(signupRecheckOutcome(v), "server", v);
  // release 29 E5 (owner v9, decision 5): refused on the e-mail or the licence number
  for (const v of ["email_held", "licence_held"] as const) assert.equal(signupRecheckOutcome(v), v);
});

test("F3: the hook rechecks with a fresh token and shows the notice (٢٣٥) or the server error; the box stays on the final step", () => {
  const hook = read("../../components/auth/SignupPhoneCheck.tsx");
  assert.match(hook, /const recheck = useCallback\(/);
  // runs only once the box's widget has a live token, then spends it
  assert.match(hook, /if \(!pendingRecheck \|\| checking \|\| !canSubmitWithCaptcha\(captcha\.state\)\) return;/);
  assert.match(hook, /if \(signupRecheckOutcome\(verdict\) === "taken"\) \{\s*setTakenPhone\(e164\);/);
  assert.match(hook, /setError\(translateAuthError\(\{ status: 500, message: "Database error saving new user" \}, \{ context: "signup", isAr \}\)\);/);
  assert.match(hook, /captcha\.spend\(\);/);
  // the notice is the owner's sentence (PhoneTakenNotice draws PHONE_TAKEN_AR)
  assert.match(hook, /\{takenNow && <PhoneTakenNotice isAr=\{isAr\} signOutFirst=\{false\} \/>\}/);
  assert.match(read("../../components/auth/PhoneTakenNotice.tsx"), /PHONE_TAKEN_AR/);
  assert.ok(PHONE_TAKEN_AR.startsWith("هذا الرقم مستخدم من قبل في حساب آخر"));
  // release 29 E5: the recheck also carries what else the database may have refused
  for (const [rel, phoneStep, finalStep, phoneVar, identity] of [
    ["../../app/register/client/page.tsx", 2, 3, "phoneE164", "{ email: formData.email }"],
    ["../../app/register/provider/page.tsx", 3, 4, "normalizedPhone", "{ email: signupEmail, licence: formData.licenseNumber }"],
  ] as const) {
    const page = read(rel);
    assert.ok(page.includes(`{(step === ${phoneStep} || (step === ${finalStep} && phoneCheck.recheckShown)) && <SignupPhoneCheckBox`), `${rel}: the box on the final step`);
    const recheckAt = page.indexOf(`if (error && signupFailureNext(error, phoneCheck.enabled, ${phoneVar}) === "recheck_phone") {`);
    const translateAt = page.indexOf('setAuthError(translateAuthError(error, { context: "signup", isAr }));');
    assert.ok(recheckAt > 0 && translateAt > recheckAt, `${rel}: the recheck before the server sentence`);
    assert.ok(page.includes(`phoneCheck.recheck(${phoneVar}, ${identity});`), rel);
  }
});
