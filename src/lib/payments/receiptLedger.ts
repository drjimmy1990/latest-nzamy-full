/**
 * receiptLedger.ts — every NZ receipt number in one list, in sequence (owner
 * package 2026-12-07 §١ item 8: the free-activation receipts must show beside
 * the paid ones, so the admin sees the numbers in order).
 *
 * public.next_receipt_number() (20261022_10) is ONE sequence for all years,
 * and three tables keep what it hands out:
 *   - payment_orders       (Moyasar payments; total_halalas > 0 by CHECK)
 *   - coupon_redemptions   (free activations at 0 SAR; a void one keeps its number)
 *   - admin_payment_links  (the admin's payment links, once paid)
 * No TypeScript allocates a number. The admin orders page read only the
 * first table, so the free-activation numbers looked missing.
 *
 * The route reads the newest N of each table. A table whose page came back
 * full may hold older numbers than the page shows, so the list is only
 * complete down to the highest of the full pages' lowest numbers (the floor):
 * rows under it are left out and no gap is claimed under it. A number between
 * two shown numbers that no table holds is a gap row («رقم لم يُصدر به
 * إيصال»): the sequence can hand a number to an attempt that was then rolled
 * back. The text sort of NZ-YYYY-NNNNNN in the route holds up to 999999.
 *
 * Pure, no imports: `node --test` loads it (receiptLedger.test.ts).
 */

export type ReceiptSource = "order" | "free_activation" | "payment_link";
export const RECEIPT_SOURCES: readonly ReceiptSource[] = Object.freeze(["order", "free_activation", "payment_link"] as const);

export interface ReceiptEntry {
  /** NZ-YYYY-NNNNNN as stored. */
  number: string;
  /** Its numeric part: the place in the one sequence. */
  seq: number;
  source: ReceiptSource;
  /** The row's id in its own table. */
  id: string;
  /** The row's status, as its table writes it. */
  status: string;
  totalHalalas: number;
  /** When the number was issued (paid / granted, else created). */
  at: string;
  userId: string | null;
  /** item_id (order), coupon code (free activation) or the link's title. */
  label: string;
  /** false: a test-mode payment; null: the table has no mode (free activations). */
  live: boolean | null;
  /** Free activations: what the code granted (freeActivationItemAr's input). */
  freeItem?: FreeItem;
  /** A payment link shown to a role that does not manage links: no title, no account (redactPaymentLinks). */
  redacted?: true;
}

export interface FreeItem {
  kind: string;
  item_id: string | null;
  billing: string | null;
  points: number | null;
  library_days: number | null;
}

export interface ReceiptPage {
  source: ReceiptSource;
  /** The newest rows of one table. */
  entries: ReceiptEntry[];
  /** The read hit its limit: the table may hold older numbers. */
  full: boolean;
}

export type LedgerRow =
  | { kind: "receipt"; entry: ReceiptEntry }
  | { kind: "gap"; fromSeq: number; toSeq: number };

export interface ReceiptLedger {
  /** Newest first; gap rows between the numbers no table holds. */
  rows: LedgerRow[];
  /** The lowest number the list is complete down to (null: complete to the first receipt). */
  floorSeq: number | null;
  /** A page came back full: older receipts may exist than the list shows (review I1). */
  truncated: boolean;
  /** Rows read under the floor, newest first: left out of «all», kept for their own source's filter (review m2). */
  below: ReceiptEntry[];
}

const NUMBER = /^NZ-\d{4}-(\d{6,})$/;

export function receiptSeq(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = NUMBER.exec(value);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function buildReceiptLedger(pages: readonly ReceiptPage[]): ReceiptLedger {
  let floor: number | null = null;
  for (const page of pages) {
    if (!page.full || page.entries.length === 0) continue;
    const lowest = Math.min(...page.entries.map((x) => x.seq));
    floor = floor === null ? lowest : Math.max(floor, lowest);
  }
  // stable: equal numbers keep the pages' order
  const all = pages
    .flatMap((p) => p.entries)
    .map((x, i) => ({ x, i }))
    .sort((a, b) => b.x.seq - a.x.seq || a.i - b.i)
    .map(({ x }) => x);
  const sorted = all.filter((x) => floor === null || x.seq >= floor);
  const below = all.filter((x) => floor !== null && x.seq < floor);
  const rows: LedgerRow[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    rows.push({ kind: "receipt", entry: cur });
    const next = sorted[i + 1];
    if (next && cur.seq - next.seq > 1) rows.push({ kind: "gap", fromSeq: next.seq + 1, toSeq: cur.seq - 1 });
  }
  const lowest = sorted.length ? sorted[sorted.length - 1].seq : null;
  if (floor === null && lowest !== null && lowest > 1) rows.push({ kind: "gap", fromSeq: 1, toSeq: lowest - 1 });
  // a full page that reached its limit exactly may have nothing older: «may», never «do» (the view's wording)
  return { rows, floorSeq: floor, truncated: floor !== null, below };
}

/** One source only: its receipts, no gap rows (a gap belongs to the whole sequence). */
export function filterLedger(ledger: Pick<ReceiptLedger, "rows" | "below">, source: ReceiptSource | "all"): LedgerRow[] {
  if (source === "all") return [...ledger.rows];
  const mine = (x: ReceiptEntry) => x.source === source;
  return [
    ...ledger.rows.filter((r) => r.kind === "receipt" && mine(r.entry)),
    ...(ledger.below ?? []).filter(mine).map((entry): LedgerRow => ({ kind: "receipt", entry })),
  ];
}

/**
 * Review I5: admin_payment_links is otherwise read only by roles that manage
 * links (payment_links.write). Any other payments.read role sees a link's
 * number, amount, status and date, never its title (free text that can name a
 * customer) or its account.
 */
export function redactPaymentLinks(entries: readonly ReceiptEntry[]): ReceiptEntry[] {
  return entries.map((x) => (x.source === "payment_link" ? { ...x, label: "", userId: null, redacted: true as const } : x));
}

// ── the three tables' rows → entries ─────────────────────────────────────────

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const int = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0);

function base(row: Row, source: ReceiptSource): Omit<ReceiptEntry, "totalHalalas" | "at" | "label" | "live"> | null {
  const seq = receiptSeq(row.receipt_number);
  const id = str(row.id);
  if (seq === null || id === null) return null;
  return { number: row.receipt_number as string, seq, source, id, status: str(row.status) ?? "", userId: str(row.user_id) };
}

/** payment_orders: id, user_id, item_id, status, total_halalas, receipt_number, created_at, paid_at, live */
export function orderEntry(row: Row): ReceiptEntry | null {
  const b = base(row, "order");
  if (!b) return null;
  return {
    ...b,
    totalHalalas: int(row.total_halalas),
    at: str(row.paid_at) ?? str(row.created_at) ?? "",
    label: str(row.item_id) ?? "",
    live: typeof row.live === "boolean" ? row.live : null,
  };
}

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** coupon_redemptions: id, user_id, coupon_code, status, net_halalas, receipt_number, created_at, granted_at (+ kind, item_id, billing, points, library_days) */
export function freeActivationEntry(row: Row): ReceiptEntry | null {
  const b = base(row, "free_activation");
  if (!b) return null;
  const kind = str(row.kind);
  return {
    ...b,
    totalHalalas: int(row.net_halalas),
    at: str(row.granted_at) ?? str(row.created_at) ?? "",
    label: str(row.coupon_code) ?? "",
    live: null,
    ...(kind
      ? { freeItem: { kind, item_id: str(row.item_id), billing: str(row.billing), points: numOrNull(row.points), library_days: numOrNull(row.library_days) } }
      : {}),
  };
}

/** admin_payment_links: id, user_id, title, status, total_halalas, receipt_number, created_at, paid_at, mode */
export function paymentLinkEntry(row: Row): ReceiptEntry | null {
  const b = base(row, "payment_link");
  if (!b) return null;
  return {
    ...b,
    totalHalalas: int(row.total_halalas),
    at: str(row.paid_at) ?? str(row.created_at) ?? "",
    label: str(row.title) ?? "",
    live: row.mode === "live" ? true : row.mode === "test" ? false : null,
  };
}
