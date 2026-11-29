/**
 * founderSavings.ts — the /founder «stand-alone prices» table and the
 * «توفير ٧٥٪–٨٥٪» line (LAWYER30 spec v3.4 §7.2 item ٣, owner package of
 * 28 Nov 2026, T-LIB30-21).
 *
 * Nothing here is typed by hand: every amount comes from the price book
 * through quote() (the same numbers checkout charges) and from the drafter's
 * code prices (draftKinds.ts DEFAULT_DRAFT_PRICES — the admin may change the
 * live prices in platform_settings 'ai_draft_prices'; the page then still
 * shows the code defaults, which is what 20261202_10 seeded).
 *
 * The saving compares the founder price with buying what the membership
 * brings, one by one, for its year:
 *   the yearly library (lib-annual) + the yearly office management
 *   (lawyer-pro, «إدارة المكتب», which the founder gets as it opens) + six
 *   drafter works at their points price (cheapest kind … dearest kind) + the
 *   100 founder points for the library assistant (1 point = 1 SAR).
 * The range is floored, so the page never claims more than the arithmetic.
 * With today's book: 1 − 2,996 / 12,280 = 75.6 % … 1 − 2,996 / 20,080 = 85.1 %
 * → «٧٥٪ إلى ٨٥٪», the owner's figure (founderSavings.test.ts pins it).
 *
 * The monthly library (lib-m1, 1,199 SAR) joins the table by itself once the
 * book sells it (the campaign builder's part of batch l20); until then its
 * row is simply absent.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { quote, PAYABLE_ITEMS, type Billing, type PayableItem } from "../payments/catalog.ts";
import { DEFAULT_DRAFT_PRICES, DRAFT_KINDS } from "../ai/draftKinds.ts";
import { FOUNDER_CREDITS, FOUNDER_DRAFT_KINDS, FOUNDER_LIBRARY_POINTS, FOUNDER_PLAN_ID } from "../membership/founderPlan.ts";
import { amountAr } from "./landingCopy.ts";

type Catalog = Readonly<Record<string, PayableItem>>;

/** Halalas per SAR, and per point (1 point = 1 SAR before VAT, POINT_VALUE_LINE_AR). */
const SAR = 100;

/** The founder's eligible drafter kinds with their code-default points price. */
export const DEFAULT_DRAFT_KINDS_VIEW: ReadonlyArray<{ label: string; price: number }> = Object.freeze(
  FOUNDER_DRAFT_KINDS.map((k) => Object.freeze({ label: DRAFT_KINDS[k].label, price: DEFAULT_DRAFT_PRICES[k] })),
);

export interface StandaloneRow {
  /** «سنوي» */
  label: string;
  /** «٦٬٩٩٠ ر.س» or «٢٠٠ نقطة» */
  amount: string;
}

export interface StandaloneGroup {
  title: string;
  rows: StandaloneRow[];
}

export interface FounderSavings {
  /** Floored percentages, e.g. 75 and 85. */
  minPct: number;
  maxPct: number;
  /** «٧٥٪» / «٨٥٪» */
  minPctAr: string;
  maxPctAr: string;
  /** The basis, for the line under the figure. */
  libraryYearAr: string;
  officeYearAr: string;
  worksMinAr: string;
  worksMaxAr: string;
  worksCountAr: string;
  pointsAr: string;
}

/** Net halalas of a book price sold today, or null. */
function net(id: string, billing: Billing, catalog: Catalog): number | null {
  const q = quote(id, billing, catalog);
  return q.ok ? q.netHalalas : null;
}

const toAr = (n: number) => amountAr(n * SAR);

/** The saving range, or null when a price it needs is not sold (the page then prints no figure). */
export function founderSavings(
  catalog: Catalog = PAYABLE_ITEMS,
  draftPrices: readonly number[] = DEFAULT_DRAFT_KINDS_VIEW.map((k) => k.price),
): FounderSavings | null {
  const founder = net(FOUNDER_PLAN_ID, "once", catalog);
  const library = net("lib-annual", "once", catalog);
  const office = net("lawyer-pro", "yearly", catalog);
  const prices = draftPrices.filter((p) => Number.isInteger(p) && p > 0);
  if (founder === null || library === null || office === null || prices.length === 0) return null;
  const works = FOUNDER_CREDITS.drafting_work;
  const cheapest = Math.min(...prices);
  const dearest = Math.max(...prices);
  const basis = (perWork: number) => library + office + works * perWork * SAR + FOUNDER_LIBRARY_POINTS * SAR;
  const pct = (b: number) => Math.floor((1 - founder / b) * 100);
  const minPct = pct(basis(cheapest));
  const maxPct = pct(basis(dearest));
  if (!(minPct > 0) || maxPct < minPct) return null;
  return {
    minPct,
    maxPct,
    minPctAr: `${amountAr(minPct * SAR)}٪`,
    maxPctAr: `${amountAr(maxPct * SAR)}٪`,
    libraryYearAr: amountAr(library),
    officeYearAr: amountAr(office),
    worksMinAr: toAr(cheapest),
    worksMaxAr: toAr(dearest),
    worksCountAr: toAr(works),
    pointsAr: toAr(FOUNDER_LIBRARY_POINTS),
  };
}

/** The stand-alone prices table: only rows the book sells today; an empty group is dropped. */
export function founderStandaloneGroups(catalog: Catalog = PAYABLE_ITEMS): StandaloneGroup[] {
  const sar = (id: string, billing: Billing) => {
    const h = net(id, billing, catalog);
    return h === null ? null : `${amountAr(h)} ر.س`;
  };
  const group = (title: string, rows: Array<[string, string | null]>): StandaloneGroup => ({
    title,
    rows: rows.filter((r): r is [string, string] => r[1] !== null).map(([label, amount]) => ({ label, amount })),
  });
  const works = new Map<number, string[]>();
  for (const k of DEFAULT_DRAFT_KINDS_VIEW) works.set(k.price, [...(works.get(k.price) ?? []), k.label]);
  const groups = [
    group("المكتبة القانونية", [
      ["شهري", sar("lib-m1", "once")],
      ["ربع سنوي", sar("lib-q1", "once")],
      ["نصف سنوي", sar("lib-q2", "once")],
      ["سنوي", sar("lib-annual", "once")],
    ]),
    group("إدارة المكتب", [
      ["ربع سنوي", sar("lawyer-pro", "quarterly")],
      ["نصف سنوي", sar("lawyer-pro", "semiannual")],
      ["سنوي", sar("lawyer-pro", "yearly")],
    ]),
    group("إدارة المكتب مع المكتبة القانونية", [["سنوي", sar("lawyer-bundle", "yearly")]]),
    group(
      "أعمال الصائغ القانوني بالنقاط",
      [...works.entries()].sort((a, b) => a[0] - b[0]).map(([price, labels]) => [labels.join(" · "), `${toAr(price)} نقطة`]),
    ),
    group("مساعد المكتبة الذكي", [["نقاط باقة المؤسس", `${toAr(FOUNDER_LIBRARY_POINTS)} نقطة`]]),
  ];
  return groups.filter((g) => g.rows.length > 0);
}
