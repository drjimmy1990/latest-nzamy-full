/**
 * adminService.ts
 * ─────────────────────────────────────────────────────────
 * Dual-mode admin verification service.
 * Manages provider verification workflows (KYC) for the admin dashboard.
 */

"use client";

import { apiGet, apiMutate, isSupabaseMode } from "@/lib/services/api";
import { listOk, listFailed, type ListRead } from "@/lib/services/listRead";
import type { VerificationStatus } from "@/types/database";
import type { RegistryMatch } from "@/lib/registry/registryMatch";
import type { SignupVerificationView } from "@/lib/lawyerSignup/adminView";
import { approveBlockedReason, LICENCE_NUMBER_ONLY_AR } from "@/lib/lawyerSignup/licencePhoto";

// ─── Types ────────────────────────────────────────────────────────────────────

export type ProviderType = "firm" | "lawyer" | "notary" | "arbitrator" | "bailiff";

export type VerificationDisplayStatus = VerificationStatus | "needs_docs" | "approved";

export interface VerificationRequest {
  id: string;
  user_id: string;
  name: string;
  type: ProviderType;
  date: string;
  docs: string[];
  status: VerificationDisplayStatus;
  license_number?: string | null;
  email?: string | null;
  phone?: string | null;
  /**
   * A 10-minute signed link to the licence image the lawyer uploaded (owner
   * answer ٢١٩), or null. Lawyer rows only; signed when the list was read, so
   * it expires 10 minutes after that.
   */
  licenceImageUrl?: string | null;
  /** Lawyer rows only: 'consultant' = مستشار قانوني. */
  practiceKind?: "advocate" | "consultant";
  /**
   * Lawyer rows only: what the lawyers' register says about the licence on
   * this file (20261122_40), computed when the list was read. A hint, not a
   * proof — no OTP yet. null/absent before that migration runs.
   */
  registryMatch?: RegistryMatch | null;
  /**
   * Lawyer rows only (owner ٢٠–٢١, 20261124_70): the signup verification —
   * photo link (5-minute signed URL), AI pre-check, registry-mobile code,
   * e-mail code, «رقمي تغيّر», decision + reasons. null before the migration.
   */
  signupVerification?: SignupVerificationView | null;
  /**
   * Lawyer rows only (l26): lawyer_profiles.licence_image_path is set (a
   * licence image from the profile page). Without it and without a sign-up
   * photo, the sign-up line reads «لا توجد صورة ترخيص».
   */
  profileLicenceOnFile?: boolean;
  /**
   * Lawyer rows only (l27, owner q٦٧/q٦٨): a licence photo is stored — the
   * profile upload or a sign-up photo. false → «اعتماد» disabled (the server
   * refuses too); null → could not be read (nothing disabled, no full badge).
   */
  licencePhotoOnFile?: boolean | null;
  /** Lawyer and firm rows (l19 review, pay S1): the licence expiry date on the file, YYYY-MM-DD, or null. */
  license_expiry?: string | null;
  /** Owner v9, rule ح٥: «تغيّر رقم الترخيص بعد الاعتماد …», with the number approved before. */
  previousLicence?: string | null;
}

interface VerificationListResponse {
  verifications: VerificationRequest[];
  total: number;
}

interface VerificationActionResponse {
  success: boolean;
  message: string;
  verification: VerificationRequest;
}

export interface VerificationFilters {
  status?: string;
  search?: string;
  type?: ProviderType;
  /** l19 review (pay S1): one account's rows only (the renewed-licence bell). */
  userId?: string;
}

// ─── Mock data (matches existing page.tsx) ────────────────────────────────────

const MOCK_REQUESTS: VerificationRequest[] = [
  {
    id: "PV-042", user_id: "mock-042", name: "شركة السند للمحاماة والاستشارات", type: "firm", date: "منذ ساعة",
    docs: ["سجل تجاري", "ترخيص شركة مهنية", "بيانات الشركاء", "تفويض الشريك المدير"], status: "pending",
  },
  {
    id: "PV-041", user_id: "mock-041", name: "أ. سلطان المطيري", type: "lawyer", date: "منذ ساعتين",
    docs: ["رخصة محاماة", "بطاقة هوية", "شهادة جامعية"], status: "pending", licencePhotoOnFile: true,
  },
  {
    id: "PV-040", user_id: "mock-040", name: "عبدالرحمن الغامدي — موثّق", type: "notary", date: "منذ ٥ ساعات",
    docs: ["تصريح وزاري", "بطاقة هوية"], status: "pending",
  },
  {
    id: "PV-039", user_id: "mock-039", name: "أ. فاطمة الحربي", type: "lawyer", date: "منذ يوم",
    docs: ["رخصة محاماة", "بطاقة هوية", "شهادة جامعية", "خبرة عملية"], status: "verified", licencePhotoOnFile: true,
  },
  {
    id: "PV-038", user_id: "mock-038", name: "محمد البلوي — محكّم", type: "arbitrator", date: "منذ ٣ أيام",
    docs: ["شهادة تحكيم", "بطاقة هوية"], status: "rejected",
  },
  {
    id: "PV-037", user_id: "mock-037", name: "خالد الشهري — مراجع حكومي", type: "bailiff", date: "منذ ٤ أيام",
    docs: ["تصريح مراجع حكومي", "بطاقة هوية"], status: "verified",
  },
  {
    id: "PV-036", user_id: "mock-036", name: "أ. نوف العنزي", type: "lawyer", date: "منذ أسبوع",
    // l27 (q٦٨): a licence number without a photo — no full licence badge
    docs: [LICENCE_NUMBER_ONLY_AR, "بطاقة هوية"], status: "needs_docs", licencePhotoOnFile: false,
  },
];

// ─── Service functions ────────────────────────────────────────────────────────

/**
 * Fetches all verification requests, optionally filtered.
 *
 * The failure case here is not cosmetic: an empty queue means "nobody is
 * waiting to be verified", so the old `catch { return [] }` told the admin
 * there was no pending KYC work while the query was in fact broken — and a
 * lawyer waiting on approval keeps waiting. Returns `ListRead` so the console
 * can distinguish an empty queue from an unread one.
 */
export async function getVerificationRequests(
  filters?: VerificationFilters,
): Promise<ListRead<VerificationRequest>> {
  if (!isSupabaseMode) {
    let requests = [...MOCK_REQUESTS];

    if (filters?.status && filters.status !== "all") {
      requests = requests.filter((r) => r.status === filters.status);
    }
    if (filters?.search) {
      const q = filters.search;
      requests = requests.filter(
        (r) => r.name.includes(q) || r.id.includes(q),
      );
    }
    if (filters?.type) {
      requests = requests.filter((r) => r.type === filters.type);
    }

    return listOk(requests, requests.length);
  }

  try {
    const response = await apiGet<VerificationListResponse>(
      "/api/v1/admin/verifications",
      {
        status: filters?.status,
        search: filters?.search,
        type: filters?.type,
        user: filters?.userId,
      },
    );
    // This route's envelope is `{ verifications, total }`, not `{ data }`, so
    // `listFromApi` does not fit it — and it 500s on a Supabase error instead
    // of serving an empty 200, so it emits no `degraded` flag either.
    if (!Array.isArray(response?.verifications)) {
      return listFailed<VerificationRequest>();
    }
    return listOk(response.verifications, response.total);
  } catch (error) {
    console.error("[Nzamy] Admin verifications API failed:", error);
    return listFailed<VerificationRequest>();
  }
}

/**
 * Approves a verification request by user_id.
 */
export async function approveVerification(
  userId: string,
): Promise<{ success: boolean; message: string }> {
  if (!isSupabaseMode) {
    const req = MOCK_REQUESTS.find((r) => r.user_id === userId || r.id === userId);
    // l27 (q٦٧): the demo refuses a lawyer without a licence photo, as the server does
    const blocked = req ? approveBlockedReason(req) : null;
    if (blocked) throw new Error(blocked);
    if (req) req.status = "verified";
    return { success: true, message: `تم اعتماد ${req?.name ?? userId} بنجاح` };
  }

  try {
    const response = await apiMutate<VerificationActionResponse>(
      `/api/v1/admin/verifications/${userId}`,
      "PATCH",
      { action: "approve" },
    );
    return { success: response.success, message: response.message };
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "فشل في اعتماد الطلب",
    );
  }
}

/**
 * l19 review (pay S1): sets (YYYY-MM-DD) or clears (null) the licence expiry
 * date of a lawyer's or a firm's file — the expiry alerts take the later of
 * this date and the registry's. Audited on the server.
 */
export async function setLicenceExpiry(
  userId: string,
  holder: "lawyer" | "firm",
  licenseExpiry: string | null,
): Promise<{ success: boolean; message: string }> {
  if (!isSupabaseMode) {
    const req = MOCK_REQUESTS.find((r) => r.user_id === userId || r.id === userId);
    if (req) req.license_expiry = licenseExpiry;
    return { success: true, message: "حُفظ تاريخ انتهاء الرخصة." };
  }
  try {
    const response = await apiMutate<VerificationActionResponse>(
      `/api/v1/admin/verifications/${userId}`,
      "PATCH",
      { action: "set_licence_expiry", holder, licenseExpiry },
    );
    return { success: response.success, message: response.message };
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "تعذّر حفظ التاريخ الآن.");
  }
}

/**
 * Rejects a verification request by user_id with the reviewer's written reason
 * (10 to 300 characters; the server refuses without it).
 */
export async function rejectVerification(
  userId: string,
  reason: string,
): Promise<{ success: boolean; message: string }> {
  if (!isSupabaseMode) {
    const req = MOCK_REQUESTS.find((r) => r.user_id === userId || r.id === userId);
    if (req) req.status = "rejected";
    return { success: true, message: `تم رفض ${req?.name ?? userId}` };
  }

  try {
    const response = await apiMutate<VerificationActionResponse>(
      `/api/v1/admin/verifications/${userId}`,
      "PATCH",
      { action: "reject", reason },
    );
    return { success: response.success, message: response.message };
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "فشل في رفض الطلب",
    );
  }
}
