import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import ResultAutoRefresh from "@/components/payments/ResultAutoRefresh";
import { createServiceClient } from "@/lib/supabase/server";
import { isPublicToken, isReferenceCode, linkResultView, type LinkResultTone, type LinkResultView } from "@/lib/payments/paymentLinks";
import {
  LINK_COLUMNS,
  isMissingLinksObject,
  publicTokenMatches,
  resultPageShouldSync,
  syncPaymentLinkWith,
  type PaymentLinkRow,
} from "@/lib/payments/paymentLinksCore";
import { paymentLinkDeps } from "@/lib/payments/paymentLinksServer";

/**
 * /payments/link-result?ref=<NZY-PAY-…>&t=<token> — where Moyasar sends the
 * payer of an admin payment link (the invoice's success_url and back_url;
 * batch l20, L20-08). No sign-in: the payer may have no account.
 *
 *   - the reference AND its random token must match (publicTokenMatches),
 *     else one neutral «لم نعثر على عملية السداد» — a guessed (sequential)
 *     reference shows nothing;
 *   - while the link is open the server re-fetches the invoice from Moyasar
 *     with the secret key (syncPaymentLinkWith), at most once per 15 s per
 *     link — any query parameter Moyasar appends (id, status, message) is
 *     never read;
 *   - it shows the status, the reference, the amount and — once paid — the
 *     receipt number; never the customer's name, phone or e-mail.
 * Uncached (force-dynamic; next.config.ts sends private, no-store + noindex).
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "نتيجة السداد | نظامي",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function firstParam(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return typeof v === "string" && v.length > 0 && v.length <= 200 ? v : null;
}

const TONES: Record<LinkResultTone, string> = {
  success: "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200",
  pending: "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-200",
  closed: "border-zinc-300 bg-white text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100",
  failed: "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200",
};
const BUTTON = "inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-sm font-bold transition-colors";
const PRIMARY = `${BUTTON} bg-[#0B3D2E] text-white hover:bg-[#0E4D3A]`;
const SECONDARY = `${BUTTON} border border-zinc-300 text-zinc-800 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-200 dark:hover:bg-zinc-800`;

const NOT_FOUND: LinkResultView = {
  tone: "closed",
  title: "لم نعثر على عملية السداد",
  body: "تأكد من فتح الرابط كما وصلك من بوابة الدفع، أو تواصل مع فريق نظامي.",
  details: [],
  payHref: null,
  refresh: false,
};
const UNAVAILABLE: LinkResultView = {
  tone: "pending",
  title: "الخدمة غير متاحة مؤقتاً",
  body: "تعذّر عرض حالة السداد الآن. حدّث الصفحة بعد لحظات.",
  details: [],
  payHref: null,
  refresh: false,
};

async function loadView(ref: string | null, token: string | null): Promise<LinkResultView> {
  if (!isReferenceCode(ref) || !isPublicToken(token)) return NOT_FOUND;
  let admin: Awaited<ReturnType<typeof createServiceClient>>;
  try {
    admin = await createServiceClient();
  } catch {
    return UNAVAILABLE;
  }
  const { data, error } = await admin
    .from("admin_payment_links")
    .select(`${LINK_COLUMNS},public_token`)
    .eq("reference_code", ref)
    .maybeSingle();
  if (error) {
    if (!isMissingLinksObject(error.code)) console.error("[payments/link-result] read failed:", error.code);
    return isMissingLinksObject(error.code) ? NOT_FOUND : UNAVAILABLE;
  }
  const row = data as (PaymentLinkRow & { public_token?: string }) | null;
  if (!row || !publicTokenMatches(token, row.public_token)) return NOT_FOUND;

  const now = new Date();
  let link: PaymentLinkRow = row;
  if (resultPageShouldSync(row, now)) {
    try {
      const synced = await syncPaymentLinkWith(paymentLinkDeps(admin), row.id, null);
      const fresh = synced.body.link as PaymentLinkRow | undefined;
      if (synced.status === 200 && fresh) link = fresh;
    } catch {
      console.error("[payments/link-result] the sync threw:", row.id);
    }
  }
  return linkResultView(link, now);
}

export default async function PaymentLinkResultPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const ref = firstParam(params.ref);
  const token = firstParam(params.t);
  const view = await loadView(ref, token);
  const refreshHref = ref && token ? `/payments/link-result?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(token)}` : "/payments/link-result";

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 dark:bg-zinc-950" dir="rtl">
      <Navbar />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:py-16">
        <section className={`rounded-2xl border p-6 sm:p-8 ${TONES[view.tone]}`} aria-live="polite">
          <h1 className="text-xl font-bold sm:text-2xl">{view.title}</h1>
          <p className="mt-3 leading-7">{view.body}</p>
          {view.details.length ? (
            <dl className="mt-5 grid gap-2 text-sm">
              {view.details.map(([k, v]) => (
                <div key={k} className="flex flex-wrap justify-between gap-2 rounded-xl border border-zinc-200 bg-white/60 px-4 py-2 dark:border-zinc-700 dark:bg-zinc-900/40">
                  <dt className="font-semibold">{k}</dt>
                  <dd className="font-mono" dir="auto">{v}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {view.refresh ? <ResultAutoRefresh refresh /> : null}
          <div className="mt-6 flex flex-wrap gap-3">
            {view.payHref ? (
              <a href={view.payHref} className={PRIMARY} rel="noopener noreferrer">
                العودة إلى صفحة السداد
              </a>
            ) : null}
            {view.refresh ? (
              <a href={refreshHref} className={SECONDARY}>
                تحديث الصفحة
              </a>
            ) : null}
            <Link href="/contact" className={SECONDARY}>
              تواصل معنا
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
