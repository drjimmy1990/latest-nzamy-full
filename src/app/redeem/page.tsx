import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { RedeemCodeActivate } from "@/components/payments/RedeemCodeActivate";
import { VatNoticeText } from "@/components/pricing/VatNoticeText";
import { ACCOUNT_FROZEN_PATH, freezeStateFromUser } from "@/lib/auth/accountFreeze";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { COUPONS_UNAVAILABLE_AR, isFirstOrderCoupon, normalizeCouponCode, type CouponRow } from "@/lib/payments/couponRules";
import { COUPON_ATTEMPTS, RATE_LIMITED_AR } from "@/lib/payments/couponAttempts";
import { COUPON_COLUMNS, alreadyUsed, hasEarlierPaidOrder } from "@/lib/payments/couponServer";
import { findLibraryTrialCampaign } from "@/lib/library/libraryTrialCore";
import { couponForAccount } from "@/lib/offers/couponForAccount";
import {
  ACTIVATE_NOTE_AR,
  CODE_INVALID_AR,
  PICK_PRICE_NOTE_AR,
  campaignCodeDestination,
  couponCodeDestination,
  type CodeDestination,
} from "@/lib/payments/couponDestination";

/**
 * /redeem?code=<code> — L-31 owner update (owner package 12-11, 11 Dec): the
 * page a code given at sign-up WITH NO PLAN lands on once the account exists
 * (the sign-up's next, kept across an interruption — keptChoice.ts). It sends
 * the code where it belongs, from the existing rules (couponDestination.ts):
 *   - a free-month campaign's code → its plan's checkout with the code
 *     (the advocates' LAWYER30: LIBRARY_TRIAL_ACTIVATE_HREF, which waits for
 *     the licence as today);
 *   - a grant code (free plan, points, library days) → what it grants and a
 *     «تفعيل الكود» button (the existing POST /api/v1/coupons/redeem, on a
 *     click only);
 *   - a discount code for one product → that checkout with the code; for
 *     several → what it is and those products, each with the code filled in;
 *   - otherwise checkout's own sentence.
 * Reads only: nothing is written and no code is spent here. Every visit spends
 * one coupon try (couponAttempts.ts), as the preview does: the page tells
 * whether a code exists. Signed-out → /login?next=<this page>. Arabic only.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "الكود | نظامي",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const PRIMARY =
  "inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0E4D3A]";
const CARD = "rounded-2xl border border-zinc-300 bg-white p-6 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 sm:p-8";

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Navbar />
      <main dir="rtl" lang="ar" className="min-h-[70dvh] bg-zinc-50 px-4 pb-20 pt-32 dark:bg-[#0A0A0A]">
        <div className="mx-auto max-w-xl">{children}</div>
      </main>
      <Footer />
    </>
  );
}

function Notice({ title, action = null }: { title: string; action?: { href: string; label: string } | null }) {
  return (
    <Shell>
      <section className={CARD}>
        <h1 className="text-xl font-bold sm:text-2xl">{title}</h1>
        <div className="mt-6 flex flex-wrap gap-3">
          {action ? (
            <Link href={action.href} className={PRIMARY}>
              {action.label}
            </Link>
          ) : null}
          <Link href="/pricing" className={PRIMARY}>
            العودة إلى الباقات
          </Link>
        </div>
      </section>
    </Shell>
  );
}

function Destination({ dest }: { dest: Exclude<CodeDestination, { kind: "go" }> }) {
  if (dest.kind === "refused") {
    return <Notice title={dest.messageAr} action={dest.href && dest.hrefLabel ? { href: dest.href, label: dest.hrefLabel } : null} />;
  }
  if (dest.kind === "activate") {
    return (
      <Shell>
        <section className={CARD}>
          <h1 className="text-xl font-bold sm:text-2xl">{dest.whatAr}</h1>
          <p className="mt-2 text-sm leading-7 text-zinc-600 dark:text-zinc-400">{ACTIVATE_NOTE_AR}</p>
          <RedeemCodeActivate code={dest.code} />
        </section>
      </Shell>
    );
  }
  return (
    <Shell>
      <section className={CARD}>
        <h1 className="text-xl font-bold sm:text-2xl">{dest.whatAr}</h1>
        <p className="mt-2 text-sm leading-7 text-zinc-600 dark:text-zinc-400">
          اختر الباقة التي تريد استخدام الكود{" "}
          <span dir="ltr" className="font-mono font-bold">
            {dest.code}
          </span>{" "}
          عليها؛ يبقى الكود مُدخلاً في صفحة الدفع.
        </p>
        <ul className="mt-5 space-y-2">
          {dest.services && <li><Link className="block rounded-xl border px-4 py-3 font-semibold" href="/services">الخدمات الفردية · أدخل الكود عند طلب الخدمة</Link></li>}
          {dest.options.map((o) => (
            <li key={`${o.itemId}:${o.billing}`}>
              <Link
                href={o.href}
                className="flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm transition-colors hover:border-[#0B3D2E] dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-[#C8A762]"
              >
                <span className="font-semibold">
                  {o.labelAr}
                  {o.billingAr ? <span className="font-normal text-zinc-600 dark:text-zinc-400"> — {o.billingAr}</span> : null}
                </span>
                <span className="shrink-0 font-bold text-[#0B3D2E] dark:text-[#C8A762]">{o.priceAr}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs leading-6 text-zinc-600 dark:text-zinc-400">{PICK_PRICE_NOTE_AR}</p>
        <VatNoticeText className="mt-1 block text-xs text-zinc-500 dark:text-zinc-400" />
      </section>
    </Shell>
  );
}

export default async function RedeemPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const code = normalizeCouponCode(typeof sp.code === "string" ? sp.code : null);
  const selfHref = code ? `/redeem?code=${encodeURIComponent(code)}` : "/redeem";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(selfHref)}`);
  if (freezeStateFromUser(user).frozen) redirect(ACCOUNT_FROZEN_PATH);
  if (!code) return <Notice title={CODE_INVALID_AR} />;

  // The answer tells whether a code exists: one try of the buyer's coupon budget, as the preview.
  if (!COUPON_ATTEMPTS.check(user.id).ok) return <Notice title={RATE_LIMITED_AR} />;
  COUPON_ATTEMPTS.spend(user.id);

  let admin: Awaited<ReturnType<typeof createServiceClient>>;
  try {
    admin = await createServiceClient();
  } catch {
    return <Notice title={COUPONS_UNAVAILABLE_AR} />;
  }

  // 1. a free-month campaign's code first (as the redeem route and checkout's step 2t)
  const campaign = await findLibraryTrialCampaign(admin, code);
  if (campaign.failed) return <Notice title={COUPONS_UNAVAILABLE_AR} />;
  let dest: CodeDestination | null = campaign.row ? campaignCodeDestination(campaign.row) : null;

  // 2. the coupon row, and the two facts of this buyer the rules read
  if (!dest) {
    const { data, error } = await admin.from("coupons").select(COUPON_COLUMNS).eq("code", code).maybeSingle();
    if (error) return <Notice title={COUPONS_UNAVAILABLE_AR} />;
    const row = couponForAccount(data as (CouponRow & { plan_granted?: unknown }) | null, user.id);
    const { data: profile, error: profileErr } = await admin.from("profiles").select("user_type").eq("id", user.id).maybeSingle();
    if (profileErr) return <Notice title={COUPONS_UNAVAILABLE_AR} />;
    const rawType = (profile as { user_type?: unknown } | null)?.user_type;
    const userType = typeof rawType === "string" ? rawType : null;
    let used = false;
    let earlier = false;
    if (row && (row.discount_type === "fixed" || row.discount_type === "percentage")) {
      const u = await alreadyUsed(admin, row.id, user.id);
      if (u === null) return <Notice title={COUPONS_UNAVAILABLE_AR} />;
      used = u;
      if (isFirstOrderCoupon(row)) {
        const e = await hasEarlierPaidOrder(admin, user.id);
        if (e === null) return <Notice title={COUPONS_UNAVAILABLE_AR} />;
        earlier = e;
      }
    }
    dest = couponCodeDestination(row, { userType, now: new Date(), alreadyUsed: used, hasEarlierPaidOrder: earlier });
  }

  if (dest.kind === "go") redirect(dest.href);
  return <Destination dest={dest} />;
}
