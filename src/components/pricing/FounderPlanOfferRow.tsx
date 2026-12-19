"use client";

import Link from "next/link";
import { CheckCircle, Crown } from "@phosphor-icons/react";
import { useVatRegistered } from "@/hooks/useVatRegistered";
import type { AudienceTab } from "@/constants/pricing/pricing.types";
import { FOUNDER_PLAN_CARDS, founderPlanPriceRows, type FounderPlanOffers } from "@/lib/pricing/founderPlanCards";
import { FounderPlanButton } from "./FounderPlanButton";
import { founderPlanAnchor, founderPlanCardShown, founderPlanForAudience, founderPlanReturnTo } from "./pricingSections";

/**
 * The client founder plan on «أفراد» and the company founder plan on «شركات»
 * (release 30, track F; owner v9, 16 Dec 2026, file 10 §0 and §4).
 *
 *   - Two cards side by side: the founder card FIRST in the markup, so in
 *     Arabic (right to left) it sits on the RIGHT and the ordinary yearly plan
 *     it is measured against on the left; stacked, the founder card is on top.
 *   - Every word and amount is track A's (FOUNDER_PLAN_CARDS,
 *     founderPlanPriceRows with the server's VAT answer); the seats left and
 *     the last day are the server's (FounderPlanButton prints them).
 *   - Shown while the sale is open, and while it is paused with the closed
 *     line instead of a button (the company sale starts paused); nothing
 *     while it loads, nothing once it is full, ended or closed.
 *   - The button keeps `campaign` and `returnTo` (this tab) through sign-in,
 *     sign-up and checkout (founderPlanCheckoutPath).
 *
 * Arabic only, like the founder landing pages it links to.
 */
export function FounderPlanOfferRow({ audience, isAr, offers, nowMs }: { audience: AudienceTab; isAr: boolean; offers: FounderPlanOffers | null; nowMs?: number }) {
  const vatRegistered = useVatRegistered();
  const id = founderPlanForAudience(audience);
  const offer = id && offers ? offers[id] : null;
  // review L4: gone at the end of the sale's last day by the page clock, without a reload
  if (!id || !isAr || !founderPlanCardShown(offer, nowMs)) return null;
  const card = FOUNDER_PLAN_CARDS[id];

  return (
    <section id={founderPlanAnchor(id)} dir="rtl" aria-label={card.titleAr} className="mx-auto max-w-[1200px] scroll-mt-24 px-4 pt-8">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-[2rem] bg-gradient-to-br from-[#E6CD8E] via-[#C8A762] to-[#8F7433] p-[3px]">
          <div className="h-full rounded-[calc(2rem-3px)] bg-white p-6 dark:bg-dark-card md:p-7">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/15 px-3 py-1 text-xs font-bold text-[#0B3D2E] dark:text-[#E6CD8E]">
              <Crown size={14} weight="fill" aria-hidden />
              {card.badgeAr}
            </span>
            <h2 className="mt-3 font-brand text-xl font-extrabold leading-snug text-[#0B3D2E] dark:text-white md:text-2xl">{card.titleAr}</h2>
            <p className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-300">{card.leadAr}</p>

            <p className="mt-4 font-brand text-3xl font-extrabold tabular-nums text-[#0B3D2E] dark:text-[#E6CD8E]">
              {card.priceAr} <small className="text-sm font-medium text-zinc-600 dark:text-zinc-400">ر.س قبل الضريبة</small>
            </p>
            <table className="my-3 w-full border-collapse text-sm text-zinc-700 dark:text-zinc-300" aria-label="تفصيل السعر">
              <tbody>
                {founderPlanPriceRows(id, vatRegistered).map(([label, value]) => (
                  <tr key={label} className="border-b border-dashed border-zinc-200 last:border-0 dark:border-white/10">
                    <td className="py-1.5">{label}</td>
                    <td className="py-1.5 text-left font-bold tabular-nums">{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">{card.termAr}</p>

            {card.scopeAr.length > 0 ? (
              <dl className="mt-4 space-y-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                {card.scopeAr.map((part) => (
                  <div key={part.titleAr}>
                    <dt className="inline font-bold text-[#0B3D2E] dark:text-[#E6CD8E]">{part.titleAr}: </dt>
                    <dd className="inline">{part.shortAr}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <ul className="mt-4 space-y-2">
              {card.benefitsAr.map((benefit) => (
                <li key={benefit} className="flex items-start gap-2 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                  <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-[#0B3D2E] dark:text-[#C8A762]" aria-hidden />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>

            <p className="mt-4 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{card.continuityAr}</p>

            <div className="mt-5">
              <FounderPlanButton id={id} offer={offer} returnTo={founderPlanReturnTo(id)} />
            </div>
            <Link href={card.href} className="mt-3 block text-center text-xs font-semibold text-[#0B3D2E] underline underline-offset-4 dark:text-[#C8A762]">
              تفاصيل الباقة وشروطها
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-center rounded-[2rem] border border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-dark-card md:p-7">
          <p className="text-xs font-bold text-zinc-600 dark:text-zinc-400">السعر المعتاد للمقارنة</p>
          <h3 className="mt-2 font-brand text-lg font-extrabold text-[#0B3D2E] dark:text-white">{card.referenceNameAr}</h3>
          <p className="mt-3 font-brand text-2xl font-extrabold tabular-nums text-zinc-700 dark:text-zinc-200">
            {card.referenceAr} <small className="text-sm font-medium text-zinc-600 dark:text-zinc-400">ر.س قبل الضريبة سنوياً</small>
          </p>
        </div>
      </div>
    </section>
  );
}
