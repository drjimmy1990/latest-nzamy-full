/**
 * catalog.ts — what checkout charges, in halalas, derived from the one price
 * book (src/lib/pricing/priceBook.ts), and the VAT quote.
 *
 * Every amount is an integer number of halalas (1 SAR = 100 halalas). The
 * server charges what the book says, never a price sent by the browser. No
 * number lives here: catalog.test.ts holds every item to its book entry.
 *
 * VAT is 15 %, always on top (pricing doc §2 rule 5, answer ٢٥٨ — it replaces
 * the inclusive individuals' plans and the buyer-dependent library of ٢٤٨):
 * the listed price is the net, VAT is added at checkout and on the receipt.
 * Batch l16 (A-01, owner 25 Nov §1.1): only once platform_settings
 * .billing_company holds a valid Saudi VAT number (moyasarConfig
 * .isVatRegistered). Before that the VAT rate is 0 — no VAT is added, quoted
 * or printed (vatPercentFor). Live payments already need the number, so a
 * live charge is unchanged; every server quote passes the rate explicitly
 * (vatCallSites in catalog.test.ts).
 * `VatMode` keeps "inclusive" only because orders paid before ٢٥٨ carry it in
 * payment_orders.vat_mode; nothing sold today is quoted inclusive.
 *
 * Two views of the same items (retire, never delete):
 *   - PAYABLE_ITEMS — RESOLVE: every book entry, retired ones included.
 *     Fulfilment, receipts, labels, refunds and admin views look items up
 *     here, because orders and subscriptions keep pointing at retired ids.
 *   - sellableItem() / quote() — SELL: only what is on sale, in the billings
 *     still sold. Checkout and every buy link go through these.
 *
 * Pure: relative imports only, so `node --test` loads it directly.
 */

import {
  PRICE_BOOK,
  BILLINGS,
  isFounderPlan,
  isOnSale,
  launchPriceOn,
  offeredBillings,
  topupLabelAr,
  type Billing,
  type BookEntry,
  type BookItemKind,
  type LaunchPrice,
  type LibraryPart,
  type LibraryPlanRef,
  type ServerTierLiteral,
} from "../pricing/priceBook.ts";
import { LAWS_OFFER_ITEM_ID, isPaidStage, type LawsOfferPaidStage, type LawsOfferStage } from "../campaigns/lawsOfferStage.ts";

export type { Billing, LibraryPart, LibraryPlanRef, ServerTierLiteral };
export type ItemKind = BookItemKind;
export type VatMode = "exclusive" | "inclusive";

/** Frozen at runtime too: this is the price authority, nothing may patch it. */
export type PayableItem = Readonly<{
  id: string;
  kind: ItemKind;
  labelAr: string;
  /** The name an order of this item was sold under, when it differs from `labelAr` (R3; orderLabelAr). */
  receiptLabelAr?: string;
  /** Halalas before VAT, for the billings SOLD today (retired cycles left out). */
  prices: Readonly<Partial<Record<Billing, number>>>;
  /** Halalas before VAT for every billing the book lists, retired ones included (renewal lookup, admin). */
  listedPrices: Readonly<Partial<Record<Billing, number>>>;
  /** False for a retired or coming-soon entry: resolvable, never sold. */
  onSale: boolean;
  tier?: ServerTierLiteral;
  libraryPlanRef?: LibraryPlanRef;
  libraryDays?: number;
  points?: number;
  pointsValidityMonths?: number;
  /**
   * Batch l14: a plan that also grants a library pass (the ERP + library
   * bundle), per billing — grantPurchase grants it with the plan.
   */
  libraryByBilling?: Readonly<Partial<Record<Billing, LibraryPart>>>;
  /** A founder plan's campaign of seats (owner v9, 16 Dec 2026; priceBook.isFounderPlan). */
  founderCampaign?: string;
  /** The plan row a founder plan's order activates (`ind-ai`, `biz-sm-pro`); grantedPlanId reads it. A firm bundle's too (firm-basic / firm-enterprise). */
  grantsPlan?: string;
  /** Release 30 (owner v9, decision 3): the named library seats a firm bundle's order brings (1 / 2). */
  namedLibrarySeats?: number;
  /** Release 30: the library pass a named seat matches per billing (its library-assistant points). */
  seatLibraryByBilling?: Readonly<Partial<Record<Billing, LibraryPart>>>;
  /**
   * Plans renew automatically (owner ٢٤٦), so only they keep the card. A
   * library pass, a top-up and the founder membership are billed once: false —
   * and so is a founder plan: its price is for the first year only.
   */
  saveCard: boolean;
  /**
   * The `profiles.user_type` values that may buy this item online, or "any".
   * Checkout refuses a buyer outside the list (buyerAllowed).
   */
  buyers: Readonly<string[]> | "any";
  /** The book's launch prices (SAR); quote() charges one only while its campaign runs (owner ٣٠٣). */
  launchPrices?: readonly LaunchPrice[];
  /** l28 Track O: halalas before VAT per paid /laws-offer stage (laws-offer only; quoteLawsOffer). */
  stagePrices?: Readonly<Record<LawsOfferPaidStage, number>>;
}>;

export const VAT_PERCENT = 15;

/**
 * l16 (A-01): the VAT rate a quote uses — 15 once the VAT number is saved,
 * 0 before it (never «0 % VAT» on a document: a rate of 0 means no VAT line).
 */
export function vatPercentFor(vatRegistered: boolean): number {
  return vatRegistered === true ? VAT_PERCENT : 0;
}

const SAR = 100;

function toPayable(entry: BookEntry): PayableItem {
  const sold = new Set<Billing>(offeredBillings(entry));
  const prices: Partial<Record<Billing, number>> = {};
  const listedPrices: Partial<Record<Billing, number>> = {};
  for (const b of BILLINGS) {
    const p = Object.hasOwn(entry.prices, b) ? entry.prices[b] : undefined;
    if (!p) continue;
    listedPrices[b] = p.sar * SAR;
    if (sold.has(b)) prices[b] = p.sar * SAR;
  }
  const item: PayableItem = {
    id: entry.id,
    kind: entry.kind,
    labelAr: entry.labelAr,
    ...(entry.receiptLabelAr ? { receiptLabelAr: entry.receiptLabelAr } : {}),
    prices: Object.freeze(prices),
    listedPrices: Object.freeze(listedPrices),
    onSale: isOnSale(entry),
    ...(entry.tier ? { tier: entry.tier } : {}),
    ...(entry.libraryPlanRef ? { libraryPlanRef: entry.libraryPlanRef } : {}),
    ...(entry.libraryDays !== undefined ? { libraryDays: entry.libraryDays } : {}),
    ...(entry.points !== undefined ? { points: entry.points } : {}),
    ...(entry.pointsValidityMonths !== undefined ? { pointsValidityMonths: entry.pointsValidityMonths } : {}),
    ...(entry.libraryByCycle ? { libraryByBilling: entry.libraryByCycle } : {}),
    ...(entry.founderCampaign ? { founderCampaign: entry.founderCampaign } : {}),
    ...(entry.grantsPlan ? { grantsPlan: entry.grantsPlan } : {}),
    ...(entry.namedLibrarySeats ? { namedLibrarySeats: entry.namedLibrarySeats } : {}),
    ...(entry.seatLibraryByCycle ? { seatLibraryByBilling: entry.seatLibraryByCycle } : {}),
    saveCard: entry.kind === "plan" && !isFounderPlan(entry), // never for "membership": billed once, no auto-renew
    buyers: entry.buyers === "any" ? "any" : Object.freeze([...entry.buyers]),
    ...(entry.launchPrices ? { launchPrices: entry.launchPrices } : {}),
    ...(entry.stagePrices
      ? { stagePrices: Object.freeze({ paid150: entry.stagePrices.paid150 * SAR, paid300: entry.stagePrices.paid300 * SAR }) }
      : {}),
  };
  return Object.freeze(item);
}

/** The halala catalogue of a book (tests build one from a fixture book). */
export function buildCatalog(book: Readonly<Record<string, BookEntry>>): Readonly<Record<string, PayableItem>> {
  const out: Record<string, PayableItem> = {};
  for (const [id, entry] of Object.entries(book)) out[id] = toPayable(entry);
  return Object.freeze(out);
}

/** RESOLVE: every item the book knows, retired ones included. */
export const PAYABLE_ITEMS: Readonly<Record<string, PayableItem>> = buildCatalog(PRICE_BOOK);

/** The item for an id, retired included, or undefined (never an inherited key). */
export function resolveItem(
  id: string,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): PayableItem | undefined {
  return Object.hasOwn(catalog, id) ? catalog[id] : undefined;
}

/**
 * The name an existing ORDER of `itemId` shows (receipts, order lists, the
 * payment result): the name it was sold under when the book keeps one
 * (ruling R3), else today's label; undefined for an id the book never had.
 */
export function orderLabelAr(
  itemId: string,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): string | undefined {
  const item = resolveItem(itemId, catalog);
  return item ? (item.receiptLabelAr ?? item.labelAr) : undefined;
}

/**
 * Task F fix round 1: a top-up order's label from the points its lot ACTUALLY
 * credited (points_lots.points_total for the order), so a top-up bought before
 * owner ٤٢٢ keeps «شحن ١٬٠٠٠ — ١٬٢٥٠ نقطة (منها ٢٥٠ نقطة مكافأة)» rather than
 * today's grant. Any other item, or no credited count (lot not read, not yet
 * granted, a bad value): orderLabelAr.
 */
export function orderLabelWithPointsAr(
  itemId: string,
  creditedPoints: unknown,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): string | undefined {
  const entry = Object.hasOwn(PRICE_BOOK, itemId) ? PRICE_BOOK[itemId] : undefined;
  if (
    entry?.kind === "topup" &&
    typeof creditedPoints === "number" &&
    Number.isSafeInteger(creditedPoints) &&
    creditedPoints > 0
  ) {
    return topupLabelAr({ ...entry, points: creditedPoints });
  }
  return orderLabelAr(itemId, catalog);
}

/** The `subscription_plans` id an order of this plan activates: its own, or the one a founder plan names. */
export function grantedPlanId(item: Pick<PayableItem, "id" | "grantsPlan">): string {
  return item.grantsPlan ?? item.id;
}

/** SELL: the item for an id only while it is on sale, or undefined. */
export function sellableItem(
  id: string,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): PayableItem | undefined {
  const item = resolveItem(id, catalog);
  return item && item.onSale ? item : undefined;
}

export type QuoteResult =
  | {
      ok: true;
      item: PayableItem;
      vatMode: VatMode;
      netHalalas: number;
      vatHalalas: number;
      totalHalalas: number;
      /** Set while a launch price runs: `netHalalas` is the launch price, `listNetHalalas` the listed one. */
      launch: { campaignId: string; listNetHalalas: number; endsOn: string } | null;
    }
  | { ok: false; error: "unknown_item" | "not_for_sale" | "billing_not_offered" };

/**
 * The price of selling `itemId` in `billing` now: VAT-exclusive, 15 % on top.
 * A retired or coming-soon item, or a RETIRED cycle of an item still on sale
 * (listed, no longer sold — lawyer-pro monthly), is `not_for_sale` (checkout
 * 410); a billing the book never listed for it is `billing_not_offered` (400).
 *
 * `now` is the REQUEST's time (owner ٣٠٣): while a launch campaign runs that
 * day in Riyadh, the item's launch price is charged instead of the listed
 * one. Checkout and the coupon preview always pass it; without it the listed
 * price is quoted (quoteCallSites in catalog.test.ts keeps both call sites
 * passing one).
 */
export function quote(
  itemId: string,
  billing: Billing,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
  now?: Date,
  /** l16 (A-01): vatPercentFor(registered) — 15 or 0; anything else is 15. */
  vatPercent: number = VAT_PERCENT,
): QuoteResult {
  const item = resolveItem(itemId, catalog);
  if (!item) return { ok: false, error: "unknown_item" };
  if (!item.onSale) return { ok: false, error: "not_for_sale" };
  const netHalalas = Object.hasOwn(item.prices, billing) ? item.prices[billing] : undefined;
  if (netHalalas === undefined) {
    const listed = Object.hasOwn(item.listedPrices, billing);
    return { ok: false, error: listed ? "not_for_sale" : "billing_not_offered" };
  }
  const lp = now ? launchPriceOn(item.launchPrices, netHalalas / SAR, billing, now) : null;
  const charged = lp ? lp.sar * SAR : netHalalas;
  const vatHalalas = Math.round((charged * (vatPercent === 0 ? 0 : VAT_PERCENT)) / 100);
  return {
    ok: true,
    item,
    vatMode: "exclusive",
    netHalalas: charged,
    vatHalalas,
    totalHalalas: charged + vatHalalas,
    launch: lp ? { campaignId: lp.campaignId, listNetHalalas: netHalalas, endsOn: lp.endsOn } : null,
  };
}

/**
 * l28 Track O: the price of the /laws-offer welcome month in `stage` — the
 * stage the SERVER read for this request (laws_offer_paid_check), never one
 * sent by the browser: 150 / 300 SAR before VAT, VAT on top by the same rule
 * as quote() (15 %, or 0 before the VAT number is saved). Billed once, no
 * launch price. In `free` (the LAWYER30 coupon) and `legacy` it is not for
 * sale. The generic quote() refuses the item (no listed billing).
 */
export function quoteLawsOffer(
  stage: LawsOfferStage,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
  vatPercent: number = VAT_PERCENT,
): QuoteResult {
  const item = resolveItem(LAWS_OFFER_ITEM_ID, catalog);
  if (!item || !item.stagePrices) return { ok: false, error: "unknown_item" };
  if (!isPaidStage(stage)) return { ok: false, error: "not_for_sale" };
  const net = item.stagePrices[stage];
  const vatHalalas = Math.round((net * (vatPercent === 0 ? 0 : VAT_PERCENT)) / 100);
  return { ok: true, item, vatMode: "exclusive", netHalalas: net, vatHalalas, totalHalalas: net + vatHalalas, launch: null };
}

/**
 * True when an account of `userType` may buy `item` online. "any" items
 * (library, top-ups) are open to every signed-in account; a plan only to its
 * listed audience. An unknown or missing user type buys only "any" items.
 */
export function buyerAllowed(item: Pick<PayableItem, "buyers">, userType: string | null | undefined): boolean {
  if (item.buyers === "any") return true;
  return typeof userType === "string" && item.buyers.includes(userType);
}

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function toArabicDigits(latin: string): string {
  return latin.replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)]);
}

/**
 * Halalas as Arabic text: 45885 → «٤٥٨٫٨٥ ر.س», 39900 → «٣٩٩ ر.س»,
 * 399000 → «٣٬٩٩٠ ر.س». Built by hand rather than with Intl, whose Arabic
 * output (bidi marks, separators) varies between ICU versions.
 *
 * Money is a non-negative integer of halalas; anything else is a bug upstream,
 * so it throws a RangeError rather than rounding it away.
 */
export function formatHalalas(h: number): string {
  if (!Number.isSafeInteger(h) || h < 0) {
    throw new RangeError(`formatHalalas: expected a non-negative integer of halalas, got ${h}`);
  }
  const sar = Math.floor(h / SAR);
  const halalas = h % SAR;
  const grouped = String(sar).replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
  const fraction = halalas === 0 ? "" : `٫${String(halalas).padStart(2, "0")}`;
  return `${toArabicDigits(grouped + fraction)} ر.س`;
}
