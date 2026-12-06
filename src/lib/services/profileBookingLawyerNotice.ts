/**
 * profileBookingLawyerNotice.ts — owner q٦٩ (batch l27, 6 Dec 2026): when a
 * consultation booked from a lawyer's own profile link (/lawyers/[slug] →
 * via=profile, profileBooking.ts) is assigned to him, he is told at once —
 * the platform bell and the e-mail on his account.
 *
 *   - Only the assigned lawyer, and only when assignProfileBooking assigned
 *     the row (a failed assignment stays in the office queue; the admins are
 *     told, as before).
 *   - No private client details: the service («طلب استشارة»), the short order
 *     reference and a link to his consultations page — never the client's
 *     name, contact, subject or text.
 *   - The e-mail respects his «قضية جديدة» setting (new_case), suspension and
 *     the test mail sink (userIds: the lawyer and the client); one per
 *     request (idempotencyKey).
 *   - The route runs it in next/server `after()`: it never fails or slows the
 *     client's request, and every step here is best-effort (never throws).
 *
 * Kept apart from profileBooking.ts, which client pages import: this one pulls
 * the mailer in. Relative imports only (node --test).
 */
import { orderReference } from "./orderReference.ts";
import { renderEmailAr, siteLink, REMINDER_FOOTER_AR, type EmailEnv, type EmailMessage, type EmailSendResult } from "../email/sendEmail.ts";
import type { RecipientLookup } from "../email/reminderDelivery.ts";

export const PROFILE_BOOKING_LAWYER_HREF = "/dashboard/lawyer/consultations";
/** The lawyer's e-mail setting that covers it: «قضية جديدة — تم تعيين قضية لك». */
export const PROFILE_BOOKING_LAWYER_EMAIL_CATEGORIES: readonly string[] = ["new_case"];

const TITLE_AR = "طلب استشارة جديد من رابط ملفك";

function refOf(requestId: string): string {
  return orderReference(requestId) || requestId;
}

/** The bell. */
export function profileBookingLawyerNotice(requestId: string): { title: string; body: string; href: string } {
  return {
    title: TITLE_AR,
    body: `وصلك طلب استشارة برقم ${refOf(requestId)} من رابط ملفك على نظامي، وأُسند إليك. تجده في صفحة الاستشارات، وسيتواصل فريق نظامي لتأكيد الموعد وإرسال رابط السداد للعميل.`,
    href: PROFILE_BOOKING_LAWYER_HREF,
  };
}

/** The e-mail, or null when the site has no https origin (a mail without its link is not sent). */
export function profileBookingLawyerEmail(
  requestId: string,
  env: EmailEnv,
): { subject: string; html: string; text: string } | null {
  const href = siteLink(PROFILE_BOOKING_LAWYER_HREF, env);
  if (!href) return null;
  const { html, text } = renderEmailAr({
    heading: TITLE_AR,
    paragraphs: [
      "وصلك طلب استشارة جديد من رابط ملفك الشخصي على منصة نظامي، وأُسند إليك.",
      "تجد تفاصيله في صفحة الاستشارات في لوحتك، وسيتواصل فريق نظامي لتأكيد الموعد وإرسال رابط السداد الرسمي للعميل.",
    ],
    details: [
      ["الخدمة", "استشارة قانونية"],
      ["رقم الطلب", refOf(requestId)],
    ],
    action: { label: "افتح صفحة الاستشارات", href },
    footer: REMINDER_FOOTER_AR,
  });
  return { subject: `${TITLE_AR} — نظامي`, html, text };
}

export interface LawyerNoticeDeps {
  /** recordNotification (lib/notify) in the route. */
  notify: (n: { userId: string; title: string; body: string; href: string }) => Promise<void>;
  /** loadEmailRecipients(serviceClient, ids, categories) in the route. */
  recipients: (userIds: string[], categories: readonly string[]) => Promise<RecipientLookup>;
  /** sendEmail in the route. */
  send: (message: EmailMessage) => Promise<EmailSendResult>;
  env: EmailEnv;
  /** emailConfigured() — no provider set up → no e-mail (the bell still goes). */
  emailReady: boolean;
}

export type LawyerNoticeEmailOutcome = EmailSendResult | "no_recipient" | "no_link" | "error";

/** Best-effort, never throws. */
export async function notifyLawyerOfProfileBooking(
  deps: LawyerNoticeDeps,
  input: { requestId: string; lawyerId: string; requesterId: string },
): Promise<{ bell: boolean; email: LawyerNoticeEmailOutcome }> {
  const { requestId, lawyerId, requesterId } = input;
  let bell = false;
  try {
    await deps.notify({ userId: lawyerId, ...profileBookingLawyerNotice(requestId) });
    bell = true;
  } catch (err) {
    console.error("[profile-booking] lawyer bell failed:", err instanceof Error ? err.message : err);
  }

  if (!deps.emailReady) return { bell, email: "unavailable" };
  try {
    const lookup = await deps.recipients([lawyerId], PROFILE_BOOKING_LAWYER_EMAIL_CATEGORIES);
    if (lookup.error) {
      console.error("[profile-booking] lawyer e-mail lookup failed:", lookup.error);
      return { bell, email: "error" };
    }
    const to = lookup.addresses.get(lawyerId);
    if (!to) return { bell, email: "no_recipient" };
    const mail = profileBookingLawyerEmail(requestId, deps.env);
    if (!mail) return { bell, email: "no_link" };
    const result = await deps.send({
      to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      tag: "profile_booking",
      idempotencyKey: `profile-booking-lawyer-${requestId}`,
      userIds: [lawyerId, requesterId],
    });
    return { bell, email: result };
  } catch (err) {
    console.error("[profile-booking] lawyer e-mail failed:", err instanceof Error ? err.message : err);
    return { bell, email: "error" };
  }
}
