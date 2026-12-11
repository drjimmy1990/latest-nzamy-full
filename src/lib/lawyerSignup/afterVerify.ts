/**
 * afterVerify.ts — where the lawyer goes once his licence is verified, and
 * the words of the waiting state (batch l24 «licence», owner item ١٣ §2).
 * Pure (relative imports only), so `node --test` loads it.
 *
 *   - `?next=` on /register/provider or /register/provider/verify (the
 *     library-trial register link passes ?next=/laws-offer): kept only when
 *     it is a path on this site (safeLocalPath) and not a sign-up / sign-in
 *     page (those would loop back here); else /dashboard/lawyer.
 *   - the verify page and its sign-in link carry the same `next`.
 */

import { safeLocalPath } from "../auth/safeLocalPath.ts";

export const LAWYER_DASHBOARD_HREF = "/dashboard/lawyer";
export const LICENCE_VERIFY_PATH = "/register/provider/verify";

/** How long the «تم توثيق حسابك» card stays before the redirect. */
export const VERIFIED_REDIRECT_MS = 1500;

/** The secondary button under the waiting card (owner's words, item ١٣). */
export const ENTER_DASHBOARD_WHILE_PENDING_AR = "الدخول للوحة مؤقتاً بانتظار اعتماد التوثيق";
export const ENTER_DASHBOARD_WHILE_PENDING_EN = "Enter the dashboard for now, while the verification is pending";

/** The one waiting card (status «review»): one title, one sentence. */
export const REVIEW_TITLE_AR = "طلب توثيق ترخيصك قيد المراجعة";
export const REVIEW_TITLE_EN = "Your licence verification is under review";
/**
 * L-18 (owner package 12-10): the channel, in the owner's words, instead of a
 * bare «سنتواصل معك». (What the code itself sends on a decision is the in-app
 * notice and the n8n hook; WhatsApp / e-mail is how the team reaches him.)
 */
export const CONTACT_CHANNEL_AR = "عبر واتساب على رقمك المؤكَّد، وإلا فبالبريد";
export const CONTACT_CHANNEL_EN = "on WhatsApp at your confirmed number, otherwise by e-mail";
/** Keeps the hold sentence of decision ٢١ («سجّلنا بياناتك وسنتواصل معك»), with the channel (L-18). */
export const REVIEW_BODY_UPLOADED_AR = `تم رفع صورة الترخيص، وسجّلنا بياناتك وسنتواصل معك فور اعتماد التوثيق ${CONTACT_CHANNEL_AR}.`;
export const REVIEW_BODY_AR = `سجّلنا بياناتك وسنتواصل معك فور اعتماد التوثيق ${CONTACT_CHANNEL_AR}.`;
export const REVIEW_BODY_UPLOADED_EN = `Your licence photo is uploaded; we have recorded your details and will contact you ${CONTACT_CHANNEL_EN} once the verification is approved.`;
export const REVIEW_BODY_EN = `We have recorded your details and will contact you ${CONTACT_CHANNEL_EN} once the verification is approved.`;
/**
 * S1-c (owner package 12-10): the upload step when the licence photo is on file
 * only from the profile page. The decision counts only the sign-up photo (the
 * one the AI checks), so it is still asked for, but he is told his upload was
 * not lost.
 */
export const LICENCE_ON_PROFILE_ONLY_AR = "صورة ترخيصك موجودة في ملفك الشخصي، لكن التوثيق يحتاج رفعها هنا لتُفحص تلقائياً.";
export const LICENCE_ON_PROFILE_ONLY_EN = "Your licence photo is on your profile, but verification needs it uploaded here so it can be checked automatically.";
/**
 * L-36 (owner v3, 12-11): the lawyer's sign-up no longer asks the licence
 * photo; the verification step and the dashboard strip say it is still
 * needed — the approval reads it (decision.ts, unchanged).
 */
export const LICENCE_STILL_NEEDED_AR = "ارفع صورة الترخيص لإكمال التوثيق؛ لا يُعتمد الحساب بدونها.";
export const LICENCE_STILL_NEEDED_EN = "Upload your licence photo to complete verification; the account is not approved without it.";
/** The panel's hold line (a service fault, the e-mail channel off…) — with the channel (L-18). */
export const HOLD_WITH_CHANNEL_AR = `سجّلنا بياناتك وسنتواصل معك ${CONTACT_CHANNEL_AR}.`;
export const HOLD_WITH_CHANNEL_EN = `We have recorded your details and will contact you ${CONTACT_CHANNEL_EN}.`;

const LOOP_PREFIXES = ["/register", "/login", "/signup", "/auth", "/verify-phone", "/reset-password", "/forgot-password"];

/** `?next=` from a query string → a safe path on this site, or null. */
export function signupNextFrom(search: string | null | undefined): string | null {
  if (!search) return null;
  let raw: string | null;
  try {
    raw = new URLSearchParams(search).get("next");
  } catch {
    return null;
  }
  if (!raw) return null;
  const safe = safeLocalPath(raw, "");
  if (!safe) return null;
  const path = safe.split(/[?#]/)[0].toLowerCase();
  if (LOOP_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`))) return null;
  return safe;
}

/** Where a verified lawyer goes now. */
export function afterVerifiedHref(next: string | null): string {
  return next ?? LAWYER_DASHBOARD_HREF;
}

/** /register/provider/verify, carrying `next` when there is one. */
export function verifyHrefWithNext(next: string | null): string {
  return next ? `${LICENCE_VERIFY_PATH}?next=${encodeURIComponent(next)}` : LICENCE_VERIFY_PATH;
}

/**
 * What the verification panel does with the licence upload's reply (l26).
 * "apply" → the shared reply handler: a stored photo (2xx, the new state), a
 * sign-in (401) or the WhatsApp hand-back (403 phone_unverified). Every other
 * reply, 503 included, means no file was stored: the panel keeps the upload
 * step with the server's error. A failed upload must never end in the hold
 * card «سجّلنا بياناتك وسنتواصل معك»: that told a lawyer he was recorded
 * while no licence file was.
 */
export function licenceUploadReply(status: number): "apply" | "error" {
  if (status >= 200 && status < 300) return "apply";
  if (status === 401 || status === 403) return "apply";
  return "error";
}

/**
 * L-19 (owner package 12-10): is the e-mail card shown on the verification
 * panel? The card is the main step when the server asks for the code
 * (next = "email_otp"), and a fact when the address is confirmed or on a
 * throwaway domain. Otherwise it was offered to every account not verified
 * yet while the e-mail channel was on — so a lawyer whose mobile the
 * WhatsApp code had confirmed was still asked «أرسل الرمز», though that
 * mobile stands in for the e-mail code (decision.ts, batch l15). No longer:
 * a confirmed mobile is not offered the code. A reply without phoneVerified
 * (an older server) reads as not confirmed — the card as before.
 */
export function emailCardShown(s: {
  done: boolean;
  next: "upload_licence" | "email_otp" | null;
  phoneVerified?: boolean;
  email: { verified: boolean; available: boolean; throwaway: boolean };
}): boolean {
  if (s.done) return false;
  if (s.next === "email_otp") return true;
  if (s.email.verified || s.email.throwaway) return true;
  return s.email.available && s.phoneVerified !== true;
}

/** Sign in, then back to the verify page (with its `next`). */
export function verifyLoginHref(next: string | null): string {
  return `/login?next=${next ? encodeURIComponent(verifyHrefWithNext(next)) : LICENCE_VERIFY_PATH}`;
}
