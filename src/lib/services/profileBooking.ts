/**
 * profileBooking.ts — l26 task 14, the owner's decision of 2026-12-04: a
 * client may book a lawyer from the lawyer's OWN shared profile link
 * (/lawyers/[slug] → /dashboard/client/consultation/new?lawyer=<id>). The
 * directory stays closed during the beta (DIRECTORY_OPEN in that page); no
 * payment is taken here — the team confirms the appointment and sends the
 * official payment link.
 *
 * This is the server half of POST /api/v1/service-requests when the body
 * carries `lawyer`, with its IO injected (the route passes its service
 * client; profileBooking.test.ts passes a fake):
 *
 *   1. profileBookingRefusal — BEFORE anything is written. Only a
 *      consultation, only for a lawyer who is verified + marketplace_visible +
 *      is_accepting_clients (and, like the public profile route, a lawyer
 *      account that is not an independent consultant). Every "no" is the SAME
 *      422 sentence, so the reply tells nobody which of the flags is off. A
 *      failed read is a 503, never a pass. Nothing the browser sends is
 *      trusted: the flags are read here, with the service role.
 *   2. assignProfileBooking — AFTER the session's insert (which is unchanged
 *      and stays unassigned: the N16 guard, 20261018_04, refuses a session
 *      insert assigned to someone else). The service role sets
 *      service_requests.assigned_to on the requester's own, still-unassigned
 *      row — the column the phase-3 trigger copies into
 *      consultations.lawyer_user_id, which the lawyer's consultations list
 *      reads under RLS (proof: supabase/tests/rls/l26_profile_booking.test.sql).
 *      Status is not touched (as marketplace_assign_lawyer, 20261202_70).
 *   3. notifyAdminsOfProfileBooking — the admins' in-site bell through
 *      public.library_monitor_notify_admins, the platform's admin-notice path.
 *      Best-effort: never throws.
 *
 * Relative imports only (and type-only package imports): `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { orderReference } from "./orderReference.ts";

/** The one refusal, whatever the reason (owner's brief, verbatim). */
export const PROFILE_BOOKING_REFUSED_AR = "هذا المحامي لا يستقبل طلبات حالياً";
export const PROFILE_BOOKING_CONSULTATION_ONLY_AR = "الحجز من ملف المحامي متاح لطلبات الاستشارة فقط.";
export const PROFILE_BOOKING_CHECK_FAILED_AR = "تعذّر التحقق من المحامي الآن. حاول مرة أخرى بعد قليل.";

/** Where the admins handle a booking: the office's request queue. */
export const PROFILE_BOOKING_ADMIN_HREF = "/dashboard/admin/service-orders";

/**
 * The marker only the profile page's buttons put on the intake link. Booking
 * is open from the lawyer's OWN shared link and nowhere else (the owner,
 * 2026-12-04): /dashboard/client/find-lawyer, hidden but reachable by URL,
 * links the same intake with a bare `?lawyer=`, and that stays an office
 * booking — the wizard names the lawyer to the server only with this marker.
 * A product rule, not a security gate: the server's check above is that.
 */
export const PROFILE_BOOKING_VIA = "profile";

/** The intake link of the profile page's «اطلب استشارة» / «اطلب هذه الخدمة» buttons. */
export function profileBookingHref(lawyerId: string, serviceId?: string): string {
  const q = new URLSearchParams({ lawyer: lawyerId });
  if (serviceId) q.set("service", serviceId);
  q.set("via", PROFILE_BOOKING_VIA);
  return `/dashboard/client/consultation/new?${q.toString()}`;
}

/** Did the visitor come from a profile page's button (a lawyer AND the marker)? */
export function isProfileBookingLink(params: Pick<URLSearchParams, "get"> | null | undefined): boolean {
  return !!params?.get("lawyer") && params.get("via") === PROFILE_BOOKING_VIA;
}

/** The flags read off the lawyer's own rows; `!inner`: no lawyer_profiles row, no row. */
export const PROFILE_BOOKING_LAWYER_SELECT =
  "id, user_type, lawyer_profiles!inner(verification_status, marketplace_visible, is_accepting_clients, practice_kind)";

/** profiles.id is a uuid; a slug or anything else is not a lawyer this path books. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Svc = Pick<SupabaseClient, "from" | "rpc">;

export type ProfileBookingRefusal = { status: 400 | 422 | 503; error: string };

/**
 * Does this service-request body ask for a lawyer? Absent / null → no, and
 * the route runs exactly as before. Anything else present is a request to be
 * checked — and refused unless it names an eligible lawyer — never ignored.
 */
export function profileBookingLawyer(
  requestData: Record<string, unknown>,
): { requested: false } | { requested: true; lawyer: unknown } {
  const lawyer = requestData.lawyer;
  if (lawyer === undefined || lawyer === null) return { requested: false };
  return { requested: true, lawyer };
}

/** The decision, on the row the read returned (re-checked here, not trusted to the query). */
function takesProfileBookings(row: unknown, lawyerId: string): boolean {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  if (r.id !== lawyerId || r.user_type !== "lawyer") return false;
  const embedded = Array.isArray(r.lawyer_profiles) ? r.lawyer_profiles[0] : r.lawyer_profiles;
  if (!embedded || typeof embedded !== "object") return false;
  const lp = embedded as Record<string, unknown>;
  return (
    lp.verification_status === "verified" &&
    lp.marketplace_visible === true &&
    lp.is_accepting_clients === true &&
    lp.practice_kind !== "consultant"
  );
}

/** null = book it; otherwise the status and Arabic error the route answers with. */
export async function profileBookingRefusal(
  admin: Svc,
  args: { lawyer: unknown; requestType: string },
): Promise<ProfileBookingRefusal | null> {
  if (args.requestType !== "consultation") return { status: 400, error: PROFILE_BOOKING_CONSULTATION_ONLY_AR };
  if (typeof args.lawyer !== "string" || !UUID_RE.test(args.lawyer)) {
    return { status: 422, error: PROFILE_BOOKING_REFUSED_AR };
  }
  const lawyerId = args.lawyer;
  try {
    const { data, error } = await admin
      .from("profiles")
      .select(PROFILE_BOOKING_LAWYER_SELECT)
      .eq("id", lawyerId)
      .maybeSingle();
    if (error) {
      console.error("[profile-booking] lawyer read failed:", error.code, error.message);
      return { status: 503, error: PROFILE_BOOKING_CHECK_FAILED_AR };
    }
    return takesProfileBookings(data, lawyerId) ? null : { status: 422, error: PROFILE_BOOKING_REFUSED_AR };
  } catch (err) {
    console.error("[profile-booking] lawyer read failed:", err instanceof Error ? err.message : err);
    return { status: 503, error: PROFILE_BOOKING_CHECK_FAILED_AR };
  }
}

/**
 * Assigns the just-created request to the lawyer. Returns the updated row, or
 * null when nothing was assigned (logged) — the request then stays in the
 * office queue (receiver ai_workspace) and the admins are told so. Never throws.
 */
export async function assignProfileBooking(
  admin: Svc,
  args: { requestId: string; lawyerId: string; requesterId: string; nowIso: string },
): Promise<Record<string, unknown> | null> {
  try {
    const { data, error } = await admin
      .from("service_requests")
      .update({ assigned_to: args.lawyerId, updated_at: args.nowIso })
      .eq("id", args.requestId)
      .eq("requester_user_id", args.requesterId)
      .is("assigned_to", null)
      .select()
      .maybeSingle();
    if (error) {
      console.error(`[profile-booking] assignment failed: request=${args.requestId}`, error.code, error.message);
      return null;
    }
    if (!data) {
      console.error(`[profile-booking] assignment found no unassigned row: request=${args.requestId}`);
      return null;
    }
    return data as Record<string, unknown>;
  } catch (err) {
    console.error(`[profile-booking] assignment failed: request=${args.requestId}`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** The admins' notice: which order, whether it reached the lawyer, and what to do next. */
export function profileBookingAdminNotice(
  requestId: string,
  assigned: boolean,
): { title: string; body: string; href: string } {
  const ref = orderReference(requestId) || requestId;
  return {
    title: "طلب استشارة من رابط ملف محامٍ",
    body: assigned
      ? `وصل الطلب ${ref} من رابط ملف محامٍ موثَّق وأُسند إليه. أكِّد الموعد مع الطرفين، ثم أرسل للعميل رابط السداد الرسمي.`
      : `وصل الطلب ${ref} من رابط ملف محامٍ موثَّق، ولم يُسنَد إليه تلقائياً. أسنده إليه، ثم أكِّد الموعد وأرسل للعميل رابط السداد الرسمي.`,
    href: PROFILE_BOOKING_ADMIN_HREF,
  };
}

/** The admins' in-site bell. Best-effort: logs, never throws. */
export async function notifyAdminsOfProfileBooking(
  admin: Pick<SupabaseClient, "rpc">,
  notice: { title: string; body: string; href: string },
): Promise<void> {
  try {
    const { error } = await admin.rpc("library_monitor_notify_admins", { p_title: notice.title, p_body: notice.body, p_href: notice.href });
    if (error) console.error("[profile-booking] admin notice failed:", error.code, error.message);
  } catch (err) {
    console.error("[profile-booking] admin notice failed:", err instanceof Error ? err.message : err);
  }
}
