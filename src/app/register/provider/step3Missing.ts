/**
 * step3Missing.ts — S1-a (owner package 12-10): what step 3 of
 * /register/provider («الحساب والوثائق») still lacks, so «التالي» is never
 * disabled with no word (the same pattern as step2Missing.ts, L-17). Pure
 * (relative imports only), so `node --test` loads it.
 *
 * The rule is the page's old canNext() for step 3, unchanged:
 *   - an e-mail of the shape a@b.c, not on a throwaway domain (owner ٢١);
 *   - a Saudi mobile (normalizeSaudiMobile);
 *   - a password of at least 8 characters.
 * The page's canNext() for step 3 is "this list is empty", so the list and
 * the button cannot disagree.
 *
 * L-36 / QA13-01 (release 18): with `{ emailOptional: true }` (the lawyer card
 * while the WhatsApp sign-up is on — ./signupEmail.ts) an empty or spaces-only
 * e-mail is not a gap: the sign-up sends the no-email placeholder instead. A
 * typed address is still checked exactly as above. Without the option (the
 * default), the rule is unchanged — but for one address: a typed one on the
 * reserved no-email domain (`…@no-email.invalid`, src/lib/auth/noEmail.ts) is
 * an "email" gap on every card. It can never receive mail, and the database
 * guard would otherwise make any `lawyer` account (the consultant card too)
 * e-mail-less from it.
 */

import { isThrowawayEmail } from "../../../lib/lawyerSignup/throwawayEmail.ts";
import { normalizeSaudiMobile } from "../../../lib/services/saudiMobile.ts";
import { isNoEmailAddress } from "../../../lib/auth/noEmail.ts";

export type Step3Gap = "email" | "emailThrowaway" | "phone" | "password";

export type Step3Options = {
  /** L-36: the e-mail may be left empty (the lawyer card, WhatsApp sign-up on). Default false. */
  emailOptional?: boolean;
};

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;

/** What is still missing or wrong, in the order of the fields on screen; empty = «التالي» is enabled. */
export function step3Missing(data: Record<string, string>, opts: Step3Options = {}): Step3Gap[] {
  const gaps: Step3Gap[] = [];
  const emailLeftEmpty = opts.emailOptional === true && (data.email || "").trim() === "";
  if (!emailLeftEmpty) {
    if (!EMAIL_SHAPE.test(data.email || "") || isNoEmailAddress(data.email)) gaps.push("email");
    else if (isThrowawayEmail(data.email)) gaps.push("emailThrowaway");
  }
  if (!normalizeSaudiMobile(data.phone).ok) gaps.push("phone");
  if ((data.password?.length ?? 0) < PASSWORD_MIN) gaps.push("password");
  return gaps;
}

/** One line of the list under «التالي». */
export function step3GapLabel(gap: Step3Gap, isAr: boolean): string {
  switch (gap) {
    case "email":
      return isAr ? "بريد إلكتروني صحيح (مثال: name@firm.com)" : "A valid e-mail address (e.g. name@firm.com)";
    case "emailThrowaway":
      return isAr ? "بريد إلكتروني دائم، لا بريد مؤقت" : "A permanent e-mail address, not a throwaway one";
    case "phone":
      return isAr ? "رقم جوال سعودي صحيح (مثال: 0512345678)" : "A valid Saudi mobile number (e.g. 0512345678)";
    case "password":
      return isAr ? "كلمة مرور من ٨ أحرف على الأقل" : "A password of at least 8 characters";
  }
}
