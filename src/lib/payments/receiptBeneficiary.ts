/**
 * receiptBeneficiary.ts — who a receipt / invoice is for, for the
 * beneficiary card of <NezamyReceiptShell /> (owner 2026-12-07 §2, defect 4:
 * «غياب بيانات المستفيد»). Read-only and fail-soft: any error answers null
 * and the card says «غير متاح» — a document is never refused over its card.
 *
 * It never decides who may see a document: each page has already read the
 * document through its own gate (the user's RLS client for his own rows,
 * requireStaff + the service client on the staff pages) before it asks.
 *
 * Pure: type-only imports, so `node --test` drives it with a fake client.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReceiptBeneficiary } from "./receiptShellView.ts";

export const BENEFICIARY_COLUMNS = "display_name, user_type, phone, email";

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** A profiles row's name, account type and contact; null when it cannot be read. */
export async function readBeneficiaryWith(client: SupabaseClient, userId: string | null | undefined): Promise<ReceiptBeneficiary | null> {
  if (typeof userId !== "string" || !userId) return null;
  try {
    const { data, error } = await client.from("profiles").select(BENEFICIARY_COLUMNS).eq("id", userId).maybeSingle();
    if (error || !data) return null;
    const row = data as Record<string, unknown>;
    return { name: text(row.display_name), userType: text(row.user_type), phone: text(row.phone), email: text(row.email) };
  } catch {
    return null;
  }
}

/** Staff pages (after requireStaff): the buyer of a payment order, through the service client. */
export async function readOrderBeneficiaryWith(admin: SupabaseClient, orderId: string): Promise<ReceiptBeneficiary | null> {
  try {
    const { data, error } = await admin.from("payment_orders").select("user_id").eq("id", orderId).maybeSingle();
    if (error || !data) return null;
    return await readBeneficiaryWith(admin, (data as { user_id?: unknown }).user_id as string | null);
  } catch {
    return null;
  }
}
