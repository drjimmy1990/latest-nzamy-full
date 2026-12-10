/**
 * Small rules behind the lawyer's finance page (profile audit 2026-12-10,
 * Wave 3). Pure; the only import is another pure finance helper.
 */
import { statementReference } from "./invoiceMessage.ts";

export interface SearchableStatement {
  id: string;
  client?: string | null;
  desc?: string | null;
  caseTitle?: string | null;
}

/**
 * A-54: does a statement match the lawyer's search? The client receives the
 * short upper-case reference (statementReference), so that finds it as well
 * as the full id — in any letter case, with surrounding spaces ignored.
 */
export function invoiceMatchesSearch(inv: SearchableStatement, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  const hay = [inv.client, inv.desc, inv.caseTitle, inv.id, statementReference(inv.id)];
  return hay.some((v) => typeof v === "string" && v.toLowerCase().includes(q));
}

/**
 * A-23: the VAT inside the page's totals, in riyals — summed from each
 * statement's own snapshot (halalas). A statement with no snapshot (issued
 * before VAT was computed) adds nothing.
 */
export function vatIncludedRiyals(invoices: ReadonlyArray<{ vat?: { vatHalalas: number } | null }>): number {
  let halalas = 0;
  for (const inv of invoices) {
    const v = inv.vat?.vatHalalas;
    if (typeof v === "number" && Number.isFinite(v)) halalas += v;
  }
  return halalas / 100;
}
