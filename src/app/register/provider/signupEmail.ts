/**
 * signupEmail.ts — L-36 / QA13-01 (release 18): the lawyer's e-mail is
 * optional on /register/provider while the WhatsApp sign-up is on (owner v6:
 * «البريد اختياري/مؤجل في تسجيل المحامي»; D-4: the lawyer card only).
 *
 * GoTrue still needs an e-mail, so an empty one becomes the no-email
 * placeholder (`<uuid>@no-email.invalid`, src/lib/auth/noEmail.ts), made at
 * submit time from crypto.randomUUID() and nothing else. The database guard
 * (20270113_10) accepts it only for a lawyer with a free Saudi mobile while the
 * switch is on, and stores profiles.email as NULL.
 *
 * The consultant card is a `lawyer` account too (signupMetadata.ts), but it is
 * not the lawyer card: it keeps a required e-mail (D-4).
 *
 * Pure, relative ".ts" imports only, so `node --test` loads it.
 */
import { noEmailAddress } from "../../../lib/auth/noEmail.ts";
import type { ProviderType } from "./types.ts";

/** Step 3's e-mail label on the lawyer card while the option is on. */
export const EMAIL_OPTIONAL_LABEL_AR = "البريد الإلكتروني (اختياري)";
export const EMAIL_OPTIONAL_LABEL_EN = "Email (optional)";
/** The hint under it. */
export const EMAIL_OPTIONAL_HINT_AR = "يمكنك تركه فارغاً والدخول برقم جوالك وكلمة المرور، وإضافته لاحقاً من الإعدادات.";
export const EMAIL_OPTIONAL_HINT_EN = "You can leave it empty and sign in with your mobile number and password, and add it later from Settings.";
/** Step 5 (and the no-session note) for an e-mail-less sign-up, in place of the e-mail promise. */
export const NO_EMAIL_NOTICE_AR = "سنبلغك في لوحة التحكم وعلى واتساب عند الحاجة.";
export const NO_EMAIL_NOTICE_EN = "We will let you know in your dashboard and on WhatsApp when needed.";
/**
 * GoTrue answers any trigger refusal with the generic «Database error saving
 * new user»; for an e-mail-less attempt the form shows this one line.
 */
export const NO_EMAIL_SIGNUP_REFUSED_AR = "تعذّر إنشاء الحساب بلا بريد لهذا الرقم. أضف بريدك الإلكتروني وأعد المحاولة، أو تواصل مع الدعم.";
export const NO_EMAIL_SIGNUP_REFUSED_EN = "We could not create an account without an e-mail for this number. Add your e-mail and try again, or contact support.";

/** Whether the e-mail may be left empty: the lawyer card, while the server says the option is on. */
export function emailOptionalFor(providerType: ProviderType, lawyerEmailOptional: boolean): boolean {
  return providerType === "lawyer" && lawyerEmailOptional === true;
}

/**
 * The address signUp sends. Only when the e-mail is optional (the lawyer card,
 * option on) and the mobile is usable, an empty or spaces-only e-mail becomes
 * a fresh placeholder from `randomId` (pass `() => crypto.randomUUID()`);
 * a typed one is sent trimmed. Otherwise the typed value, exactly as before.
 * `noEmail` says whether the placeholder was used.
 */
export function signupEmailFor(
  input: { typed: string | null | undefined; emailOptional: boolean; mobileOk: boolean },
  randomId: () => string,
): { email: string; noEmail: boolean } {
  const typed = typeof input.typed === "string" ? input.typed : "";
  if (!input.emailOptional || !input.mobileOk) return { email: typed, noEmail: false };
  const email = typed.trim() || noEmailAddress(randomId());
  return { email, noEmail: typed.trim() === "" };
}
