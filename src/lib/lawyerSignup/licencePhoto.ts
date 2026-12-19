/**
 * The lawyer's licence photo in the admin verification queue — owner q٦٧ and
 * q٦٨ (batch l27, 6 Dec 2026). Pure, plus one read that takes the service
 * client; relative imports only (node --test).
 *
 * A photo is "on file" when either is stored:
 *   - lawyer_profiles.licence_image_path — the upload from the lawyer's
 *     profile page (POST /api/v1/lawyer/licence-image);
 *   - any row of lawyer_licence_images (20261124_70) — the sign-up photo, or
 *     the one sent with «رقمي تغيّر».
 * Decided from the stored paths, never from the signed link (licenceImageUrl
 * is null too when signing failed). Unknown (the table could not be read)
 * stays unknown: the screen does not call it «no photo», and the server
 * answers 503 rather than approve or refuse on a guess.
 *
 * q٦٧: no photo → «اعتماد» disabled on the screen with the reason in sight,
 *       and PATCH /api/v1/admin/verifications/[id] refuses the approval (422).
 *       Lawyer accounts only.
 * q٦٨: the «رخصة محاماة» badge only with the number AND the photo; a number
 *       without a photo reads «رقم رخصة فقط — بلا صورة».
 * Owner v10 (19 Dec 2026): the queue names as documents only what was really
 *       uploaded, otherwise «لا مستندات مرفوعة». The licence photo is the one
 *       document an account can send; a typed number is shown as typed
 *       (typedLicenceLineAr), never counted.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { countPhraseAr } from "../services/arabicCount.ts";

export const LICENCE_DOC_AR = "رخصة محاماة";
export const LICENCE_NUMBER_ONLY_AR = "رقم رخصة فقط — بلا صورة";
/** Whether a photo was uploaded could not be read this time. */
export const LICENCE_PHOTO_UNREAD_DOC_AR = "تعذّرت قراءة المستندات المرفوعة";
/** A photo was uploaded, but no number was typed with it. */
export const LICENCE_PHOTO_ONLY_AR = "صورة رخصة — بلا رقم";

export const LICENCE_PHOTO_REQUIRED_AR =
  "لا يُعتمد المحامي قبل رفع صورة رخصته: اطلب منه رفع صورة الرخصة أولاً، ثم اعتمده.";
export const LICENCE_PHOTO_UNREAD_REFUSAL_AR =
  "تعذّر التحقق من صورة الرخصة الآن، فلم يُعتمد الحساب. أعد المحاولة بعد قليل.";

export function hasProfileLicencePath(path: unknown): boolean {
  return typeof path === "string" && path.trim() !== "";
}

/**
 * S1-c (owner package 12-10): no sign-up photo, but the one uploaded on the
 * profile page is on file — the verification panel says so instead of a bare
 * «upload». Only the panel's text: the decision still counts the sign-up photo
 * alone (the AI-checked one).
 */
export function licenceOnProfileOnly(signupPhoto: boolean, profilePath: unknown): boolean {
  return !signupPhoto && hasProfileLicencePath(profilePath);
}

/** true / false, or null when the sign-up photos could not be read (and no profile photo). */
export function licencePhotoOnFile(profilePath: unknown, signupPhoto: boolean | null): boolean | null {
  if (hasProfileLicencePath(profilePath)) return true;
  return signupPhoto;
}

/**
 * Merge review I-3 (L-36 moved the sign-up photo after the account): every
 * new lawyer starts at 'pending' with no photo. A licence «pending» with NO
 * photo on file has nothing under review, so it reads as "none" — the rule of
 * licenceGate.licenceDetail — and the LAWYER30 / welcome-month replies ask
 * for the photo with the verify link instead of «رخصتك قيد المراجعة». An
 * unread photo (null) keeps "pending" (B-08: never a guessed «no photo»).
 */
export function statusWithLicencePhoto<T extends string | null | undefined>(status: T, photoOnFile: boolean | null): T | "none" {
  return status === "pending" && photoOnFile === false ? "none" : status;
}

/** What a lawyer really uploaded (owner v10, 19 Dec 2026): the licence photo, nothing typed. An unread photo says so. */
export function buildLawyerDocs(lp: Record<string, unknown>, licencePhoto: boolean | null): string[] {
  if (licencePhoto === null) return [LICENCE_PHOTO_UNREAD_DOC_AR];
  if (!licencePhoto) return [];
  return [lp.license_number ? LICENCE_DOC_AR : LICENCE_PHOTO_ONLY_AR];
}

/** How many documents were uploaded, or that none was; null when that could not be read (the badge says so). */
export function uploadedDocsLineAr(docs: string[]): string | null {
  if (docs.includes(LICENCE_PHOTO_UNREAD_DOC_AR)) return null;
  return countPhraseAr(docs.length, { zero: "لا مستندات مرفوعة", one: "مستند مرفوع واحد", two: "مستندان مرفوعان", few: "مستندات مرفوعة", many: "مستنداً مرفوعاً" });
}

/** The number the account holder typed, shown as typed data; null when none was typed. */
export function typedLicenceLineAr(r: { type: string; license_number?: string | null; licencePhotoOnFile?: boolean | null }): string | null {
  const typed = r.license_number?.trim();
  if (!typed) return null;
  return `${r.type === "lawyer" && r.licencePhotoOnFile === false ? LICENCE_NUMBER_ONLY_AR : "الرقم الذي كتبه صاحب الحساب"}: ${typed}`;
}

/** A licence badge that is not complete (drawn differently on the screen). */
export function isIncompleteLicenceDoc(label: string): boolean {
  return label === LICENCE_PHOTO_ONLY_AR || label === LICENCE_PHOTO_UNREAD_DOC_AR;
}

/** Why «اعتماد» is disabled for this row, or null. Lawyers with no photo only. */
export function approveBlockedReason(r: { type: string; licencePhotoOnFile?: boolean | null }): string | null {
  return r.type === "lawyer" && r.licencePhotoOnFile === false ? LICENCE_PHOTO_REQUIRED_AR : null;
}

function isMissingTable(code: unknown): boolean {
  return code === "42P01" || code === "PGRST205";
}

/**
 * The users among `userIds` with any row in lawyer_licence_images. Before
 * 20261124_70 the table is missing: nobody has a sign-up photo (empty set).
 * Any other failure: null (unknown). Never throws.
 */
export async function readLicencePhotoUsers(svc: SupabaseClient, userIds: string[]): Promise<Set<string> | null> {
  const out = new Set<string>();
  if (userIds.length === 0) return out;
  try {
    const { data, error } = await svc.from("lawyer_licence_images").select("user_id").in("user_id", userIds);
    if (error) {
      if (isMissingTable(error.code)) return out;
      console.error("[licencePhoto] sign-up licence photos unavailable:", error.code);
      return null;
    }
    for (const row of (data ?? []) as { user_id?: unknown }[]) {
      if (typeof row.user_id === "string") out.add(row.user_id);
    }
    return out;
  } catch (err) {
    console.error("[licencePhoto] sign-up licence photos threw:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * L-20 (owner package 12-10): the one answer to «is this lawyer's licence
 * photo on file», for one account — the same rule as the admin queue
 * (licencePhotoOnFile): the profile upload, else any sign-up photo. The
 * payment gate (licenceGate.ts) and the dashboard strip read it, so they can
 * no longer disagree. Service client. true / false; null when it could not be
 * read (the callers then answer 503 / leave the wording open). Never throws.
 */
export async function readLicencePhotoOnFile(svc: SupabaseClient, userId: string): Promise<boolean | null> {
  try {
    const { data, error } = await svc.from("lawyer_profiles").select("licence_image_path").eq("user_id", userId).maybeSingle();
    if (error) {
      console.error("[licencePhoto] reading the profile licence path failed:", error.code ?? "no-code");
      return null;
    }
    if (hasProfileLicencePath((data as { licence_image_path?: unknown } | null)?.licence_image_path)) return true;
  } catch (err) {
    console.error("[licencePhoto] the profile licence path read threw:", err instanceof Error ? err.message : err);
    return null;
  }
  const users = await readLicencePhotoUsers(svc, [userId]);
  return licencePhotoOnFile(null, users === null ? null : users.has(userId));
}
