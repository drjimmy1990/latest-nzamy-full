"use client";

/**
 * PlansStep — the plans step of a sign-up, two levels (L-31 / L-35, owner
 * package 12-11). Phase 1: a lawyer and a law firm on /register/provider
 * step 4, before the account exists (a guest), so it has no button of its
 * own: the host page's «أرسل الطلب» continues, and the choice leaves as the
 * sign-up's `next` (src/lib/pricing/plansStep.ts).
 *
 *   - Level 1: the category's cards; nothing paid is picked by default.
 *     Level 2: the picked card's durations, team sizes or point packs, each
 *     priced by the book (the launch price only from the server's map), then
 *     a summary with the VAT total (cardTotalWithVat, the server's VAT answer)
 *     and what the option includes (the /pricing card's own lines).
 *   - The code box (guest): the code is recorded and rides to checkout, which
 *     checks it once the account exists; LAWYER30 is explained here, with a
 *     go-to to the library month in place (owner decision D4).
 *   - Owner update (11 Dec): «عندك كود؟» sits at the bottom, ALWAYS — under
 *     the entry summary too — and is not tied to a product: a code with no
 *     plan finishes the step (plansStep.isCodeOnly → LAWYER30's activation or
 *     /redeem once the account exists), and leaving a plan keeps the code.
 *   - An entry that already names a choice (an offer, a plan link) opens as
 *     its summary, with «تغيير الباقة».
 *   - PlansChoiceContinue: step 5's «أكمل اختيارك» for a choice that waits.
 *   - Phase 2, the individual (the client form, owner v3 11 Dec): «ابدأ مجاناً»
 *     is a main card (freeCard); «ربعي» shows «قريباً» and is never picked
 *     (soon); the point packs are an add-on row and one service a choice with
 *     no product (addon / href), under the main cards.
 */

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "@phosphor-icons/react";
import { getComparisonList } from "@/constants/pricing/pricing.common";
import { getPlanList } from "@/constants/pricingData";
import { useLibraryTrial } from "@/components/marketing/useLibraryTrial";
import { useLaunchPrices } from "@/hooks/useLaunchPrices";
import { useTopupOffers } from "@/hooks/useTopupOffers";
import { useVatRegistered } from "@/hooks/useVatRegistered";
import { usePaymentsStatus } from "@/hooks/usePaymentsStatus";
import { VatNoticeText } from "@/components/pricing/VatNoticeText";
import PlansOfferStrip from "@/components/pricing/PlansOfferStrip";
import { cardTotalWithVat } from "@/lib/pricing/cardPrice";
import { bookEntry } from "@/lib/pricing/priceBook";
import { normalizeCouponCode } from "@/lib/payments/couponRules";
import { SALE_PAUSED_LINE_AR, saleGatewayPaused } from "@/lib/payments/checkoutView";
import { LAWS_OFFER_ITEM_ID } from "@/lib/campaigns/lawsOfferStage";
import { LIBRARY_TRIAL_COUPON, LIBRARY_TRIAL_PLAN } from "@/lib/campaigns/libraryTrialOffer";
import {
  PLANS_CODE_CHECKED_NEXT_AR,
  PLANS_CODE_CHECKED_NEXT_EN,
  PLANS_CODE_PRICE_BEFORE_AR,
  PLANS_CODE_PRICE_BEFORE_EN,
  PLANS_CODE_SAVE_NOTE_AR,
  PLANS_CODE_SAVE_NOTE_EN,
  PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR,
  PLANS_CODE_SAVE_NOTE_SIGNED_IN_EN,
  PLANS_CODE_NOTE_AR,
  PLANS_CODE_NOTE_EN,
  PLANS_CONFIG,
  cardFromPrice,
  choiceName,
  firmTeamLabel,
  guestCodeNote,
  lawyer30Choice,
  lawyer30State,
  optionCycle,
  optionLabel,
  pickedCardChoice,
  optionPrice,
  plansCard,
  sameChoice,
  type GuestCodeNote,
  type PlansCard,
  type PlansCategory,
  type PlansChoice,
} from "@/lib/pricing/plansStep";

// The provider step 4 card classes (Steps.tsx), so light and dark match.
const CARD = "relative w-full rounded-2xl border p-4 text-start transition-all";
const CARD_ON = "border-royal/40 bg-royal/5 ring-1 ring-royal/30 dark:bg-royal/20";
const CARD_OFF = "border-slate-200/70 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-dark-card";
const PILL = "w-full rounded-xl border px-3 py-2.5 text-start text-xs transition-all";
const BOX = "rounded-2xl border border-slate-200/70 bg-white p-4 dark:border-white/10 dark:bg-dark-card";
const INPUT =
  "w-full rounded-xl border border-slate-200 bg-white py-2.5 px-4 text-sm text-ink placeholder:text-ink-faint outline-none focus:border-royal focus:ring-2 focus:ring-royal/10 transition-all dark:border-white/10 dark:bg-dark-card dark:placeholder:text-gray-600 dark:focus:border-gold dark:focus:ring-gold/10";
const LINK = "text-xs font-semibold text-royal underline-offset-2 hover:underline dark:text-gold";
const GOLD_TAG = "rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-bold text-royal dark:text-gold";

/** What the picked option includes: the /pricing card's own lines (lawyers', firms', individuals' or the library's tab). */
function includedLines(category: PlansCategory, itemId: string, isAr: boolean): string[] {
  const tab = category === "consultant" ? "providers" : category === "firm" ? "firms" : category === "individual" ? "individuals" : "lawyers";
  const lists = [getPlanList(tab, isAr), getPlanList("lawyers", isAr, { libraryMode: true })];
  for (const list of lists) {
    const plan = list.find((p) => p.id === itemId);
    if (plan) {
      return [...plan.features.ai, ...plan.features.platform, ...plan.features.support].filter(
        (f): f is string => typeof f === "string" && f.trim() !== "",
      );
    }
  }
  return [];
}

function Radio({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${on ? "border-royal bg-royal" : "border-slate-300 dark:border-white/20"}`}
    >
      {on && <Check size={9} weight="bold" className="text-white" />}
    </span>
  );
}

export default function PlansStep({
  category,
  isAr,
  choice,
  entryChoice,
  onChoice,
  signedIn = false,
  libraryLocked = false,
}: {
  category: PlansCategory;
  isAr: boolean;
  choice: PlansChoice;
  /** The choice the sign-up link named (preselected), or null. */
  entryChoice: PlansChoice | null;
  onChoice: (choice: PlansChoice) => void;
  /** The account already exists (onboarding's last step): no «بعد إنشاء حسابك». */
  signedIn?: boolean;
  libraryLocked?: boolean;
}) {
  const lang = isAr ? "ar" : "en";
  const sar = isAr ? "ر.س" : "SAR";
  // «من» only when the card has several prices (the smart plan is sold yearly only: its one price).
  const fromLabel = (c: PlansCard, from: string) =>
    c.options.length > 1 ? (isAr ? `من ${from} ${sar}` : `From ${sar} ${from}`) : isAr ? `${from} ${sar}` : `${sar} ${from}`;
  const launch = useLaunchPrices();
  const topupOffers = useTopupOffers();
  const vatRegistered = useVatRegistered();
  // LAWYER30 is an advocate's offer: the campaign is read for the lawyer only.
  const trial = useLibraryTrial(category === "lawyer");
  const campaign = trial.campaign;
  const trialEnd = campaign && campaign !== "loading" && campaign.state === "live"
    ? Date.parse(campaign.endsAt) - trial.offsetMs : null;
  const [expiredAt, setExpiredAt] = useState<number | null>(null);
  useEffect(() => {
    if (trialEnd === null) return;
    let timer: number;
    const schedule = () => {
      const delay = trialEnd - Date.now();
      timer = window.setTimeout(() => {
        if (Date.now() >= trialEnd) setExpiredAt(trialEnd);
        else schedule();
      }, Math.max(0, Math.min(delay, 2_147_483_647)));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [trialEnd]);
  const l30 = category !== "lawyer" || (campaign && campaign !== "loading" && campaign.couponCode !== LIBRARY_TRIAL_COUPON)
    ? "unknown" : trialEnd !== null && trialEnd === expiredAt ? "ended" : lawyer30State(campaign);
  const fromEntry = entryChoice !== null && entryChoice.option !== null && sameChoice(choice, entryChoice);
  const [expanded, setExpanded] = useState(!fromEntry);
  const [team, setTeam] = useState<string | null>(choice.card === "office" ? (choice.option?.itemId ?? null) : null);

  const cards = PLANS_CONFIG[category].cards.filter(c => !libraryLocked || (c.key !== "library" && c.key !== "bundle"));
  const providerPlans = category === "provider" ? getPlanList("providers", isAr) : [];
  const freeCard = PLANS_CONFIG[category].freeCard;
  // Phase 2 (owner v3, 09 item 5): the add-on (point packs) and the no-product
  // choice (one service) sit under the main cards, not among them.
  const mainCards = cards.filter((c) => !c.addon && !c.href);
  const extraCards = cards.filter((c) => c.addon || c.href);
  const active = plansCard(category, choice.card);
  const applied = normalizeCouponCode(choice.coupon);
  // With the free card on the step (the individual), «ابدأ مجاناً» is that card: the line under the cards is for a code only.
  const showLeave = !freeCard || !!applied;
  const note = guestCodeNote(category, choice, l30);

  const pickCard = (c: PlansCard) => {
    // «ربعي» («قريباً», owner v3 08) is never picked.
    if (c.soon || c.key === choice.card) return;
    setTeam(null);
    onChoice(pickedCardChoice(c, choice.coupon));
  };
  // Leaving the plan keeps the code (owner update, 11 Dec): no code → free; a code → the code alone.
  const leavePlan = () => {
    setTeam(null);
    onChoice({ card: null, option: null, coupon: choice.coupon });
  };
  const codeBox = choice.card === "founder" ? null : (
    <PlansCodeBox
      isAr={isAr}
      choice={choice}
      note={note}
      signedIn={signedIn}
      onChoice={onChoice}
      onLeavePlan={leavePlan}
      onGoto={() => {
        setTeam(null);
        onChoice(lawyer30Choice());
      }}
    />
  );
  // L-31 (أ) / L-33: the gold offer strip, at the top of the step.
  const offerStrip = (
    <PlansOfferStrip
      category={category}
      isAr={isAr}
      coupon={choice.coupon}
      keepForm={!signedIn}
      trial={l30 === "live" ? trial : { ...trial, campaign: null }}
      founderSelected={choice.card === "founder"}
      onChoice={(c) => {
        setTeam(null);
        onChoice(c);
      }}
    />
  );

  // ── an entry that named a choice: its summary, until «تغيير الباقة» ──
  if (category === "ngo" || category === "government") {
    const plans = getPlanList(category, isAr);
    const selectedId = choice.card ?? (category === "ngo" ? "ngo-free" : "gov-eval");
    const selected = plans.find(p => p.id === selectedId);
    const limit = category === "ngo" ? getComparisonList(category, isAr)
      .flatMap(group => group.rows)
      .find(row => row.feature === (isAr ? "إدارة المتطوعين" : "Volunteer Management"))?.[selectedId] : null;
    return (
      <div>
        <div role="radiogroup" aria-label={isAr ? "الباقات" : "Plans"} className="grid gap-3 sm:grid-cols-3">
          {plans.map(plan => {
            const card = cards.find(c => c.key === plan.id);
            if (!card && plan.id !== (category === "ngo" ? "ngo-free" : "gov-eval")) return null;
            const on = plan.id === selectedId;
            return <button type="button" role="radio" key={plan.id} aria-checked={on}
              onClick={() => card ? pickCard(card) : leavePlan()} className={CARD + " " + (on ? CARD_ON : CARD_OFF)}>
              <Radio on={on} /> <strong>{plan.name}</strong>
              <span className="mt-2 block text-xs">{card ? (isAr ? card.descAr : card.descEn) : plan.priceYearly}</span>
            </button>;
          })}
        </div>
        {selected && <div aria-live="polite" className="mt-3 rounded-xl bg-royal/5 p-4 text-sm">
          <p>{selected.name} · {selected.priceYearly} {selected.periodYearly}</p>
          {typeof limit === "string" && <p>{isAr ? "إدارة المتطوعين" : "Volunteer management"} · {limit}</p>}
          {active && <p>{isAr ? "يمكنك مراجعة طلب عرض السعر قبل إرساله. اختيار الباقة لا يفعّل اشتراكاً." : "Review the quote request before sending. Selecting a plan does not activate a subscription."}</p>}
        </div>}
      </div>
    );
  }

  if (!expanded && fromEntry && choice.option) {
    const viaOffer = choice.via === "laws-offer";
    const price = viaOffer ? null : optionPrice(choice.option, launch, lang);
    const name = viaOffer
      ? isAr
        ? (bookEntry(LAWS_OFFER_ITEM_ID)?.labelAr ?? "عرض المكتبة الترحيبي للمحامين")
        : "The lawyers' welcome library offer"
      : choiceName(category, choice, lang);
    return (
      <div>
      {offerStrip}
      <div className={`${CARD} ${CARD_ON}`}>
        <div className="text-xs text-ink-muted dark:text-gray-400">{isAr ? "اختيارك" : "Your choice"}</div>
        <div className="mt-1 text-sm font-bold text-ink">{name}</div>
        {price && (
          <div className="mt-1 text-sm font-extrabold text-royal dark:text-gold">
            {price.original && <span className="me-2 text-xs font-normal text-ink-faint line-through dark:text-gray-500">{price.original}</span>}
            {price.price} {sar}
          </div>
        )}
        {applied && !viaOffer && (
          <div className="mt-1 text-xs text-ink-muted dark:text-gray-400">
            {isAr ? "الكود: " : "Code: "}
            <span dir="ltr" className="font-mono font-bold">{applied}</span>
          </div>
        )}
        <p className="mt-2 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
          {viaOffer
            ? isAr
              ? "تكمل العرض نفسه بعد إنشاء حسابك وتوثيق ترخيصك."
              : "You continue the same offer once your account exists and your licence is verified."
            : isAr
              ? "تكمل هذا الاختيار بعد إنشاء حسابك، ولا يُخصم شيء قبل صفحة الدفع."
              : "You continue this choice once your account exists; nothing is charged before the payment page."}
        </p>
        <button type="button" onClick={() => setExpanded(true)} className={`mt-3 ${LINK}`}>
          {isAr ? "تغيير الباقة" : "Change plan"}
        </button>
      </div>
      {category !== "provider" && codeBox}
      </div>
    );
  }

  const teamPicked = active?.teamSizes ? (team ?? (choice.option?.itemId ?? null)) : null;
  const shownOptions = active ? (active.teamSizes ? active.options.filter((o) => o.itemId === teamPicked) : active.options) : [];
  const level2 = active ? (isAr ? active.level2Ar : active.level2En) : "";
  const picked = choice.option;
  const pickedPrice = picked ? optionPrice(picked, launch, lang) : null;
  const total = choice.option ? cardTotalWithVat({ id: choice.option.itemId }, optionCycle(choice.option), launch, lang, vatRegistered) : null;
  const included = picked ? includedLines(category, picked.itemId, isAr) : [];

  return (
    <div>
      {offerStrip}

      {/* Level 1 */}
      <div className="text-sm font-semibold text-ink">{isAr ? "ماذا تريد؟" : "What would you like?"}</div>
      <div role="radiogroup" aria-label={isAr ? "الباقات" : "Plans"} className="mt-3 grid grid-cols-2 gap-3">
        {/* Phase 2: «ابدأ مجاناً» as a main card (the individual) — no plan, the code (if any) kept. */}
        {freeCard && (
          <button type="button" role="radio" aria-checked={choice.card === null} onClick={leavePlan} className={`${CARD} ${choice.card === null ? CARD_ON : CARD_OFF}`}>
            <div className="flex items-start gap-2">
              <span className="mt-0.5"><Radio on={choice.card === null} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-ink">{isAr ? freeCard.titleAr : freeCard.titleEn}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-ink-muted dark:text-gray-400">{isAr ? freeCard.descAr : freeCard.descEn}</div>
              </div>
            </div>
          </button>
        )}
        {mainCards.map((c) => {
          const on = choice.card === c.key;
          const from = cardFromPrice(c, lang);
          // Owner v3 (08): shown as a main choice, not for sale yet — no price, no button.
          if (c.soon) {
            return (
              <div key={c.key} aria-disabled="true" className={`${CARD} border-dashed border-slate-300 bg-slate-50/60 dark:border-white/15 dark:bg-white/[0.03]`}>
                <div className="text-sm font-bold text-ink-muted dark:text-gray-300">{isAr ? c.titleAr : c.titleEn}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-ink-muted dark:text-gray-400">{isAr ? c.descAr : c.descEn}</div>
                <span className={`mt-1.5 inline-block ${GOLD_TAG}`}>{isAr ? "قريباً" : "Coming soon"}</span>
              </div>
            );
          }
          return (
            <button key={c.key} type="button" role="radio" aria-checked={on} onClick={() => pickCard(c)} className={`${CARD} ${on ? CARD_ON : CARD_OFF}`}>
              <div className="flex items-start gap-2">
                <span className="mt-0.5"><Radio on={on} /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-ink">{isAr ? c.titleAr : c.titleEn}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-ink-muted dark:text-gray-400">{isAr ? c.descAr : c.descEn}</div>
                  {from && (
                    <div className="mt-1.5 text-[11px] font-semibold text-royal dark:text-gold">
                      {fromLabel(c, from)}
                    </div>
                  )}
                  {l30 === "live" && category === "lawyer" && c.key === "library" && (
                    <span className={`mt-1.5 inline-block ${GOLD_TAG}`}>{isAr ? "شهر مجاناً بالكود" : "A free month with the code"}</span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
      {/* Phase 2: the point packs and one service, under the main cards — each replaces the plan (one item to checkout). */}
      {category === "provider" && (
        <p className="mt-3 text-sm">{isAr ? "أساسي مجاناً بعمولة " : "Free basic plan with commission "}
          {providerPlans.find(p => p.id === "provider-free")?.commissionPct}%
          {isAr ? " عند التنفيذ. الاشتراك المدفوع بطلب يراجعه الفريق بعد التسجيل." : ". Paid requests are reviewed after registration."}
        </p>
      )}
      {extraCards.length > 0 && (
        <div role="radiogroup" aria-label={isAr ? "خيارات أخرى" : "Other options"} className="mt-3 space-y-2">
          {extraCards.map((c) => {
            const provider = providerPlans.find(p => p.id === c.key);
            const on = choice.card === c.key;
            const from = cardFromPrice(c, lang);
            return (
              <button key={c.key} type="button" role="radio" aria-checked={on} onClick={() => pickCard(c)} className={`${PILL} ${on ? CARD_ON : CARD_OFF}`}>
                <span className="flex items-center gap-2">
                  <Radio on={on} />
                  <span className="font-semibold text-ink">
                    {isAr ? "أو " : "Or "}
                    {isAr ? c.titleAr : c.titleEn}
                  </span>
                  <span className="text-ink-muted dark:text-gray-400">· {isAr ? c.descAr : c.descEn}</span>
                  {provider && <span className="ms-auto">{provider.priceYearly} {provider.periodYearly} · {provider.desc}</span>}
                  {from && <span className="ms-auto font-semibold text-royal dark:text-gold">{fromLabel(c, from)}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {showLeave && (choice.card ? (
        <button type="button" onClick={leavePlan} className={`mt-3 ${LINK}`}>
          {applied ? (isAr ? "أو تابع بالكود وحده، دون باقة" : "Or continue with the code alone, no plan") : isAr ? "أو ابدأ مجاناً الآن" : "Or start free now"}
        </button>
      ) : (
        <p className="mt-3 text-xs text-ink-muted dark:text-gray-400">
          {applied
            ? isAr
              ? signedIn ? "لم تختر باقة: تكمل بالكود وحده، ويُوجَّه إلى ما يخصّه." : "لم تختر باقة: تكمل بالكود وحده، ويُوجَّه إلى ما يخصّه بعد إنشاء حسابك."
              : signedIn ? "No plan picked: you continue with the code alone; it is taken where it belongs." : "No plan picked: you continue with the code alone; it is taken where it belongs once your account exists."
            : isAr
              ? signedIn ? "لم تختر باقة: يبقى حسابك مجانياً، ويمكنك الاشتراك لاحقاً." : "لم تختر باقة: يبدأ حسابك مجانياً، ويمكنك الاشتراك لاحقاً."
              : signedIn ? "No plan picked: your account stays free; you can subscribe later." : "No plan picked: your account starts free; you can subscribe later."}
        </p>
      ))}

      {/* Phase 2: one service — no product, no level 2; its price shows on the services list. */}
      {active?.href && category !== "provider" && (
        <p className={`mt-4 ${BOX} p-3 text-xs leading-relaxed text-ink-muted dark:text-gray-400`}>
          {isAr
            ? signedIn ? "تختار الخدمة من قائمة الخدمات، ويظهر سعرها قبل الطلب. ليست اشتراكاً." : "بعد إنشاء حسابك تختار الخدمة من قائمة الخدمات، ويظهر سعرها قبل الطلب. ليست اشتراكاً."
            : signedIn ? "You pick the service from the list; its price shows before you order. Not a subscription." : "Once your account exists you pick the service from the list; its price shows before you order. Not a subscription."}
        </p>
      )}

      {/* Level 2 — the picked card only */}
      {active && !active.href && (
        <div className="mt-5">
          {active.teamSizes && (
            <>
              <div className="text-sm font-semibold text-ink">{isAr ? "حجم الفريق" : "Team size"}</div>
              <div role="radiogroup" aria-label={isAr ? "حجم الفريق" : "Team size"} className="mt-2 grid grid-cols-1 gap-2">
                {active.teamSizes.map((id) => {
                  const on = teamPicked === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => {
                        setTeam(id);
                        const keep = active.options.find((o) => o.itemId === id && o.billing === choice.option?.billing) ?? null;
                        onChoice({ ...choice, option: keep });
                      }}
                      className={`${PILL} ${on ? CARD_ON : CARD_OFF}`}
                    >
                      <span className="flex items-center gap-2 font-semibold text-ink"><Radio on={on} />{firmTeamLabel(id, lang)}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {shownOptions.length > 0 && (
            <>
              <div className={`${active.teamSizes ? "mt-4 " : ""}text-sm font-semibold text-ink`}>{level2}</div>
              <div role="radiogroup" aria-label={level2} className="mt-2 grid grid-cols-2 gap-2">
                {shownOptions.map((o) => {
                  const on = picked?.itemId === o.itemId && picked.billing === o.billing;
                  const price = optionPrice(o, launch, lang);
                  return (
                    <button
                      key={`${o.itemId}:${o.billing}`}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => onChoice({ ...choice, option: o })}
                      className={`${PILL} ${on ? CARD_ON : CARD_OFF}`}
                    >
                      <span className="flex items-center gap-2 font-semibold text-ink"><Radio on={on} />{optionLabel(o, lang, topupOffers)}</span>
                      {price && (
                        <span className="mt-1 block font-bold text-royal dark:text-gold">
                          {price.original && <span className="me-1.5 font-normal text-ink-faint line-through dark:text-gray-500">{price.original}</span>}
                          {price.price} {sar}
                        </span>
                      )}
                      {/* Ruling 3: the month keeps its book price; «مجاناً بالكود» only while LAWYER30 is live, only for the advocate. */}
                      {l30 === "live" && category === "lawyer" && o.itemId === LIBRARY_TRIAL_PLAN && (
                        <span className={`mt-1 inline-block ${GOLD_TAG}`}>{isAr ? "مجاناً بكود LAWYER30" : "Free with LAWYER30"}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {!picked && (
            <p role="status" aria-live="polite" className="mt-2 text-xs text-amber-800 dark:text-amber-300">
              {active.teamSizes && !teamPicked
                ? isAr
                  ? `اختر حجم الفريق ثم المدة لإكمال اختيارك، ${applied ? "أو تابع بالكود وحده" : "أو ابدأ مجاناً"}.`
                  : `Pick the team size, then the duration, to complete your choice — ${applied ? "or continue with the code alone" : "or start free"}.`
                : isAr
                  ? `اختر ${level2} لإكمال اختيارك، ${applied ? "أو تابع بالكود وحده" : "أو ابدأ مجاناً"}.`
                  : `Pick the ${level2.toLowerCase()} to complete your choice — ${applied ? "or continue with the code alone" : "or start free"}.`}
            </p>
          )}

          {/* The summary: the price, the VAT total, and what it includes. */}
          {picked && pickedPrice && (
            <div className={`mt-4 ${BOX} p-3 text-xs`}>
              <div className="font-semibold text-ink">
                {isAr ? "اخترت: " : "You chose: "}
                {choiceName(category, choice, lang)} — {pickedPrice.price} {sar}
              </div>
              {total && <div className="mt-1 text-ink-muted dark:text-gray-400">{total}</div>}
              <VatNoticeText lang={lang} className="mt-1 block text-[11px] text-ink-faint dark:text-gray-500" />
              {included.length > 0 && (
                <details className="mt-2">
                  <summary className={`cursor-pointer ${LINK}`}>{isAr ? "ماذا يشمل؟" : "What is included?"}</summary>
                  <ul className="mt-1.5 space-y-1">
                    {included.map((line) => (
                      <li key={line} className="flex items-start gap-1.5 text-ink-muted dark:text-gray-400">
                        <Check size={10} weight="bold" className="mt-0.5 shrink-0 text-royal dark:text-gold" />
                        {line}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {/* Secondary: a team library or extra seats are sold by sales (the catalog's link), in a new tab so the form is kept. */}
          {active.salesLine && (
            <a href={active.salesLine.href} target="_blank" rel="noopener" className={`mt-3 inline-block ${LINK}`}>
              {isAr ? active.salesLine.ar : active.salesLine.en}
            </a>
          )}
        </div>
      )}

      {/* Owner update (11 Dec): «عندك كود؟» at the bottom, always. */}
      {category !== "provider" && codeBox}
    </div>
  );
}

/**
 * «عندك كود؟» (L-35; owner update, 11 Dec): always shown, not tied to a
 * product. The code is recorded only (a guest has no account to check it
 * against): LAWYER30 is explained here, any other code is checked as soon as
 * the account exists (plansStep.guestCodeNote). A plan whose checkout takes no
 * code (the point packs) offers «تابع بالكود وحده».
 */
function PlansCodeBox({
  isAr,
  choice,
  note,
  signedIn,
  onChoice,
  onLeavePlan,
  onGoto,
}: {
  isAr: boolean;
  choice: PlansChoice;
  note: GuestCodeNote;
  /** The account exists: «checked-later» says the next step checks it. */
  signedIn: boolean;
  onChoice: (choice: PlansChoice) => void;
  onLeavePlan: () => void;
  onGoto: () => void;
}) {
  const [codeInput, setCodeInput] = useState("");
  const [codeError, setCodeError] = useState(false);
  const applied = normalizeCouponCode(choice.coupon);
  const applyCode = () => {
    const code = normalizeCouponCode(codeInput);
    if (!code) {
      setCodeError(true);
      return;
    }
    setCodeError(false);
    setCodeInput("");
    onChoice({ ...choice, coupon: code });
  };
  return (
    <div className={`mt-5 ${BOX}`}>
      <label htmlFor="plans-code" className="text-sm font-semibold text-ink">{isAr ? "عندك كود؟" : "Have a code?"}</label>
      {/* Owner v6: the box saves a code — when it is checked, before one is saved;
          once saved, the «checked-later» note below says it again. */}
      {!applied && (
        <p className="mt-1 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
          {signedIn
            ? isAr ? PLANS_CODE_SAVE_NOTE_SIGNED_IN_AR : PLANS_CODE_SAVE_NOTE_SIGNED_IN_EN
            : isAr ? PLANS_CODE_SAVE_NOTE_AR : PLANS_CODE_SAVE_NOTE_EN}
        </p>
      )}
      {applied && choice.option && (
        <p className="mt-1 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
          {isAr ? PLANS_CODE_PRICE_BEFORE_AR : PLANS_CODE_PRICE_BEFORE_EN}
        </p>
      )}
      {applied ? (
        <div className="mt-2 flex items-center justify-between gap-2">
          <span dir="ltr" className="font-mono text-sm font-bold text-ink">{applied}</span>
          <button type="button" onClick={() => onChoice({ ...choice, coupon: null })} className={LINK}>
            {isAr ? "إزالة" : "Remove"}
          </button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <input
            id="plans-code"
            dir="ltr"
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value);
              setCodeError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyCode();
              }
            }}
            placeholder={isAr ? "الكود" : "Code"}
            autoComplete="off"
            className={INPUT}
          />
          <button
            type="button"
            onClick={applyCode}
            disabled={codeInput.trim() === ""}
            className="shrink-0 rounded-xl border border-royal px-4 text-sm font-semibold text-royal transition-colors hover:bg-royal/5 disabled:opacity-40 dark:border-gold dark:text-gold dark:hover:bg-gold/10"
          >
            {isAr ? "حفظ الكود" : "Save code"}
          </button>
        </div>
      )}
      {codeError && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">
          {isAr ? "صيغة الكود غير صحيحة: استخدم الحروف الإنجليزية والأرقام والشرطة أو الشرطة السفلية." : "Invalid code format: use Latin letters, digits, hyphens or underscores."}
        </p>
      )}
      {note !== "none" && (
        <p role="status" aria-live="polite" className="mt-2 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
          {signedIn && note === "checked-later"
            ? isAr ? PLANS_CODE_CHECKED_NEXT_AR : PLANS_CODE_CHECKED_NEXT_EN
            : isAr ? PLANS_CODE_NOTE_AR[note] : PLANS_CODE_NOTE_EN[note]}
        </p>
      )}
      {note === "lawyer30-goto" && (
        <button
          type="button"
          onClick={onGoto}
          className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-royal px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-royal-light"
        >
          {isAr ? "انتقل لعرض المكتبة" : "Go to the library offer"}
          {isAr ? <ArrowLeft size={12} /> : <ArrowRight size={12} />}
        </button>
      )}
      {note === "code-not-for-option" && (
        <button
          type="button"
          onClick={onLeavePlan}
          className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-royal px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-royal-light"
        >
          {isAr ? "تابع بالكود وحده" : "Continue with the code alone"}
          {isAr ? <ArrowLeft size={12} /> : <ArrowRight size={12} />}
        </button>
      )}
    </div>
  );
}

/**
 * Step 5's «أكمل اختيارك» for a choice made on the plans step that waits on
 * this page (its checkout, with the code). Mounted only once the mobile is
 * confirmed, so the payment-status read is never refused. While online
 * payment is off it says so; the checkout page says the rest.
 */
export function PlansChoiceContinue({ href, name, codeOnly = false, isAr }: { href: string; name: string; codeOnly?: boolean; isAr: boolean }) {
  const payments = usePaymentsStatus();
  // A grant code (/redeem) needs no online payment; a checkout does (the LAWYER30 month's included).
  const quote = href.startsWith("/contact?");
  const paused = saleGatewayPaused(payments) && href.startsWith("/checkout");
  return (
    <div className="rounded-2xl border-2 border-royal bg-royal/5 p-4 text-start dark:bg-royal/20">
      <div className="text-sm font-bold text-royal dark:text-gold">{isAr ? <>اختيارك: «<bdi>{name}</bdi>»</> : <>Your choice: <bdi>{name}</bdi></>}</div>
      <p className="mt-1.5 text-xs leading-relaxed text-ink-muted dark:text-gray-400">
        {quote ? (isAr ? "راجع بيانات الطلب في صفحة التواصل قبل الإرسال." : "Review your request on the contact page before sending.") : paused
          ? isAr
            ? SALE_PAUSED_LINE_AR
            : "Sale is paused: online payment is not switched on yet."
          : codeOnly
            ? isAr
              ? "نتحقق من الكود الآن ونوجّهك إلى ما يخصّه، دون استهلاكه قبل التفعيل أو الدفع."
              : "We check the code now and take you where it belongs; it is not spent before activation or payment."
            : isAr
              ? "أكمل اختيارك من صفحة الدفع؛ حسابك مجاني حتى ذلك الحين."
              : "Finish your choice on the payment page; your account is free until then."}
      </p>
      <a
        href={href}
        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-royal px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-royal-light"
      >
        {quote ? (isAr ? "اطلب عرض سعر" : "Request a quote") : isAr ? "أكمل اختيارك" : "Continue your choice"}
        {isAr ? <ArrowLeft size={14} /> : <ArrowRight size={14} />}
      </a>
    </div>
  );
}
