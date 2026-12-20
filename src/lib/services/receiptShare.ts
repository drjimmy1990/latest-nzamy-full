/**
 * receiptShare.ts — the service provider's part of a staff receipt (release 33, track
 * A; owner v10, 19 Dec 2026, R30 Q19: «عمولة المنصة ورسومها فقط هي إيراد للمنصة»).
 *
 * receipts.provider_share (20270122_12) is what belongs to the provider; the rest is
 * the platform's revenue. A receipt issued before it has no share: it is counted apart
 * until a person classifies it — never guessed. Amounts are compared in halalas.
 * Relative imports only, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSarToHalalas } from "../membership/founderBankRenewal.ts";
import { toLatinDigits } from "../forms/latinDigits.ts";
import { readAllRows } from "./readAllRows.ts";
import type { LedgerRow } from "./revenueMath.ts";

/** The column is not there yet (20270122_12 has not run): in a read, in a write. */
export const isMissingShareColumn = (code: string | undefined): boolean => code === "42703" || code === "PGRST204";

export const RECEIPT_SHARE_UNAVAILABLE_AR = "تصنيف سندات القبض غير متاح بعد. لم يُحفظ شيء.";
const FAILED_AR = "تعذّر حفظ التصنيف الآن. حاول بعد قليل.";

export const sarToHalalas = (sar: unknown): number => Math.round(Number(sar) * 100);

/** A typed share → halalas. Empty is refused, never read as zero. */
export function parseProviderShare(value: unknown, amountHalalas: number): { ok: true; halalas: number } | { ok: false; error: string } {
  const text = typeof value === "string" || typeof value === "number" ? toLatinDigits(String(value)).trim().replace("٫", ".") : "";
  const halalas = /^0+(?:\.0{1,2})?$/.test(text) ? 0 : parseSarToHalalas(text);
  if (halalas === null) {
    return { ok: false, error: "اكتب حصة مقدم الخدمة من المبلغ بالريال، بمنزلتين عشريتين على الأكثر. اكتب صفراً إن كان المبلغ كله للمنصة." };
  }
  if (halalas > amountHalalas) return { ok: false, error: "حصة مقدم الخدمة أكبر من مبلغ السند." };
  return { ok: true, halalas };
}

interface ReceiptShareRow { amount: unknown; issued_at: string; provider_share: unknown }

/** The classified receipts, split; the unclassified are in neither part (readUnclassifiedReceipts). */
export function splitReceipts(rows: readonly ReceiptShareRow[]): { platform: LedgerRow[]; providerTotal: number; providerCount: number } {
  const platform: LedgerRow[] = [];
  let provider = 0;
  let providerCount = 0;
  for (const r of rows) {
    if (r.provider_share === null || r.provider_share === undefined) continue;
    const share = sarToHalalas(r.provider_share);
    const rest = sarToHalalas(r.amount) - share;
    if (rest > 0) platform.push({ amount: rest / 100, occurredAt: r.issued_at });
    if (share > 0) { provider += share; providerCount += 1; }
  }
  return { platform, providerTotal: provider / 100, providerCount };
}

/** Every receipt still to classify, whatever its date; null when it cannot be read in full. */
export async function readUnclassifiedReceipts(admin: SupabaseClient): Promise<{ count: number; total: number } | null> {
  const read = await readAllRows<{ amount: unknown }>((from, to) =>
    admin.from("receipts").select("amount").is("provider_share", null).order("id", { ascending: true }).range(from, to));
  if (read.error || !read.complete) {
    console.error("[receipts] reading the unclassified receipts failed:", read.error?.code ?? "too many");
    return null;
  }
  return { count: read.rows.length, total: read.rows.reduce((sum, r) => sum + sarToHalalas(r.amount), 0) / 100 };
}

export interface ClassifyResult {
  status: number;
  body: Record<string, unknown>;
  /** What the route writes to the audit log; only when something changed. */
  audit?: { serial: string | null; before: number | null; after: number };
}

/**
 * A person says what a receipt's share is, or corrects it. `previous` is the share he
 * saw (null: not classified): the write lands only if it is still that, so two people
 * never overwrite each other without knowing.
 */
export async function classifyReceiptWith(
  admin: SupabaseClient,
  input: { id: unknown; providerShare: unknown; previous: unknown },
): Promise<ClassifyResult> {
  const id = /^\d{1,15}$/.test(String(input.id)) ? Number(input.id) : null;
  if (id === null) return { status: 400, body: { error: "رقم السند غير صالح." } };
  const read = await admin.from("receipts").select("id,serial,amount,provider_share").eq("id", id).maybeSingle();
  if (read.error) {
    if (isMissingShareColumn(read.error.code)) return { status: 503, body: { error: RECEIPT_SHARE_UNAVAILABLE_AR } };
    console.error("[receipts] reading a receipt failed:", read.error.code);
    return { status: 503, body: { error: FAILED_AR } };
  }
  const row = read.data as { serial: string | null; amount: unknown; provider_share: unknown } | null;
  if (!row) return { status: 404, body: { error: "لا يوجد سند بهذا الرقم. حدّث الصفحة." } };
  const share = parseProviderShare(input.providerShare, sarToHalalas(row.amount));
  if (!share.ok) return { status: 400, body: { error: share.error } };

  const stored = row.provider_share === null || row.provider_share === undefined ? null : sarToHalalas(row.provider_share);
  const seen = input.previous === null || input.previous === undefined ? null : sarToHalalas(input.previous);
  const changed = { status: 409, body: { error: "صُنِّف هذا السند أو تغيّر تصنيفه منذ فتحت الصفحة. حدّثها لترى التصنيف الحالي." } };
  if (stored !== seen) return changed;
  const write = admin.from("receipts").update({ provider_share: share.halalas / 100 }).eq("id", id);
  const saved = await (stored === null ? write.is("provider_share", null) : write.eq("provider_share", stored / 100)).select("id");
  if (saved.error) {
    console.error("[receipts] saving the provider share failed:", saved.error.code);
    return { status: 503, body: { error: FAILED_AR } };
  }
  if (!Array.isArray(saved.data) || saved.data.length === 0) return changed;
  return {
    status: 200,
    body: { success: true, provider_share: share.halalas / 100 },
    audit: { serial: row.serial, before: stored === null ? null : stored / 100, after: share.halalas / 100 },
  };
}
