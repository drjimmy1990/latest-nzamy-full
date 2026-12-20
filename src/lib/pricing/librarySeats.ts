/**
 * librarySeats.ts — named library seats (release 30, track B; owner v9, 16 Dec
 * 2026: decision 3 / OWN16-28, OWN16-08, OWN16-15; file 08 «مقاعد المكتبة
 * للشركات: تسعير سنوي تدريجي بالاسم»).
 *
 *   - A seat belongs to an entity (a law firm, a company, a government body or
 *     an association), is held by ONE named member who is a lawyer or works in
 *     its legal department, and opens the library to that person only. The
 *     database is the authority (20270119_60: library_seats,
 *     library_seat_active_for, library_access_for).
 *   - An extra seat is yearly and priced by its POSITION in the entity: the
 *     1st 6,990, the 2nd to 5th 4,990, the 6th to 15th 3,990, above 15 by
 *     quote (no online purchase). Graduated: crossing a step never re-prices
 *     the seats already bought.
 *   - A law firm on a RUNNING bundle (owner v10, 19 Dec 2026 — R30 Q13 /
 *     OWN18-02; replaces «the bundle's seats count as positions on the ladder»)
 *     pays 1,990 for every extra seat, whatever the number. Companies,
 *     government bodies, associations and firms with no running bundle keep the
 *     ladder. Which of the two applies is the server's answer
 *     (readFirmOnRunningBundle, librarySeatCheckout.ts), never the browser's.
 *   - An extra seat is RENEWED at the price it was bought at, for its holder
 *     (owner v10, 19 Dec 2026 — R30 Q9; librarySeatRenewal.ts, 20270122_11), from
 *     60 days before its end to 30 days after; later it is a new seat.
 *   - The firm bundles (firm-bundle-5 / firm-bundle-15, priceBook.ts) bring 1 /
 *     2 named seats for the bundle's period.
 *
 * The server prices an order from the number of seats asked, the seats the
 * entity already holds and that answer (checkoutCore); the browser sends the
 * count only.
 *
 * Pure: relative imports only, so `node --test` loads it; /pricing (track F)
 * reads firmBundleCards() and the ladder from here.
 */

import { PRICE_BOOK, formatSarAmount, type BookEntry, type Cycle } from "./priceBook.ts";
import { FIRM_PLAN_SEATS } from "./firmSeats.ts";

/** The extra named seat's price-book id (kind "seats"). */
export const LIBRARY_SEAT_ITEM_ID = "library-seats";

/** The firm bundles, in card order. */
export const FIRM_BUNDLE_IDS: readonly string[] = Object.freeze(["firm-bundle-5", "firm-bundle-15"]);
export const isFirmBundle = (itemId: string): boolean => FIRM_BUNDLE_IDS.includes(itemId);

export interface LibrarySeatStep {
  readonly from: number;
  readonly to: number;
  /** SAR before VAT, per seat, per year. */
  readonly sar: number;
}

/** File 08's ladder (owner v9): per seat in the step, yearly, before VAT. */
export const LIBRARY_SEAT_LADDER: readonly LibrarySeatStep[] = Object.freeze([
  Object.freeze({ from: 1, to: 1, sar: 6990 }),
  Object.freeze({ from: 2, to: 5, sar: 4990 }),
  Object.freeze({ from: 6, to: 15, sar: 3990 }),
]);

/** The last position sold online; above it, a quote from sales. */
export const LIBRARY_SEAT_ONLINE_MAX_POSITION = 15;

/** An extra seat of a firm on a running bundle (owner v10, 19 Dec 2026): SAR before VAT, per seat, per year. */
export const LIBRARY_SEAT_BUNDLE_FIRM_SAR = 1990;

/** Which price an entity's extra seats take; the server decides (readFirmOnRunningBundle). */
export type LibrarySeatRate = "ladder" | "firm_bundle";

/** An extra seat's term, in months (yearly). */
export const LIBRARY_SEAT_TERM_MONTHS = 12;

/**
 * The anti-sharing rule (OWN16-28: «يُسمح باستبدال الموظف بضوابط معلنة»):
 * a seat's holder may be replaced at most this many times in one period. A
 * replacement after the holder left the entity is not counted. The database
 * enforces the same number (library_seat_assign).
 */
export const LIBRARY_SEAT_REPLACEMENTS_PER_PERIOD = 2;

/** SAR before VAT of the seat at `position` (1-based), or null when it is not sold online. */
export function librarySeatPriceSar(position: number): number | null {
  if (!Number.isSafeInteger(position) || position < 1) return null;
  const step = LIBRARY_SEAT_LADDER.find((s) => position >= s.from && position <= s.to);
  return step ? step.sar : null;
}

export type LibrarySeatsQuote =
  | {
      ok: true;
      firstPosition: number;
      lastPosition: number;
      /** SAR before VAT, the sum of the lines. */
      totalSar: number;
      lines: Array<{ position: number; sar: number }>;
    }
  | { ok: false; reason: "bad_count" | "above_online_max" };

/**
 * The price of `count` more seats for an entity that holds `held` now: the
 * seats take positions held+1 … held+count, each at its step's price — or, for
 * a firm on a running bundle (`rate` "firm_bundle"), at 1,990 each.
 */
export function librarySeatsQuote(held: number, count: number, rate: LibrarySeatRate = "ladder"): LibrarySeatsQuote {
  if (!Number.isSafeInteger(held) || held < 0 || !Number.isSafeInteger(count) || count < 1) {
    return { ok: false, reason: "bad_count" };
  }
  if (held + count > LIBRARY_SEAT_ONLINE_MAX_POSITION) return { ok: false, reason: "above_online_max" };
  const lines: Array<{ position: number; sar: number }> = [];
  for (let position = held + 1; position <= held + count; position++) {
    lines.push({ position, sar: rate === "firm_bundle" ? LIBRARY_SEAT_BUNDLE_FIRM_SAR : (librarySeatPriceSar(position) as number) });
  }
  return {
    ok: true,
    firstPosition: held + 1,
    lastPosition: held + count,
    totalSar: lines.reduce((sum, l) => sum + l.sar, 0),
    lines,
  };
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number): string => String(n).replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)]);

/** «مقعد مكتبة واحد بالاسم» / «مقعدان للمكتبة بالاسم» / «٣ مقاعد للمكتبة بالاسم» / «١١ مقعداً للمكتبة بالاسم». */
export function namedSeatsAr(count: number): string {
  if (count === 1) return "مقعد مكتبة واحد بالاسم";
  if (count === 2) return "مقعدان للمكتبة بالاسم";
  if (count >= 3 && count <= 10) return `${ar(count)} مقاعد للمكتبة بالاسم`;
  return `${ar(count)} مقعداً للمكتبة بالاسم`;
}

/** What a receipt or an order list calls an extra-seat order of `count` seats. */
export function librarySeatsOrderLabelAr(count: unknown): string {
  const n = typeof count === "number" && Number.isSafeInteger(count) && count > 0 ? count : null;
  return n ? `مقاعد المكتبة القانونية بالاسم — سنوي (${namedSeatsAr(n)})` : "مقاعد المكتبة القانونية بالاسم — سنوي";
}

/** The ladder as the screens print it, e.g. «المقعد الأول: ٦٬٩٩٠ ر.س». */
export const LIBRARY_SEAT_LADDER_AR: readonly string[] = Object.freeze([
  `المقعد الأول: ${formatSarAmount(6990, "ar")} ر.س سنوياً`,
  `من الثاني إلى الخامس: ${formatSarAmount(4990, "ar")} ر.س للمقعد سنوياً`,
  `من السادس إلى الخامس عشر: ${formatSarAmount(3990, "ar")} ر.س للمقعد سنوياً`,
  "أكثر من ١٥ مقعداً: بعرض سعر من فريق المبيعات",
]);

/** A bundle firm's price as the screens print it (owner v10, 19 Dec 2026). Nothing is said of the time after the bundle. */
export const LIBRARY_SEAT_BUNDLE_FIRM_AR =
  `مكتب المحاماة المشترك في باقة «إدارة المكتب + المكتبة» السارية: ${formatSarAmount(LIBRARY_SEAT_BUNDLE_FIRM_SAR, "ar")} ر.س لكل مقعد إضافي سنوياً، أياً كان عدد المقاعد`;
export const LIBRARY_SEAT_BUNDLE_FIRM_EN =
  `A law firm on a running «Office + library» bundle: SAR ${formatSarAmount(LIBRARY_SEAT_BUNDLE_FIRM_SAR, "en")} a year for every extra seat, whatever the number`;

/** The rules every seat screen states (owner: «بضوابط معلنة»). */
export const LIBRARY_SEAT_RULES_AR: readonly string[] = Object.freeze([
  // Release 30 review (18 Dec 2026): one seat at a time (the next period's may be his),
  // the firm account may hold its firm's seat (coordinator's ruling, M4), every change
  // of holder counts (M1), and a renewed bundle carries its holder forward.
  "لكل مقعد صاحب واحد باسمه، ولا يحمل الشخص الواحد مقعدين في الجهة نفسها في وقت واحد. لا تُستعمل الحسابات المشتركة.",
  "صاحب المقعد عضو في الجهة قَبِل دعوتها بنفسه: محامٍ أو مستشار قانوني، أو موظف في الإدارة القانونية لجهة وثّق الفريق إدارتها القانونية. وفي مكتب المحاماة يجوز أن يحمل حساب المكتب نفسه مقعداً.",
  `يمكن تغيير صاحب المقعد مرتين خلال مدته، ويُحتسب كل تغيير ولو كان صاحبه موقوفاً. ولا يُحتسب إذا أُزيل صاحبه من الجهة أو حُذف حسابه، ما لم يكن صاحبه الجديد قد حمل المقعد من قبل.`,
  "يُغلق وصول صاحب المقعد فوراً عند سحبه أو خروجه من الجهة أو انتهاء المدة أو استرداد المبلغ. والمقعد غير المسند لا يفتح المكتبة لأحد. وعند تجديد باقة المكتب ينتقل صاحب مقعدها إلى مدتها الجديدة. ويُجدَّد المقعد الإضافي لصاحبه بالسعر الذي اشتُري به، من ٦٠ يوماً قبل نهايته إلى ٣٠ يوماً بعدها.",
]);

/** OWN16-15: the notice before and after a company, government body or association pays. */
export const LIBRARY_SEAT_ENTITY_NOTICE_AR =
  "المكتبة القانونية للمحامين وللإدارة القانونية. لا يعمل المقعد إلا بعد ربطه بمحامٍ أو مستشار قانوني أو موظف في إدارتكم القانونية من أعضاء الجهة. يمكنكم الشراء الآن، ويبقى المقعد غير مسند حتى تربطوه من صفحة «مقاعد المكتبة».";

/** Above 15 seats: no online price. */
export const LIBRARY_SEAT_ABOVE_MAX_AR =
  "أكثر من ١٥ مقعداً للمكتبة يكون بعرض سعر. تواصل مع فريق المبيعات من صفحة «تواصل معنا».";

/** The same for a firm on a running bundle: its price does not change with the number; only the online sale stops at 15. */
export const LIBRARY_SEAT_BUNDLE_FIRM_ABOVE_MAX_AR =
  `يصل الشراء الإلكتروني إلى ١٥ مقعداً للمكتب الواحد. لإضافة مقاعد بعدها بسعر ${formatSarAmount(LIBRARY_SEAT_BUNDLE_FIRM_SAR, "ar")} ر.س للمقعد سنوياً قبل الضريبة، تواصل مع فريق المبيعات من صفحة «تواصل معنا».`;

/** The «above 15» sentence of a rate. */
export const librarySeatAboveMaxAr = (rate: LibrarySeatRate): string =>
  rate === "firm_bundle" ? LIBRARY_SEAT_BUNDLE_FIRM_ABOVE_MAX_AR : LIBRARY_SEAT_ABOVE_MAX_AR;

/** What /pricing shows of one firm bundle (track F). Amounts in SAR before VAT. */
export interface FirmBundleCard {
  readonly id: string;
  readonly nameAr: string;
  /** The office plan the order activates: its tier, users and features. */
  readonly officePlanId: "firm-basic" | "firm-enterprise";
  readonly officeUsers: number;
  readonly namedLibrarySeats: number;
  readonly pricesSar: Readonly<Record<Exclude<Cycle, "monthly">, number>>;
  readonly vatAr: string;
  /** LIBRARY_SEAT_INCLUDED_AR's sentence for this bundle's number of seats (OWN16-28: the number, stated). */
  readonly seatsLineAr: string;
  /** Every extra seat's price while the bundle runs (owner v10, 19 Dec 2026: 1,990). */
  readonly extraSeatAr: string;
  readonly checkoutHref: string;
}

/**
 * The owner's seat sentence (owner v10, 19 Dec 2026 — R30 Q12, row 5.14), one
 * per number of seats a bundle brings; his «[أو مقعدَين]» is written in its
 * grammatical form. Every screen that prints it reads it from here. Who may
 * hold a seat, the firm account included, is LIBRARY_SEAT_RULES_AR.
 */
export const LIBRARY_SEAT_INCLUDED_AR: Readonly<Record<1 | 2, string>> = Object.freeze({
  1: "يشمل مقعد مكتبة واحداً باسم محامٍ محدد، لا المكتبة لكل المستخدمين",
  2: "يشمل مقعدَي مكتبة باسم محاميَين محددَين، لا المكتبة لكل المستخدمين",
});

function seatsLineAr(count: number): string {
  if (count === 1 || count === 2) return LIBRARY_SEAT_INCLUDED_AR[count];
  return `يشمل ${namedSeatsAr(count)}، لا المكتبة لكل المستخدمين`;
}

function bundleCard(entry: BookEntry): FirmBundleCard {
  const seats = entry.namedLibrarySeats ?? 0;
  return Object.freeze({
    id: entry.id,
    nameAr: entry.labelAr,
    officePlanId: entry.grantsPlan as "firm-basic" | "firm-enterprise",
    officeUsers: FIRM_PLAN_SEATS[entry.grantsPlan as "firm-basic" | "firm-enterprise"],
    namedLibrarySeats: seats,
    pricesSar: Object.freeze({
      quarterly: entry.prices.quarterly?.sar ?? 0,
      semiannual: entry.prices.semiannual?.sar ?? 0,
      yearly: entry.prices.yearly?.sar ?? 0,
    }),
    vatAr: "قبل ضريبة القيمة المضافة",
    seatsLineAr: seatsLineAr(seats),
    extraSeatAr: `كل مقعد مكتبة إضافي بالاسم أثناء سريان الباقة: ${formatSarAmount(LIBRARY_SEAT_BUNDLE_FIRM_SAR, "ar")} ر.س سنوياً قبل الضريبة`,
    checkoutHref: `/checkout?item=${entry.id}&billing=yearly`,
  });
}

/** The two firm bundle cards, from the price book (never a copied number). */
export function firmBundleCards(): FirmBundleCard[] {
  return FIRM_BUNDLE_IDS.map((id) => bundleCard(PRICE_BOOK[id]));
}

/** The checkout link of `count` extra seats, or of one seat's renewal (the server prices them). */
export function librarySeatsCheckoutHref(count: number, renewSeatId?: string | null): string {
  return `/checkout?item=${LIBRARY_SEAT_ITEM_ID}&billing=yearly&seats=${count}${renewSeatId ? `&renew=${encodeURIComponent(renewSeatId)}` : ""}`;
}

/** The seat screen of each entity's dashboard. */
export const LIBRARY_SEATS_PAGE_BY_ENTITY: Readonly<Record<string, string>> = Object.freeze({
  firm: "/dashboard/firm/library-seats",
  business: "/dashboard/business/library-seats",
  government: "/dashboard/government/library-seats",
  ngo: "/dashboard/ngo/library-seats",
});

/** The seat screen for an entity kind (from the order); the billing page when unknown. */
export function librarySeatsPageFor(entityKind: unknown): string {
  return typeof entityKind === "string" && Object.hasOwn(LIBRARY_SEATS_PAGE_BY_ENTITY, entityKind)
    ? LIBRARY_SEATS_PAGE_BY_ENTITY[entityKind]
    : "/dashboard/billing";
}

/**
 * The notice after an extra-seat order is paid (the notification and the
 * payment result). OWN16-15: a company, government body or association reads
 * the legal-department notice again after paying. A renewal (owner v10, R30 Q9)
 * keeps its holder, so neither «unassigned» nor that notice is said of it; a
 * second payment for a seat already renewed (`refundReview`) added nothing.
 */
export function librarySeatsPaidNoticeAr(input: { count: unknown; receiptNumber: string | null; entityKind: unknown; renewal?: boolean; refundReview?: boolean }): {
  title: string;
  body: string;
  href: string;
} {
  const receipt = input.receiptNumber ? ` رقم الإيصال: ${input.receiptNumber}.` : "";
  if (input.refundReview) {
    return {
      title: "دفعتك قيد المراجعة",
      body: `استلمنا دفعتك مقابل «تجديد مقعد المكتبة القانونية بالاسم — سنوي».${receipt} جُدّد هذا المقعد بدفعة أخرى من قبل، فلم يُضف بهذه الدفعة شيء، وستراجع الإدارة استرداد المبلغ.`,
      href: "/dashboard/billing",
    };
  }
  if (input.renewal) {
    return {
      title: "تم الدفع وجُدّد مقعد المكتبة",
      body: `تم الدفع مقابل «تجديد مقعد المكتبة القانونية بالاسم — سنوي».${receipt} تجد مدته الجديدة وصاحبه في صفحة «مقاعد المكتبة». وإن كان غير مسند فاربطه بصاحبه من الصفحة نفسها.`,
      href: librarySeatsPageFor(input.entityKind),
    };
  }
  const entity = input.entityKind === "firm" ? "" : ` ${LIBRARY_SEAT_ENTITY_NOTICE_AR}`;
  return {
    title: "تم الدفع وأُضيفت مقاعد المكتبة",
    body: `تم الدفع مقابل «${librarySeatsOrderLabelAr(input.count)}».${receipt} المقاعد غير مسندة بعد: اربط كل مقعد بصاحبه من صفحة «مقاعد المكتبة».${entity}`,
    href: librarySeatsPageFor(input.entityKind),
  };
}

/** A firm bundle's line after payment: where its named seat is assigned. */
// Release 30 review M4 (coordinator's ruling, 18 Dec 2026): the firm account may hold it.
export const FIRM_BUNDLE_SEAT_SENTENCE_AR = "مقعد المكتبة بالاسم في باقتك غير مسند بعد: اربطه بحساب المكتب أو بمحامٍ من مكتبك من صفحة «مقاعد المكتبة».";

/** A paid firm bundle's notice with the seat line added (any other order, or one granted nothing: unchanged). */
export function withBundleSeatSentence<T extends { body: string }>(notice: T, itemId: string, alreadyEntitled: boolean): T {
  if (alreadyEntitled || !isFirmBundle(itemId)) return notice;
  return { ...notice, body: `${notice.body} ${FIRM_BUNDLE_SEAT_SENTENCE_AR}` };
}
