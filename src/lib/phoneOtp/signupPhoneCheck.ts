/**
 * signupPhoneCheck.ts — LIVE-29-01 part 1 (owner live test 29 Nov 2026): the
 * sign-up forms ask, BEFORE any account is created, whether the mobile typed
 * may open a new account (POST /api/v1/auth/signup-phone-check).
 *
 * The rule itself is the database's (public.signup_phone_unavailable,
 * 20261215_41): confirmed on another account, or held unconfirmed by another
 * account with a live WhatsApp code. The same database rule refuses the
 * account itself (trg_signup_phone_guard), so a caller that skips this check
 * still cannot create the account — this route only lets the form say why,
 * in the owner's ٢٣٥ sentence (PHONE_TAKEN_AR, with its three ways out). It
 * never says which account, of what kind, or which of the two cases.
 *
 * Order: body → the per-visitor limit (before Turnstile, so a script cannot
 * burn Cloudflare calls) → Turnstile (production without the secret refuses)
 * → the per-number limit → the database. Every effect is injected; relative
 * ".ts" imports only, so `node --test` runs it.
 */

import { normalizeSaudiMobile } from "../services/saudiMobile.ts";
import { PHONE_TAKEN_AR, PHONE_TAKEN_CODE } from "./confirmedPhone.ts";
import { LICENCE_HELD_AR } from "../auth/accountBan.ts";

/**
 * Release 29 E5 (owner v9, decision 5): a sign-up the database refused may have
 * been refused on the e-mail or the licence number (20270117_50). Only the
 * re-check after a refusal sends them. The answer says «already held», in the
 * words the form already uses — never that anything is banned.
 */
export const SIGNUP_EMAIL_HELD_CODE = "email_held";
export const SIGNUP_LICENCE_HELD_CODE = "licence_held";
export const SIGNUP_EMAIL_HELD_AR = "البريد الإلكتروني مسجل بالفعل";

export const SIGNUP_PHONE_CHECK_PER_VISITOR = Object.freeze({ limit: 10, windowMs: 10 * 60_000 });
export const SIGNUP_PHONE_CHECK_PER_NUMBER = Object.freeze({ limit: 5, windowMs: 10 * 60_000 });

export const SIGNUP_PHONE_INVALID_AR = "أدخل رقم جوال سعودياً صحيحاً يبدأ بـ 05.";
export const SIGNUP_PHONE_CAPTCHA_AR = "أكمل التحقق الأمني ثم أعد المحاولة.";
export const SIGNUP_PHONE_LIMIT_AR = "محاولات كثيرة — حاول بعد قليل.";
export const SIGNUP_PHONE_UNAVAILABLE_AR = "الخدمة غير متاحة مؤقتًا، حاول بعد قليل.";

export type SignupPhoneCheckDeps = {
  /** In-process limiter: true = allowed. */
  allow: (key: string, limit: number, windowMs: number) => boolean;
  /** Cloudflare Turnstile: "ok" | "failed" | "misconfigured" (production without the secret). */
  captcha: () => Promise<"ok" | "failed" | "misconfigured">;
  /** public.signup_phone_unavailable(null, e164): true / false; null when it could not be read. */
  unavailable: (e164: string) => Promise<boolean | null>;
  /** public.signup_identity_held(email, licence): which of the two is held; null when neither is, or it could not be read. */
  held?: (email: string | null, licence: string | null) => Promise<"email" | "licence" | null>;
};

/** A typed e-mail / licence number of a sane length, or null. */
function typedValue(value: unknown): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  return v.length > 0 && v.length <= 320 ? v : null;
}

export type SignupPhoneCheckAnswer = { status: number; body: Record<string, unknown> };

export async function checkSignupPhone(
  deps: SignupPhoneCheckDeps,
  input: { phone?: unknown; email?: unknown; licence?: unknown; visitor: string },
): Promise<SignupPhoneCheckAnswer> {
  const parsed = typeof input.phone === "string" ? normalizeSaudiMobile(input.phone) : null;
  if (!parsed || !parsed.ok) {
    return { status: 400, body: { ok: false, code: "invalid_phone", error: SIGNUP_PHONE_INVALID_AR } };
  }
  const { limit, windowMs } = SIGNUP_PHONE_CHECK_PER_VISITOR;
  if (!deps.allow(`signup-phone-check:v:${input.visitor}`, limit, windowMs)) {
    return { status: 429, body: { ok: false, code: "too_many", error: SIGNUP_PHONE_LIMIT_AR } };
  }
  const check = await deps.captcha();
  if (check === "misconfigured") {
    return { status: 503, body: { ok: false, code: "unavailable", error: SIGNUP_PHONE_UNAVAILABLE_AR } };
  }
  if (check !== "ok") return { status: 403, body: { ok: false, code: "captcha", error: SIGNUP_PHONE_CAPTCHA_AR } };
  const perNumber = SIGNUP_PHONE_CHECK_PER_NUMBER;
  if (!deps.allow(`signup-phone-check:n:${parsed.e164}`, perNumber.limit, perNumber.windowMs)) {
    return { status: 429, body: { ok: false, code: "too_many", error: SIGNUP_PHONE_LIMIT_AR } };
  }
  const taken = await deps.unavailable(parsed.e164);
  if (taken === null) {
    return { status: 503, body: { ok: false, code: "unavailable", error: SIGNUP_PHONE_UNAVAILABLE_AR } };
  }
  if (taken) return { status: 409, body: { ok: false, code: PHONE_TAKEN_CODE, error: PHONE_TAKEN_AR } };
  const email = typedValue(input.email);
  const licence = typedValue(input.licence);
  const held = deps.held && (email || licence) ? await deps.held(email, licence) : null;
  if (held === "email") return { status: 409, body: { ok: false, code: SIGNUP_EMAIL_HELD_CODE, error: SIGNUP_EMAIL_HELD_AR } };
  if (held === "licence") return { status: 409, body: { ok: false, code: SIGNUP_LICENCE_HELD_CODE, error: LICENCE_HELD_AR } };
  return { status: 200, body: { ok: true } };
}

/**
 * The form's reading of the answer. "taken" stops the form (PhoneTakenNotice);
 * "captcha" asks for the check again; "too_many" says wait. "skip" — the
 * route could not answer (network, 503, before 20261215_41 runs): the form
 * goes on, and the database still refuses a taken number at sign-up.
 */
export type SignupPhoneVerdict = "ok" | "taken" | "email_held" | "licence_held" | "captcha" | "too_many" | "invalid" | "skip";

export function signupPhoneVerdict(status: number, body: unknown): SignupPhoneVerdict {
  const code = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
  if (status === 200 && (body as { ok?: unknown } | null)?.ok === true) return "ok";
  if (status === 409 && code === PHONE_TAKEN_CODE) return "taken";
  if (status === 409 && code === SIGNUP_EMAIL_HELD_CODE) return "email_held";
  if (status === 409 && code === SIGNUP_LICENCE_HELD_CODE) return "licence_held";
  if (status === 403 && code === "captcha") return "captcha";
  if (status === 429) return "too_many";
  if (status === 400) return "invalid";
  return "skip";
}

// ── l20 fixer (review F3): the database's refusal at sign-up ──────────────────

/**
 * GoTrue's answer when a trigger refused the new account — the 20261215_41
 * phone guard among them («Database error saving new user», HTTP 500). It
 * cannot say which trigger, so the form asks the check route once more
 * (with a fresh Turnstile token) before it says anything.
 */
export function isDatabaseSignupError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const message = (err as { message?: unknown }).message;
  return typeof message === "string" && /database error/i.test(message);
}

/** After a sign-up the database refused: ask the number again, or show the error as it is. */
export function signupFailureNext(err: unknown, phoneCheckEnabled: boolean, phone: string | null | undefined): "recheck_phone" | "show_error" {
  if (!phoneCheckEnabled || !isDatabaseSignupError(err)) return "show_error";
  return typeof phone === "string" && normalizeSaudiMobile(phone).ok ? "recheck_phone" : "show_error";
}

/**
 * What the form shows once the number was asked again: "taken" → the owner's
 * ٢٣٥ sentence and its three links (PhoneTakenNotice); "email_held" /
 * "licence_held" → the line for that field (release 29 E5); anything else (free,
 * unanswered, network, a refused check) → the server error, as before.
 */
export function signupRecheckOutcome(verdict: SignupPhoneVerdict | "network"): "taken" | "email_held" | "licence_held" | "server" {
  return verdict === "taken" || verdict === "email_held" || verdict === "licence_held" ? verdict : "server";
}
