"use client";

/**
 * /laws-offer's live card in the PAID stages (batch l28, Track O; the owner's
 * 3-stage spec): the stage's price and the one action that fits the viewer —
 *   guest           → register as a lawyer, or sign in
 *   eligible        → the owner's button to checkout (/checkout?item=laws-offer)
 *   verify          → upload the licence
 *   verify_pending  → the licence is under review
 *   ineligible      → Article 18 + his own /pricing family
 *   claimed         → he had the welcome offer already (free or paid)
 *   pending         → (fix round 1, review I2a) an earlier laws-offer order is
 *                     paid and waits for its grant: no second payment
 *   active          → his library is already open
 *   loading / retry → as the free card (no button while the viewer is unknown)
 * The signed-in views come from the gate checkout asks itself
 * (laws_offer_paid_check), returned by GET /api/v1/library/trial as
 * `lawsOffer`; checkout stays the authority. Never «closed»: the LAWYER30 row
 * has ended, the offer has not.
 *
 * paid150 counts down to the fixed price with the stage API's own end and
 * the server's clock (useLawsOfferStage); at zero the page is re-rendered on
 * the server (router.refresh()), which then shows stage 3 — re-read and
 * retried while the server still renders stage 2 (fix round 1, review M7:
 * useLawsOfferZeroRefresh). Nothing time-dependent is in the server HTML of
 * this card.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { pricingHrefForAccount } from "@/lib/pricing/pricingFounderSurface";
import {
  LAWS_OFFER_LOADING_AR,
  LAWS_OFFER_READ_TIMEOUT_MS,
  LAWS_OFFER_RETRY_AR,
  LAWS_OFFER_RETRY_BUTTON_AR,
  LAWS_OFFER_STATUS_TIMEOUT_MS,
  LIBRARY_TRIAL_REGISTER_HREF,
  LICENCE_VERIFY_HREF,
} from "@/lib/campaigns/libraryTrialOffer";
import { LAWS_OFFER_VERIFY_PENDING_AR, type LawsOfferGate } from "@/lib/campaigns/lawsOfferCheckout";
import {
  LAWS_OFFER_PAID_PAGE_AR,
  LAWS_OFFER_VIEWER_ENDPOINT,
  lawsOfferPaidViewFor,
  viewerLawsOfferGate,
} from "@/lib/campaigns/lawsOfferStageCopy";
import type { LawsOfferPaidStage } from "@/lib/campaigns/lawsOfferStage";
import { CampaignCountdown } from "@/components/marketing/CampaignCountdown";
import { useLawsOfferStage } from "@/components/marketing/useLawsOfferStage";
import { useLawsOfferZeroRefresh } from "@/components/marketing/useLawsOfferZeroRefresh";

const goldBtn =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-6 py-3 font-bold text-[#2A1F07] shadow-[0_8px_24px_rgba(200,167,98,.35)] hover:brightness-105";
const ghostBtn =
  "inline-flex min-h-[46px] items-center justify-center rounded-full border-[1.5px] border-white/40 px-6 py-3 font-bold text-white hover:bg-white/10";

export function LawsOfferPaidStatus({
  stage,
  priceAr,
  totalLineAr,
  ctaAr,
  ctaHref,
  countdownLabelAr,
}: {
  stage: LawsOfferPaidStage;
  priceAr: string;
  totalLineAr: string;
  ctaAr: string;
  ctaHref: string;
  countdownLabelAr: string | null;
}) {
  const { loading: userLoading, isLoggedIn, userType, practiceKind } = useUser();
  const signedIn = !userLoading && isLoggedIn;
  const [attempt, setAttempt] = useState(0);
  const [gateRead, setGateRead] = useState<{ key: number; gate: LawsOfferGate | null } | null>(null);
  const [timedOutAttempt, setTimedOutAttempt] = useState<number | null>(null);
  const stageRead = useLawsOfferStage(stage === "paid150", attempt);
  const stageReply = stageRead.reply === "loading" ? null : stageRead.reply;
  // stage 2 ended: the server renders stage 3 (a little later: its clock may trail the estimate;
  // re-read and retried while it still renders stage 2 — fix round 1, review M7)
  const refreshAtZero = useLawsOfferZeroRefresh();
  const onEnd = useCallback(() => refreshAtZero("paid150"), [refreshAtZero]);

  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS);
    fetch(LAWS_OFFER_VIEWER_ENDPOINT, { headers: { Accept: "application/json" }, cache: "no-store", signal: ctrl.signal })
      .then(async (res) => viewerLawsOfferGate(res.ok, await res.json().catch(() => null)))
      .catch(() => null)
      .then((gate) => {
        window.clearTimeout(timer);
        if (!alive) return;
        setGateRead({ key: attempt, gate });
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [signedIn, attempt]);

  // the card never waits longer than LAWS_OFFER_STATUS_TIMEOUT_MS per attempt
  useEffect(() => {
    const t = window.setTimeout(() => setTimedOutAttempt(attempt), LAWS_OFFER_STATUS_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [attempt]);

  const gate = gateRead !== null && gateRead.key === attempt ? gateRead.gate : "loading";
  const view = lawsOfferPaidViewFor({ userLoading, signedIn, gate, timedOut: timedOutAttempt === attempt });
  const retry = useCallback(() => {
    if (userLoading) window.location.reload();
    else setAttempt((a) => a + 1);
  }, [userLoading]);
  const open = view === "guest" || view === "eligible" || view === "verify" || view === "verify_pending";

  return (
    <div id="activate" className="scroll-mt-24 space-y-5" aria-live="polite">
      {open && (
        <p data-paid-price="activate" className="font-brand text-[#E6CD8E]">
          <span className="block text-4xl font-black leading-tight sm:text-5xl">{priceAr}</span>
          <span className="mt-1 block text-base font-bold text-[#CFE0D7]">{totalLineAr}</span>
        </p>
      )}

      {open && countdownLabelAr && stageReply?.stage === "paid150" && stageReply.endsAt && (
        <CampaignCountdown
          endsAt={stageReply.endsAt}
          offsetMs={stageRead.offsetMs}
          onEnd={onEnd}
          label={countdownLabelAr}
          endedText={LAWS_OFFER_PAID_PAGE_AR.stageEnded}
        />
      )}

      {view === "loading" && <p className="text-white/70">{LAWS_OFFER_LOADING_AR}</p>}

      {view === "retry" && (
        <div className="space-y-3" role="status">
          <p className="text-white/85">{LAWS_OFFER_RETRY_AR}</p>
          <button type="button" onClick={retry} className={ghostBtn}>
            {LAWS_OFFER_RETRY_BUTTON_AR}
          </button>
        </div>
      )}

      {view === "guest" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <Link href={LIBRARY_TRIAL_REGISTER_HREF} className={goldBtn}>
              سجّل كمحامٍ مرخّص وابدأ ←
            </Link>
            <Link href={`/login?next=${encodeURIComponent("/laws-offer")}`} className={ghostBtn}>
              لديّ حساب — تسجيل الدخول
            </Link>
          </div>
          <p className="text-sm text-white/75">{LAWS_OFFER_PAID_PAGE_AR.guestNote}</p>
        </div>
      )}

      {view === "eligible" && (
        <div className="space-y-3">
          <Link href={ctaHref} className={`${goldBtn} w-full text-center text-lg font-black sm:w-auto sm:text-xl`}>
            {ctaAr} ←
          </Link>
          <p className="text-sm text-white/75">{LAWS_OFFER_PAID_PAGE_AR.eligibleNote}</p>
        </div>
      )}

      {view === "verify" && (
        <div className="space-y-3">
          <p className="font-bold text-[#E6CD8E]">{LAWS_OFFER_PAID_PAGE_AR.verify}</p>
          <Link href={LICENCE_VERIFY_HREF} className={goldBtn}>
            ارفع صورة الرخصة الآن ←
          </Link>
        </div>
      )}

      {view === "verify_pending" && (
        <div className="space-y-3">
          <p className="font-bold text-[#E6CD8E]">{LAWS_OFFER_VERIFY_PENDING_AR}</p>
          <Link href={LICENCE_VERIFY_HREF} className={ghostBtn}>
            حالة توثيق الرخصة
          </Link>
        </div>
      )}

      {view === "ineligible" && (
        <div className="space-y-3 rounded-2xl border border-[#E6CD8E]/40 bg-white/5 p-4">
          <p className="leading-7 text-white/90">{LAWS_OFFER_PAID_PAGE_AR.article18}</p>
          <Link href={pricingHrefForAccount(userType, practiceKind)} className={goldBtn}>
            استعراض باقات فئتكم في صفحة التسعير ←
          </Link>
        </div>
      )}

      {view === "claimed" && (
        <div className="space-y-3 rounded-2xl border border-[#E6CD8E]/40 bg-white/5 p-4">
          <p className="leading-7 text-white/90">{LAWS_OFFER_PAID_PAGE_AR.claimed}</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/pricing?audience=lawyers" className={goldBtn}>
              باقات المكتبة والمحامين ←
            </Link>
            <Link href="/founder" className={ghostBtn}>
              باقة المحامي المؤسس
            </Link>
          </div>
        </div>
      )}

      {view === "pending" && (
        <div className="space-y-3 rounded-2xl border border-[#E6CD8E]/40 bg-white/5 p-4">
          <p className="leading-7 text-white/90">{LAWS_OFFER_PAID_PAGE_AR.pending}</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/dashboard/billing" className={ghostBtn}>
              مدفوعاتي وإيصالاتي ←
            </Link>
          </div>
        </div>
      )}

      {view === "active" && (
        <div className="space-y-3">
          <p className="font-bold text-[#E6CD8E]">{LAWS_OFFER_PAID_PAGE_AR.active}</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/laws" className={goldBtn}>
              افتح المكتبة ←
            </Link>
            <Link href="/founder" className={ghostBtn}>
              باقة المحامي المؤسس
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
