/**
 * signupProfile.ts — L-36 (owner package 12-11): the name and profile part of
 * what /register/provider sends to `supabase.auth.signUp` (the user_type /
 * sub_role part is ./signupMetadata.ts).
 *
 * The lawyer's step 2 is now one name field — «الاسم الرباعي كما في
 * الترخيص» — the licence number and the licence photo. His first and last
 * name are the first and the last word of the four-part name, and they make
 * the display name as «الاسم الأول + اسم العائلة» did before. The years of
 * experience, the country, the city and the specialties are filled in «أكمل
 * ملفك» (step2AsksProfile, ./step2Missing.ts), so they are not sent for him:
 *   - no `city` → profiles.city stays NULL (handle_new_user reads NULLIF);
 *   - no `experience_years` → 20270106_10 leaves years_experience = 0, «not
 *     stated»;
 *   - no `provider_specialties`;
 *   - `country_code` is SA, the default when step 2 asks none — a country left
 *     in the form by another card is not sent.
 * Values typed on another card before the lawyer's was picked are dropped
 * here, not only hidden on screen.
 *
 * What the instant approval reads is unchanged (src/lib/lawyerSignup/
 * decision.ts): `license_number` (copied onto lawyer_profiles by
 * 20261019_20's trigger, read by lawyer_signup_registry_check) and
 * `registry_full_name` (the typed four-part name, compared with the
 * registry). The other cards send what they sent before.
 *
 * Pure (relative imports only), so `node --test` loads it.
 */
import type { ProviderType } from "./types.ts";
import { signupCountry } from "./signupMetadata.ts";
import { step2AsksProfile } from "./step2Missing.ts";

/** The display name when the form gives none (as before). */
export const SIGNUP_DISPLAY_NAME_FALLBACK = "شريك نظامي";

/** The first and the last word of the four-part name. */
export function fourPartNameParts(full: string | null | undefined): { firstName: string; lastName: string } {
  const words = String(full ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { firstName: "", lastName: "" };
  return { firstName: words[0], lastName: words.length > 1 ? words[words.length - 1] : "" };
}

/**
 * The lawyer's: first + last word of the four-part name. Every other card as
 * before: the firm's name, else «first last», else the fallback.
 */
export function signupDisplayName(t: ProviderType, data: Record<string, string>): string {
  if (t === "lawyer") {
    const { firstName, lastName } = fourPartNameParts(data.registryFullName);
    return `${firstName} ${lastName}`.trim() || SIGNUP_DISPLAY_NAME_FALLBACK;
  }
  return data.firmName || `${data.firstName || ""} ${data.lastName || ""}`.trim() || SIGNUP_DISPLAY_NAME_FALLBACK;
}

export interface SignupProfileInput {
  providerType: ProviderType;
  data: Record<string, string>;
  selectedSpecs: readonly string[];
  /** needsLicenceProofFor(providerType): the four-part name is sent (it reads BACKEND_MODE, so it is passed in). */
  needsProof: boolean;
}

export interface SignupProfileMetadata {
  display_name: string;
  full_name: string;
  country_code: string;
  license_number: string | undefined;
  registry_full_name?: string;
  city?: string | null;
  provider_specialties?: string[];
  experience_years?: string;
}

export function signupProfileMetadata(i: SignupProfileInput): SignupProfileMetadata {
  const name = signupDisplayName(i.providerType, i.data);
  const asksProfile = step2AsksProfile(i.providerType);
  const fourPart = i.data.registryFullName?.trim();
  return {
    display_name: name,
    full_name: name,
    country_code: signupCountry(i.providerType, asksProfile ? i.data.country : undefined),
    ...(asksProfile
      ? { city: i.data.city || null, provider_specialties: [...i.selectedSpecs], experience_years: i.data.experience }
      : {}),
    license_number: i.data.licenseNumber?.trim(),
    // Owner ٢٠: the four-part name as on the licence; the verification
    // compares it with the registry (no trigger reads it).
    ...(i.needsProof && fourPart ? { registry_full_name: fourPart.slice(0, 160) } : {}),
  };
}
