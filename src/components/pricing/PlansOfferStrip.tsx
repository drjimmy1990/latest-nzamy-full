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
 *   - A founder plan on sale (release 30): a solid gold line to its own page.
 *   - Nothing while loading or on a failed read (no guess), and nothing at all
 *     for a category whose strip is off.
 */

import type { LibraryTrialRead } from "@/components/marketing/useLibraryTrial";
import { FOUNDER_PLAN_ID } from "@/lib/membership/founderPlan";
import { FOUNDER_PLAN_CAMPAIGNS, type FounderPlanCampaignId } from "@/lib/membership/founderCampaigns";
import { lawyer30Choice } from "@/lib/pricing/plansStep";
import { useFounderPlanOffers } from "@/hooks/useFounderPlanOffers";
import { useAdvocateOffers } from "./useAdvocateOffers";
import { founderPlanStripLine, founderSaleEndMs } from "./pricingSections";
import { useDeadlineClock } from "./useDeadlineClock";
import { offerEndsLineAr } from "@/lib/offers/offerRules";
import { PLANS_OFFER_STRIP, offerChoiceFor } from "@/lib/pricing/plansOfferStrip";
import type { PlansCategory, PlansChoice } from "@/lib/pricing/plansStep";
import { reportOfferEvent, useOffers } from "@/components/offers/useOffers";

const GOLD_TAG = "rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-royal dark:text-gold";
const USE_BTN =
  "shrink-0 rounded-xl bg-royal px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-royal/90 dark:bg-gold dark:text-[#0B3D2E]";

function AdvocateOffers({ trial, selected, isAr, onChoice }: {
  trial: LibraryTrialRead;
  selected: boolean;
  isAr: boolean;
  onChoice: (choice: PlansChoice) => void;
}) {
  // Release 30 (track F): the lines are useAdvocateOffers', shared with /pricing's gold strip.
  const lines = useAdvocateOffers(trial, isAr);
  const offers: { title: string; detail: string; choice: PlansChoice; expires: number }[] = [];
  for (const line of lines) {
    const pick = line.key === "lawyer30" ? lawyer30Choice() : offerChoiceFor("lawyer", { planRef: FOUNDER_PLAN_ID }, null);
    if (pick?.option) offers.push({ title: line.title, detail: line.detail, choice: pick, expires: line.expires });
  }

  if (!offers.length && !selected) return null;
  return (
    <section aria-label={isAr ? "العروض" : "Offers"} className="mb-5 space-y-2">
      {offers.map((offer) => {
        const chosen = selected && offer.choice.card === "founder";
        return (
          <div key={offer.choice.card} className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-gold bg-gold/5 px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-ink">{offer.title}</div>
              <div className="text-xs text-ink-muted dark:text-gray-400">{offer.detail}</div>
            </div>
            <button type="button" className={USE_BTN} disabled={chosen}
              onClick={() => { if (Date.now() < offer.expires) onChoice(offer.choice); }}>
              {chosen ? (isAr ? "تم الاختيار" : "Selected") : (isAr ? "استخدم العرض" : "Use the offer")}
            </button>
          </div>
        );
      })}
      {selected && !offers.some((o) => o.choice.card === "founder") && (
        <p role="status">{isAr ? "اخترت باقة المحامي المؤسس. يُراجَع توفرها عند المتابعة." : "Founding lawyer membership selected. Availability is checked at checkout."}</p>
      )}
    </section>
  );
}

/**
 * Release 30 (owner v9, 16 Dec 2026, file 10): a founder plan on sale (the
 * client founder for an individual) — its name, the server's seats left and
 * last day, and «استخدم العرض» to its own page (beside a sign-up form). Gone
 * while it loads, and by itself once the sale is not open or its last day has
 * ended (the page clock, release 30 review L4).
 */
function FounderPlanLine({ id, isAr, keepForm }: { id: FounderPlanCampaignId; isAr: boolean; keepForm: boolean }) {
  const offers = useFounderPlanOffers();
  const now = useDeadlineClock([founderSaleEndMs(offers?.[id]?.endsOn)]);
  const line = founderPlanStripLine(id, offers ? offers[id] : null, now);
  if (!line || !isAr) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl border-2 border-gold bg-gold/5 px-4 py-2.5 dark:bg-gold/10">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-ink">{line.title}</div>
        {line.detail && <div className="mt-0.5 text-[11px] font-semibold text-[#8a6d2b] dark:text-gold">{line.detail}</div>}
      </div>
      <a href={FOUNDER_PLAN_CAMPAIGNS[id].path} target={keepForm ? "_blank" : undefined} rel={keepForm ? "noopener" : undefined} className={USE_BTN}>
        استخدم العرض
      </a>
    </div>
  );
}

export default function PlansOfferStrip({
  category,
  isAr,
  coupon,
  onChoice,
  keepForm,
  trial,
  founderSelected,
}: {
  trial: LibraryTrialRead;
  founderSelected: boolean;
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
  if (category === "lawyer") {
    return <AdvocateOffers trial={trial} selected={founderSelected} isAr={isAr} onChoice={onChoice} />;
  }
  if (live.length === 0 && cfg.proposed.length === 0 && !cfg.founderPlan) return null;
  return (
    <section aria-label={isAr ? "العروض" : "Offers"} className="mb-5 space-y-2 empty:hidden">
      {cfg.founderPlan && <FounderPlanLine id={cfg.founderPlan} isAr={isAr} keepForm={keepForm} />}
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
