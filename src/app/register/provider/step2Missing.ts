/**
 * step2Missing.ts — L-17 (owner package 12-10): what step 2 of
 * /register/provider («معلوماتك المهنية») still lacks, so «التالي» is never
 * disabled with no word. Pure (relative imports only), so `node --test`
 * loads it.
 *
 * The rule is the page's old canNext() for step 2, unchanged:
 *   - a licence / registration number that is not blank (BUG-09);
 *   - an advocate's number that looks like one (R9a, l11 — licenceFormat.ts);
 *   - the years of experience and the city — except for the lawyer since
 *     L-36 (owner package 12-11): his step 2 asks only what the account and
 *     the instant approval need, and the years, the city, the country and
 *     the specialties are filled in «أكمل ملفك» (step2AsksProfile);
 *   - for the lawyer and the consultant in Supabase mode (owner ٢٠, passed
 *     in as `needsProof`): the four-part name and the licence photo — the
 *     lawyer's photo since L-36 after the account exists
 *     (step2AsksLicencePhoto).
 * The page's canNext() for step 2 is "this list is empty", so the list and
 * the button cannot disagree.
 */

import type { ProviderType } from "./types.ts";
import { isFourPartName } from "../../../lib/lawyerSignup/nameLicence.ts";
import { licenceFormatIssue } from "../../../lib/lawyerSignup/licenceFormat.ts";

export type Step2Gap = "name" | "licence" | "licenceShape" | "photo" | "experience" | "city";

export interface Step2Input {
  providerType: ProviderType;
  /** needsLicenceProofFor(providerType): the name and the photo are asked (it reads BACKEND_MODE, so it is passed in). */
  needsProof: boolean;
  data: Record<string, string>;
  hasLicenceFile: boolean;
}

/** Four Arabic words, or exactly the name the registry lookup filled in. */
export function signupNameOk(data: Record<string, string>): boolean {
  const n = (data.registryFullName ?? "").trim();
  return isFourPartName(n) || (n !== "" && n === (data.registryNameFromLookup ?? "").trim());
}

/**
 * L-36: does step 2 ask this card's profile (years, country, city,
 * specialties)? Not the lawyer's: he fills them in «أكمل ملفك», and the
 * directory lists him only once they are filled (src/lib/lawyers/
 * profileComplete.ts). The consultant and the other cards are unchanged.
 */
export function step2AsksProfile(t: ProviderType): boolean {
  return t !== "lawyer";
}

/**
 * L-36 (owner v3, 12-11: «صورة الترخيص عند التوثيق لا عند التسجيل»): the
 * lawyer's licence photo is asked right after the account is created — the
 * verification step (LawyerVerificationPanel, `next: "upload_licence"`), on
 * the sign-up's last step or /register/provider/verify. It stays mandatory
 * for the approval (decision.ts, unchanged). The consultant still picks it
 * here.
 */
export function step2AsksLicencePhoto(t: ProviderType, needsProof: boolean): boolean {
  return needsProof && t !== "lawyer";
}

/** What is still missing, in the order of the fields on screen; empty = «التالي» is enabled. */
export function step2Missing(i: Step2Input): Step2Gap[] {
  const gaps: Step2Gap[] = [];
  const d = i.data;
  if (i.needsProof && !signupNameOk(d)) gaps.push("name");
  if (!d.licenseNumber?.trim()) gaps.push("licence");
  else if (i.providerType === "lawyer" && licenceFormatIssue(d.licenseNumber) !== null) gaps.push("licenceShape");
  if (step2AsksLicencePhoto(i.providerType, i.needsProof) && !i.hasLicenceFile) gaps.push("photo");
  if (step2AsksProfile(i.providerType)) {
    if (!d.experience) gaps.push("experience");
    if (!d.city) gaps.push("city");
  }
  return gaps;
}

/** The number field's short name for each account type (the field's own label, shortened). */
function licenceLabel(t: ProviderType, isAr: boolean): string {
  switch (t) {
    case "firm":
      return isAr ? "رقم السجل التجاري" : "Commercial registration number";
    case "tracker":
      return isAr ? "رقم هوية المراجع الحكومي" : "Gov. agent ID";
    case "notary":
      return isAr ? "رقم ترخيص التوثيق" : "Notary licence number";
    case "consultant":
      return isAr ? "رقم الترخيص المهني" : "Professional licence number";
    default:
      return isAr ? "رقم الترخيص" : "Licence number";
  }
}

/** One line of the list under «التالي». */
export function step2GapLabel(gap: Step2Gap, providerType: ProviderType, isAr: boolean): string {
  switch (gap) {
    case "name":
      return isAr ? "الاسم الرباعي كما في الترخيص" : "Four-part name as on the licence";
    case "licence":
      return licenceLabel(providerType, isAr);
    case "licenceShape":
      return isAr ? "رقم ترخيص بصيغة صحيحة (أرقام فقط، وقد يتضمّن /)" : "A licence number in the right format (digits, may include /)";
    case "photo":
      return isAr ? "صورة الترخيص" : "Licence photo";
    case "experience":
      return isAr ? "سنوات الخبرة" : "Years of experience";
    case "city":
      return isAr ? "المدينة" : "City";
  }
}

/** The line above the list. */
export const STEP2_MISSING_TITLE_AR = "لتفعيل «التالي» أكمل:";
export const STEP2_MISSING_TITLE_EN = "To enable “Next”, complete:";
