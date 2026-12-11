/**
 * licenceCorrection.ts — L-18 (owner package 12-10): a lawyer held because
 * his four-part name or licence number is missing or does not match corrects
 * both himself, on the verification panel, and they are checked again.
 * Pure (relative imports only), so `node --test` loads it.
 *
 * Built only on what the sign-up already has (no table, no SQL, no admin
 * flow): the licence POST (/api/v1/lawyer/signup-verification/licence) takes
 * the photo and the four-part name, and now also the licence number, which
 * the server writes to lawyer_profiles.license_number — the field the
 * registry check reads — BEFORE the photo is stored. So the registry check
 * and the photo check both run again against the corrected values, and the
 * decision table (decision.ts) decides as on the first day. The photo is
 * asked again on purpose: an old photo verdict must never count for a
 * changed number or name.
 *
 * The browser is told only that the hold is one of these (never which reason,
 * never anything from the registry) and sees his own typed values back.
 */

import { isFourPartName } from "./nameLicence.ts";
import { LICENCE_FORMAT_ERROR_AR, LICENCE_MAX_CHARS, licenceFormatIssue } from "./licenceFormat.ts";
import type { ReasonCode } from "./decision.ts";

/** Missing or not matching: what a corrected name / number / photo can change. */
const CORRECTABLE: ReadonlySet<string> = new Set<ReasonCode>([
  "name_mismatch",
  "registry_not_found",
  "registry_no_licence",
  "ai_mismatch",
]);

/** The hold has at least one reason a correction can fix. */
export function correctableHold(reasons: readonly string[]): boolean {
  return reasons.some((r) => CORRECTABLE.has(r));
}

/** A consultant's number is not in the lawyers' registry: only its length is held to a rule. */
const CONSULTANT_LICENCE_MAX_CHARS = 64;

export type LicenceCorrection = { kind: "none" } | { kind: "invalid"; error: string } | { kind: "value"; value: string };

/**
 * The licence number sent with a correction: none (blank / absent — the number
 * on file stays), invalid (the profile's own rule: an advocate's number is
 * digits with the registry's separators), or the trimmed value to write.
 */
export function licenceCorrectionValue(raw: unknown, practiceKind: "advocate" | "consultant"): LicenceCorrection {
  if (typeof raw !== "string") return { kind: "none" };
  const value = raw.trim();
  if (value === "") return { kind: "none" };
  if (practiceKind === "consultant") {
    return value.length > CONSULTANT_LICENCE_MAX_CHARS ? { kind: "invalid", error: LICENCE_FORMAT_ERROR_AR } : { kind: "value", value };
  }
  const issue = value.length > LICENCE_MAX_CHARS ? LICENCE_FORMAT_ERROR_AR : licenceFormatIssue(value);
  return issue ? { kind: "invalid", error: issue } : { kind: "value", value };
}

/**
 * The name in the correction form: four Arabic words, or exactly the name on
 * file unchanged (the sign-up also accepts the registry lookup's own spelling,
 * which may be shorter — signupNameOk).
 */
export function correctionNameOk(fullName: string, storedName: string | null | undefined): boolean {
  const n = fullName.trim();
  return isFourPartName(n) || (n !== "" && n === (storedName ?? "").trim());
}

/** «أعد التحقق» is enabled: a valid name, a licence number of the right shape, and the photo. */
export function correctionReady(i: {
  fullName: string;
  /** The name on file (PublicState.correction.fullName). */
  storedName?: string | null;
  licenceNumber: string;
  hasFile: boolean;
  practiceKind: "advocate" | "consultant";
}): boolean {
  return correctionNameOk(i.fullName, i.storedName) && licenceCorrectionValue(i.licenceNumber, i.practiceKind).kind === "value" && i.hasFile;
}

/** Under the name field when it is filled but not valid (the sign-up's own line). */
export const CORRECTION_NAME_ERROR_AR = "اكتب اسمك الرباعي بالعربية كما في الترخيص.";
export const CORRECTION_NAME_ERROR_EN = "Write your four-part name in Arabic as on the licence.";

export const CORRECTION_TITLE_AR = "صحّح بياناتك لنعيد التحقق";
export const CORRECTION_TITLE_EN = "Correct your details to be checked again";
export const CORRECTION_BODY_AR =
  "تعذّر التحقق من الاسم أو رقم الترخيص. إن كان في أحدهما خطأ فصحّحه هنا، وأرفق صورة الترخيص، ثم اضغط «أعد التحقق».";
export const CORRECTION_BODY_EN =
  "We could not verify the name or the licence number. If either is wrong, correct it here, attach the licence photo, then press “Check again”.";
export const CORRECTION_SUBMIT_AR = "أعد التحقق";
export const CORRECTION_SUBMIT_EN = "Check again";
/** The licence POST refuses a number change once the account is no longer waiting. */
export const LICENCE_CHANGE_CLOSED_AR = "لا يمكن تعديل رقم الترخيص في هذه المرحلة. تواصل معنا.";
