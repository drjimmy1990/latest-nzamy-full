/**
 * Owner package v3 (memo review, «مراجع المذكرات AI وفق قرار المالك»): the small
 * decisions of the review tab (_BriefReviewTab.tsx) and of its report
 * (_BriefCheckReport.tsx), kept here so `node --test` checks them.
 *
 * Pure and import-free.
 */

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const arabicDigits = (n: number) => String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);

/**
 * The heading over the report's gaps. The owner's preview (memo-review.html)
 * opens on «أهم ما يحتاج معالجتك»; the list under it is already ordered high →
 * medium → low → unrated. With nothing found the heading stays «الثغرات (٠)»,
 * so it never announces a list over «لم تُرصد ثغرات.».
 */
export function briefFindingsHeadingAr(count: number): string {
  return count > 0 ? `أهم ما يحتاج معالجتك (${arabicDigits(count)})` : `الثغرات (${arabicDigits(0)})`;
}

/** The button under a failed run (owner package v3, memo review: «أعد المحاولة»). */
export const BRIEF_REVIEW_RETRY_AR = "أعد المحاولة";

/**
 * Codes after which «أعد المحاولة» is not offered:
 *   - a second run would be charged while the first may still be working
 *     (`still_running`: the page stopped watching it; `duplicate`: the same key);
 *   - the server would refuse the same form the same way (the points: the top-up
 *     modal answers that; the day's limit; the tool's mode; the account; the
 *     licence; a price that moved; the input or the files themselves);
 *   - the page lost a run it had started (`not_found`: a 404 while following
 *     it) — whether it ran and was charged is not known;
 *   - a stored run reopened from the history (no form behind it).
 * Every other failure — a run that failed after it started (refunded, see
 * ai_fail_run), a lost reply, a passing outage — may be run again.
 */
const NO_RETRY_CODES: ReadonlySet<string> = new Set([
  "still_running", "duplicate",
  "insufficient_points", "daily_limit", "tool_off", "role", "consultant_blocked", "provider_not_verified", "price_changed",
  "invalid_input", "invalid_key", "files_required", "files_not_accepted", "too_many_files", "too_many_pages", "paste_unavailable",
  "reopen_failed", "reopen_unavailable", "not_found",
]);

export interface BriefReviewRetryState {
  phase: string;
  code: string | null;
  /** The run on screen was reopened from the history, not started from this form. */
  reopened: boolean;
  /** The form holds what a run needs: a readable memo file or a valid paste, and the capacity. */
  inputsReady: boolean;
}

/** May the tab offer «أعد المحاولة» (a new run from the same form) under this run's error? */
export function briefReviewRetryOffered(s: BriefReviewRetryState): boolean {
  return s.phase === "error" && !s.reopened && s.inputsReady && !(s.code !== null && NO_RETRY_CODES.has(s.code));
}

/**
 * When tool-status says no, one line and no form, no price, and no team to send
 * the memo to instead (owner package v3, memo review). The line follows the
 * server's reason (useToolAccess; the owner's 8-Dec «real reason» rule):
 *   - the account itself (`role`, `consultant_blocked`): BRIEF_REVIEW_UNAVAILABLE_AR.
 *     The outer gates (ConsultantGate, LawyerReviewGate) answer these first;
 *   - the tool switched off (`tool_off`): BRIEF_REVIEW_TOOL_OFF_AR, without «لحسابك»;
 *   - a reply the page could not read (a 5xx, a second 429, a network error, a
 *     broken body, a 401): BRIEF_REVIEW_CHECK_FAILED_AR with «أعد المحاولة»;
 *   - the licence: the «وثّق رخصتك» notice (LicenceRequiredNotice).
 */
export const BRIEF_REVIEW_UNAVAILABLE_AR = "مراجعة المذكرة بالذكاء الاصطناعي غير متاحة لحسابك الآن.";
export const BRIEF_REVIEW_TOOL_OFF_AR = "مراجعة المذكرة بالذكاء الاصطناعي غير متاحة الآن.";
export const BRIEF_REVIEW_CHECK_FAILED_AR = "تعذّر التحقق من إتاحة المراجعة الآن";

export type BriefReviewAccessView = "checking" | "open" | "tool_off" | "check_failed" | "licence" | "account";

/** useToolAccess's answer (null until the server answers) → what the tab shows. */
export function briefReviewAccessView(access: { usable: boolean; reason: string | null } | null): BriefReviewAccessView {
  if (access === null) return "checking";
  if (access.usable) return "open";
  switch (access.reason) {
    case "tool_off":
      return "tool_off";
    case "licence":
      return "licence";
    case "role":
    case "consultant_blocked":
      return "account";
    default:
      // `unavailable`, `signed_out` (a 401 on a page that thinks it is signed in), no reason
      return "check_failed";
  }
}
