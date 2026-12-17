/**
 * licenceChange.ts — owner v9 (16 Dec 2026), rule ح٥: «تغيير الرخصة بعد
 * الاعتماد: يُسمح بطلب التصحيح وتعود للمراجعة ويتوقف ما يشترط الرخصة حتى
 * الاعتماد دون محو السجل القديم».
 *
 * A VERIFIED lawyer (or consultant) who changes his licence number goes back to
 * «قيد التحقق»: everything that reads verification_status = 'verified' (the
 * directory, accepting marketplace requests, the verified letterhead card, the
 * lawyers' community) stops until the team approves the new number. The number
 * he was approved with is kept in lawyer_profiles.metadata.licence_history,
 * which only the service role reads.
 *
 * The trigger trg_lawyer_licence_change_review (20270119_24) does the same for
 * every writer; PATCH /api/v1/profile writes both in ONE update, so the rule
 * holds before that file is run. Pure (relative imports only).
 */
import { normaliseLicence } from "../lawyerSignup/licenceFormat.ts";

export interface LicenceHistoryEntry {
  license_number: string | null;
  license_expiry: string | null;
  changed_at: string;
}

export const LICENCE_REVIEW_WARNING_AR =
  "حسابك موثّق بالرقم الحالي. تغييره يعيد حسابك إلى «قيد التحقق»، ويتوقف ظهورك في الدليل وقبول طلبات العملاء حتى تعتمد الإدارة الرقم الجديد. يبقى رقمك السابق محفوظًا في السجل.";
export const LICENCE_REVIEW_SAVED_AR =
  "حُفظ رقم الترخيص الجديد، وعاد حسابك إلى «قيد التحقق» حتى تعتمده الإدارة. ارفع صورة الترخيص الجديد ليكتمل الطلب.";

export function licenceChanged(before: string | null | undefined, after: string | null | undefined): boolean {
  return normaliseLicence(before ?? null) !== normaliseLicence(after ?? null);
}

export function licenceHistoryOf(metadata: unknown): LicenceHistoryEntry[] {
  const raw = (metadata as { licence_history?: unknown } | null | undefined)?.licence_history;
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is LicenceHistoryEntry => !!e && typeof e === "object" && typeof (e as { changed_at?: unknown }).changed_at === "string");
}

export interface LicenceRow {
  license_number?: string | null;
  license_expiry?: string | null;
  verification_status?: string | null;
  metadata?: Record<string, unknown> | null;
}

/** The one update a changed licence needs on a verified row; null when nothing goes back to review. */
export function licenceReviewUpdate(row: LicenceRow | null, next: string | null, nowIso: string): Record<string, unknown> | null {
  if (!row || row.verification_status !== "verified" || !licenceChanged(row.license_number, next)) return null;
  return {
    license_number: next,
    verification_status: "pending",
    metadata: {
      ...(row.metadata ?? {}),
      licence_history: [
        ...licenceHistoryOf(row.metadata),
        { license_number: row.license_number ?? null, license_expiry: row.license_expiry ?? null, changed_at: nowIso },
      ],
    },
  };
}

export const LICENCE_NOT_SAVED_AR =
  "حُفظت بقية التعديلات، ولم يُحفظ رقم الترخيص الآن لتعذّر التحقق من رقمك الحالي. أعد الحفظ بعد قليل.";

export interface LicenceSavePlan {
  /** The ordinary write of the profile, without the number when it goes to review or is held back. */
  sessionUpdates: Record<string, unknown>;
  /** The review write, made by itself after the rest succeeded; null when none is needed. */
  review: Record<string, unknown> | null;
  /** The row could not be read: the number is left as it is, the rest is saved. */
  licenceSkipped: boolean;
}

/**
 * After review (release 30): a failed read of his own row no longer refuses the
 * whole save, and the review is never written before the rest succeeded.
 */
export function licenceSavePlan(
  updates: Record<string, unknown>,
  row: LicenceRow | null,
  readFailed: boolean,
  nowIso: string,
): LicenceSavePlan {
  const hasNumber = "license_number" in updates;
  const withoutNumber = () => {
    const rest = { ...updates };
    delete rest.license_number;
    return rest;
  };
  if (readFailed) return { sessionUpdates: withoutNumber(), review: null, licenceSkipped: hasNumber };
  const next = typeof updates.license_number === "string" ? updates.license_number : null;
  const review = hasNumber ? licenceReviewUpdate(row, next, nowIso) : null;
  return { sessionUpdates: review ? withoutNumber() : { ...updates }, review, licenceSkipped: false };
}

/** The review queue's line: the number the account was approved with before, or null. */
export function previousLicenceLineAr(metadata: unknown): string | null {
  const last = licenceHistoryOf(metadata).at(-1);
  return last ? `تغيّر رقم الترخيص بعد الاعتماد. الرقم المعتمد سابقًا: ${last.license_number ?? "غير مسجّل"}` : null;
}
