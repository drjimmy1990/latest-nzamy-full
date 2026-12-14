/**
 * noEmailDecision.test.ts — L-36 / QA13-01 (release 18): an e-mail-less
 * lawyer (his account e-mail is the no-email placeholder) is never asked for
 * the e-mail code. The e-mail channel counts as unavailable for him, so the
 * confirmed mobile (the WhatsApp sign-up code) is his only path; the panel
 * never shows the e-mail card, and the masked placeholder never leaves the
 * server.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyerSignup/noEmailDecision.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

import { emailCodeChannelAvailable } from "./emailCodeChannel.ts";
import { decideLawyerSignup, type AiStatus, type DecisionInput, type RegistryStatus } from "./decision.ts";
import { emailCardShown } from "./afterVerify.ts";
import { noEmailAddress } from "../auth/noEmail.ts";

const PLACEHOLDER = noEmailAddress(randomUUID());

const code = (p: string) =>
  readFileSync(join(process.cwd(), p), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

test("the e-mail code channel: off for the placeholder (any case, padded), as for a throwaway address", () => {
  assert.equal(emailCodeChannelAvailable(true, "salem@firm.sa"), true);
  assert.equal(emailCodeChannelAvailable(false, "salem@firm.sa"), false, "the channel is switched off");
  assert.equal(emailCodeChannelAvailable(true, "x@mailinator.com"), false, "throwaway, as before");
  for (const p of [PLACEHOLDER, PLACEHOLDER.toUpperCase(), `  ${PLACEHOLDER} `]) {
    assert.equal(emailCodeChannelAvailable(true, p), false, p);
  }
  assert.equal(emailCodeChannelAvailable(true, "a@no-email.invalid.com"), true, "the exact domain only");
});

const BASE: DecisionInput = {
  alreadyVerified: false,
  accountBlocked: false,
  practiceKind: "advocate",
  registryStatus: "valid",
  nameMatch: "exact",
  otherVerifiedClaims: 0,
  licenceImageUploaded: true,
  aiStatus: "match",
  emailOtpVerified: false,
  phoneOtpVerified: false,
  emailChannelAvailable: emailCodeChannelAvailable(true, PLACEHOLDER),
  mobileChangeRequested: false,
  emailThrowaway: false,
  instantApprovalEnabled: true,
};

test("decideLawyerSignup: an e-mail-less account never gets email_otp, whatever else holds", () => {
  const registries: RegistryStatus[] = ["valid", "expired", "unverifiable", "not_found", "no_licence", "unavailable", "not_checked"];
  const ais: (AiStatus | null)[] = [null, "pending", "match", "doubt", "mismatch", "skipped", "error"];
  for (const registryStatus of registries)
    for (const aiStatus of ais)
      for (const licenceImageUploaded of [true, false])
        for (const phoneOtpVerified of [true, false])
          for (const practiceKind of ["advocate", "consultant"] as const)
            for (const instantApprovalEnabled of [true, false]) {
              const d = decideLawyerSignup({ ...BASE, registryStatus, aiStatus, licenceImageUploaded, phoneOtpVerified, practiceKind, instantApprovalEnabled });
              assert.notEqual(d.next, "email_otp", JSON.stringify({ registryStatus, aiStatus, licenceImageUploaded, phoneOtpVerified, practiceKind, instantApprovalEnabled }));
            }
});

test("decideLawyerSignup: the confirmed mobile is the path — approved when everything else holds", () => {
  assert.deepEqual(decideLawyerSignup({ ...BASE, phoneOtpVerified: true }), { outcome: "approve", next: null, reasons: [] });
  assert.equal(decideLawyerSignup({ ...BASE, phoneOtpVerified: true, instantApprovalEnabled: false }).outcome, "review");
  // Not confirmed (only reachable while the phone gate is off): a person
  // looks at it — never the e-mail code, never a dead end.
  assert.deepEqual(decideLawyerSignup({ ...BASE, phoneOtpVerified: false }), { outcome: "review", next: null, reasons: ["email_unavailable"] });
  // The same account with a real e-mail would have been asked for the code.
  assert.equal(decideLawyerSignup({ ...BASE, emailChannelAvailable: emailCodeChannelAvailable(true, "salem@firm.sa") }).next, "email_otp");
});

test("the verification panel never shows the e-mail card to an e-mail-less account", () => {
  const email = { verified: false, available: emailCodeChannelAvailable(true, PLACEHOLDER), throwaway: false };
  for (const phoneVerified of [true, false, undefined]) {
    for (const next of ["upload_licence", null] as const) {
      assert.equal(emailCardShown({ done: false, next, phoneVerified, email }), false, `${phoneVerified} ${next}`);
    }
  }
});

test("service.ts: evaluate() uses the channel rule, and the masked placeholder never reaches the browser", () => {
  const s = code("src/lib/lawyerSignup/service.ts");
  assert.match(s, /const emailAvailable = emailCodeChannelAvailable\(config\.email, user\.email\);/);
  assert.doesNotMatch(s, /const emailAvailable = config\.email && !throwaway;/, "the old rule is gone");
  assert.match(s, /masked: maskEmail\(isNoEmailAddress\(user\.email\) \? null : user\.email\),/);
  assert.match(s, /import \{ emailCodeChannelAvailable \} from "\.\/emailCodeChannel\.ts";/);
  assert.match(s, /import \{ isNoEmailAddress \} from "\.\.\/auth\/noEmail\.ts";/);
});

// Final-review finding 3: a hand-made POST to the e-mail-code start must not
// create a challenge for the placeholder either (the panel never offers it).
test("service.ts: startEmailOtp refuses the placeholder early — 'unavailable', no challenge row, nothing sent", () => {
  const s = code("src/lib/lawyerSignup/service.ts");
  const from = s.indexOf("export async function startEmailOtp");
  const fn = s.slice(from, s.indexOf("export type VerifyOutcome", from));
  assert.ok(from > 0 && fn.length > 0, "startEmailOtp is found");
  assert.match(fn, /if \(isNoEmailAddress\(email\)\) return \{ ok: false, reason: "unavailable" \};/);
  const check = fn.indexOf("isNoEmailAddress(email)");
  assert.ok(check < fn.indexOf("readRow("), "before the row is read");
  assert.ok(check < fn.indexOf("issueAndSend("), "before a challenge is issued or anything is sent");
  // the same outcome as an account with no address / the channel off
  assert.match(fn, /if \(!email\) return \{ ok: false, reason: "unavailable" \};/);
});
