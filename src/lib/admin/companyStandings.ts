/**
 * companyStandings.ts — release 32 (owner v10, 19 Dec 2026): what the companies screens
 * say about each company besides its plan. Both are changed or read in full on the
 * owner's account page, where the two cards live:
 *   fullLevel     the full professional AI level (20270119_55): the team's mark, and
 *                 only while the owner's account is a company account, as
 *                 entity_full_answers_of() decides it;
 *   librarySeats  the named library seats running now (library_seats_held, 20270119_60).
 *
 * null: it could not be read (or the SQL has not run) — never «off» or zero.
 * Absent: this role does not see that card on the account page either.
 * Read by companyStandingsServer.ts; this file is safe in the browser.
 */
import { toArabicDigits } from "../services/arabicCount.ts";

export interface CompanyStanding { fullLevel?: boolean | null; librarySeats?: number | null }

const UNREAD_AR = "تعذّرت القراءة الآن";
/** The lines both screens print. */
export function companyStandingLinesAr({ fullLevel, librarySeats }: CompanyStanding): string[] {
  const lines: string[] = [];
  if (fullLevel !== undefined) lines.push(`المستوى المهني الكامل: ${fullLevel === null ? UNREAD_AR : fullLevel ? "مفعّل" : "غير مفعّل"}`);
  if (librarySeats !== undefined) lines.push(`مقاعد المكتبة بالاسم السارية الآن: ${librarySeats === null ? UNREAD_AR : librarySeats > 0 ? toArabicDigits(librarySeats) : "لا يوجد"}`);
  return lines;
}
