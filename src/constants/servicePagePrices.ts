/**
 * servicePagePrices.ts — the prices five public service pages print on their
 * cards, in ONE place (batch seo3). The page's cards and its Service/Offer
 * JSON-LD (src/lib/publicSeo/servicePriceOffers.ts) both read these numbers,
 * so the markup always says what the card says. Change a price here only.
 *
 *   /services/business/company-formation   (Latin digits on the page)
 *   /services/business/trademark            (Latin digits on the page)
 *   /services/corporate                     (Arabic-Indic digits)
 *   /services/corporate/seconded-counsel    (Arabic-Indic digits)
 *   /services/corporate/health-check        (Arabic-Indic digits, indicative)
 *
 * The amounts are the office's own figures, as the pages printed them before
 * this file; nothing here is a checkout price (none of these services is sold
 * in the platform's price book or client catalogue).
 *
 * `sar: null` is a card that names no amount («حسب الاتفاق» / «تواصل معنا»):
 * no Offer is printed for it.
 *
 * Pure: no imports, so `node --test` loads it.
 */

export interface ServicePrice {
  /** The card's Arabic name — also the Offer's name, unless `offerNameAr` is set. */
  nameAr: string;
  /** The Offer's name when it says the service rather than the card's label (owner ٢٦٦). */
  offerNameAr?: string;
  sar: number | null;
  /** «يبدأ من» / "From": the amount is a floor. */
  from?: boolean;
  /** Billed every month. */
  monthly?: boolean;
  /** An indicative figure; the final one is in a written quote. */
  indicative?: boolean;
}

/* ── formatting ─────────────────────────────────────────────────────────── */

/** 1999 → "1,999" (no locale data, so the server and the browser agree). */
export function groupThousands(n: number): string {
  const s = String(Math.trunc(Math.abs(n)));
  const grouped = s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return n < 0 ? `-${grouped}` : grouped;
}

/** 2499 → "٢,٤٩٩" — the Arabic-Indic form these pages print (comma kept). */
export function groupThousandsAr(n: number): string {
  return groupThousands(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

/* ── /services/business/company-formation ───────────────────────────────── */

// Owner ٢٦٦ (29 Nov, batch seo4): each Offer says which service it is.
// Batch l20 (owner ٢٦٦, decisions file of 29 Nov: «توحيد قيمة heroFrom («يبدأ
// من») … إلى 999 ر.س لتطابق أرخص بطاقة معروضة، مع توضيح أن الأسعار أتعاب
// الخدمة المهنية ولا تشمل الرسوم الحكومية»): the hero and the hub card say
// «يبدأ من 999 ر.س» — the cheapest card (the sole establishment) — with the
// fees note (COMPANY_FORMATION_FEES_NOTE_*). No card price changed.
export const COMPANY_FORMATION_PRICES = {
  /** The «يبدأ من» floor in the hero and the hub card: the cheapest card's price. */
  heroFrom: 999,
  entities: {
    llc: { nameAr: "شركة ذات مسؤولية محدودة (LLC)", offerNameAr: "تأسيس شركة ذات مسؤولية محدودة (LLC)", sar: 1999 },
    closedJsc: { nameAr: "شركة مساهمة مقفلة", offerNameAr: "تأسيس شركة مساهمة مقفلة", sar: 4999 },
    foreignBranch: { nameAr: "فرع شركة أجنبية", offerNameAr: "تسجيل فرع شركة أجنبية", sar: 7999 },
    soleProprietorship: { nameAr: "مؤسسة فردية", offerNameAr: "تسجيل مؤسسة فردية", sar: 999 },
  },
} as const satisfies { heroFrom: number; entities: Record<string, ServicePrice> };

/** The hero's price line: «يبدأ من 999 ر.س». */
export function companyFormationHeroAr(): string {
  return `يبدأ من ${groupThousands(COMPANY_FORMATION_PRICES.heroFrom)} ر.س`;
}

/** The same line in English. */
export function companyFormationHeroEn(): string {
  return `Starting from SAR ${groupThousands(COMPANY_FORMATION_PRICES.heroFrom)}`;
}

/** The note under the price (owner ٢٦٦): the prices are the service fees, government fees excluded. */
export const COMPANY_FORMATION_FEES_NOTE_AR = "الأسعار أتعاب الخدمة المهنية ولا تشمل الرسوم الحكومية.";
export const COMPANY_FORMATION_FEES_NOTE_EN = "Prices are professional service fees and do not include government fees.";

/* ── /services/business/trademark ───────────────────────────────────────── */

export const TRADEMARK_PRICES = {
  heroFrom: 2499,
  services: {
    search: { nameAr: "بحث مسبق عن العلامة", sar: 499 },
    registration: { nameAr: "تسجيل علامة تجارية جديدة", sar: 2499 },
    renewal: { nameAr: "تجديد علامة تجارية", sar: 1499 },
    madrid: { nameAr: "حماية دولية (بروتوكول مدريد)", sar: 4999, from: true },
    opposition: { nameAr: "الاعتراض والدفاع", sar: 3999 },
  },
} as const satisfies { heroFrom: number; services: Record<string, ServicePrice> };

/* ── /services/corporate ────────────────────────────────────────────────── */

export const CORPORATE_PLAN_PRICES = {
  basic: { nameAr: "الأساسية", sar: 2499, monthly: true },
  enterprise: { nameAr: "المؤسسية", sar: 5999, monthly: true },
} as const satisfies Record<string, ServicePrice>;

/* ── /services/corporate/seconded-counsel ───────────────────────────────── */

export const SECONDED_COUNSEL_PRICES = {
  lite: { nameAr: "لايت", sar: 3999, monthly: true },
  standard: { nameAr: "ستاندرد", sar: 7999, monthly: true },
  premium: { nameAr: "بريميوم", sar: 14999, monthly: true },
  fulltime: { nameAr: "معار متفرغ", sar: null, monthly: true },
} as const satisfies Record<string, ServicePrice>;

/* ── /services/corporate/health-check ───────────────────────────────────── */

export interface HealthCheckTier {
  docsAr: string;
  tagAr: string;
  /** Without a plan; null = «تواصل معنا». */
  standalone: number | null;
  /** For a subscriber to a نظامي business plan; null = «تواصل معنا». */
  subscriber: number | null;
}

/** Indicative, by document volume; the final price is in a written quote. */
export const HEALTH_CHECK_TIERS: readonly HealthCheckTier[] = [
  { docsAr: "حتى ٥٠ وثيقة", standalone: 4999, subscriber: 2999, tagAr: "شركات صغيرة" },
  { docsAr: "٥١ — ٢٠٠ وثيقة", standalone: 9999, subscriber: 5999, tagAr: "شركات متوسطة" },
  { docsAr: "٢٠١ — ١,٠٠٠ وثيقة", standalone: 19999, subscriber: 11999, tagAr: "شركات كبرى" },
  { docsAr: "١,٠٠١+ وثيقة", standalone: null, subscriber: null, tagAr: "مؤسسات" },
];
