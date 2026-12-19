/**
 * consultationOfficeLocks.ts — owner v9 (16 Dec 2026), rules ح١ and ح٤: what the
 * free side of «الاستشارات» says from the start, instead of a refusal at the end.
 *
 *   ح١ «حجز المحامي استشارة عميل حضوري: ميزة إدارة مكتب: يُقفل/يوضّح من البداية
 *       لغير المستحق، وطلب خدمة نظامي مسار مستقل». The database refuses the row
 *       already (solo_lawyer_case_cap); the form now never opens for it.
 *   ح٤ converting a consultation of the MARKET is free (its route decides).
 *
 * Pure (relative imports only), so `node --test` loads it.
 */
import { isMarketClaimedCase } from "../auth/officePages.ts";

export const WALK_IN_BOOKING_LOCKED_AR =
  "حجز استشارة لعميل يراجعك مباشرة من أدوات «إدارة المكتب». أما حجوزات العملاء من سوق الطلبات فتصلك وتتابعها هنا دون اشتراك.";
export const NEZAMY_SERVICE_PATH_AR = "تريد خدمة من نظامي لنفسك؟ اطلبها من صفحة الخدمات، ولا يلزمها اشتراك «إدارة المكتب».";

/** Drawn 🔒 on the free side: every consultation but one a client booked with him through the platform. */
export function convertLocked(
  officeLocked: boolean,
  c: { lawyerUserId: string | null; requesterUserId: string | null; firmId: string | null },
  userId: string | null | undefined,
  /** Owner v10 (19 Dec 2026), R30 Q17: a member's personal space follows his own plan (useSpaceLock). */
  personalClosed = false,
): boolean {
  if (!officeLocked && !(personalClosed && !c.firmId)) return false;
  return !!c.firmId || !isMarketClaimedCase({ assigned_to: c.lawyerUserId, requester_user_id: c.requesterUserId }, userId);
}
