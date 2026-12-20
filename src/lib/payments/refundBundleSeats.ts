/**
 * refundBundleSeats.ts — release 32 fix round (M5, 19 Dec 2026): what the admin
 * reads before refunding a firm bundle. An extra library seat bought while the
 * bundle ran cost 1,990 (owner v10) and is an order of its own: the refund of the
 * bundle closes the bundle's seats only, so the cheaper ones stay. The line says
 * how many they are, what they cost and what they would have cost without this
 * bundle. Information only: nothing is blocked (an owner rule may follow), and
 * when a row cannot be read the line says so and prints no figure.
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatHalalas } from "./catalog.ts";
import { FIRM_BUNDLE_IDS, librarySeatPriceSar } from "../pricing/librarySeats.ts";

export const REFUND_BUNDLE_SEATS_UNREAD_AR =
  "تعذّر التحقق من مقاعد المكتبة التي اشتراها هذا الحساب بسعر الباقة أثناء سريانها، ولا يلغيها استرداد الباقة. راجع طلبات المقاعد في هذا الحساب قبل التأكيد.";

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
/** More seat orders than this in one bundle's period is not read as a total. */
const SEAT_ORDERS_LIMIT = 100;
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

interface SeatOrderRow { id: string; live: boolean | null; net_halalas: unknown; metadata: { library_seats?: unknown } | null }

/**
 * One order's seats at the bundle's price, or null when they cannot be read.
 * `own` = the seats the bundle itself brought: they were counted in the places
 * the entity held, so without the bundle every seat takes a place `own` lower.
 */
function seatsAtBundlePrice(row: SeatOrderRow, own: number): { count: number; paid: number; ladder: number } | null {
  const meta = row.metadata?.library_seats as { count?: unknown; lines?: unknown; kept_sar?: unknown } | null | undefined;
  const lines = Array.isArray(meta?.lines) ? (meta.lines as Array<{ position?: unknown; sar?: unknown } | null>) : [];
  if (lines.length === 0 || lines.length !== meta?.count) return null;
  let paid = 0;
  let ladder = 0;
  for (const line of lines) {
    // release 33: a renewal without this bundle keeps the price its seat was bought at
    const price = typeof meta?.kept_sar === "number" ? meta.kept_sar : typeof line?.position === "number" ? librarySeatPriceSar(line.position - own) : null;
    if (price === null || typeof line?.sar !== "number" || !Number.isSafeInteger(line.sar)) return null;
    paid += line.sar * 100;
    ladder += price * 100;
  }
  return paid === row.net_halalas && ladder >= paid ? { count: lines.length, paid, ladder } : null;
}

/** The warning line for the refund review of this order, or null when there is nothing to say. Never throws. */
export async function bundleSeatsRefundWarningAr(
  admin: SupabaseClient,
  order: { id: string; user_id: string | null; item_id?: string | null; live: boolean | null },
): Promise<string | null> {
  // a deleted account has no seats left (library_seats goes with its owner)
  if (!order.user_id || !order.item_id || !FIRM_BUNDLE_IDS.includes(order.item_id)) return null;
  const unread = (what: string, code?: string) => {
    console.error("[refund] the seats bought at the bundle's price could not be read:", what, code ?? "", order.id);
    return REFUND_BUNDLE_SEATS_UNREAD_AR;
  };
  try {
    const own = await admin.from("library_seats").select("id, starts_at, ends_at").eq("order_id", order.id);
    if (own.error) return MISSING_TABLE.has(own.error.code ?? "") ? null : unread("library_seats", own.error.code);
    const seats = (own.data ?? []) as Array<{ starts_at?: unknown; ends_at?: unknown }>;
    if (seats.length === 0) return null; // no seat of the bundle: its price was never offered
    const { starts_at: startsAt, ends_at: endsAt } = seats[0];
    const startMs = typeof startsAt === "string" ? Date.parse(startsAt) : Number.NaN;
    if (!Number.isFinite(startMs) || typeof endsAt !== "string") return unread("the bundle's period");
    // the price is fixed when the order is opened; gt one millisecond earlier = «at or after the start»
    const bought = await admin.from("payment_orders").select("id, live, net_halalas, metadata")
      .eq("user_id", order.user_id).eq("kind", "seats").eq("status", "paid")
      .gt("created_at", new Date(startMs - 1).toISOString()).lt("created_at", endsAt).limit(SEAT_ORDERS_LIMIT);
    if (bought.error || !Array.isArray(bought.data)) return unread("payment_orders", bought.error?.code);
    if (bought.data.length >= SEAT_ORDERS_LIMIT) return unread("too many orders");
    const sum = { count: 0, paid: 0, ladder: 0 };
    for (const row of bought.data as SeatOrderRow[]) {
      if (row.live !== order.live) continue; // a test payment is not this money
      const meta = row.metadata?.library_seats as { rate?: unknown } | null | undefined;
      if (meta && meta.rate === undefined) continue; // the ladder price (checkoutCore names only the other)
      const read = seatsAtBundlePrice(row, seats.length);
      if (!read) return unread("seat order", row.id);
      sum.count += read.count;
      sum.paid += read.paid;
      sum.ladder += read.ladder;
    }
    if (sum.count === 0) return null;
    const count = String(sum.count).replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)]);
    return `اشترى هذا الحساب مقاعد مكتبة بسعر الباقة أثناء سريانها، وعددها ${count}، ولا يلغيها استرداد الباقة. ثمنها ${formatHalalas(sum.paid)}، وسعرها بلا هذه الباقة ${formatHalalas(sum.ladder)}، فهو أقل بمبلغ ${formatHalalas(sum.ladder - sum.paid)}، وكل ذلك قبل الضريبة.`;
  } catch (err) {
    return unread("exception", err instanceof Error ? err.name : undefined);
  }
}
