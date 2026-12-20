/**
 * librarySeatRenewal.ts — renewing an extra library seat (release 33, track A;
 * owner v10, 19 Dec 2026, R30 Q9: «تثبيت سعر المقعد الإضافي عند تجديده»).
 *
 * The browser names the seat and nothing else. The database says whether it is
 * due (60 days before its last day to 30 after) and what it was bought at
 * (library_seat_renewals, 20270122_11); the order names it
 * (metadata.library_seats.renews_seat_id), library_seat_reserve checks it again
 * under the entity's lock, and library_seat_fulfil makes the next twelve months
 * from the day the seat ends, for the same holder.
 *
 * The price is the one the seat was bought at. A firm whose bundle runs now pays
 * 1,990 for EVERY extra seat (owner v10, R30 Q13): its renewal is never dearer.
 * That lower year does not become the seat's price: the order keeps the bought one
 * beside it (kept_sar) and the next renewal starts from it again.
 *
 * Until 20270122_11 runs the function is missing: no renewal is offered, and a
 * renewal link answers «not available yet». Relative imports only.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PAYABLE_ITEMS, VAT_PERCENT, resolveItem, type PayableItem, type QuoteResult } from "./catalog.ts";
import { parseRenewSeatId } from "./checkoutRules.ts";
import { LIBRARY_SEAT_BUNDLE_FIRM_SAR, LIBRARY_SEAT_ITEM_ID } from "../pricing/librarySeats.ts";

export const SEAT_RENEWAL_UNAVAILABLE_AR = "تجديد مقعد المكتبة غير متاح بعد، حاول لاحقاً";
export const SEATS_PAGE_LABEL_AR = "مقاعد المكتبة";
export const SEAT_RENEWAL_BAD_LINK_AR = "رابط تجديد المقعد غير صحيح. افتح صفحة «مقاعد المكتبة» واختر المقعد منها";
export const SEAT_RENEWAL_CHANGED_AR = "تغيّرت حالة هذا المقعد منذ عرض السعر. افتح صفحة «مقاعد المكتبة» لترى حالته";

const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);

/** The day as the seats screen prints it: Riyadh, Arabic digits. */
export function seatDayAr(iso: string): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-arab", { dateStyle: "long", timeZone: "Asia/Riyadh" }).format(new Date(t)) : "—";
}

const REFUSALS_AR: Readonly<Record<string, string>> = Object.freeze({
  bundle: "هذا المقعد من باقة المكتب، ويتجدد مع تجديدها",
  renewed: "سبق تجديد هذا المقعد، ومدته الجديدة ظاهرة في صفحة «مقاعد المكتبة»",
  too_late: "انتهت مهلة تجديد هذا المقعد، وهي ٣٠ يوماً بعد نهايته. يمكنك شراء مقعد جديد من صفحة «مقاعد المكتبة»",
  no_price: "تعذّر تحديد السعر الذي اشتُري به هذا المقعد. تواصل معنا لتجديده",
});
const NOT_FOUND_AR = "لم نجد في جهتك مقعداً إضافياً يقبل التجديد بهذا الرابط. افتح صفحة «مقاعد المكتبة»";

export interface SeatRenewal {
  seatId: string;
  state: string;
  position: number;
  /** Whole riyals before VAT, as bought; null when its order does not say. */
  keptSar: number | null;
  endsAt: string;
  opensOn: string;
  closesOn: string;
}

/** `&renew=` of a checkout link: absent → null, not a seat id → "bad". */
export function parseRenewSeatQuery(raw: string | readonly string[] | undefined): string | null | "bad" {
  if (raw === undefined) return null;
  return parseRenewSeatId(raw);
}

function parseRow(v: unknown): SeatRenewal | null {
  const r = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  if (typeof r.seat_id !== "string" || typeof r.state !== "string" || typeof r.ends_at !== "string") return null;
  if (typeof r.position !== "number" || !Number.isSafeInteger(r.position) || r.position < 1) return null;
  const sar = r.price_sar;
  return {
    seatId: r.seat_id, state: r.state, position: r.position,
    keptSar: typeof sar === "number" && Number.isSafeInteger(sar) && sar > 0 ? sar : null,
    endsAt: r.ends_at, opensOn: String(r.opens_on ?? ""), closesOn: String(r.closes_on ?? ""),
  };
}

/** The entity's extra seats and whether each may be renewed. `missing` = the SQL has not run. Never throws. */
export async function readSeatRenewals(
  admin: SupabaseClient,
  entity: { kind: string; id: string },
): Promise<{ ok: true; seats: SeatRenewal[] } | { ok: false; missing: boolean }> {
  try {
    const { data, error } = await admin.rpc("library_seat_renewals", { p_kind: entity.kind, p_entity: entity.id });
    if (error) {
      if (MISSING_FUNCTION.has(error.code ?? "")) return { ok: false, missing: true };
      console.error("[payments/seats] reading the seats to renew failed:", error.code);
      return { ok: false, missing: false };
    }
    const seats = Array.isArray(data) ? data.map(parseRow) : null;
    if (!seats || seats.includes(null)) {
      console.error("[payments/seats] library_seat_renewals gave an odd answer");
      return { ok: false, missing: false };
    }
    return { ok: true, seats: seats as SeatRenewal[] };
  } catch (err) {
    console.error("[payments/seats] reading the seats to renew threw:", err instanceof Error ? err.message : "unknown");
    return { ok: false, missing: false };
  }
}

/** What a due seat's renewal costs now (SAR before VAT); null when it is not due or its price is not known. */
export function seatRenewalPriceSar(seat: SeatRenewal, onBundle: boolean): number | null {
  if (seat.state !== "due" || seat.keptSar === null) return null;
  return onBundle ? Math.min(seat.keptSar, LIBRARY_SEAT_BUNDLE_FIRM_SAR) : seat.keptSar;
}

export function seatRenewalRefusalAr(seat: SeatRenewal | undefined): string {
  if (!seat) return NOT_FOUND_AR;
  if (seat.state === "too_early") return `يُفتح تجديد هذا المقعد قبل نهايته بـ٦٠ يوماً، من ${seatDayAr(seat.opensOn)}`;
  if (seat.state === "due") return REFUSALS_AR.no_price;
  return Object.hasOwn(REFUSALS_AR, seat.state) ? REFUSALS_AR[seat.state] : NOT_FOUND_AR;
}

export interface SeatRenewalQuote {
  ok: true;
  quote: Extract<QuoteResult, { ok: true }>;
  firstPosition: number;
  lastPosition: number;
  count: number;
  lines: Array<{ position: number; sar: number }>;
  endsAt: string;
  /** The running bundle's 1,990 instead of a higher price the seat was bought at. */
  lowered: boolean;
  /** Beside the fields every seat order freezes in metadata.library_seats. */
  meta: { renews_seat_id: string; rate?: "firm_bundle"; kept_sar?: number };
}

/** One seat's renewal as an order is priced (halalas, VAT on top as quoteLibrarySeatsOrder adds it), or the refusal. */
export function quoteSeatRenewal(
  seats: readonly SeatRenewal[],
  seatId: string,
  ctx: { onBundle: boolean; vatPercent?: number; catalog?: Readonly<Record<string, PayableItem>> },
): SeatRenewalQuote | { ok: false; error: string } {
  const seat = seats.find((s) => s.seatId.toLowerCase() === seatId.toLowerCase());
  const sar = seat ? seatRenewalPriceSar(seat, ctx.onBundle) : null;
  const item = resolveItem(LIBRARY_SEAT_ITEM_ID, ctx.catalog ?? PAYABLE_ITEMS);
  if (!seat || sar === null || !item) return { ok: false, error: seatRenewalRefusalAr(seat) };
  const lowered = sar !== seat.keptSar;
  const net = sar * 100;
  const vat = Math.round((net * (ctx.vatPercent === 0 ? 0 : VAT_PERCENT)) / 100);
  return {
    ok: true,
    quote: { ok: true, item, vatMode: "exclusive", netHalalas: net, vatHalalas: vat, totalHalalas: net + vat, launch: null },
    firstPosition: seat.position, lastPosition: seat.position, count: 1, lines: [{ position: seat.position, sar }],
    endsAt: seat.endsAt, lowered,
    meta: { renews_seat_id: seat.seatId, ...(lowered ? { rate: "firm_bundle" as const, kept_sar: seat.keptSar as number } : {}) },
  };
}
