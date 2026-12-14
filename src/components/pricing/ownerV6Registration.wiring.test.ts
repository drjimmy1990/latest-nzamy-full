/**
 * Owner package v6 (13 Dec 2026, file 12 «الإصلاحات المحلية»), ported from his
 * qa-tests/registration-ui-regression.test.mts — that file renders PlansStep.tsx
 * directly, which this repo's runner (node --test on src/**\/*.test.ts, no TSX
 * loader) cannot do, so its checks live here as source and pure checks.
 *
 *   - The code box saves a code; it does not claim to apply or validate it.
 *     Before a code is saved the box says when it is checked: after the
 *     account exists (guest), or in the next step before any payment (signed
 *     in, onboarding's last step — the account already exists there).
 *   - Once a code is saved next to a priced option, the shown price is said to
 *     be before the code is checked.
 *   - The format error names what normalizeCouponCode accepts: letters,
 *     digits, «-» and «_».
 *   - The lawyer offer pages and the automatic licence step ask to confirm the
 *     phone, not the email (L-19 drops the email step once the phone is
 *     confirmed).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PLANS_CODE_SAVE_NOTE_AR,
  PLANS_CODE_SAVE_NOTE_EN,
  PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR,
  PLANS_CODE_SAVE_NOTE_SIGNED_IN_EN,
  PLANS_CODE_PRICE_BEFORE_AR,
  PLANS_CODE_PRICE_BEFORE_EN,
} from "../../lib/pricing/plansStep.ts";
import { normalizeCouponCode } from "../../lib/payments/couponRules.ts";
import { licenceStepCopy } from "../../lib/campaigns/lawsOfferV4.ts";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (...p: string[]) => strip(readFileSync(join(import.meta.dirname, ...p), "utf8")).replace(/\r\n/g, "\n");

const plansStep = read("PlansStep.tsx");
const codeBox = plansStep.slice(plansStep.indexOf("function PlansCodeBox("));
const lawsOffer = read("..", "..", "app", "laws-offer", "page.tsx");

test("v6 code box: the notes say when the code is checked, and that the price is before it", () => {
  assert.match(PLANS_CODE_SAVE_NOTE_AR, /يُحفظ الكود مع اختيارك/);
  assert.match(PLANS_CODE_SAVE_NOTE_AR, /التحقق .*بعد إنشاء الحساب/);
  assert.match(PLANS_CODE_SAVE_NOTE_AR, /لا يُفعّل هنا ولا يُستهلك/);
  assert.match(PLANS_CODE_SAVE_NOTE_EN, /checked .*after your account is created/);
  // Signed in (onboarding): the account exists — no «بعد إنشاء الحساب».
  assert.doesNotMatch(PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR, /إنشاء الحساب|إنشاء حسابك/);
  assert.match(PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR, /الخطوة التالية/);
  assert.match(PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR, /لا يُفعّل هنا ولا يُستهلك/);
  assert.doesNotMatch(PLANS_CODE_SAVE_NOTE_SIGNED_IN_EN, /account is created|account exists/);
  assert.match(PLANS_CODE_PRICE_BEFORE_AR, /السعر المعروض قبل التحقق من الكود/);
  assert.match(PLANS_CODE_PRICE_BEFORE_EN, /before code verification/);
});

test("v6 code box: «حفظ الكود», the save note before a code (signed-in wording on onboarding), the price note after", () => {
  assert.match(codeBox, /isAr \? "حفظ الكود" : "Save code"/);
  assert.doesNotMatch(codeBox, /"تطبيق"/, "the box never says it applies the code");
  assert.match(
    codeBox,
    /!applied &&[\s\S]{0,200}signedIn\s*\?\s*isAr \? PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR : PLANS_CODE_SAVE_NOTE_SIGNED_IN_EN\s*:\s*isAr \? PLANS_CODE_SAVE_NOTE_AR : PLANS_CODE_SAVE_NOTE_EN/,
  );
  assert.match(codeBox, /applied && choice\.option &&[\s\S]{0,200}isAr \? PLANS_CODE_PRICE_BEFORE_AR : PLANS_CODE_PRICE_BEFORE_EN/);
});

test("v6 code box: the format error names what the normalizer accepts («-» and «_» too)", () => {
  assert.equal(normalizeCouponCode("lawyer-30_a"), "LAWYER-30_A");
  assert.match(codeBox, /صيغة الكود غير صحيحة: استخدم الحروف الإنجليزية والأرقام والشرطة أو الشرطة السفلية\./);
  assert.match(codeBox, /Invalid code format: use Latin letters, digits, hyphens or underscores\./);
  assert.doesNotMatch(codeBox, /حروف إنجليزية وأرقام فقط/);
});

test("v6 lawyer offer pages: confirm the phone, then the licence — never «بريدك وجوالك»", () => {
  assert.doesNotMatch(lawsOffer, /أكّد بريدك وجوالك/);
  const lines = [...lawsOffer.matchAll(/وأكّد رقم جوالك، ثم أكمل توثيق رخصتك\./g)];
  assert.equal(lines.length, 2, "the live and the paid page");
  const auto = licenceStepCopy(true);
  assert.doesNotMatch(auto.text, /البريد/);
  assert.match(auto.text, /تأكيد رقم الجوال/);
});
