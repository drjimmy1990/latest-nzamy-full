import Link from "next/link";
import QRCode from "qrcode";
import { PrintReceiptButton } from "@/components/payments/BillingControls";
import { NezamyReceiptShell } from "@/components/payments/NezamyReceiptShell";
import type { BillingCreditNote, BillingOrder, creditNoteView, receiptView } from "@/lib/payments/billingView";
import type { FreeActivationRow, freeActivationView } from "@/lib/payments/freeActivationView";
import { creditNoteShell, freeActivationShell, invoiceShell, type ReceiptBeneficiary } from "@/lib/payments/receiptShellView";
import type { OrderDiscount } from "@/lib/payments/orderDiscount";

/**
 * The printable platform documents, all on <NezamyReceiptShell /> (owner
 * 2026-12-07 package, Section 2 — one A4 design): the paid order's
 * simplified tax invoice or receipt (batch l7), its credit note, and the
 * free-activation receipt of a code (l16). Server components shared by the
 * user's pages (/dashboard/billing/…) and the staff pages
 * (/dashboard/admin/subscriptions/orders/[id]/…). The pages read and gate the
 * documents exactly as before; these only draw them.
 */

type InvoiceView = NonNullable<ReturnType<typeof receiptView>>;
type NoteView = NonNullable<ReturnType<typeof creditNoteView>>;
type FreeView = NonNullable<ReturnType<typeof freeActivationView>>;

export const DOC_BACK_LINK = "inline-flex items-center justify-center rounded-xl border border-zinc-300 bg-white px-5 py-2.5 text-sm font-bold text-zinc-800 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800 print:hidden";
/** A link under the sheet, on screen only. */
const SCREEN_LINK = "font-semibold text-[#0B3D2E] underline dark:text-[#C8A762]";

/** The QR as inline SVG: dark modules on white inside the sheet's white frame, so it scans in either theme and on paper. Null when it cannot be drawn. */
export async function receiptQrSvg(payload: string | null | undefined): Promise<string | null> {
  if (!payload) return null;
  try { return await QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#072A1F", light: "#ffffff" } }); }
  catch { return null; }
}

/** compact: inside the admin console (its own sidebar and top bar), no room for the site navbar's offset. Wide enough for the A4 sheet (210 mm). */
export function DocumentShell({ backHref, backLabel, compact = false, children }: { backHref: string; backLabel: string; compact?: boolean; children: React.ReactNode }) {
  return <main dir="rtl" className={`min-h-screen bg-zinc-50 px-4 pb-12 ${compact ? "pt-8" : "pt-32"} text-zinc-900 dark:bg-[#0A0A0A] dark:text-zinc-100 print:bg-white print:p-0 print:text-black!`}>
    <div className="mx-auto max-w-[216mm] print:max-w-none">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 print:hidden"><Link href={backHref} className={DOC_BACK_LINK}>{backLabel}</Link><PrintReceiptButton /></div>
      {children}
    </div>
  </main>;
}

export async function InvoiceDocument({ view, order, beneficiary, discount, creditNoteHref }: { view: InvoiceView; order: BillingOrder; beneficiary: ReceiptBeneficiary | null; discount?: OrderDiscount | null; creditNoteHref: string | null }) {
  // L-09 (v3 12-11): the order's discount line, only when there is one
  const model = invoiceShell(view, order, beneficiary, discount ?? null);
  return <>
    <NezamyReceiptShell model={model} qrSvg={await receiptQrSvg(model.qr?.payload)} />
    {creditNoteHref ? <p className="mt-4 text-sm print:hidden"><Link href={creditNoteHref} className={SCREEN_LINK}>عرض الإشعار الدائن</Link></p> : null}
  </>;
}

export function CreditNoteDocument({ view, note, beneficiary, invoiceHref }: { view: NoteView; note: BillingCreditNote; beneficiary: ReceiptBeneficiary | null; invoiceHref: string | null }) {
  const model = creditNoteShell(view, note, beneficiary);
  return <>
    <NezamyReceiptShell model={model} qrSvg={null} />
    {invoiceHref ? <p className="mt-4 text-sm print:hidden"><Link href={invoiceHref} className={SCREEN_LINK}>عرض الفاتورة الأصلية</Link></p> : null}
  </>;
}

/** The free-activation receipt of a code; null for a row freeActivationView refused (the page has already said 404). */
export async function FreeActivationDocument({ view, row, company, beneficiary }: { view: FreeView; row: FreeActivationRow; company: unknown; beneficiary: ReceiptBeneficiary | null }) {
  const model = freeActivationShell(view, row, company, beneficiary);
  if (!model) return null;
  return <NezamyReceiptShell model={model} qrSvg={await receiptQrSvg(model.qr?.payload)} />;
}
