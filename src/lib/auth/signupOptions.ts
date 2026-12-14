/**
 * signupOptions.ts — L-36 / QA13-01 (release 18): what the provider sign-up
 * form may offer, from the server. Today one thing: whether the lawyer card
 * may leave the e-mail empty (owner v6 decision: «البريد اختياري/مؤجل في
 * تسجيل المحامي»). That is true only while the WhatsApp sign-up switch
 * (platform_settings signup_phone_otp) is on — the same switch the database
 * guard (supabase/migrations/20270113_10_lawyer_no_email_signup.sql) reads,
 * so the form never offers what the server would refuse. The guard stays the
 * authority: a stale «true» only lets the form try, and the guard refuses.
 *
 * GET /api/v1/auth/signup-options → { lawyerEmailOptional: boolean }. Public,
 * no-store, nothing about any account. Any failure answers false (the e-mail
 * stays required, exactly as before).
 *
 * Pure, relative ".ts" imports only (type-only), so `node --test` loads it
 * and the browser can import the reader below.
 */
import type { SignupPhoneOtpSetting } from "../phoneOtp/phoneOtpRules.ts";

export const SIGNUP_OPTIONS_API = "/api/v1/auth/signup-options";

export type SignupOptions = { lawyerEmailOptional: boolean };

/** The route's answer from the sign-up switch reader; a throw, a rejection or anything malformed is false. */
export async function readSignupOptions(load: () => Promise<SignupPhoneOtpSetting>): Promise<SignupOptions> {
  try {
    const setting = await load();
    return { lawyerEmailOptional: setting?.enabled === true };
  } catch {
    return { lawyerEmailOptional: false };
  }
}

/** The browser's reading of the route's body: only a literal true opens the option. */
export function lawyerEmailOptionalFrom(body: unknown): boolean {
  return !!body && typeof body === "object" && (body as { lawyerEmailOptional?: unknown }).lawyerEmailOptional === true;
}
