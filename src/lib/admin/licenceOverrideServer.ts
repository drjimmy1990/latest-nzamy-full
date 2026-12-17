import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import { isFakeTestLicence, FAKE_LICENCE_REFUSAL_AR } from "@/lib/lawyerSignup/fakeLicence";
import {
  hasProfileLicencePath,
  readLicencePhotoUsers,
  LICENCE_PHOTO_UNREAD_REFUSAL_AR,
  LICENCE_PHOTO_REQUIRED_AR,
} from "@/lib/lawyerSignup/licencePhoto";
import { verifiedPhoneTakenFor, VERIFIED_PHONE_APPROVAL_REFUSAL_AR } from "@/lib/lawyerSignup/verifiedPhone";
import { settleFounderSeatAfterDecision } from "@/lib/membership/founderVerificationServer";
import { settleHeldPlansAfterDecision } from "@/lib/payments/heldPlanActivationServer";
import { revalidateLawyerCityPages } from "@/lib/lawyers/cityPagesCache";
import { finishLicenceOverride } from "./licenceOverride";

type Db = Awaited<ReturnType<typeof createServiceClient>>;

export async function checkLicenceOverride(db: Db, userId: string, number: string) {
  if (isFakeTestLicence(number)) return { error: FAKE_LICENCE_REFUSAL_AR, status: 422 };
  const { data, error } = await db.from("lawyer_profiles").select("*").eq("user_id", userId).maybeSingle();
  if (error) return { error: LICENCE_PHOTO_UNREAD_REFUSAL_AR, status: 503 };
  if (!data || data.verification_status !== "pending" || data.license_number !== number)
    return { error: "راجع رقم الرخصة وحالة الطلب المعلّق.", status: 409 };
  if (!hasProfileLicencePath(data.licence_image_path)) {
    const photos = await readLicencePhotoUsers(db, [userId]);
    if (photos === null) return { error: LICENCE_PHOTO_UNREAD_REFUSAL_AR, status: 503 };
    if (!photos.has(userId)) return { error: LICENCE_PHOTO_REQUIRED_AR, status: 422 };
  }
  const taken = await verifiedPhoneTakenFor(db, userId);
  if (taken === null) return { error: "تعذّر التحقق من الجوال. أعد المحاولة لاحقًا.", status: 503 };
  if (taken) return { error: VERIFIED_PHONE_APPROVAL_REFUSAL_AR, status: 409 };
  return null;
}

export function applyLicenceBenefits(db: Db, actorId: string, userId: string) {
  return finishLicenceOverride({
    founder: () => settleFounderSeatAfterDecision(db, actorId, userId, "approve"),
    // A licence override does not authorise an automatic refund of a lower plan.
    plans: () => settleHeldPlansAfterDecision(db, actorId, userId, "approve", false, "own"),
    pending: async () => {
      const { data, error } = await db
        .from("payment_orders")
        .select("id")
        .eq("user_id", userId)
        .eq("status", "paid")
        .eq("kind", "plan")
        .eq("metadata->>licence_pending", "true")
        .limit(1);
      return !!error || !data || data.length > 0;
    },
    refresh: revalidateLawyerCityPages,
    // The general /verification webhook is not published. This is an in-app notice only.
    notify: async () => {
      const { error } = await db.from("notifications").insert({
        user_id: userId,
        title: "تم اعتماد حسابك",
        body: "تم توثيق رخصتك. يمكنك مراجعة حالة اشتراكك في لوحة التحكم.",
        href: "/dashboard",
      });
      if (error) throw error;
    },
  });
}
