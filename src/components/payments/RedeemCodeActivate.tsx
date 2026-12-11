"use client";

/**
 * RedeemCodeActivate — /redeem's «تفعيل الكود» for a grant code given at
 * sign-up with no plan (L-31 owner update, owner package 12-11). The code is
 * shown, not typed again, and is activated by the existing POST
 * /api/v1/coupons/redeem — the same route, gates and answers as the gift box
 * (RedeemCodeBox, which this does not change) — only when the button is
 * pressed: nothing is sent when the page opens, so arriving spends nothing.
 * A granted code refreshes the session (a free plan changes the tier, as the
 * gift box does, C-13) but never re-renders this server page: each render of
 * /redeem spends a coupon try.
 */

import { useState } from "react";
import Link from "next/link";
import { redeemDoneAr } from "@/lib/payments/freeActivationView";
import { accountRedeemDoneAr } from "@/lib/payments/accountCouponView";
import { refreshUserSession } from "@/hooks/useUser";

type Result = { ok: boolean; msg: string; receiptHref?: string; href?: string; hrefLabel?: string };

/** A link the server sends: an internal path only. */
function safeHref(href: unknown): string | undefined {
  return typeof href === "string" && /^\/[a-z0-9/?=&_-]*$/i.test(href) && !href.startsWith("//") ? href : undefined;
}

export function RedeemCodeActivate({ code }: { code: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function activate() {
    if (busy || result?.ok) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/v1/coupons/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        kind?: string;
        note?: string;
        points?: number;
        labelAr?: string;
        billing?: string;
        receiptNumber?: string;
        redemptionId?: string;
        days?: number;
        endsAt?: string;
        href?: string;
        hrefLabel?: string;
      };
      const link = { href: safeHref(body.href), hrefLabel: typeof body.hrefLabel === "string" ? body.hrefLabel : undefined };
      if (!res.ok) {
        setResult({ ok: false, msg: body.error ?? "تعذّر تفعيل الكود، حاول مرة أخرى بعد قليل", ...link });
      } else if (body.kind === "discount") {
        setResult({ ok: true, msg: body.note ?? "هذا كود خصم شراء — استخدمه في صفحة الدفع عند الاشتراك.", ...link });
      } else {
        const kind = body.kind ?? "";
        const account = accountRedeemDoneAr({ kind, days: body.days, points: body.points, endsAt: body.endsAt, receiptNumber: body.receiptNumber });
        setResult({
          ok: true,
          msg: account ?? redeemDoneAr({ kind, points: body.points, labelAr: body.labelAr, billing: body.billing, receiptNumber: body.receiptNumber }),
          receiptHref: body.redemptionId ? `/dashboard/billing/activation/${body.redemptionId}` : undefined,
        });
        void refreshUserSession();
      }
    } catch {
      setResult({ ok: false, msg: "تعذّر الاتصال بالخادم" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-3">
        <span dir="ltr" className="rounded-xl border border-zinc-300 bg-white px-4 py-2.5 font-mono text-sm font-bold text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
          {code}
        </span>
        <button
          type="button"
          onClick={activate}
          disabled={busy || result?.ok === true}
          className="rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#0E4D3A] disabled:opacity-60 dark:bg-[#C8A762] dark:text-[#0B3D2E]"
        >
          {busy ? "جارٍ التفعيل…" : "تفعيل الكود"}
        </button>
      </div>
      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={`mt-3 text-sm font-semibold ${result.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}
        >
          {result.msg}
          {result.receiptHref ? (
            <>
              {" "}
              <Link href={result.receiptHref} className="underline">
                عرض الإيصال
              </Link>
            </>
          ) : null}
          {result.href ? (
            <>
              {" "}
              <Link href={result.href} className="underline">
                {result.hrefLabel ?? "اذهب إلى الباقات"}
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
