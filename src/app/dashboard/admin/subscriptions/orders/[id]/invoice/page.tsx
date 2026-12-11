import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { BILLING_UNAVAILABLE_AR, readOrderAsStaffWith } from "@/lib/payments/billingCore";
import { receiptView } from "@/lib/payments/billingView";
import { readOrderBeneficiaryWith } from "@/lib/payments/receiptBeneficiary";
import { DocumentShell, InvoiceDocument } from "@/components/payments/TaxDocuments";

export const dynamic = "force-dynamic";
export const metadata = { title: "فاتورة العملية | إدارة نظامي", robots: { index: false, follow: false } };

const BACK = "/dashboard/admin/subscriptions/orders";

/** Staff view of any order's tax invoice / receipt (batch l7): the same document the buyer sees. */
export default async function AdminOrderInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("payments.read");
  // F-22 (profile review 2026-12-10): a role read that failed (5xx) is said as such;
  // only a refusal (401/403) is answered as "not found".
  if (!gate.ok && gate.response.status >= 500) return <DocumentShell compact backHref={BACK} backLabel="العودة إلى المدفوعات"><p>تعذّر التحقق من صلاحيتك الآن. حدّث الصفحة بعد قليل.</p></DocumentShell>;
  if (!gate.ok) notFound();
  const { id } = await params;
  let result: Awaited<ReturnType<typeof readOrderAsStaffWith>>;
  try { result = await readOrderAsStaffWith(await createServiceClient(), id); }
  catch { result = { order: null, company: null, unavailable: true }; }
  if (result.unavailable) return <DocumentShell compact backHref={BACK} backLabel="العودة إلى المدفوعات"><p>{BILLING_UNAVAILABLE_AR}</p></DocumentShell>;
  if (!result.order) notFound();
  const view = receiptView(result.order, result.company);
  if (!view) return <DocumentShell compact backHref={BACK} backLabel="العودة إلى المدفوعات"><p>لا فاتورة لهذه العملية: تصدر للعمليات المدفوعة أو المستردة فقط.</p></DocumentShell>;
  // the buyer, for the beneficiary card of the shared A4 sheet (owner 2026-12-07 §2); null → «غير متاح»
  let beneficiary: Awaited<ReturnType<typeof readOrderBeneficiaryWith>> = null;
  try { beneficiary = await readOrderBeneficiaryWith(await createServiceClient(), result.order.id); } catch { beneficiary = null; }
  return <DocumentShell compact backHref={BACK} backLabel="العودة إلى المدفوعات">
    <InvoiceDocument view={view} order={result.order} beneficiary={beneficiary} discount={result.discount ?? null} creditNoteHref={view.creditNoteNumber ? `${BACK}/${result.order.id}/credit-note` : null} />
  </DocumentShell>;
}
