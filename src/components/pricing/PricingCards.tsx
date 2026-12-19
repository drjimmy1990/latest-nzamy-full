"use client";

import { createContext, useContext, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence, useMotionValue, useTransform } from "framer-motion";
import {
  Check, Crown, ArrowLeft, Buildings,
  Lightning, Coins, Gavel, Users, CheckCircle
} from "@phosphor-icons/react";
import type { Plan, AudienceTab, Billing } from "@/constants/pricingData";
import { lawyerServicesTable, LAWYER_ARCHIVE_NOTE } from "@/constants/pricing/pricing.lawyers";
import { aiToolPointsLabel, aiToolPriceUnit } from "@/lib/ai/toolPointsDisplay";
import { pricingRowSoonLabel } from "@/lib/ai/aiToolsLive";
import PointsAudienceTable from "./PointsAudienceTable";
import { useAiToolsLive } from "./useAiToolsLive";
import { useUser } from "@/hooks/useUser";
import { withSignupBilling } from "@/lib/pricing/signupPlan";
import { usePaymentsStatus } from "@/hooks/usePaymentsStatus";
import { buyButtonAction, checkoutHref, SALE_PAUSED_LINE_AR, SALE_PAUSED_REQUEST_NOTE_AR, saleGatewayPaused } from "@/lib/payments/checkoutView";
import { buyClickGate } from "@/lib/pricing/buyClickGate";
import { requestEntitlement } from "@/lib/services/entitlementService";
import { referencePriceFor } from "@/lib/pricing/priceDisplay";
import { planEntitlementRequest } from "@/lib/pricing/planRequest";
import { pausedRequestKind } from "./pricingSections";
import { vatNoticeFor, VAT_UNREGISTERED_NOTICE } from "@/lib/pricing/vatNotice";
import { useVatRegistered } from "@/hooks/useVatRegistered";
import { cardLaunch, cardPrice, cardTotalWithVat, shownCards, type LaunchPriceMap } from "@/lib/pricing/cardPrice";
import { signedInCta } from "@/lib/pricing/cardCta";
import { readRequestCoupon, requestFiledAr } from "@/lib/payments/manualRequest";
import { TOPUP_PACKS_ANCHOR } from "@/lib/payments/topUpLinks";
import { useLaunchPrices } from "@/hooks/useLaunchPrices";
import { useMyTopupOffers } from "@/hooks/useMyTopupOffers";
import { useTopupOffers } from "@/hooks/useTopupOffers";
import type { MyTopupOffers } from "@/lib/payments/myTopupOffers";
import { annualOfferLines, anyTopupBonus, offerBonusPill, offerPointsText, type TopupOffers } from "@/lib/payments/topupOffers";
import { topupPointsTextById } from "@/lib/pricing/priceBook";
import { audienceTabsView, lawyersTabLinks, type LawyersTabLink } from "@/lib/pricing/audienceForUserType";

/**
 * What every card on screen shares: the server's launch prices (owner ٣٠٣ —
 * null until GET /api/v1/pricing/launch answers, so a server-rendered card
 * never carries one), whether the viewer is signed in (UX14), and the point
 * packs' live bonus and yearly-subscriber discount (owner v9, 16 Dec 2026 —
 * null until GET /api/v1/pricing/topup-offers answers: no bonus shown), and
 * the viewer's own discount on them (owner v10, useMyTopupOffers).
 */
const CardContext = createContext<{ launch: LaunchPriceMap | null; signedIn: boolean; vatRegistered: boolean | null; topupOffers: TopupOffers | null; myTopups: MyTopupOffers | null | "loading" }>({
  launch: null,
  signedIn: false,
  vatRegistered: null,
  topupOffers: null,
  myTopups: "loading",
});

interface PricingCardsProps {
  planList: Plan[];
  billing: Billing;
  isAr: boolean;
  audience: AudienceTab;
  libraryMode?: boolean;
  /** The signed-in account's library is locked (owner item 9): no link to the library plans. */
  libraryLocked?: boolean;
}

/**
 * A ctaHref is a subscribe/register call-to-action we should intercept for
 * logged-in users. "Contact sales" (/contact) and free-tier links keep their
 * default navigation. Everything else (register/subscribe) goes to /checkout
 * when the Moyasar gateway is on and the plan is sold online, and otherwise
 * becomes an entitlement request (owner ٢٤٦).
 */
function isSubscribeCta(href: string): boolean {
  if (!href) return false;
  if (href.startsWith("/contact")) return false;
  return href.includes("/register") || href.includes("subscribe") || href.includes("/pricing");
}

/** The most cards one row of the main grid holds (lg:grid-cols-4). */
const FIRST_ROW_CARDS = 4;

/* ─── Spotlight Card — border lights up under cursor ─────────────────────── */
function SpotlightCard({
  plan, billing, index, isLawyer, isAr, compact = false, firstRow = false, onSubscribe,
}: {
  plan: Plan; billing: Billing; index: number; isLawyer: boolean; isAr: boolean; compact?: boolean;
  /**
   * A card of the first row (seo1): drawn by the server HTML as it finally
   * looks — no fade-in from opacity 0 for the card, its bonus pill or its
   * features — so the first screen shows the plans before the scripts run.
   * l26: also every card of the lawyers tab and every top-up pack — their
   * whileInView entrance left them invisible on some paints (owner).
   */
  firstRow?: boolean;
  /** Called for logged-in users on a subscribe CTA; returns true if handled (default nav suppressed). */
  onSubscribe?: (plan: Plan) => boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  const spotOpacity = useTransform(
    [mouseX, mouseY],
    ([x, y]) => (Math.abs(x as number) + Math.abs(y as number) > 10 ? 1 : 0),
  );

  function onMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    mouseX.set(e.clientX - rect.left - rect.width / 2);
    mouseY.set(e.clientY - rect.top - rect.height / 2);
  }
  function onMouseLeave() { mouseX.set(0); mouseY.set(0); }

  // A price-book card reads the book (src/lib/pricing/cardPrice.ts); other
  // cards keep their display strings. null = not sold in this cycle.
  const shown = cardPrice(plan, billing, isAr ? "ar" : "en");
  const { launch, signedIn, vatRegistered, topupOffers, myTopups } = useContext(CardContext);
  // Owner ٣٠٣: while the SERVER says a launch price runs, the listed price is
  // struck through beside it (cardLaunch); otherwise the listed price alone.
  const launchView = cardLaunch(plan, billing, launch, isAr ? "ar" : "en");
  const price = launchView?.price ?? shown?.price ?? "";
  const period = shown?.period ?? "";
  // Yearly view only — see referencePriceFor (src/lib/pricing/priceDisplay.ts).
  // A running launch price is the one struck-through figure on the card.
  const referencePrice = launchView ? null : referencePriceFor(plan, billing);
  // UX14: what the buyer pays with VAT, and for which cycle, beside the button.
  // l16 (A-01): no VAT line before the platform's VAT number is saved (useVatRegistered)
  const vatTotal = cardTotalWithVat(plan, billing, launch, isAr ? "ar" : "en", vatRegistered);
  const cta = signedInCta(plan, signedIn, isAr);
  const memberBuy = signedIn && cta.ctaHref === plan.ctaHref && isSubscribeCta(plan.ctaHref);
  const buyClass = `${vatTotal ? "mt-2" : "mt-7"} flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm font-bold tracking-wide transition-all ${
    plan.highlighted
      ? "bg-white text-[#0B3D2E] shadow-[0_4px_20px_-4px_rgba(255,255,255,0.3)] hover:shadow-[0_8px_28px_-4px_rgba(255,255,255,0.4)]"
      : "bg-royal text-white shadow-[0_4px_20px_-4px_rgba(11,61,46,0.35)] hover:shadow-[0_8px_28px_-4px_rgba(11,61,46,0.5)]"
  }`;
  const { comingSoon } = plan;
  // Owner v9 (16 Dec 2026): a point pack's bonus and total are the live setting's, never the book's.
  const lang = isAr ? "ar" : "en";
  const isTopup = plan.id.startsWith("topup-");
  const bonusLabel = isTopup ? offerBonusPill(plan.id, topupOffers, lang) : plan.bonusLabel;
  const annualLines = isTopup ? annualOfferLines(plan.id, topupOffers, lang, myTopups) : [];
  // Owner ٤٢٠: a card shown before it is sold says «قريباً» where the badge,
  // the price and the button would be.
  const soonText = isAr ? "قريباً" : "Coming soon";
  const badgeText = comingSoon ? soonText : plan.badge;
  const allFeatures = [
    ...(isTopup
      ? plan.features.ai.map((f) => (f === topupPointsTextById(plan.id, lang) ? offerPointsText(plan.id, topupOffers, lang) : f))
      : plan.features.ai),
    ...plan.features.platform,
    ...plan.features.support,
  ].filter(Boolean) as string[];

  const isHighlighted = plan.highlighted;

  /* icon on the lawyer cards: the subscription, then the top-ups */
  const tierIcon = isLawyer ? (() => {
    if (plan.id === "lawyer-pro") return <Crown size={12} weight="fill" />;
    if (plan.id.startsWith("topup-")) return <Lightning size={12} weight="fill" />;
    return null;
  })() : null;

  return (
    <motion.div
      ref={ref}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      initial={firstRow ? false : { opacity: 0, y: 40 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ delay: index * 0.08, type: "spring", stiffness: 90, damping: 20 }}
      whileHover={{ y: -8, transition: { type: "spring", stiffness: 300, damping: 20 } }}
      className={`relative overflow-hidden rounded-[2rem] border transition-shadow duration-300 ${
        isHighlighted
          ? "border-royal/20 bg-[#0B3D2E] shadow-[0_32px_64px_-16px_rgba(11,61,46,0.4)]"
          : `${plan.color} bg-white dark:bg-dark-card hover:shadow-[0_24px_48px_-12px_rgba(0,0,0,0.1)] dark:hover:shadow-[0_24px_48px_-12px_rgba(0,0,0,0.3)]`
      }`}
    >
      {/* Spotlight gradient that follows cursor */}
      {!isHighlighted && (
        <motion.div
          style={{ opacity: spotOpacity }}
          className="pointer-events-none absolute inset-0 z-0 rounded-[2rem]"
          /* radial gradient centred on mouse */
        >
          <motion.div
            style={{
              background: `radial-gradient(300px circle at ${
                mouseX.get() + "px"
              } ${mouseY.get() + "px"}, rgba(11,61,46,0.06), transparent 70%)`,
            }}
            className="absolute inset-0"
          />
        </motion.div>
      )}

      {/* Noise texture overlay */}
      <div className="pointer-events-none absolute inset-0 z-0 opacity-[0.015] [background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22300%22%3E%3Cfilter id=%22n%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.65%22 numOctaves=%223%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22300%22 height=%22300%22 filter=%22url(%23n)%22/%3E%3C/svg%3E')]" />

      <div className={`relative z-10 flex h-full flex-col ${compact ? "p-5" : "p-7 md:p-8"}`}>
        {/* Badge */}
        {badgeText && (
          <div className="absolute -top-px start-6">
            <div className={`inline-flex items-center gap-1.5 rounded-b-xl px-3.5 py-1.5 text-[11px] font-bold tracking-wide ${
              isHighlighted ? "bg-gold text-[#0B3D2E]" : "bg-gold text-white"
            }`}>
              {!comingSoon && <Crown size={10} weight="fill" />}
              {badgeText}
            </div>
          </div>
        )}

        {/* Target label */}
        <div className={`mb-3 flex flex-wrap items-center gap-2 ${badgeText ? "mt-5" : "mt-0"}`}>
          {tierIcon && (
            <span className={`flex h-5 w-5 items-center justify-center rounded-full ${
              isHighlighted ? "bg-white/10 text-gold" : "bg-royal/8 text-royal"
            }`}>
              {tierIcon}
            </span>
          )}
          <span className={`text-[11px] font-semibold uppercase tracking-widest ${
            isHighlighted ? "text-white/50" : "text-gold-dark/80 dark:text-gold/70"
          }`}>
            {plan.target}
          </span>
          {/* Owner ٤٣٧: sold today, some listed features not built yet. */}
          {plan.someFeaturesSoon && (
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              isHighlighted ? "bg-white/10 text-gold" : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
            }`}>
              {isAr ? "بعض المزايا قريباً" : "Some features coming soon"}
            </span>
          )}
        </div>

        {/* Name */}
        <h3 className={`font-brand text-2xl font-extrabold leading-tight ${
          isHighlighted ? "text-white" : "text-ink"
        }`}>
          {plan.name}
        </h3>
        <p className={`mt-1.5 text-sm leading-relaxed ${
          isHighlighted ? "text-white/60" : "text-ink-muted dark:text-gray-400"
        }`}>
          {plan.desc}
        </p>

        {plan.pricingFormulaLabel && (
          <div className={`mt-3 inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-bold w-fit ${
            isHighlighted
              ? "bg-white/10 text-gold border border-white/5"
              : "bg-royal/5 text-royal border border-royal/10 dark:bg-royal/20 dark:text-emerald-300 dark:border-royal/30"
          }`}>
            <Users size={14} weight="fill" />
            <span>{plan.pricingFormulaLabel}</span>
          </div>
        )}

        {/* Price block */}
        <div className={`my-6 border-y py-5 ${
          isHighlighted ? "border-white/10" : "border-slate-100 dark:border-white/8"
        }`}>
          {launchView && (
            <div className={`mb-1 flex flex-wrap items-center gap-2 text-xs font-medium ${
              isHighlighted ? "text-white/65" : "text-ink-muted dark:text-gray-400"
            }`}>
              <span className="line-through font-semibold">
                {launchView.original} {isAr ? "ر.س" : "SAR"}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                isHighlighted ? "bg-gold/20 text-gold" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              }`}>
                {isAr ? "سعر التدشين" : "Launch price"}
              </span>
            </div>
          )}
          {referencePrice && (
            <div className={`mb-1 text-xs font-medium ${
              isHighlighted ? "text-white/65" : "text-ink-muted dark:text-gray-500"
            }`}>
              <span className="opacity-80">{isAr ? "بدلاً من " : "Was "}</span>
              <span className="line-through font-semibold">
                {referencePrice} {isAr ? "ر.س" : "SAR"}
              </span>
            </div>
          )}
          <div className="flex items-end gap-2">
            {/* l26 (owner: a cycle's card headed by another cycle's price): a
                plain span, drawn as is. An exit animation (AnimatePresence
                mode="wait") kept the previous cycle's price on screen after a
                quick change of cycle while the VAT line below had moved on. */}
            <span
              className={`font-brand text-4xl font-extrabold tabular-nums ${
                isHighlighted ? "text-gold" : "text-royal dark:text-gold"
              }`}
            >
              {comingSoon ? soonText : price}
            </span>
            {period && (
              <span className={`mb-1 text-sm font-medium ${
                isHighlighted ? "text-white/50" : "text-ink-faint dark:text-gray-500"
              }`}>
                {period}
              </span>
            )}
          </div>

          {/* Bonus pill — prominent gold/emerald */}
          {bonusLabel && (
            <motion.div
              initial={firstRow ? false : { opacity: 0, scale: 0.85 }}
              whileInView={{ opacity: 1, scale: 1 }}
              viewport={{ once: true }}
              transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}
              className={`mt-3 inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${
                isHighlighted
                  ? "bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/30"
                  : "bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300"
              }`}
            >
              <Coins size={11} weight="fill" />
              {bonusLabel}
            </motion.div>
          )}
          {annualLines.map((line) => (
            <p key={line} className={`mt-2 text-xs font-semibold ${isHighlighted ? "text-gold" : "text-ink-muted dark:text-gray-400"}`}>
              {line}
            </p>
          ))}
        </div>

        {/* Features */}
        <ul className="flex-1 space-y-2.5">
          {allFeatures.map((f, j) => (
            <motion.li
              key={j}
              initial={firstRow ? false : { opacity: 0, x: -6 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: index * 0.08 + j * 0.04 }}
              className="flex items-start gap-3"
            >
              <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                isHighlighted ? "bg-gold/20" : "bg-royal/8 dark:bg-royal/20"
              }`}>
                <Check size={10} weight="bold" className={
                  isHighlighted ? "text-gold" : "text-royal dark:text-gold"
                } />
              </span>
              <span className={`text-sm leading-snug ${
                isHighlighted ? "text-white/80" : "text-ink-muted dark:text-gray-400"
              }`}>
                {f}
              </span>
            </motion.li>
          ))}
        </ul>

        {/* Owner answer ٢١٧: extra seats are sold through sales, so the card
            links to them instead of quoting a seat price. */}
        {plan.salesLine && (
          <a
            href={plan.salesLine.href}
            className={`mt-4 inline-flex w-fit items-center gap-2 text-sm font-semibold underline-offset-4 hover:underline ${
              isHighlighted ? "text-gold" : "text-royal dark:text-gold"
            }`}
          >
            <Users size={14} weight="duotone" />
            {plan.salesLine.label}
          </a>
        )}

        {vatTotal && (
          <p className={`mt-6 text-center text-xs font-semibold ${
            isHighlighted ? "text-white/70" : "text-ink-muted dark:text-gray-400"
          }`}>
            {vatTotal}
          </p>
        )}

        {/* Release 30 review: the member's own line (his plan; when a same-level purchase starts). */}
        {plan.memberNote && (
          <p className={`mt-4 rounded-xl px-3 py-2 text-center text-xs font-semibold leading-6 ${
            isHighlighted ? "bg-white/10 text-white" : "bg-royal/5 text-royal dark:bg-gold/10 dark:text-gold"
          }`}>
            {plan.memberNote}
          </p>
        )}

        {/* CTA — a signed-in member never sees a sign-up button (UX14). A
            card not sold yet gets a disabled button, never a link (owner ٤٢٠);
            so does a card checkout would refuse now, with the reason (release
            30 review: «قيد التوثيق», «غير متاح بعد»). */}
        {comingSoon || plan.unavailableLabel ? (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="mt-7 flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-slate-100 px-6 py-3.5 text-sm font-bold tracking-wide text-slate-500 dark:bg-white/5 dark:text-gray-400"
          >
            {comingSoon ? soonText : plan.unavailableLabel}
          </button>
        ) : memberBuy ? (
          // l16 (A-56, owner 25 Nov §7.7.1): a signed-in member's buy button is
          // a real button — no sign-up link on hover or on a middle click; it
          // goes to /checkout (gateway on) or files the request (handleSubscribe)
          <motion.button
            type="button"
            onClick={() => {
              onSubscribe?.(plan);
            }}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97, y: 1 }}
            className={buyClass}
          >
            {cta.cta}
            <ArrowLeft size={15} weight="bold" />
          </motion.button>
        ) : (
        <motion.a
          // LIVE-04 (l18): a guest's sign-up link carries the cycle on screen.
          href={withSignupBilling(cta.ctaHref, billing)}
          onClick={(e) => {
            // Logged-in users: subscribe CTAs go to /checkout (gateway on) or
            // become an entitlement request — see handleSubscribe.
            if (cta.ctaHref === plan.ctaHref && onSubscribe?.(plan)) e.preventDefault();
          }}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.97, y: 1 }}
          className={buyClass}
        >
          {cta.cta}
          <ArrowLeft size={15} weight="bold" />
        </motion.a>
        )}

        {/* Owner answer ٢١٣: «* تطبق الشروط والأحكام», small and grey. */}
        {plan.footnote && (
          <p className={`mt-2.5 text-center text-[11px] ${isHighlighted ? "text-white/50" : "text-ink-faint dark:text-gray-500"}`}>
            {plan.footnote}
          </p>
        )}
      </div>
    </motion.div>
  );
}

/* ─── Lawyer layout: the subscription, then the point top-ups ──────────────── */
function LawyerCreditsLayout({ planList, billing, isAr, links, onSubscribe }: { planList: Plan[]; billing: Billing; isAr: boolean; links: readonly LawyersTabLink[]; onSubscribe?: (plan: Plan) => boolean }) {
  const subscription = planList.filter((p) => !p.id.startsWith("topup-"));
  const topups = planList.filter((p) => p.id.startsWith("topup-"));
  return (
    <div className="space-y-6 lg:space-y-8">
      <div className="mx-auto grid max-w-md gap-3">
        {subscription.map((plan, i) => (
          <SpotlightCard key={plan.id} plan={plan} billing={billing} index={i} isLawyer isAr={isAr} firstRow onSubscribe={onSubscribe} />
        ))}
      </div>

      {/* l26 (owner package 4 Dec, B5 §3): the library plans, and the Article
          18 consultant's plan on the providers tab. Plain <a>: a full load,
          because a tab the visitor clicked outranks `?tab=` on a soft
          navigation (pricing/page.tsx). */}
      {links.length > 0 && (
        <nav
          aria-label={isAr ? "باقات أخرى للمحامين" : "More plans for lawyers"}
          className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm"
        >
          {links.map((link) => (
            <a key={link.href} href={link.href} className="inline-flex items-center gap-1.5 font-semibold text-royal underline-offset-4 hover:underline dark:text-gold">
              {isAr ? link.ar : link.en}
              <ArrowLeft size={14} weight="bold" aria-hidden />
            </a>
          ))}
        </nav>
      )}

      {topups.length > 0 && (
        <div id={TOPUP_PACKS_ANCHOR} className="scroll-mt-32">
          <h3 className="mb-4 text-center font-brand text-lg font-bold text-ink">
            {isAr ? "حزم الشحن الإضافية" : "Extra point top-ups"}
          </h3>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 lg:gap-4">
            {topups.map((plan, i) => (
              <SpotlightCard key={plan.id} plan={plan} billing={billing} index={i + subscription.length} isLawyer isAr={isAr} compact firstRow onSubscribe={onSubscribe} />
            ))}
          </div>
        </div>
      )}

      {/* The points rule (owner answer ١٧٨). l26: drawn as it finally looks,
          like the cards above (no whileInView fade from opacity 0). */}
      <motion.div
        initial={false}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true }}
        className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-gold/15 bg-gold/5 px-6 py-3.5 dark:border-gold/10 dark:bg-gold/8"
      >
        <Coins size={16} weight="duotone" className="shrink-0 text-gold-dark dark:text-gold" />
        <p className="text-sm text-ink-muted dark:text-gray-300">
          {isAr
            ? "النقاط وحدات استخدام مسبقة الدفع لأدوات الذكاء الاصطناعي في نظامي وحدها: لا تُحوَّل بين المستخدمين، ولا تُدفع بها أتعاب المحامين، ولا تُصرف نقداً."
            : "Points are prepaid usage units for Nezamy's own AI tools only: they cannot be transferred, used to pay lawyers' fees, or cashed out."}
        </p>
      </motion.div>
    </div>
  );
}


// ─── Lawyer Services Catalog ──────────────────────────────────────────────────
function LawyerServicesTable({ isAr }: { isAr: boolean }) {
  const [open, setOpen] = useState(true); // Open by default!
  // W-08 follow-up («لا تُباع ميزة «قريباً»»): which tools customers can run now
  // (the run path's mode, GET /api/v1/public/ai-tools-live); null until it answers.
  const live = useAiToolsLive();
  // a point costs less in the larger packs only while one of them carries a bonus
  const { topupOffers } = useContext(CardContext);
  const bonusRuns = anyTopupBonus(topupOffers);
  // l26: the list is drawn as it finally looks — no fade-in from opacity 0,
  // and the open list starts open (AnimatePresence initial={false}); a click
  // still animates it closed and open again.
  return (
    <motion.div
      initial={false}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="mt-14"
    >
      {/* Toggle Header */}
      <div className="mb-6 text-center">
        <button
          onClick={() => setOpen(o => !o)}
          className="inline-flex items-center gap-2.5 rounded-2xl border border-slate-200/50 bg-white px-6 py-3 text-sm font-bold text-royal shadow-sm transition-all hover:border-royal/20 hover:shadow-md dark:border-white/10 dark:bg-dark-card dark:text-emerald-300"
        >
          <Gavel size={16} weight="duotone" />
          {isAr ? (open ? "إخفاء قائمة أسعار الخدمات" : "شاهد قائمة أسعار جميع الخدمات") : (open ? "Hide service catalog" : "View full service price list")}
        </button>
        {!open && (
          <p className="mt-2 text-xs text-ink-faint">
            {isAr
              ? `قائمة أسعار الأدوات بالنقاط. النقطة بـ١ ر.س${bonusRuns ? " في الشحن الأساسي، وأقل في الحزم الأكبر" : " قبل الضريبة"}`
              : `The tools' price list in points. A point is SAR 1 ${bonusRuns ? "at the base top-up, less in the larger packs" : "before VAT"}`}
          </p>
        )}
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: "spring", stiffness: 200, damping: 28 }}
            className="overflow-hidden"
          >
            {/* Disclaimer */}
            <div className="mb-6 rounded-2xl border border-amber-200/60 bg-amber-50/60 px-5 py-3.5 text-[12px] text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/5 dark:text-amber-300 flex items-start gap-3" dir={isAr ? "rtl" : "ltr"}>
              <span className="text-xl">💡</span>
              <p className="leading-relaxed">
                {/* Wave 1 task 6. Whether a run debits points is a runtime
                    switch — platform_settings.points_enforcement, read by
                    ai_start_run (20261027_10) — not the e-payment launch, and
                    this page cannot see it. So the copy is true in both states:
                    it states the price, never when deduction starts. Nor does
                    it say an unlisted tool has no price: quick-answer,
                    case-brief, analyze-strength, communicate and canvas-card
                    are charged and are not rows here. */}
                <span className="font-bold">{isAr ? "كيف تقرأ الجدول؟" : "How to read this table"}</span><br/>
                {isAr
                  ? "هذا الجدول قائمة أسعار أدوات المحامي بالنقاط: تكلفة كل تشغيل للأداة."
                  : "This table is the lawyer tools' price list in points: the cost of one run of each tool."}
              </p>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              {lawyerServicesTable.map((cat, ci) => (
                <div key={ci} className="overflow-hidden rounded-2xl border border-slate-200/50 bg-white dark:border-white/10 dark:bg-dark-card">
                  {/* Category Header */}
                  <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <span className="text-base">{cat.emoji}</span>
                    <span className={`text-[13px] font-bold ${cat.color}`}>{cat.category}</span>
                  </div>
                  {/* Rows */}
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-slate-50 dark:border-white/5">
                        <th className="px-5 py-2 text-right text-[11px] font-semibold text-ink-faint">الخدمة</th>
                        <th className="px-3 py-2 text-center text-[11px] font-semibold text-ink-faint">التكلفة (نقاط)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cat.items.map((item, ii) => {
                        // An AI row prints what the registry charges (Wave 1
                        // task 4); a row with no backend says «قريباً», no number.
                        const aiTool = typeof item.price === "object" ? item.price.aiTool : null;
                        // A contract row whose tool is not live for customers keeps its
                        // catalog price and says «قريباً» (pricingRowSoonLabel).
                        const soon = aiTool && pricingRowSoonLabel(aiTool, live);
                        const note = [soon, item.note, aiTool && aiToolPriceUnit(aiTool, "ar")].filter(Boolean).join(" · ");
                        return (
                        <tr key={ii} className={`border-b border-slate-50 dark:border-white/5 ${
                          item.price === "free" ? "bg-emerald-50/40 dark:bg-emerald-500/5" :
                          ii % 2 ? "bg-slate-50/40 dark:bg-white/[0.015]" : ""
                        }`}>
                          <td className="px-5 py-2.5 text-right text-[12px] text-ink" dir="rtl">
                            {item.name}
                            {note && (
                              <span className="mr-1.5 block md:inline-block text-[10px] font-semibold text-amber-600 dark:text-amber-400">{note}</span>
                            )}
                          </td>
                          {item.price === "soon" ? (
                            <td className="px-3 py-2.5 text-center text-[11px] font-semibold text-ink-faint">قريباً</td>
                          ) : (
                            <td className="px-3 py-2.5 text-center font-mono text-[12px] font-bold text-royal">
                              {aiTool ? aiToolPointsLabel(aiTool, "ar") : "—"}
                            </td>
                          )}
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>

            <p className="mt-4 text-center text-[12px] font-semibold text-ink-muted dark:text-gray-300">
              {isAr ? LAWYER_ARCHIVE_NOTE.ar : LAWYER_ARCHIVE_NOTE.en}
            </p>
            <p className="mt-2 text-center text-[11px] text-ink-faint">
              {/* The section's VAT sentence sits under the cards (owner ٢٤٨). */}
              {isAr ? "* الخدمات المجانية متاحة لجميع الحسابات بدون قيود." : "* Free services are available to all accounts without restrictions."}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}


/* ─── Default layout: flexible grid ─────────────────────────────────────── */
function DefaultLayout({ planList, billing, isAr, onSubscribe }: { planList: Plan[]; billing: Billing; isAr: boolean; onSubscribe?: (plan: Plan) => boolean }) {
  // l16 (A-57 / A-58): the point top-ups get their own titled row (#topup-packs),
  // as on the lawyers' tab — the firms' packs and the individuals' alike
  const plans = planList.filter((p) => !p.id.startsWith("topup-"));
  const topups = planList.filter((p) => p.id.startsWith("topup-"));
  const cols =
    plans.length <= 3 ? "md:grid-cols-3" :
    plans.length === 4 ? "md:grid-cols-2 lg:grid-cols-4" :
    "md:grid-cols-3";

  return (
    <div className="space-y-6 lg:space-y-8">
      {plans.length > 0 && (
        <div className={`grid gap-4 ${cols} lg:gap-5`}>
          {plans.map((plan, i) => (
            <SpotlightCard key={plan.id} plan={plan} billing={billing} index={i} isLawyer={false} isAr={isAr} firstRow={i < FIRST_ROW_CARDS} onSubscribe={onSubscribe} />
          ))}
        </div>
      )}
      {topups.length > 0 && (
        <div id={TOPUP_PACKS_ANCHOR} className="scroll-mt-32">
          <h3 className="mb-4 text-center font-brand text-lg font-bold text-ink">
            {isAr ? "حزم شحن النقاط" : "Point top-ups"}
          </h3>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 lg:gap-4">
            {topups.map((plan, i) => (
              <SpotlightCard key={plan.id} plan={plan} billing={billing} index={i + plans.length} isLawyer={false} isAr={isAr} compact firstRow onSubscribe={onSubscribe} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Main export ────────────────────────────────────────────────────────── */
export function PricingCards({ planList, billing, isAr, audience, libraryMode, libraryLocked = false }: PricingCardsProps) {
  const isLawyer         = audience === "lawyers";
  const showEnterpriseRow = audience === "companies";
  const showSMESection    = false; // Removed as there is a dedicated Micro tab now
  // One VAT sentence per section, under its prices (owner ٢٥٨).
  const vatNotice = vatNoticeFor(audience, libraryMode);
  // A card the book does not sell in this cycle is not shown (cardPrice null);
  // a «قريباً» card (owner ٤٢٠) always is (shownCards).
  const shownPlans = shownCards(planList, billing, isAr ? "ar" : "en");

  const { isLoggedIn, loading: sessionLoading, userType } = useUser();
  // l26: the lawyers tab's links (the consultant's only while the tab bar is open).
  const lawyerLinks = lawyersTabLinks(audienceTabsView({ loading: sessionLoading, isLoggedIn, userType }), libraryLocked);
  const payments = usePaymentsStatus();
  const launch = useLaunchPrices();
  const topupOffers = useTopupOffers();
  const myTopups = useMyTopupOffers();
  const vatRegistered = useVatRegistered();
  const router = useRouter();
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  /**
   * Logged-in subscribe handler. For guests we return false so the CTA keeps
   * its default register/login navigation. For logged-in users: with the
   * Moyasar gateway on, a plan or top-up sold online (PAYABLE_ITEMS) goes to
   * /checkout (checkoutHref); otherwise we send an entitlement request and
   * surface an Arabic confirmation, as before the gateway (owner ٢٤٦).
   * Returns true when handled so the caller can suppress default navigation.
   * While this component's own useUser() is still resolving, a buy click is
   * ignored (buyClickGate "wait"): acting on it would send a signed-in member
   * to /register as a guest. Settings → «الاشتراك والباقة» mounts these cards
   * with a fresh useUser() call, so that window is real there.
   */
  function handleSubscribe(plan: Plan): boolean {
    if (!isSubscribeCta(plan.ctaHref)) return false; // e.g. Contact Sales — let it navigate
    const gate = buyClickGate({ loading: sessionLoading, isLoggedIn });
    if (gate === "wait") return true;
    if (gate === "default") return false;
    const action = buyButtonAction(plan.id, billing, payments, isLoggedIn);
    // Sold online but the gateway status has not loaded: ignore the click
    // rather than file a request the payer did not mean.
    if (action.kind === "wait") return true;
    if (action.kind === "checkout") {
      router.push(action.href);
      return true;
    }
    // requested_ref = Plan.id (the name rides in `note`) — see planEntitlementRequest.
    // l16 (A-59): a discount code the «تفعيل كود» box recognised rides on the request
    let storage: Storage | null = null;
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
    const couponCode = readRequestCoupon(storage);
    // Release 30 review L2: a library pass is a LIBRARY request in any section; a firm
    // bundle or named seats file nothing (an approval could not make the seat) — the paused line only.
    const ask = pausedRequestKind(plan.id, !!libraryMode);
    if (ask === "none") {
      setToast({ ok: false, msg: isAr ? SALE_PAUSED_LINE_AR : "Sales are paused — online payment is not switched on yet; buying opens as soon as it is." });
      window.setTimeout(() => setToast(null), 8000);
      return true;
    }
    void requestEntitlement({ ...planEntitlementRequest(plan, { libraryMode: ask === "library" }), ...(couponCode ? { coupon_code: couponCode } : {}) }).then((res) => {
      // l16 (A-56): the request's reference and that online payment is paused
      setToast(
        res.ok
          ? { ok: true, msg: requestFiledAr(res.id) }
          : { ok: false, msg: res.error ?? "تعذّر إرسال الطلب" },
      );
      window.setTimeout(() => setToast(null), 8000);
    });
    return true;
  }

  // l8 (owner 18 Nov, 1.1): online payment off for this viewer and a card here is sold online →
  // «البيع متوقف مؤقتاً» and why above the cards; a signed-in click still sends a request (owner ٢٤٦).
  const salePaused =
    !sessionLoading && saleGatewayPaused(payments) && shownPlans.some((p) => checkoutHref(p.id, billing, true, true) !== null);

  return (
    <CardContext.Provider value={{ launch, signedIn: !sessionLoading && isLoggedIn, vatRegistered, topupOffers, myTopups }}>
    <section className="pb-16 md:pb-24">
      <div className="mx-auto max-w-[1200px] px-4">

        {salePaused && (
          <p role="status" className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-center text-sm font-bold text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            {isAr
              ? isLoggedIn ? SALE_PAUSED_REQUEST_NOTE_AR : SALE_PAUSED_LINE_AR
              : "Sales are paused — online payment is not switched on yet; buying opens as soon as it is."}
          </p>
        )}

        {isLawyer && !libraryMode ? (
          <LawyerCreditsLayout planList={shownPlans} billing={billing} isAr={isAr} links={lawyerLinks} onSubscribe={handleSubscribe} />
        ) : (
          <DefaultLayout planList={shownPlans} billing={billing} isAr={isAr} onSubscribe={handleSubscribe} />
        )}

        {/* l16 (A-01): the VAT sentence follows the server's answer — none until it arrives */}
        {vatRegistered === true && (
          <p className="mt-6 text-center text-xs font-medium text-ink-muted dark:text-gray-400">
            {isAr ? vatNotice.ar : vatNotice.en}
          </p>
        )}
        {vatRegistered === false && (
          <p className="mt-6 text-center text-xs font-medium text-ink-muted dark:text-gray-400">
            {isAr ? VAT_UNREGISTERED_NOTICE.ar : VAT_UNREGISTERED_NOTICE.en}
          </p>
        )}

        {isLawyer && !libraryMode && <LawyerServicesTable isAr={isAr} />}
        {!libraryMode && isAr && <PointsAudienceTable />}

        {/* Enterprise row */}
        {showEnterpriseRow && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mt-4 rounded-[2rem] border border-slate-200/50 bg-white p-6 dark:border-white/10 dark:bg-dark-card lg:mt-5 md:p-8"
          >
            <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
              <div className="flex items-center gap-5">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold/10">
                  <Buildings size={24} weight="duotone" className="text-gold-dark" />
                </span>
                <div>
                  <div className="font-brand text-lg font-bold text-ink">
                    {isAr ? "نظامي مؤسسي" : "Nezamy Enterprise"}
                  </div>
                  <div className="mt-0.5 text-sm text-ink-muted dark:text-gray-400">
                    {isAr
                      ? "للمؤسسات الكبيرة والجهات الحكومية — سعر تفاوضي وميزات مخصصة"
                      : "For large enterprises & government entities — custom pricing & features"}
                  </div>
                </div>
              </div>
              <motion.a
                href="/contact"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="shrink-0 rounded-2xl bg-royal px-7 py-3.5 text-sm font-semibold text-white"
              >
                {isAr ? "تواصل مع فريق المبيعات" : "Contact Sales Team"}
              </motion.a>
            </div>
          </motion.div>
        )}

        {/* SME section */}
        {showSMESection && (
          <div className="mt-4 lg:mt-5">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="rounded-[2rem] border border-slate-200/50 bg-white p-6 dark:border-white/10 dark:bg-dark-card md:p-8"
            >
              <div className="flex flex-col gap-6 md:flex-row md:items-center md:gap-10">
                <div className="flex items-center gap-4 shrink-0">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-500/10">
                    <Buildings size={22} weight="duotone" className="text-emerald-600 dark:text-emerald-400" />
                  </span>
                  <div>
                    <div className="font-brand text-lg font-bold text-ink">
                      {isAr ? "أصحاب المشاريع الصغيرة" : "Small Business Owners"}
                    </div>
                    <div className="mt-0.5 text-sm text-ink-muted dark:text-gray-400">
                      {isAr ? "بقالة · ورشة · مطعم · محل تجاري" : "Grocery · Workshop · Restaurant · Shop"}
                    </div>
                  </div>
                </div>
                <div className="flex-1">
                  <p className="text-sm leading-relaxed text-ink-muted dark:text-gray-400">
                    {isAr
                      ? "مشروعك الصغير يستحق حماية قانونية حقيقية — عقود العمال، النزاعات التجارية، تراخيص البلدية، وأكثر."
                      : "Your small business deserves real legal protection — worker contracts, commercial disputes, municipal licenses, and more."}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(isAr
                      ? ["عقود العمال", "نزاعات الموردين", "تراخيص ومخالفات", "استشارة سريعة بـ AI"]
                      : ["Worker contracts", "Supplier disputes", "Licenses & fines", "Quick AI consultation"]
                    ).map((tag) => (
                      <span key={tag} className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="shrink-0 flex flex-col items-center gap-2">
                  <div className="text-center">
                    <div className="font-brand text-2xl font-extrabold text-emerald-700 dark:text-emerald-400">
                      {isAr ? "٢٥٠ ر.س" : "250 SAR"}
                    </div>
                    <div className="text-xs text-ink-muted dark:text-gray-400">{isAr ? "/ شهر" : "/ month"}</div>
                  </div>
                  <motion.a
                    href="/register/client?type=individual"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    {isAr ? "اشترك الآن" : "Subscribe Now"}
                  </motion.a>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </div>

      {/* Entitlement-request toast (logged-in subscribe CTAs) */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            dir="rtl"
            className="fixed bottom-6 inset-x-0 z-50 flex justify-center px-4"
          >
            <div
              className={`flex items-center gap-2.5 rounded-2xl px-5 py-3.5 text-sm font-bold text-white shadow-xl ${
                toast.ok ? "bg-[#0B3D2E]" : "bg-rose-600"
              }`}
            >
              <CheckCircle size={18} weight="fill" className={toast.ok ? "text-[#C8A762]" : "text-white"} />
              {toast.msg}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
    </CardContext.Provider>
  );
}
