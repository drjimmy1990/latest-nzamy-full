/**
 * sendGuard.ts — L20-01 (owner package 28 Nov 2026): the app's half of the
 * WhatsApp anti-pumping rules. Pure apart from the HMAC; relative ".ts"
 * imports only, so `node --test` loads it.
 *
 *   - Every WhatsApp code send (the sign-up / confirmation code and the
 *     password-reset code) needs a passed Turnstile check FIRST — not only the
 *     first code of an account: a resend is a send too. Production without
 *     TURNSTILE_SECRET_KEY refuses (turnstilePolicy → "misconfigured").
 *   - The database counts codes per account, per number and per visitor
 *     (20261215_40). The visitor is never stored: only a keyed HMAC of it,
 *     with the code pepper, under its own prefix (it can never equal the
 *     hash of a number). The visitor key is the Cloudflare-aware one the
 *     proxy uses (libraryReadClientKey): behind Cloudflare the TCP peer is a
 *     shared edge, which must not become one bucket for every visitor.
 *   - An unknown visitor (no address header at all) is ONE shared bucket —
 *     fail closed: it cannot dodge the per-visitor count by hiding.
 */

import { hashOtpTarget } from "../lawyerSignup/otpCode.ts";

/** The visitor key's keyed hash (64 hex), as the code tables store it. */
export function otpVisitorHash(pepper: string, visitor: string | null | undefined): string {
  const key = (visitor ?? "").trim().slice(0, 64) || "unknown";
  return hashOtpTarget(pepper, `visitor:v1:${key}`);
}

/** The database's refusals that mean «too many codes» (429). */
export const OTP_LIMIT_REASONS = Object.freeze(["cooldown", "user_limit", "daily_limit", "target_limit", "ip_limit"] as const);
export type OtpLimitReason = (typeof OTP_LIMIT_REASONS)[number];

export function isOtpLimitReason(reason: unknown): reason is OtpLimitReason {
  return typeof reason === "string" && (OTP_LIMIT_REASONS as readonly string[]).includes(reason);
}
