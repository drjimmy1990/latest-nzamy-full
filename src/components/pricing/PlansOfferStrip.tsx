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
 *     for a category whose strip is off.
 */

import { useEffect, useState } from "react";
import type { LibraryTrialRead } from "@/components/marketing/useLibraryTrial";
import { LIBRARY_TRIAL_COUPON } from "@/lib/campaigns/libraryTrialOffer";
import { quote } from "@/lib/payments/catalog";
import { FOUNDER_PLAN_ID } from "@/lib/membership/founderPlan";
import { readFounderWindow } from "@/lib/founder/founderWindow";
import { FOUNDER_CARD_TITLE, founderEndsLine, founderOfferFromApi, founderPriceLine } from "@/lib/pricing/founderCard";
import { lawyer30Choice } from "@/lib/pricing/plansStep";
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
  const [founder, setFounder] = useState<{ end: string; expires: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const ctrl = new AbortController();
    const timeout = window.setTimeout(() => ctrl.abort(), 8000);
    void fetch("/api/v1/campaigns/active", { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const body = await res.json();
        const offer = founderOfferFromApi(body);
        const w = readFounderWindow(body, { date: res.headers.get("date"), age: res.headers.get("age") });
        if (ctrl.signal.aborted || offer.state !== "open" || w.kind !== "window" || w.source !== "api" || w.state !== "live") return;
        const end = founderEndsLine(offer.endsOn);
        if (end && w.serverNowMs >= w.startsAtMs && w.serverNowMs < w.endsAtMs) {
          setFounder({ end: isAr ? end : `Last day: ${offer.endsOn}`, expires: Date.now() + (w.endsAtMs - w.serverNowMs) });
        }
      })
      .catch(() => undefined)
      .finally(() => window.clearTimeout(timeout));
    return () => { ctrl.abort(); window.clearTimeout(timeout); };
  }, [isAr]);

  const c = trial.campaign;
  const library = c && c !== "loading" && c.state === "live" && c.couponCode === LIBRARY_TRIAL_COUPON ? c : null;
  const trialEnd = library ? Date.parse(library.endsAt) - trial.offsetMs : 0;
  const founderEnd = founder?.expires ?? 0;
  useEffect(() => {
    const next = Math.min(...[trialEnd, founderEnd].filter((t) => t > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(2_147_483_647, Math.max(1, next - Date.now())));
    return () => window.clearTimeout(timer);
  }, [trialEnd, founderEnd, now]);

  const offers: { title: string; detail: string; choice: PlansChoice; expires: number }[] = [];
  if (library && trialEnd > now) {
    const pick = lawyer30Choice();
    if (pick.option) offers.push({
      title: isAr ? `المكتبة مجاناً لمدة ${library.trialDays} يوماً بكود LAWYER30` : `Free library access for ${library.trialDays} days with LAWYER30`,
      detail: isAr ? ["بعد اعتماد الترخيص", offerEndsLineAr(library.endsAt)].filter(Boolean).join(" · ") : `After licence approval · Ends ${new Date(Date.parse(library.endsAt) - 1).toLocaleDateString("en-GB", { timeZone: "Asia/Riyadh" })}`,
      choice: pick, expires: trialEnd,
    });
  }
  const pick = offerChoiceFor("lawyer", { planRef: FOUNDER_PLAN_ID }, null);
  const q = quote(FOUNDER_PLAN_ID, "once");
  const price = isAr ? founderPriceLine() : q.ok ? `SAR ${(q.totalHalalas / 100).toFixed(2)} total` : null;
  if (founder && founderEnd > now && pick && price) offers.push({
    title: isAr ? FOUNDER_CARD_TITLE : "Founding lawyer membership",
    detail: isAr ? `${price} · ${founder.end} · حتى نفاد المقاعد` : `${price} · ${founder.end} · Subject to seat availability`,
    choice: pick, expires: founderEnd,
  });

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
