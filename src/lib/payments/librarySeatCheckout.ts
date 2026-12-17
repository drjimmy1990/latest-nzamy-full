/**
 * librarySeatCheckout.ts — the checkout half of the named library seats
 * (release 30, track B; owner v9, 16 Dec 2026: decision 3, file 08, OWN16-15).
 *
 *   - extra seats (`library-seats`, kind "seats"): priced HERE from the
 *     positions the entity holds (library_seats_held) and the count the
 *     browser sent — never a price from the browser. Yearly only, no coupon,
 *     no founder discount (file 10 lists the ladder at face value).
 *   - firm bundles (`firm-bundle-5` / `-15`): an office plan with 1 / 2 named
 *     seats; priced as a plan, but the firm's profile must exist and the order
 *     carries its seat count.
 *   Both orders freeze metadata.library_seats and are reserved under the
 *   entity's lock (library_seat_reserve, 20270119_60) before any intent, so two
 *   orders opened at once never take the same position.
 *
 * Until 20270119_60 runs the functions are missing: the checkout answers «not
 * available yet» (503) and writes nothing — nothing is sold that cannot be made.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { PAYABLE_ITEMS, resolveItem, VAT_PERCENT, type PayableItem, type QuoteResult } from "./catalog.ts";
import {
  FIRM_BUNDLE_SEAT_SENTENCE_AR,
  LIBRARY_SEAT_ABOVE_MAX_AR,
  LIBRARY_SEAT_ENTITY_NOTICE_AR,
  LIBRARY_SEAT_ITEM_ID,
  LIBRARY_SEAT_TERM_MONTHS,
  firmBundleCards,
  librarySeatsOrderLabelAr,
  librarySeatsQuote,
} from "../pricing/librarySeats.ts";
import { formatSarAmount } from "../pricing/priceBook.ts";

export const LIBRARY_SEATS_NO_COUPON_AR = "لا تُطبَّق القسائم على مقاعد المكتبة بالاسم";
export const LIBRARY_SEATS_NO_ENTITY_AR = "أكمل ملف الجهة أولاً من لوحة التحكم، ثم اشترِ مقاعد المكتبة لها";
export const LIBRARY_SEATS_UNAVAILABLE_AR = "شراء مقاعد المكتبة بالاسم غير متاح بعد، حاول لاحقاً";
export const LIBRARY_SEATS_PENDING_AR = "لدى الجهة طلب مقاعد قيد الدفع. أكمله أو انتظر انتهاء مهلته، ثم أعد المحاولة";
export const LIBRARY_SEATS_CHANGED_AR = "تغيّر عدد مقاعد الجهة منذ عرض السعر. أعد تحميل الصفحة لترى السعر الصحيح";
export const LIBRARY_SEATS_BAD_COUNT_AR = "اختر عدد المقاعد من ١ إلى ١٥";
/** The checkout page could not read the entity or its seats: no figure is shown. */
export const LIBRARY_SEATS_READ_FAILED_AR = "تعذّر حساب سعر المقاعد الآن، حاول مرة أخرى بعد قليل";
export const LIBRARY_SEATS_FREE_REFUSED_AR = "لا تُفعَّل هذه الباقة مجاناً: مقاعد المكتبة بالاسم تحتاج طلباً مدفوعاً";

const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);

export type SeatEntity = { kind: "firm" | "business" | "government" | "ngo"; id: string };
const ENTITY_KINDS: ReadonlySet<string> = new Set(["firm", "business", "government", "ngo"]);

/** True for the items whose order makes named seats (extra seats, the firm bundles). */
export function itemMakesSeats(item: Pick<PayableItem, "kind" | "namedLibrarySeats"> | null | undefined): boolean {
  return !!item && (item.kind === "seats" || (typeof item.namedLibrarySeats === "number" && item.namedLibrarySeats > 0));
}

type SeatQuoteOk = Extract<QuoteResult, { ok: true }>;

/**
 * The extra-seat order's price: positions held+1 … held+count on the ladder,
 * in halalas, VAT on top as quote() adds it. Never through the generic quote
 * (the book lists no price for `library-seats`).
 */
export function quoteLibrarySeatsOrder(
  held: number,
  count: unknown,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
  vatPercent: number = VAT_PERCENT,
):
  | { ok: true; quote: SeatQuoteOk; firstPosition: number; lastPosition: number; count: number; lines: Array<{ position: number; sar: number }> }
  | { ok: false; reason: "bad_count" | "above_online_max" | "unknown_item" } {
  const item = resolveItem(LIBRARY_SEAT_ITEM_ID, catalog);
  if (!item || item.kind !== "seats") return { ok: false, reason: "unknown_item" };
  const n = typeof count === "number" ? count : Number.NaN;
  const ladder = librarySeatsQuote(held, n);
  if (!ladder.ok) return { ok: false, reason: ladder.reason };
  const net = ladder.totalSar * 100;
  const vat = Math.round((net * (vatPercent === 0 ? 0 : VAT_PERCENT)) / 100);
  return {
    ok: true,
    quote: { ok: true, item, vatMode: "exclusive", netHalalas: net, vatHalalas: vat, totalHalalas: net + vat, launch: null },
    firstPosition: ladder.firstPosition,
    lastPosition: ladder.lastPosition,
    count: n,
    lines: ladder.lines,
  };
}

/** The refusal for a library_seat_reserve answer; null when reserved. */
export function seatReserveRefusal(answer: unknown): { status: 409 | 503; error: string } | null {
  if (answer === "reserved") return null;
  if (answer === "pending") return { status: 409, error: LIBRARY_SEATS_PENDING_AR };
  if (answer === "changed") return { status: 409, error: LIBRARY_SEATS_CHANGED_AR };
  if (answer === "above_limit") return { status: 409, error: LIBRARY_SEAT_ABOVE_MAX_AR };
  return { status: 503, error: LIBRARY_SEATS_UNAVAILABLE_AR };
}

/** The intent's / receipt's name of a seat order. */
export function seatOrderLabelAr(item: Pick<PayableItem, "kind" | "labelAr">, count: number | null): string {
  return item.kind === "seats" ? librarySeatsOrderLabelAr(count) : item.labelAr;
}

/**
 * The entity the buyer OWNS (library_seat_entity_of). `missing` = the SQL has
 * not run; `failed` = any other error (both: nothing is sold). Never throws.
 */
export async function readSeatEntity(
  admin: SupabaseClient,
  userId: string,
): Promise<{ ok: true; entity: SeatEntity | null } | { ok: false; missing: boolean }> {
  try {
    const { data, error } = await admin.rpc("library_seat_entity_of", { p_owner: userId });
    if (error) {
      if (MISSING_FUNCTION.has(error.code ?? "")) return { ok: false, missing: true };
      console.error("[payments/seats] reading the buyer's entity failed:", error.code);
      return { ok: false, missing: false };
    }
    const row = (Array.isArray(data) ? data[0] : data) as { entity_kind?: unknown; entity_id?: unknown } | null | undefined;
    if (!row) return { ok: true, entity: null };
    if (typeof row.entity_kind !== "string" || !ENTITY_KINDS.has(row.entity_kind) || typeof row.entity_id !== "string" || !row.entity_id) {
      console.error("[payments/seats] library_seat_entity_of gave an odd row");
      return { ok: false, missing: false };
    }
    return { ok: true, entity: { kind: row.entity_kind as SeatEntity["kind"], id: row.entity_id } };
  } catch (err) {
    console.error("[payments/seats] reading the buyer's entity threw:", err instanceof Error ? err.message : "unknown");
    return { ok: false, missing: false };
  }
}

/** The positions the entity holds (library_seats_held), or null on any failure. Never throws. */
export async function readSeatsHeld(admin: SupabaseClient, entity: SeatEntity): Promise<number | null> {
  try {
    const { data, error } = await admin.rpc("library_seats_held", { p_kind: entity.kind, p_entity: entity.id });
    if (error) {
      console.error("[payments/seats] reading the held seats failed:", error.code);
      return null;
    }
    const n = typeof data === "number" ? data : typeof data === "string" ? Number(data) : Number.NaN;
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  } catch (err) {
    console.error("[payments/seats] reading the held seats threw:", err instanceof Error ? err.message : "unknown");
    return null;
  }
}

/** library_seat_reserve for the order; the refusal or null. A failed call is a refusal (503). Never throws. */
export async function reserveSeatPositions(admin: SupabaseClient, orderId: string): Promise<{ status: 409 | 503; error: string } | null> {
  try {
    const { data, error } = await admin.rpc("library_seat_reserve", { p_order: orderId });
    if (error) {
      console.error("[payments/seats] library_seat_reserve failed:", orderId, error.code);
      return { status: 503, error: LIBRARY_SEATS_UNAVAILABLE_AR };
    }
    const refusal = seatReserveRefusal(data);
    if (refusal && refusal.status === 503) console.error("[payments/seats] library_seat_reserve answered:", orderId, String(data).slice(0, 40));
    return refusal;
  } catch (err) {
    console.error("[payments/seats] library_seat_reserve threw:", orderId, err instanceof Error ? err.message : "unknown");
    return { status: 503, error: LIBRARY_SEATS_UNAVAILABLE_AR };
  }
}

/** The seat count of the checkout link (`&seats=`): a whole number 1..99 as typed, else null. */
export function parseSeatCountQuery(raw: string | readonly string[] | undefined): number | null {
  if (typeof raw !== "string" || !/^[1-9][0-9]?$/.test(raw)) return null;
  return Number(raw);
}

const SEAT_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const seatNumberAr = (n: number) => String(n).replace(/\d/g, (d) => SEAT_DIGITS[Number(d)]);
const OFFICE_CYCLE_AR: Readonly<Record<string, string>> = { quarterly: "٣ أشهر", semiannual: "٦ أشهر", yearly: "سنة" };

/**
 * What a seat or bundle checkout says before paying (release 30, track B):
 *   - extra seats: each position's price, 12 months from the payment, bought
 *     unassigned; OWN16-15: a company, government body or association reads
 *     the legal-department notice here and again after paying;
 *   - a firm bundle: its office plan and users, the number of named seats
 *     (never «the library for everyone»), the seat's period, the next seat.
 * Any other item: nothing.
 */
export function librarySeatCheckoutNotes(
  item: Pick<PayableItem, "id" | "kind" | "namedLibrarySeats">,
  ctx: { billing: string; entityKind?: string | null; lines?: ReadonlyArray<{ position: number; sar: number }> },
): string[] {
  if (item.kind === "seats") {
    const notes = (ctx.lines ?? []).map((l) => `المقعد رقم ${seatNumberAr(l.position)}: ${formatSarAmount(l.sar, "ar")} ر.س قبل الضريبة`);
    notes.push(`مدة كل مقعد ${seatNumberAr(LIBRARY_SEAT_TERM_MONTHS)} شهراً من تاريخ الدفع`);
    notes.push("تُشترى المقاعد غير مسندة، ثم تربط كل مقعد بصاحبه من صفحة «مقاعد المكتبة»");
    if (ctx.entityKind && ctx.entityKind !== "firm") notes.push(LIBRARY_SEAT_ENTITY_NOTICE_AR);
    return notes;
  }
  if (!item.namedLibrarySeats) return [];
  const card = firmBundleCards().find((c) => c.id === item.id);
  if (!card) return [];
  return [
    `إدارة المكتب لمدة ${OFFICE_CYCLE_AR[ctx.billing] ?? "الدورة المختارة"}، حتى ${seatNumberAr(card.officeUsers)} ${card.officeUsers <= 10 ? "مستخدمين" : "مستخدماً"}`,
    card.seatsLineAr,
    "مدة المقعد مدة الباقة نفسها",
    FIRM_BUNDLE_SEAT_SENTENCE_AR,
    card.extraSeatAr,
  ];
}
