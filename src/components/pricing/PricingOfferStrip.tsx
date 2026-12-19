"use client";

import { Crown } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { useLibraryTrial } from "@/components/marketing/useLibraryTrial";
import type { AudienceTab } from "@/constants/pricing/pricing.types";
import { LAWS_OFFER_PATH } from "@/lib/campaigns/libraryTrialOffer";
import { FOUNDER_PLAN_ANCHOR } from "@/lib/pricing/founderCard";
import type { FounderPlanOffers } from "@/lib/pricing/founderPlanCards";
import { useAdvocateOffers } from "./useAdvocateOffers";
import { advocateOffersShown, founderPlanForAudience, founderPlanStripLine } from "./pricingSections";

/**
 * /pricing's gold offers strip (release 30, track F; owner v9, 16 Dec 2026,
 * OWN15-06 and file 10), right above the one duration switch:
 *
 *   - «محامون»: the founder lawyer membership and LAWYER30, for a guest, an
 *     advocate (never a consultant) and, since owner v10 (19 Dec 2026), an
 *     admin, who only looks: no buy action — the same lines as the plans step
 *     (useAdvocateOffers), each linking to its own place: the founder card on
 *     this page, the LAWYER30 page;
 *   - «أفراد» / «شركات»: the client / company founder plan while its sale is
 *     open (the server's seats and last day), linking to its card below.
 *
 * Every line goes by itself when its offer ends, fills up or pauses; with no
 * line, nothing renders. `founderOffers` is the page's one read of
 * GET /api/v1/campaigns/founder-plans (null while it loads).
 */
const LINK =
  "shrink-0 rounded-xl bg-royal px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-royal/90 dark:bg-gold dark:text-[#0B3D2E]";

interface StripLine {
  key: string;
  title: string;
  detail: string;
  href: string;
}

/**
 * `onFounderLine`: the founder lawyer card (#founder-plan) is hidden in the
 * lawyers' «المكتبة القانونية» section, so its line first opens «كل الخدمات»
 * (the card then scrolls itself into view on the hash).
 */
export function PricingOfferStrip({
  audience,
  isAr,
  founderOffers,
  nowMs,
  onFounderLine,
}: {
  audience: AudienceTab;
  isAr: boolean;
  founderOffers: FounderPlanOffers | null;
  /** The page clock (useDeadlineClock): the founder plan line goes at its sale's end (review L4). */
  nowMs?: number;
  onFounderLine?: () => void;
}) {
  const { loading, isLoggedIn, userType, practiceKind } = useUser();
  const advocate = audience === "lawyers" && advocateOffersShown({ loading, isLoggedIn, userType, practiceKind });
  const trial = useLibraryTrial(advocate);
  const advocateLines = useAdvocateOffers(trial, isAr, advocate);

  const lines: StripLine[] = advocate
    ? advocateLines.map((l) => ({ key: l.key, title: l.title, detail: l.detail, href: l.key === "founder" ? `#${FOUNDER_PLAN_ANCHOR}` : LAWS_OFFER_PATH }))
    : [];
  const id = founderPlanForAudience(audience);
  const founder = id && isAr ? founderPlanStripLine(id, founderOffers ? founderOffers[id] : null, nowMs) : null;
  if (founder) lines.push({ key: "founder-plan", ...founder });
  if (lines.length === 0) return null;

  return (
    <section aria-label={isAr ? "العروض" : "Offers"} className="mx-auto mt-6 max-w-3xl space-y-2 text-start">
      {lines.map((line) => (
        <div key={line.key} className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-gold bg-gold/5 px-4 py-2.5 dark:bg-gold/10">
          <Crown size={18} weight="fill" className="shrink-0 text-[#C8A762]" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-ink">{line.title}</div>
            {line.detail && <div className="mt-0.5 text-[11px] font-semibold text-[#8a6d2b] dark:text-gold">{line.detail}</div>}
          </div>
          <a href={line.href} onClick={line.key === "founder" ? onFounderLine : undefined} className={LINK}>
            {isAr ? "تفاصيل العرض" : "Offer details"}
          </a>
        </div>
      ))}
    </section>
  );
}
