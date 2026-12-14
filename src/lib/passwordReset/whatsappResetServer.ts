/**
 * The server half of the WhatsApp password reset (batch l17): builds the
 * ResetDeps of ./whatsappReset.ts from the service client. Server-only.
 *
 *   lookup         public.pw_reset_target (20261207_10: e-mail → an account
 *                  with a confirmed mobile, not staff / banned / deleted),
 *                  then the account's own app_metadata through the auth admin
 *                  API: a suspended (isSuspendedUser) or frozen
 *                  (freezeStateFromUser) account gets no code — the same
 *                  rules the proxy and requireApiUser apply.
 *   lookupByPhone  public.pw_reset_target_by_phone (20261208_20, batch l18:
 *                  the ONE account that has the mobile confirmed, then the
 *                  same rules as pw_reset_target), then the same app_metadata
 *                  check. Until that SQL has run, a mobile finds no account.
 *   issue / verify public.pw_reset_issue / pw_reset_verify (service_role only).
 *   setPassword    auth.admin.updateUserById(id, { password }).
 *   revokeSessions public.admin_revoke_user_sessions (20261124_60): every
 *                  session of the account ends, so a device signed in with
 *                  the old password is signed out on its next request.
 *   audit          one admin_audit_events row, actor_type "user" (the
 *                  pattern of the user's own onboarding claim / redemption):
 *                  no address, no number.
 *
 * Nothing here logs a code, a number or an address.
 */

import type { createServiceClient } from "@/lib/supabase/server";
import { otpPepper } from "@/lib/lawyerSignup/otpCode";
import { readZernioConfig, sendWhatsAppCode } from "@/lib/phoneOtp/zernioWhatsApp";
import { normalizeSaudiMobile } from "@/lib/services/saudiMobile";
import { rateLimit } from "@/lib/rateLimit";
import { turnstilePolicy } from "@/lib/auth/turnstileServer";
import { FORGOT_PASSWORD_PATH } from "@/lib/auth/passwordRecovery";
import { renderEmailAr, sendEmail, siteLink } from "@/lib/email/sendEmail";
import { realEmailOrNull } from "@/lib/auth/noEmail";
import {
  PASSWORD_CHANGED_MAIL_ACTION_AR,
  PASSWORD_CHANGED_MAIL_BODY_AR,
  PASSWORD_CHANGED_MAIL_SUBJECT_AR,
  PASSWORD_CHANGED_MAIL_TAG,
  whatsappResetAvailable,
} from "./passwordResetRules";
import { authUserMayReset, type ResetDeps, type ResetTarget } from "./whatsappReset";

type Svc = Awaited<ReturnType<typeof createServiceClient>>;

/**
 * Is the WhatsApp choice on right now? Never throws (off on any error). Off
 * as well when the security check of «start» is not configured in production
 * (turnstilePolicy "misconfigured"): a button every press of which would
 * answer 503 is not shown. Release 18 (D-2): the sign-up WhatsApp switch is
 * not read — an e-mail-less lawyer keeps this recovery after it is turned off.
 */
export async function whatsappResetIsAvailable(): Promise<boolean> {
  try {
    if (turnstilePolicy(process.env.TURNSTILE_SECRET_KEY, process.env.NODE_ENV) === "misconfigured") return false;
    return whatsappResetAvailable({
      zernioReady: readZernioConfig(process.env).ready,
      pepperReady: otpPepper(process.env.LAWYER_OTP_PEPPER) !== null,
    });
  } catch {
    return false;
  }
}

async function lookup(svc: Svc, email: string): Promise<ResetTarget | null> {
  const { data, error } = await svc.rpc("pw_reset_target", { p_email: email });
  if (error) throw new Error(`pw_reset_target failed: ${error.code ?? "error"}`);
  return eligibleTarget(svc, data);
}

const MISSING_FUNCTION = new Set(["42883", "PGRST202"]);

async function lookupByPhone(svc: Svc, e164: string): Promise<ResetTarget | null> {
  const { data, error } = await svc.rpc("pw_reset_target_by_phone", { p_phone: e164 });
  // Before 20261208_20 runs, a mobile simply finds no account (start keeps its
  // uniform answer; verify refuses like a wrong code).
  if (error && MISSING_FUNCTION.has(error.code ?? "")) return null;
  if (error) throw new Error(`pw_reset_target_by_phone failed: ${error.code ?? "error"}`);
  return eligibleTarget(svc, data);
}

/** The database's yes, then the account's own standing (suspension / freeze); fail closed. */
async function eligibleTarget(svc: Svc, data: unknown): Promise<ResetTarget | null> {
  const j = (data ?? {}) as { ok?: unknown; user_id?: unknown; phone?: unknown };
  if (j.ok !== true || typeof j.user_id !== "string") return null;
  const stored = typeof j.phone === "string" ? j.phone : "";
  const phone = normalizeSaudiMobile(stored);
  if (!phone.ok) return null;
  const { data: got, error: userError } = await svc.auth.admin.getUserById(j.user_id);
  // Fail closed: an account whose standing cannot be read gets no code.
  if (userError || !got?.user || !authUserMayReset(got.user)) return null;
  return { userId: j.user_id, phone: phone.e164, storedPhone: stored };
}

export function serverResetDeps(svc: Svc, captcha: ResetDeps["captcha"]): ResetDeps {
  return {
    pepperRaw: process.env.LAWYER_OTP_PEPPER,
    available: whatsappResetIsAvailable,
    allow: (key, limit, windowMs) => rateLimit(key, { limit, windowMs }).ok,
    captcha,
    lookup: (email) => lookup(svc, email),
    lookupByPhone: (e164) => lookupByPhone(svc, e164),
    issue: async ({ userId, targetHash, hint, codeHash, ipHash }) => {
      // L20-01 (20261215_40): the 5-argument issue; before that file runs the
      // call fails and nothing is sent (start keeps its uniform answer).
      const { data, error } = await svc.rpc("pw_reset_issue", {
        p_user: userId,
        p_target_hash: targetHash,
        p_target_hint: hint,
        p_code_hash: codeHash,
        p_ip_hash: ipHash,
      });
      if (error) throw new Error(`pw_reset_issue failed: ${error.code ?? "error"}`);
      const j = (data ?? {}) as { ok?: unknown; id?: unknown };
      return j.ok === true && typeof j.id === "string" ? { id: j.id } : null;
    },
    // l18 (owner ٢٣١): the reset template (ZERNIO_RESET_OTP_TEMPLATE), else the sign-up one
    send: async (e164, code) => (await sendWhatsAppCode({ e164, code, env: process.env, fetchImpl: fetch, purpose: "reset" })).result,
    markDelivery: async (id, sent) => {
      await svc
        .from("password_reset_challenges")
        .update(sent ? { delivery: "sent" } : { delivery: "failed", consumed_at: new Date().toISOString() })
        .eq("id", id);
    },
    verify: async ({ userId, targetHash, phone, codeHash }) => {
      const { data, error } = await svc.rpc("pw_reset_verify", {
        p_user: userId,
        p_target_hash: targetHash,
        p_phone: phone,
        p_code_hash: codeHash,
      });
      if (error) throw new Error(`pw_reset_verify failed: ${error.code ?? "error"}`);
      return (data as { ok?: unknown } | null)?.ok === true;
    },
    setPassword: async (userId, password) => {
      const { error } = await svc.auth.admin.updateUserById(userId, { password });
      if (error) {
        const e = error as { code?: unknown; status?: unknown };
        return { ok: false, code: typeof e.code === "string" ? e.code : String(e.status ?? "error") };
      }
      return { ok: true };
    },
    revokeSessions: async (userId) => {
      const { data, error } = await svc.rpc("admin_revoke_user_sessions", { p_user: userId });
      if (error) return null;
      return typeof data === "number" ? data : Number(data) || 0;
    },
    audit: async ({ userId, sessionsEnded }) => {
      const { error } = await svc.from("admin_audit_events").insert({
        actor_id: userId,
        actor_type: "user",
        action: "password_reset_whatsapp",
        target_type: "profile",
        target_id: userId,
        before_state: null,
        after_state: null,
        metadata: {
          detail:
            sessionsEnded === null
              ? "غيّر المستخدم كلمة مروره برمز واتساب؛ تعذّر إنهاء جلساته المفتوحة"
              : `غيّر المستخدم كلمة مروره برمز واتساب؛ أُنهيت جلساته المفتوحة (${sessionsEnded})`,
          channel: "whatsapp",
          sessions_ended: sessionsEnded,
        },
      });
      if (error) throw new Error(`audit insert failed: ${error.code ?? "error"}`);
    },
    notify: async (userId) => {
      const { data, error } = await svc.auth.admin.getUserById(userId);
      // Release 18: an e-mail-less account holds the no-email placeholder —
      // no address, so nothing is handed to the sender.
      const to = !error ? realEmailOrNull(data?.user?.email) : null;
      if (!to) return "no_address";
      const href = siteLink(FORGOT_PASSWORD_PATH);
      const rendered = renderEmailAr({
        heading: PASSWORD_CHANGED_MAIL_SUBJECT_AR,
        paragraphs: [PASSWORD_CHANGED_MAIL_BODY_AR],
        action: href ? { label: PASSWORD_CHANGED_MAIL_ACTION_AR, href } : null,
      });
      return sendEmail({
        to,
        subject: PASSWORD_CHANGED_MAIL_SUBJECT_AR,
        text: rendered.text,
        html: rendered.html,
        tag: PASSWORD_CHANGED_MAIL_TAG,
        userIds: [userId],
      });
    },
    log: (message) => console.error(message),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}
