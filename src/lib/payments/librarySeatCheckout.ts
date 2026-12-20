/**
 * librarySeatCheckout.ts — the checkout half of the named library seats
 * (release 30, track B; owner v9, 16 Dec 2026: decision 3, file 08, OWN16-15).
 *
 *   - extra seats (`library-seats`, kind "seats"): priced HERE from the
 *     positions the entity holds (library_seats_held) and the count the
 *     browser sent — never a price from the browser. Yearly only, no coupon,
 *     no founder discount (file 10 lists the ladder at face value). A law firm
 *     on a running bundle pays 1,990 a seat (owner v10, 19 Dec 2026), everyone
 *     else the ladder: readFirmOnRunningBundle is the one answer the checkout
 *     page, the order and the seat screen use.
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
  LIBRARY_SEAT_ENTITY_NOTICE_AR,
  LIBRARY_SEAT_ITEM_ID,
  LIBRARY_SEAT_TERM_MONTHS,
  firmBundleCards,
  librarySeatAboveMaxAr,
  librarySeatsOrderLabelAr,
  librarySeatsQuote,
  type LibrarySeatRate,
} from "../pricing/librarySeats.ts";
import { formatSarAmount } from "../pricing/priceBook.ts";
import { SEAT_RENEWAL_CHANGED_AR, seatDayAr } from "./librarySeatRenewal.ts";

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
 * The extra-seat order's price: positions held+1 … held+count at `rate` (the
 * ladder unless readFirmOnRunningBundle said true), in halalas, VAT on top as
 * quote() adds it. Never through the generic quote (the book lists no price
 * for `library-seats`).
 */
export function quoteLibrarySeatsOrder(
  held: number,
  count: unknown,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
  vatPercent: number = VAT_PERCENT,
  rate: LibrarySeatRate = "ladder",
):
  | { ok: true; quote: SeatQuoteOk; firstPosition: number; lastPosition: number; count: number; lines: Array<{ position: number; sar: number }> }
  | { ok: false; reason: "bad_count" | "above_online_max" | "unknown_item" } {
  const item = resolveItem(LIBRARY_SEAT_ITEM_ID, catalog);
  if (!item || item.kind !== "seats") return { ok: false, reason: "unknown_item" };
  const n = typeof count === "number" ? count : Number.NaN;
  const ladder = librarySeatsQuote(held, n, rate);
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

/** The refusal for a library_seat_reserve answer; null when reserved. `rate` = the price the order was made at. */
export function seatReserveRefusal(answer: unknown, rate: LibrarySeatRate = "ladder"): { status: 409 | 503; error: string } | null {
  if (answer === "reserved") return null;
  if (answer === "pending") return { status: 409, error: LIBRARY_SEATS_PENDING_AR };
  if (answer === "changed") return { status: 409, error: LIBRARY_SEATS_CHANGED_AR };
  if (answer === "above_limit") return { status: 409, error: librarySeatAboveMaxAr(rate) };
  // release 33: the seat a renewal names is no longer due (20270122_11)
  if (answer === "not_renewable") return { status: 409, error: SEAT_RENEWAL_CHANGED_AR };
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

/**
 * Owner v10 (19 Dec 2026, R30 Q13 / OWN18-02): whether the entity is a law
 * firm on a RUNNING bundle — the one answer behind the 1,990 seat. It is read
 * from the firm's own library_seats rows (source 'bundle', open, started, not
 * ended) whose order is paid: a subscription row names the office plan only
 * and cannot tell. A refunded order, and a test-mode order outside a test-mode
 * checkout, do not count (library_seats_held's own rule).
 *   true  → every extra seat at 1,990;
 *   false → the ladder (any entity that is not a firm: nothing is read);
 *   null  → a read failed: no price at all, «try again» — the buyer may be
 *           owed the lower one. Never throws.
 */
export async function readFirmOnRunningBundle(
  admin: SupabaseClient,
  entity: { kind: string; id: string },
  ctx: { testMode: boolean; now?: Date },
): Promise<boolean | null> {
  if (entity.kind !== "firm") return false;
  const at = (ctx.now ?? new Date()).toISOString();
  try {
    const seats = await admin
      .from("library_seats")
      .select("order_id, starts_at")
      .eq("entity_kind", "firm")
      .eq("entity_id", entity.id)
      .eq("source", "bundle")
      .is("closed_at", null)
      .gt("ends_at", at);
    if (seats.error || !Array.isArray(seats.data)) {
      console.error("[payments/seats] reading the firm's bundle seats failed:", seats.error?.code ?? "shape");
      return null;
    }
    const nowMs = Date.parse(at);
    const ids = (seats.data as Array<{ order_id?: unknown; starts_at?: unknown }>)
      .filter((s) => typeof s.starts_at === "string" && Date.parse(s.starts_at) <= nowMs && typeof s.order_id === "string")
      .map((s) => s.order_id as string);
    if (ids.length === 0) return false;
    const orders = await admin.from("payment_orders").select("id, status, live, metadata").in("id", [...new Set(ids)]);
    if (orders.error || !Array.isArray(orders.data)) {
      console.error("[payments/seats] reading the bundle's order failed:", orders.error?.code ?? "shape");
      return null;
    }
    return (orders.data as Array<{ status?: unknown; live?: unknown; metadata?: { gateway_mode?: unknown } | null }>).some(
      (o) => o.status === "paid" && (ctx.testMode || !(o.live === false || o.metadata?.gateway_mode === "test")),
    );
  } catch (err) {
    console.error("[payments/seats] reading the firm's bundle threw:", err instanceof Error ? err.message : "unknown");
    return null;
  }
}

/** library_seat_reserve for the order; the refusal or null. A failed call is a refusal (503). Never throws. */
export async function reserveSeatPositions(admin: SupabaseClient, orderId: string, rate: LibrarySeatRate): Promise<{ status: 409 | 503; error: string } | null> {
  try {
    const { data, error } = await admin.rpc("library_seat_reserve", { p_order: orderId });
    if (error) {
      console.error("[payments/seats] library_seat_reserve failed:", orderId, error.code);
      return { status: 503, error: LIBRARY_SEATS_UNAVAILABLE_AR };
    }
    const refusal = seatReserveRefusal(data, rate);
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
 *     (never «the library for everyone»), the seat's period, an extra seat's
 *     price while the bundle runs;
 *   - a renewed extra seat (owner v10, R30 Q9): its price and why, the day its
 *     next year starts, its holder stays.
 * Any other item: nothing.
 */
export function librarySeatCheckoutNotes(
  item: Pick<PayableItem, "id" | "kind" | "namedLibrarySeats">,
  ctx: { billing: string; entityKind?: string | null; lines?: ReadonlyArray<{ position: number; sar: number }>; renewal?: { endsAt: string; lowered: boolean } | null },
): string[] {
  if (item.kind === "seats" && ctx.renewal) {
    const why = ctx.renewal.lowered ? "سعر المقعد الإضافي لمكتب باقته سارية، وإن جُدّد بعد انتهاء الباقة عاد إلى السعر الذي اشتُري به" : "السعر الذي اشتُري به المقعد";
    return [
      ...(ctx.lines ?? []).map((l) => `تجديد المقعد رقم ${seatNumberAr(l.position)}: ${formatSarAmount(l.sar, "ar")} ر.س قبل الضريبة، وهو ${why}`),
      `المدة الجديدة ${seatNumberAr(LIBRARY_SEAT_TERM_MONTHS)} شهراً، تبدأ يوم انتهاء مدته (${seatDayAr(ctx.renewal.endsAt)}). وإن انتهت مدته قبل الدفع بدأت يوم الدفع`,
      "يبقى المقعد لصاحبه ما دام عضواً مؤهلاً في الجهة، وإلا كان غير مسند حتى تربطه بغيره",
    ];
  }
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
