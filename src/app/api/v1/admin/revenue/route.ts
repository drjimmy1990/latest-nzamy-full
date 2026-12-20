import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { buildMonthlyBuckets, type LedgerRow } from "@/lib/services/revenueMath";
import { isMissingShareColumn, readUnclassifiedReceipts, splitReceipts } from "@/lib/services/receiptShare";
import { isTestAccountId, isTestAccountLink, readTestAccountIds } from "@/lib/testAccounts/testAccountIds";

/**
 * GET /api/v1/admin/revenue — owner item ١٨٣.
 *
 * Owner v9 (16 Dec 2026), rule ح٢٠: «يقتصر إيراد المنصة على رسومها وعمولاتها
 * الفعلية لا تحصيل المحامي لحسابه، مع فصل المحاسبة عن الإقرار التلقائي». The
 * revenue below is the platform's own money: its live orders, its payment links
 * and the receipts its staff issue. `public.payments` (a lawyer's or an
 * office's fee statements and the requests paid to a provider) is what lawyers
 * collected for their own account: it is answered apart, as `collectionsTotal`
 * / `collectionsCount`, and is never part of the revenue or its refunds. The
 * older paragraphs below that count payments as revenue are superseded by it.
 *
 * Owner v10 (19 Dec 2026, R30 Q19): «عمولة المنصة ورسومها فقط هي إيراد للمنصة». A
 * staff receipt counts for the platform's part only; the provider's part
 * (receipts.provider_share) is answered beside the collections
 * (`receiptSharesTotal` / `receiptSharesCount`). A receipt that does not say its
 * share is in neither: `unclassifiedReceipts` gives their number and total, whatever
 * their date, until a person classifies each. Before 20270122_12 the receipts count
 * whole, as they did, and `unclassifiedReceipts` is null.
 *
 * The page used to render a hardcoded six-month series and four invented
 * KPIs («٣٠١٬٠٠٠ ر.س», «١٢٤٧» عميل مدفوع, …). This route answers with the
 * real ledger instead: `public.payments` where `status = 'paid'` (the
 * gateway path, currently gated off — see the payments_gateway flag) plus
 * `public.receipts` (the manual path the office actually uses today; see
 * 20260826_receipts.sql). Both are "money the office has actually received",
 * which is the only honest definition of revenue this platform can print.
 *
 * Since the Moyasar gateway (20261022_10) the main source is
 * `public.payment_orders` (ticket 8 A4, owner package 13 Nov): the platform's
 * own orders (`merchant = 'platform'`) paid in LIVE mode (`live = true`, so
 * test payments never count), at their total with VAT, on `paid_at`; their
 * refunds (`refunded_halalas`, on `refunded_at`) go to the refunds figures.
 * An office's own client payments (`merchant = 'office'`) are the office's
 * money, not the platform's, and are left out.
 *
 * `public.subscriptions` is read too, but NOT folded into the revenue sum —
 * a subscription can be admin-granted with no payment behind it (see the
 * entitlements build), so counting `subscription_plans.price_monthly` as
 * money received would be inventing a figure, exactly what this pass exists
 * to remove. It only backs `activePaidSubscriptions`, a plain count.
 *
 * l7 decision 3: a TEST ACCOUNT's payment_orders (profiles.is_demo or
 * public.test_accounts, not staff — testAccountIds.ts) never count, even a
 * live one paid before 20261127_80 confined them to test mode.
 * `testAccountsExcluded` / `testAccountsComplete` say so on the page.
 *
 * SERVICE-ROLE CLIENT, ON PURPOSE. `payments` grants SELECT only to the
 * request's participants (requester/assigned_to — see
 * 20260518_client_workflow_backend_ready.sql), `receipts` grants SELECT only
 * to the requester (20260826_receipts.sql), and `subscriptions` grants SELECT
 * only to `user_id = auth.uid()` (20260603_phase1_003_subscriptions_billing.sql).
 * None of the three has an admin-wide policy, so the RLS-scoped client an
 * admin's own session would use answers every one of these queries with zero
 * rows — not "no revenue", but a false negative from a policy gap. The same
 * gap is why /api/v1/admin/receipts, /api/v1/admin/payments and
 * /api/v1/admin/audit-log all read through requireAdmin() + the service-role
 * client rather than the caller's own RLS session; this route follows that
 * established pattern rather than inventing a different one.
 */

const MONTHS = 6;

export async function GET() {
  // l16 (C35): the staff-role gate (least privilege, staffRoles.ts), not admin-only.
  const gate = await requireStaff("payments.read");
  if (!gate.ok) return gate.response;

  try {
    const admin = await createServiceClient();
    const reference = new Date();
    // Six calendar months back from the first of the current month, in UTC —
    // matches buildMonthlyBuckets()'s own month math exactly.
    const windowStart = new Date(
      Date.UTC(reference.getUTCFullYear(), reference.getUTCMonth() - (MONTHS - 1), 1),
    ).toISOString();

    const [paymentsRes, receiptsRes, subscriptionsRes, ordersRes, orderRefundsRes, testAccounts] = await Promise.all([
      admin
        .from("payments")
        .select("amount, created_at")
        .eq("status", "paid")
        .gte("created_at", windowStart),
      admin
        .from("receipts")
        .select("amount, issued_at, provider_share")
        .gte("issued_at", windowStart),
      admin
        .from("subscriptions")
        .select("id, tier", { count: "exact" })
        .eq("status", "active")
        .neq("tier", "free"),
      admin
        .from("payment_orders")
        .select("user_id, total_halalas, paid_at")
        .eq("merchant", "platform")
        .eq("live", true)
        .eq("status", "paid")
        .gte("paid_at", windowStart),
      admin
        .from("payment_orders")
        .select("user_id, refunded_halalas")
        .eq("merchant", "platform")
        .eq("live", true)
        .gt("refunded_halalas", 0)
        .gte("refunded_at", windowStart),
      readTestAccountIds(admin),
    ]);

    if (paymentsRes.error) {
      console.error("[admin/revenue] payments read failed:", paymentsRes.error.message);
      return NextResponse.json({ error: "تعذّرت قراءة سجل المدفوعات." }, { status: 500 });
    }
    let receipts: ReturnType<typeof splitReceipts>;
    let unclassifiedReceipts: { count: number; total: number } | null = null;
    if (isMissingShareColumn(receiptsRes.error?.code)) {
      // 20270122_12 has not run: as before it
      const whole = await admin.from("receipts").select("amount, issued_at").gte("issued_at", windowStart);
      if (whole.error) {
        console.error("[admin/revenue] receipts read failed:", whole.error.message);
        return NextResponse.json({ error: "تعذّرت قراءة سندات القبض." }, { status: 500 });
      }
      receipts = splitReceipts((whole.data ?? []).map((r) => ({ amount: r.amount, issued_at: r.issued_at as string, provider_share: 0 })));
    } else if (receiptsRes.error) {
      console.error("[admin/revenue] receipts read failed:", receiptsRes.error.message);
      return NextResponse.json({ error: "تعذّرت قراءة سندات القبض." }, { status: 500 });
    } else {
      receipts = splitReceipts(receiptsRes.data ?? []);
      unclassifiedReceipts = await readUnclassifiedReceipts(admin);
      if (!unclassifiedReceipts) return NextResponse.json({ error: "تعذّرت قراءة سندات القبض." }, { status: 500 });
    }
    if (subscriptionsRes.error) {
      console.error("[admin/revenue] subscriptions read failed:", subscriptionsRes.error.message);
      return NextResponse.json({ error: "تعذّرت قراءة الاشتراكات." }, { status: 500 });
    }

    if (ordersRes.error || orderRefundsRes.error) {
      const e = ordersRes.error ?? orderRefundsRes.error;
      console.error("[admin/revenue] payment_orders read failed:", e?.code, e?.message);
      return NextResponse.json({ error: "تعذّرت قراءة طلبات الدفع." }, { status: 500 });
    }

    // l20 (L20-08): money received through an admin payment link — LIVE mode
    // only, status paid (a refunded / voided link is no longer revenue), on
    // paid_at. Before 20261215_20 runs the table is missing: nothing is added.
    // l20 fixer (review L-3): a test account's link (buyer or creator) is not revenue, as orders.
    const linksRes = await admin
      .from("admin_payment_links")
      .select("total_halalas, paid_at, user_id, created_by")
      .eq("mode", "live")
      .eq("status", "paid")
      .gte("paid_at", windowStart);
    if (linksRes.error && !["42P01", "PGRST205"].includes(linksRes.error.code ?? "")) {
      console.error("[admin/revenue] admin_payment_links read failed:", linksRes.error.code);
      return NextResponse.json({ error: "تعذّرت قراءة روابط السداد." }, { status: 500 });
    }

    const ledgerRows: LedgerRow[] = [
      ...(linksRes.error ? [] : linksRes.data ?? []).filter((r) => !isTestAccountLink(testAccounts.ids, r)).map((r) => ({ amount: Number(r.total_halalas) / 100, occurredAt: r.paid_at as string })),
      ...(ordersRes.data ?? []).filter((r) => !isTestAccountId(testAccounts.ids, r.user_id)).map((r) => ({ amount: Number(r.total_halalas) / 100, occurredAt: r.paid_at as string })),
      ...receipts.platform,
    ];

    const months = buildMonthlyBuckets(ledgerRows, reference, MONTHS);
    const orderRefunds = (orderRefundsRes.data ?? []).filter((r) => !isTestAccountId(testAccounts.ids, r.user_id));
    const refundsTotal = orderRefunds.reduce((acc, r) => acc + Number(r.refunded_halalas ?? 0) / 100, 0);
    // Rule ح٢٠: the lawyers' and offices' own collections, in the same window.
    const collectionsTotal = (paymentsRes.data ?? []).reduce((acc, r) => acc + Number(r.amount ?? 0), 0);

    return NextResponse.json({
      data: months,
      total: months.length,
      activePaidSubscriptions: subscriptionsRes.count ?? subscriptionsRes.data?.length ?? 0,
      refundsTotal,
      refundsCount: orderRefunds.length,
      collectionsTotal,
      collectionsCount: (paymentsRes.data ?? []).length,
      receiptSharesTotal: receipts.providerTotal,
      receiptSharesCount: receipts.providerCount,
      unclassifiedReceipts,
      testAccountsExcluded: testAccounts.ids.size,
      testAccountsComplete: testAccounts.complete,
    });
  } catch (err) {
    console.error("[admin/revenue] Unexpected error:", err);
    return NextResponse.json({ error: "تعذّرت قراءة بيانات الإيرادات." }, { status: 500 });
  }
}
