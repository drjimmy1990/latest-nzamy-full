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
