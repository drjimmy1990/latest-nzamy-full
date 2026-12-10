/**
 * firmFeesView.ts — what /dashboard/firm/fees («الأتعاب») shows to whom (B-03).
 *
 * The issuer's own fee statements (the lawyer finance page) are served by
 * /api/v1/lawyer/finance, which admits lawyer and firm accounts (and platform
 * staff). A firm member keeps his own account type, so a finance manager or
 * office admin with an individual account gets the firm members' statements
 * and a short note instead of that page.
 */

/** Account types whose own fee statements the lawyer finance page reads. */
export const OWN_FEE_STATEMENT_TYPES: readonly string[] = ["lawyer", "firm", "admin"];

export function firmFeesShowsOwnStatements(userType: string | null | undefined): boolean {
  return typeof userType === "string" && OWN_FEE_STATEMENT_TYPES.includes(userType);
}

/** Shown above the members' statements to a member whose account is not a lawyer's. */
export const FIRM_FEES_MEMBER_NOTE_AR =
  "إصدار بيانات الأتعاب وإرسالها وإلغاؤها من حسابات المحامين. حسابك في المكتب ليس حساب محامٍ، فتعرض هذه الصفحة كشوف أتعاب أعضاء المكتب فقط.";

/** The members' statements refused (403): who reads them. */
export const FIRM_STATEMENTS_ROLE_AR =
  "كشوف أتعاب أعضاء المكتب يطّلع عليها صاحب المكتب والشريك المدير والمدير المالي.";
