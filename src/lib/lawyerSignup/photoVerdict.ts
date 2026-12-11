/**
 * photoVerdict.ts — S1-b (owner package 12-10): a licence-photo verdict counts
 * only for the licence number it was checked against. Pure (relative imports
 * only), so `node --test` loads it.
 *
 * The weakness: a lawyer whose verification still waits can change
 * lawyer_profiles.license_number (PATCH /api/v1/profile, or L-18's
 * correction), and the next decision (service.ts evaluate) reused the stored
 * photo verdict, checked against the OLD number. A photo checked for number A
 * could approve number B.
 *
 * The rule sits in the decision, so it covers every path that writes the
 * licence and the profile route stays as it is: a «match» is reused only
 * while the number the AI read off the photo (ai_result.extracted.licenceNumber,
 * normalised as compareExtracted did) is the number on file now (the registry
 * check's `licence`, normalised by SQL). Otherwise the photo no longer counts
 * and the decision asks for a fresh one (next «upload_licence»), as after an
 * L-18 correction.
 *
 * The read number IS the number the photo was checked against: a «match»
 * needs checks.licence «ok», i.e. the read number equalled the number on file
 * at the time (aiLicenceCheck.ts, unchanged since fd6612a5), and
 * storeLicenceImage has stored `extracted` since its first version (96a4df85).
 *
 * Rulings:
 *   - a «match» with no readable number in ai_result (not written by this
 *     code) is never reused: a fresh photo is asked;
 *   - every other verdict (doubt / mismatch / skipped / error / pending) is
 *     kept as it is: none of them can approve, each holds the account for a
 *     human as today;
 *   - the number on file unknown (the registry check failed, or no licence on
 *     file): the verdict is kept. The registry status already holds the
 *     account, and an outage must not ask every lawyer for a new photo.
 */
import type { AiStatus } from "./decision.ts";
import { normRegistryLicence } from "./nameLicence.ts";

/** The latest row of lawyer_licence_images (the sign-up photo), or null. */
export type SignupPhotoRow = { ai_status: AiStatus; ai_result?: unknown } | null;

/** What the decision (and the panel's «uploaded») reads from that photo. */
export type SignupPhotoInput = { uploaded: boolean; aiStatus: AiStatus | null };

const NO_PHOTO: SignupPhotoInput = { uploaded: false, aiStatus: null };

/** The licence number the AI read off the photo, normalised; null when none is recorded. */
export function verdictLicence(aiResult: unknown): string | null {
  if (!aiResult || typeof aiResult !== "object") return null;
  const extracted = (aiResult as { extracted?: unknown }).extracted;
  if (!extracted || typeof extracted !== "object") return null;
  const number = (extracted as { licenceNumber?: unknown }).licenceNumber;
  return typeof number === "string" ? normRegistryLicence(number) : null;
}

/**
 * The sign-up photo as the decision may count it, for the licence number on
 * file now (`licenceOnFile`: the registry check's normalised licence, null
 * when unknown).
 */
export function signupPhotoInput(image: SignupPhotoRow, licenceOnFile: string | null): SignupPhotoInput {
  if (!image) return NO_PHOTO;
  if (image.ai_status === "match") {
    const read = verdictLicence(image.ai_result);
    if (read === null) return NO_PHOTO;
    if (licenceOnFile !== null && read !== normRegistryLicence(licenceOnFile)) return NO_PHOTO;
  }
  return { uploaded: true, aiStatus: image.ai_status };
}
