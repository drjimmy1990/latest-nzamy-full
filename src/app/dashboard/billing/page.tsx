import Link from "next/link";
import { redirect } from "next/navigation";
import AccountDashboardShell from "@/components/dashboard/AccountDashboardShell";
import { DeleteCardButton } from "@/components/payments/BillingControls";
import { CurrentPlanCard } from "@/components/payments/CurrentPlanCard";
import { createClient } from "@/lib/supabase/server";
import { BILLING_UNAVAILABLE_AR, getBillingWith } from "@/lib/payments/billingCore";
import { arabicDigits, billingDateAr, billingOrderItemAr, cardTitleAr, hasReceipt, orderStatusAr, pointsByType, POINTS_SPEND_ORDER_AR, POINTS_SPEND_REFUND_NOTE_AR, type BillingData } from "@/lib/payments/billingView";
import { formatHalalas } from "@/lib/payments/catalog";
import { TOPUP_BUTTON_AR, TOPUP_HREF } from "@/lib/payments/topUpLinks";
import { RedeemCodeBox } from "@/components/payments/RedeemCodeBox";
import { FREE_ACTIVATION_COLUMNS, freeActivationItemAr, type FreeActivationRow } from "@/lib/payments/freeActivationView";
import { LICENCE_PENDING_SENTENCE_AR, LICENCE_PENDING_STATE_AR } from "@/lib/payments/fulfillDecision";

export const dynamic = "force-dynamic";
export const metadata = { title: "الفوترة والمدفوعات | نظامي", robots: { index: false, follow: false } };
const PANEL = "rounded-2xl border border-zinc-200 bg-white p-5 sm:p-7 dark:border-zinc-800 dark:bg-zinc-900";

export default async function BillingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=%2Fdashboard%2Fbilling");
  let data: BillingData | null = null;
  try {
    // The user's own rows through the user's RLS client, never the service client.
    const result = await getBillingWith(supabase, user.id);
    if (result.status === 200) data = result.body as BillingData;
  } catch { /* The page keeps a useful unavailable state while configuration is missing. */ }
  const groups = data ? pointsByType(data.lots) : [];
  // l16 (A-08 / س٢١٣): the user's free activations by code (his own rows).
  // C-12 (audit 2026-12-10): a failed read is named in one line — an empty
  // list is shown only when the read answered with no rows.
  let activations: FreeActivationRow[] = [];
  let activationsUnavailable = false;
  try {
    const { data: rows, error } = await supabase.from("coupon_redemptions").select(FREE_ACTIVATION_COLUMNS).eq("status", "granted").order("created_at", { ascending: false }).limit(50);
    if (error || !Array.isArray(rows)) activationsUnavailable = true;
    else activations = rows as unknown as FreeActivationRow[];
  } catch { activationsUnavailable = true; }
  // l18 (owner ٢٣٩): professional plans paid before the licence approval —
  // «بانتظار اعتماد التوثيق» (his own rows, 20261208_32; a failed read is named, C-12)
  let heldPlans: Array<{ id: string; item_id: string; billing: string | null }> = [];
  let heldPlansUnavailable = false;
  try {
    const { data: rows, error } = await supabase.rpc("my_licence_held_orders");
    if (error || !Array.isArray(rows)) heldPlansUnavailable = true;
    else heldPlans = rows as Array<{ id: string; item_id: string; billing: string | null }>;
  } catch { heldPlansUnavailable = true; }
  // Live check row 12: the viewer's own dashboard sidebar, not the site navbar.
  return <AccountDashboardShell>
    <main dir="rtl" className="min-h-[75dvh] bg-zinc-50 px-4 pb-20 pt-8 text-zinc-900 dark:bg-[#0A0A0A] dark:text-zinc-100">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><p className="mb-2 text-sm text-zinc-500">حسابك في نظامي</p><h1 className="text-3xl font-extrabold">الفوترة والمدفوعات</h1></div>
          <Link href="/settings?tab=subscription" className="text-sm font-semibold text-[#0B3D2E] dark:text-[#C8A762]">إعدادات الاشتراك</Link>
        </div>
        {/* BUG-08: the same «باقتك الحالية» as Settings (tier + founder
            membership), a client island reading the viewer's own rows. */}
        <section aria-label="باقتك الحالية">
          <h2 className="mb-3 text-xl font-bold">باقتك الحالية</h2>
          <CurrentPlanCard plansHref="/settings?tab=subscription#account-plans" />
        </section>
        {heldPlans.length > 0 && (
          <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-900 sm:p-7 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200" aria-label={LICENCE_PENDING_STATE_AR}>
            <h2 className="text-xl font-bold">{LICENCE_PENDING_STATE_AR}</h2>
            <ul className="mt-3 space-y-1 text-sm font-semibold">{heldPlans.map(h => <li key={h.id}>{billingOrderItemAr({ item_id: h.item_id })} — <Link href={`/dashboard/billing/receipt/${h.id}`} className="underline underline-offset-2">الإيصال</Link></li>)}</ul>
            <p className="mt-3 text-sm leading-7">{LICENCE_PENDING_SENTENCE_AR}</p>
          </section>
        )}
        {heldPlansUnavailable && (
          <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">تعذّرت قراءة الباقات المدفوعة بانتظار اعتماد التوثيق الآن. أعد تحميل الصفحة بعد قليل.</p>
        )}
        {/* l16 (A-59, owner 25 Nov §7.7.3): «هل لديك كود خصم أو قسيمة؟» */}
        <RedeemCodeBox />
        {activationsUnavailable && (
          <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">تعذّرت قراءة التفعيلات المجانية بالأكواد الآن. أعد تحميل الصفحة بعد قليل.</p>
        )}
        {activations.length > 0 && (
          <section className={PANEL} aria-label="التفعيلات المجانية بالأكواد">
            <h2 className="text-xl font-bold">التفعيلات المجانية بالأكواد</h2>
            <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">{activations.map(a => <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><span className="font-semibold">{freeActivationItemAr(a)}</span><span className="text-zinc-500 dark:text-zinc-400">{billingDateAr(a.granted_at ?? a.created_at)}</span><Link href={`/dashboard/billing/activation/${a.id}`} className="font-semibold text-[#0B3D2E] dark:text-[#C8A762]">إيصال التفعيل المجاني</Link></li>)}</ul>
          </section>
        )}
        {!data ? <p role="alert" className={PANEL}>{BILLING_UNAVAILABLE_AR}</p> : <>
          <section className={PANEL}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold">رصيد النقاط</h2>
              {/* l16 (A-57): «شحن النقاط» → the packs sold to this account type */}
              <Link href={TOPUP_HREF} className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-sm font-bold text-white hover:bg-[#0B3D2E]/90 dark:bg-[#C8A762] dark:text-[#0B3D2E]">{TOPUP_BUTTON_AR}</Link>
            </div>
            <p className="mt-3 text-3xl font-extrabold text-[#0B3D2E] dark:text-[#C8A762]">{arabicDigits(data.pointsBalance)} <span className="text-base">نقطة</span></p>
            <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">{POINTS_SPEND_ORDER_AR} {POINTS_SPEND_REFUND_NOTE_AR} النقاط مخصصة لاستخدام أدوات الذكاء الاصطناعي ولا تُحوّل إلى نقد.</p>
            {/* Owner ١٦٥ (l13): the balance by kind, each lot with its end date, in spend order. */}
            {groups.length ? <ul className="mt-5 space-y-4">{groups.map(group => <li key={group.type} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
              <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{group.label}{group.type === "library" && <span className="ms-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">لمساعد المكتبة وحده</span>}</h3><span className="font-extrabold text-[#0B3D2E] dark:text-[#C8A762]">{arabicDigits(group.points)} نقطة</span></div>
              <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">{group.lots.map(lot => { const full = data.lots.find(l => l.id === lot.id); return <li key={lot.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span>{arabicDigits(lot.points)} نقطة متبقية{full ? <> من {arabicDigits(full.points_total)}</> : null}</span><span className="text-zinc-500 dark:text-zinc-400">تنتهي في {billingDateAr(lot.expires_at)}</span></li>; })}</ul>
            </li>)}</ul> : <p className="mt-5 text-sm text-zinc-500">لا توجد نقاط صالحة للاستخدام حالياً.</p>}
          </section>
          <section className={PANEL}>
            <h2 className="text-xl font-bold">البطاقات المحفوظة</h2>
            {data.cards.length ? <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">{data.cards.map(card => <li key={card.id} className="flex flex-wrap items-center justify-between gap-4 py-4"><div><p className="font-semibold">{cardTitleAr(card)}</p><p className="mt-1 text-xs text-zinc-500">{card.status === "inactive" ? "غير نشطة" : "محفوظة"}</p></div><DeleteCardButton id={card.id} /></li>)}</ul> : <p className="mt-4 text-sm text-zinc-500">لا توجد بطاقات محفوظة.</p>}
          </section>
          <section className={PANEL}>
            <h2 className="text-xl font-bold">عمليات الدفع</h2><p className="mt-2 text-xs text-zinc-500">آخر ١٠٠ عملية في حسابك</p>
            {data.orders.length ? <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[560px] text-right text-sm"><thead className="text-zinc-500"><tr>{["العملية", "التاريخ", "المبلغ", "الحالة", "الإيصال"].map(label => <th key={label} className="py-3 pl-4 font-medium">{label}</th>)}</tr></thead><tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">{data.orders.map(order => <tr key={order.id}><td className="py-4 pl-4 font-semibold">{billingOrderItemAr(order)}</td><td className="py-4 pl-4">{billingDateAr(order.paid_at ?? order.created_at)}</td><td className="py-4 pl-4 whitespace-nowrap">{formatHalalas(order.total_halalas)}</td><td className="py-4 pl-4">{orderStatusAr(order.status)}</td><td className="py-4">{hasReceipt(order) ? <Link href={`/dashboard/billing/receipt/${order.id}`} className="font-semibold text-[#0B3D2E] dark:text-[#C8A762]">عرض الإيصال</Link> : "—"}{order.credit_note_number ? <Link href={`/dashboard/billing/credit-note/${order.id}`} className="ms-3 font-semibold text-[#0B3D2E] dark:text-[#C8A762]">الإشعار الدائن</Link> : null}</td></tr>)}</tbody></table></div> : <p className="mt-4 text-sm text-zinc-500">لا توجد عمليات دفع في حسابك.</p>}
          </section>
        </>}
      </div>
    </main>
  </AccountDashboardShell>;
}
