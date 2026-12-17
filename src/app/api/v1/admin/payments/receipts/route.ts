import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { staffCan } from "@/lib/auth/staffRoles";
import {
  buildReceiptLedger,
  freeActivationEntry,
  orderEntry,
  paymentLinkEntry,
  redactPaymentLinks,
  type ReceiptEntry,
  type ReceiptPage,
} from "@/lib/payments/receiptLedger";

/**
 * GET /api/v1/admin/payments/receipts → { ledger } — every NZ receipt number
 * in one list, newest first (owner package 2026-12-07 §١ item 8). The three
 * tables that keep next_receipt_number()'s numbers are read side by side; the
 * merge, the floor and the gap rows are src/lib/payments/receiptLedger.ts.
 * Read-only. Staff with payments.read, the orders page's gate; a role that
 * does not manage payment links (payment_links.write) gets their numbers,
 * amounts and statuses only (review I5, redactPaymentLinks).
 */
const LEDGER_PAGE = 300;
const UNAVAILABLE = "سجل الإيصالات غير متاح مؤقتاً";

function page(source: ReceiptPage["source"], rows: unknown[] | null, map: (row: Record<string, unknown>) => ReceiptEntry | null, full: boolean): ReceiptPage {
  const entries = (rows ?? []).map((r) => map(r as Record<string, unknown>)).filter((x): x is ReceiptEntry => x !== null);
  return { source, entries, full };
}

function linksPage(p: ReceiptPage, managesLinks: boolean): ReceiptPage {
  return managesLinks ? p : { ...p, entries: redactPaymentLinks(p.entries) };
}

export async function GET() {
  const gate = await requireStaff("payments.read");
  if (!gate.ok) return gate.response;
  try {
    const admin = await createServiceClient();
    const [orders, free, links] = await Promise.all([
      admin
        .from("payment_orders")
        .select("id,user_id,item_id,status,total_halalas,receipt_number,created_at,paid_at,live")
        .not("receipt_number", "is", null)
        .order("receipt_number", { ascending: false })
        .limit(LEDGER_PAGE),
      admin
        .from("coupon_redemptions")
        .select("id,user_id,coupon_code,kind,item_id,billing,points,library_days,status,net_halalas,receipt_number,created_at,granted_at")
        .not("receipt_number", "is", null)
        .order("receipt_number", { ascending: false })
        .limit(LEDGER_PAGE),
      admin
        .from("admin_payment_links")
        .select("id,user_id,title,status,total_halalas,receipt_number,created_at,paid_at,mode")
        .not("receipt_number", "is", null)
        .order("receipt_number", { ascending: false })
        .limit(LEDGER_PAGE),
    ]);
    if (orders.error || free.error || links.error) return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
    const ledger = buildReceiptLedger([
      page("order", orders.data, orderEntry, (orders.data ?? []).length >= LEDGER_PAGE),
      page("free_activation", free.data, freeActivationEntry, (free.data ?? []).length >= LEDGER_PAGE),
      linksPage(page("payment_link", links.data, paymentLinkEntry, (links.data ?? []).length >= LEDGER_PAGE), staffCan(gate.access, "payment_links.write")),
    ]);
    return NextResponse.json({ ledger }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: UNAVAILABLE }, { status: 503 });
  }
}
