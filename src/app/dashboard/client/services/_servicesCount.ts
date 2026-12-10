/**
 * _servicesCount.ts — «N خدمات متاحة» under each category card on
 * /dashboard/client/services, in Arabic digits and Arabic number agreement
 * (profile audit 2026-12-10, C-19). The card printed a Western digit and the
 * plural for every count, «1 خدمات متاحة» included.
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function arabicDigits(n: number): string {
  return String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
}

/** The count line of one category card: 1, 2, 3–10 and 11+ take different forms. */
export function servicesCountAr(n: number): string {
  if (n === 1) return "خدمة واحدة متاحة";
  if (n === 2) return "خدمتان متاحتان";
  if (n >= 3 && n <= 10) return `${arabicDigits(n)} خدمات متاحة`;
  return `${arabicDigits(n)} خدمة متاحة`;
}
