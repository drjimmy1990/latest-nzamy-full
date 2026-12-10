/**
 * _homeMarketCases.ts — A-12 (profile audit 2026-12-10, Wave 4): what the
 * lawyer home says when the summary could not classify its case rows
 * (`degraded` carries "marketCases"). Pure, no imports: `node --test` loads it.
 *
 * On the free side a row that opens a case page carries 🔒 + the plan unless
 * the case reached him from the market. When the server could not tell, the
 * rows carry no chip and the read-failure banner says why — it guesses
 * neither way. On the paid side every case opens, so that failure is not
 * news and is left out of the banner.
 */

/** Must equal MARKET_CASES_SECTION in api/v1/lawyer/dashboard/summary/_summaryRules.ts. */
export const HOME_MARKET_CASES_SECTION = "marketCases";

export const HOME_SECTIONS_UNREAD_AR = "الأقسام المعلَّمة أدناه لم تُقرأ، وليست فارغة. باقي الأرقام سليمة.";
export const HOME_MARKET_CASES_UNKNOWN_AR =
  "تعذّر التحقق الآن من القضايا الواردة من سوق الطلبات، فلا نعرف أيّ القضايا المعروضة تُفتح لك دون اشتراك.";

/** The `degraded` keys this home reports: the market-case key only on the free side. */
export function homeFailedSections(degraded: readonly string[], freeSide: boolean): string[] {
  return degraded.filter((k) => k !== HOME_MARKET_CASES_SECTION || freeSide);
}

/** The banner's second line for a summary that answered with some sections unread. */
export function homeReadFailureNote(failed: readonly string[]): string {
  const market = failed.includes(HOME_MARKET_CASES_SECTION);
  const others = failed.some((k) => k !== HOME_MARKET_CASES_SECTION);
  if (market && !others) return HOME_MARKET_CASES_UNKNOWN_AR;
  if (market) return `${HOME_SECTIONS_UNREAD_AR} ${HOME_MARKET_CASES_UNKNOWN_AR}`;
  return HOME_SECTIONS_UNREAD_AR;
}
