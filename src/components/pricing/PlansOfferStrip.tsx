"use client";

/**
 * PlansOfferStrip — the gold offer strip at the top of the plans step (owner
 * v3: L-31 (أ), L-33, L-35; the rules and the config are in
 * src/lib/pricing/plansOfferStrip.ts).
 *
 *   - A live offer: a solid gold frame, one line — its title, its end date
 *     (the server's), and «استخدم العرض». The button picks the offer's plan in
 *     place when this screen sells it; otherwise it opens the offer's page —
 *     beside the form on a sign-up (keepForm), so nothing typed is lost.
 *   - A proposed offer: a dashed gold frame with «قريباً» and one line, and no
 *     link, price or button until the owner approves it.
 *   - Nothing while loading or on a failed read (no guess), and nothing at all
 *     for a category whose strip is off (the lawyer and the firm for now).
 */

import { offerEndsLineAr } from "@/lib/offers/offerRules";
import { PLANS_OFFER_STRIP, offerChoiceFor } from "@/lib/pricing/plansOfferStrip";
import type { PlansCategory, PlansChoice } from "@/lib/pricing/plansStep";
import { reportOfferEvent, useOffers } from "@/components/offers/useOffers";

const GOLD_TAG = "rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-royal dark:text-gold";
const USE_BTN =
  "shrink-0 rounded-xl bg-royal px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-royal/90 dark:bg-gold dark:text-[#0B3D2E]";

export default function PlansOfferStrip({
  category,
  isAr,
  coupon,
  onChoice,
  keepForm,
}: {
  category: PlansCategory;
  isAr: boolean;
  /** The code on the step, kept when an offer picks its plan. */
  coupon: string | null;
  onChoice: (choice: PlansChoice) => void;
  /** A sign-up form: an offer's own page opens in a new tab. */
  keepForm: boolean;
}) {
  const cfg = PLANS_OFFER_STRIP[category];
  const reply = useOffers(cfg.live);
  const live = cfg.live && reply ? reply.offers : [];
  if (live.length === 0 && cfg.proposed.length === 0) return null;
  return (
    <section aria-label={isAr ? "العروض" : "Offers"} className="mb-5 space-y-2">
      {live.map((o) => {
        const inPlace = offerChoiceFor(category, o, coupon);
        const ends = offerEndsLineAr(o.endsAt);
        return (
          <div key={o.id} className="flex items-center gap-3 rounded-2xl border-2 border-gold bg-gold/5 px-4 py-2.5 dark:bg-gold/10">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-bold text-ink">{o.title}</div>
              {ends && <div className="mt-0.5 text-[11px] font-semibold text-[#8a6d2b] dark:text-gold">{ends}</div>}
            </div>
            {inPlace ? (
              <button
                type="button"
                onClick={() => {
                  reportOfferEvent(o.id, "click");
                  onChoice(inPlace);
                }}
                className={USE_BTN}
              >
                {isAr ? "استخدم العرض" : "Use the offer"}
              </button>
            ) : (
              <a
                href={o.ctaHref}
                target={keepForm ? "_blank" : undefined}
                rel={keepForm ? "noopener" : undefined}
                onClick={() => reportOfferEvent(o.id, "click")}
                className={USE_BTN}
              >
                {isAr ? "استخدم العرض" : "Use the offer"}
              </a>
            )}
          </div>
        );
      })}
      {cfg.proposed.map((p) => (
        <div key={p.id} aria-disabled="true" className="rounded-2xl border-2 border-dashed border-gold/60 bg-gold/5 px-4 py-2.5 dark:bg-gold/10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-ink">{isAr ? p.titleAr : p.titleEn}</span>
            <span className={GOLD_TAG}>{isAr ? "قريباً" : "Coming soon"}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-ink-muted dark:text-gray-400">{isAr ? p.lineAr : p.lineEn}</div>
        </div>
      ))}
    </section>
  );
}
