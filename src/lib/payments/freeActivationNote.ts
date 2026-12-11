/**
 * freeActivationNote.ts — the line under a free activation's figures in the
 * /checkout code box (owner package v3 12-11, §8 row 7).
 *
 * The box used to show «يُفعَّل فوراً» for every free activation, while the
 * server refuses some accounts when the button is pressed:
 *   - the free library month (LAWYER30): the redemption (the SQL,
 *     libraryTrialReplyFromAnswer) refuses a consultant / non-lawyer (Article
 *     18) and a licence that is not verified — «قيد المراجعة» or not
 *     submitted;
 *   - a 100 % code on a licence-gated plan: licenceFreeCodeDecision refuses a
 *     held licence (pending or not submitted).
 * So the note is the server's own answer for this account: the promise only
 * to whom it will be granted, else the condition and the step (and the
 * verification link where there is one). The server rules are unchanged; the
 * button stays, so a press still gets the server's refusal.
 *
 * Pure: relative imports only (a type-only one for the licence decision), so
 * `node --test` loads it and the browser bundle stays free of server reads.
 */
import {
  LIBRARY_TRIAL_ARTICLE18_AR,
  LIBRARY_TRIAL_NOTE_AR,
  LIBRARY_TRIAL_VERIFY_AR,
  LIBRARY_TRIAL_VERIFY_HREF,
  LIBRARY_TRIAL_VERIFY_PENDING_AR,
  libraryTrialState,
} from "../library/libraryTrialCore.ts";
import { FREE_ACTIVATION_NOTE_AR } from "./checkoutView.ts";
import type { LicencePurchaseDecision } from "./licenceGate.ts";

/** One note: its words, the verification step's link (or null), and whether it activates now. */
export interface FreeActivationNote {
  text: string;
  verifyHref: string | null;
  now: boolean;
}

/** What /checkout knows for this account: the free month's note, and a gated plan's free-code note. */
export interface FreeActivationNotes {
  trial: FreeActivationNote | null;
  code: FreeActivationNote | null;
}

/** The free month when the page could not read the licence: the condition, never a promise. */
export const LIBRARY_TRIAL_CONDITION_AR =
  "الشهر المجاني للمحامين الموثّقين: يُفعَّل دون بطاقة ودون دفع بعد اعتماد توثيق الرخصة، وينتهي بعد ٣٠ يوماً دون أي تجديد تلقائي.";

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/**
 * The free month's note for this account (its lawyer_profiles row, or null
 * when it has none) — the redemption's order: Article 18, then the licence.
 */
export function libraryTrialNoteFor(
  userType: string | null,
  lawyer: { practice_kind?: unknown; verification_status?: unknown } | null,
): FreeActivationNote {
  const status = str(lawyer?.verification_status);
  const state = libraryTrialState(
    true,
    { signedIn: true, userType, practiceKind: str(lawyer?.practice_kind), verificationStatus: status, redemptionEndsAt: null, libraryActive: false },
    new Date(),
  );
  if (state === "ineligible") return { text: LIBRARY_TRIAL_ARTICLE18_AR, verifyHref: null, now: false };
  if (state === "verify") {
    return status === "pending"
      ? { text: LIBRARY_TRIAL_VERIFY_PENDING_AR, verifyHref: null, now: false }
      : { text: LIBRARY_TRIAL_VERIFY_AR, verifyHref: LIBRARY_TRIAL_VERIFY_HREF, now: false };
  }
  return { text: LIBRARY_TRIAL_NOTE_AR, verifyHref: null, now: true };
}

/** A gated plan's free code: licenceFreeCodeDecision's refusal as the note; null when it would be granted. */
export function freeCodeNoteFromDecision(decision: LicencePurchaseDecision): FreeActivationNote | null {
  if (decision.ok) return null;
  return { text: decision.error, verifyHref: decision.verifyHref ?? null, now: false };
}

/**
 * The note under the figures of `preview` (null: not a free activation). The
 * page's note for this account when it has one; without it, the free month
 * gets its condition (never «فوراً») and a 100 % code its usual note (a code
 * on a plan that is not licence-gated activates at once).
 */
export function freeActivationNoteFor(
  preview: { freeActivation?: true; trial?: true } | null,
  notes: FreeActivationNotes | null | undefined,
): FreeActivationNote | null {
  if (!preview?.freeActivation) return null;
  if (preview.trial) return notes?.trial ?? { text: LIBRARY_TRIAL_CONDITION_AR, verifyHref: null, now: false };
  return notes?.code ?? { text: FREE_ACTIVATION_NOTE_AR, verifyHref: null, now: true };
}
