import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Navbar from "@/components/Navbar";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { BILLING_UNAVAILABLE_AR, readCompany } from "@/lib/payments/billingCore";
import { FREE_ACTIVATION_COLUMNS, freeActivationView, type FreeActivationRow } from "@/lib/payments/freeActivationView";
import { readBeneficiaryWith } from "@/lib/payments/receiptBeneficiary";
import { DOC_BACK_LINK, DocumentShell, FreeActivationDocument } from "@/components/payments/TaxDocuments";

export const dynamic = "force-dynamic";
export const metadata = { title: "إيصال تفعيل مجاني | نظامي", robots: { index: false, follow: false } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The free-activation receipt of a redeemed free-plan / points code (batch
 * l16; owner س٢١٣ ب): full price → 100 % discount → net 0, on the shared A4
 * sheet (owner 2026-12-07 §2). The user's own row only, through his RLS
 * client (policy "own coupon redemptions", 20261206_30). Only once that row
 * is his: the issuer card's billing_company (service client, the setting
 * alone) and his own profile for the beneficiary card (RLS).
 */
export default async function FreeActivationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/dashboard/billing/activation/${id}`)}`);
  if (!UUID.test(id)) notFound();
  const { data, error } = await supabase.from("coupon_redemptions").select(FREE_ACTIVATION_COLUMNS).eq("id", id).maybeSingle();
  if (error) {
    return <><div className="print:hidden"><Navbar /></div><div dir="rtl" className="mx-auto max-w-2xl px-4 pb-10 pt-32"><p>{BILLING_UNAVAILABLE_AR}</p><Link href="/dashboard/billing" className={`mt-6 ${DOC_BACK_LINK}`}>العودة إلى الفوترة</Link></div></>;
  }
  const row = data as FreeActivationRow | null;
  const view = freeActivationView(row);
  if (!view || !row) notFound();
  // A failed company read shows «بيانات المنشأة غير مكتملة», never a blank or made-up issuer.
  let company: unknown = null;
  try { company = await readCompany(await createServiceClient(), { kind: "activation", id: row.id }); } catch { company = null; }
  const beneficiary = await readBeneficiaryWith(supabase, user.id);
  return <><div className="print:hidden"><Navbar /></div><DocumentShell backHref="/dashboard/billing" backLabel="العودة إلى الفوترة">
    <FreeActivationDocument view={view} row={row} company={company} beneficiary={beneficiary} />
  </DocumentShell></>;
}
