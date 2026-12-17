"use client";

import Link from "next/link";
import { Lightning } from "@phosphor-icons/react";
import { INDIVIDUAL_TOPUP_LINE_AR } from "@/lib/payments/individualTopup";
import type { IndividualTopupView } from "@/hooks/useIndividualTopup";
import { SALE_PAUSED_LINE_AR } from "@/lib/payments/checkoutView";

/**
 * IndividualTopupCard — owner ق٢٦-٦ (batch l19): «شحن ١٠٠» / «شحن ٢٥٠» in the
 * individual's wallet, for the AI tools priced in points and for the smart
 * plan's subscriber once his year's fair use is used. Anchored #topup (the
 * AI screens' «اشحن رصيدك» link). Shown to an individual only (the packs'
 * buyers); every other account renders nothing.
 *
 * l19 review (pay S2) + owner ٢٥١ (l20): to an ind-ai subscriber (his own
 * `subscriptions` rows, read through RLS — indAiActiveFrom), or to any
 * individual while the quick answer is usable for him (it is open to every
 * individual for points since ٢٥١). Neither → no card: it never sells
 * points he cannot spend (topupCardShown).
 *
 * l26: the decision and its reads moved to useIndividualTopup, which the
 * wallet page calls once: the page's line says «أدناه» only while this card
 * is drawn, from the same answer.
 */
export default function IndividualTopupCard({ isDark, topup }: { isDark: boolean; topup: IndividualTopupView }) {
  if (topup.state !== "shown") return null;
  const { buttons, paused } = topup;
  return (
    <section
      id="topup"
      aria-labelledby="topup-title"
      className={`rounded-2xl border p-5 ${isDark ? "bg-zinc-900 border-white/[0.06]" : "bg-white border-zinc-100 shadow-sm"}`}
    >
      <div className="flex items-center gap-2">
        <Lightning size={18} weight="fill" className="text-amber-500" />
        <h2 id="topup-title" className={`text-sm font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>
          شحن رصيد النقاط
        </h2>
      </div>
      <p className={`mt-2 text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
        {INDIVIDUAL_TOPUP_LINE_AR}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {buttons.map((b) =>
          b.waiting ? (
            <span
              key={b.id}
              aria-disabled="true"
              className="flex flex-col items-center justify-center rounded-xl bg-[#0B3D2E]/60 px-4 py-3 text-white"
            >
              <span className="text-sm font-bold">{b.labelAr}</span>
              <span className="text-center text-[11px] text-white/70">{b.pointsAr}</span>
              {b.discountAr && <span className="text-center text-[11px] font-bold text-[#C8A762]">{b.discountAr}</span>}
            </span>
          ) : (
            <Link
              key={b.id}
              href={b.href}
              className="flex flex-col items-center justify-center rounded-xl bg-[#0B3D2E] px-4 py-3 text-white transition-colors hover:bg-[#0a5040]"
            >
              <span className="text-sm font-bold">{b.labelAr}</span>
              <span className="text-center text-[11px] text-white/70">{b.pointsAr}</span>
              {b.discountAr && <span className="text-center text-[11px] font-bold text-[#C8A762]">{b.discountAr}</span>}
            </Link>
          ),
        )}
      </div>
      {paused && (
        <p className={`mt-3 text-[11px] leading-relaxed ${isDark ? "text-amber-300" : "text-amber-700"}`}>{SALE_PAUSED_LINE_AR}</p>
      )}
    </section>
  );
}
