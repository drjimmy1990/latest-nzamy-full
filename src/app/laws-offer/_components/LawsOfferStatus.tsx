"use client";

/**
 * /laws-offer's live part (batch l20, LAWYER30 spec v3.4 §3 row «/laws-offer»):
 * the countdown and the one action that fits the viewer —
 *   guest        → register as a lawyer (the offer is for licensed advocates)
 *   pending      → finish the licence verification
 *   eligible     → «فعّل الشهر المجاني» (lib-m1 once + LAWYER30 at checkout)
 *   active       → his library is already open: open it (and the founder page)
 *   ineligible   → the owner's Article 18 refusal + his own /pricing family
 *   closed       → «انتهت موجة الشهر المجاني»
 *   not_running  → no campaign is running now (never a guessed countdown)
 *   redeemed     → he used this campaign's free month before: no offer again
 * Read after mount: the account (useUser), the campaign row (GET
 * /api/v1/campaigns/library-trial, the countdown) and — for a signed-in
 * viewer — the campaign builder's own per-viewer answer, GET
 * /api/v1/library/trial (l20 fixer, review F6: licence, Article 18, a running
 * library, and whether he already took the month, all decided on the
 * server). The page renders this part only while the campaign is live (it
 * reads the campaign itself, review F4). The server stays the authority: the
 * checkout and the redeem function refuse whatever this page might show by
 * mistake.
 *
 * l24 (owner replies of 1–2 Dec 2026, item ١١ place ٦): «مجاناً بالكامل — ٠
 * ر.س» is the card's FIRST line (above the countdown); the guest and «not
 * running» wording names the month AND the memo; and the card can no longer
 * hang on «جارٍ التحقق من حالة العرض…» — both reads are aborted after
 * LAWS_OFFER_READ_TIMEOUT_MS, the card stops waiting after
 * LAWS_OFFER_STATUS_TIMEOUT_MS, and a failed read shows «تعذّر التحقق…» with
 * a retry button (lawsOfferShownView) — no activation button and no memo
 * promise while the viewer is unknown.
 *
 * l28 (Track O): the page renders this card in `legacy` and `free` only (the
 * paid stages have LawsOfferPaidStatus). In `free` with the start set, the
 * countdown carries the owner's price-rise label, read from the stage API on
 * the client (freeCountdownLabel: only when the campaign row counts to the
 * stage's own end); at zero the page is re-rendered on the server
 * (router.refresh()), which then shows stage 2.
 *
 * Fix round 1 (review M7): the label is worked out on every tick of the
 * countdown (labelAt), so its before-start wording flips at the stage-1 start;
 * and the zero refresh is re-read and retried while the server still renders
 * stage 1 (useLawsOfferZeroRefresh).
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { pricingHrefForAccount } from "@/lib/pricing/pricingFounderSurface";
import {
  ARTICLE_18_REFUSAL_AR,
  CAMPAIGN_ENDED_AR,
  LAWS_OFFER_LOADING_AR,
  LAWS_OFFER_READ_TIMEOUT_MS,
  LAWS_OFFER_RETRY_AR,
  LAWS_OFFER_RETRY_BUTTON_AR,
  LAWS_OFFER_STATUS_TIMEOUT_MS,
  LIBRARY_TRIAL_ACTIVATE_HREF,
  LIBRARY_TRIAL_COUPON,
  LIBRARY_TRIAL_REGISTER_HREF,
  LIBRARY_TRIAL_REDEEMED_AR,
  LIBRARY_TRIAL_VIEWER_ENDPOINT,
  LICENCE_VERIFY_HREF,
  LAWS_OFFER_FOUNDER_MEMO_AR,
  lawsOfferShownView,
  lawsOfferView,
  lawsOfferViewForViewer,
  libraryTrialViewerFounderSeat,
  parseLibraryTrialViewer,
  type LibraryTrialViewerState,
} from "@/lib/campaigns/libraryTrialOffer";
import {
  FREE_ACTIVATE_CTA_AR,
  FREE_ACTIVATE_CTA_FOUNDER_AR,
  FREE_HEADLINE_AR,
  FREE_HEADLINE_CLASS,
} from "@/lib/campaigns/lawsOfferV4";
import { CampaignCountdown } from "@/components/marketing/CampaignCountdown";
import { useLibraryTrial } from "@/components/marketing/useLibraryTrial";
import { useLawsOfferStage } from "@/components/marketing/useLawsOfferStage";
import { useLawsOfferZeroRefresh } from "@/components/marketing/useLawsOfferZeroRefresh";
import { freeCountdownLabel } from "@/lib/campaigns/lawsOfferStageCopy";

const goldBtn =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-6 py-3 font-bold text-[#2A1F07] shadow-[0_8px_24px_rgba(200,167,98,.35)] hover:brightness-105";
const ghostBtn =
  "inline-flex min-h-[46px] items-center justify-center rounded-full border-[1.5px] border-white/40 px-6 py-3 font-bold text-white hover:bg-white/10";

export function LawsOfferStatus() {
  const { loading: userLoading, isLoggedIn, userType, practiceKind } = useUser();
  const signedIn = !userLoading && isLoggedIn;
  /** l24: bumped by the retry button — both reads and the wait timer start again. */
  const [attempt, setAttempt] = useState(0);
  const [viewerRead, setViewerRead] = useState<{ key: number; v: LibraryTrialViewerState | "unknown"; seat: boolean } | null>(null);
  const [timedOutAttempt, setTimedOutAttempt] = useState<number | null>(null);
  const trial = useLibraryTrial(true, attempt);
  const stageRead = useLawsOfferStage(true, attempt);
  const stageReply = stageRead.reply === "loading" ? null : stageRead.reply;
  const refreshAtZero = useLawsOfferZeroRefresh();
  const [endedNow, setEndedNow] = useState(false);
  const onEnd = useCallback(() => {
    setEndedNow(true);
    // l28: stage 1 ended — the server renders stage 2 (a little later: its clock may trail the estimate;
    // re-read and retried while it still renders stage 1 — fix round 1, review M7)
    if (stageReply?.stage === "free") refreshAtZero("free");
  }, [stageReply, refreshAtZero]);

  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), LAWS_OFFER_READ_TIMEOUT_MS);
    fetch(LIBRARY_TRIAL_VIEWER_ENDPOINT, { headers: { Accept: "application/json" }, cache: "no-store", signal: ctrl.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        return { v: parseLibraryTrialViewer(res.ok, body), seat: libraryTrialViewerFounderSeat(res.ok, body) };
      })
      .catch(() => ({ v: "unknown" as const, seat: false }))
      .then(({ v, seat }) => {
        window.clearTimeout(timer);
        if (!alive) return;
        setViewerRead({ key: attempt, v, seat });
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [signedIn, attempt]);

  // l24: the card never waits longer than LAWS_OFFER_STATUS_TIMEOUT_MS per attempt
  useEffect(() => {
    const t = window.setTimeout(() => setTimedOutAttempt(attempt), LAWS_OFFER_STATUS_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [attempt]);

  const viewer = viewerRead !== null && viewerRead.key === attempt ? viewerRead.v : "loading";
  const founderSeat = viewerRead !== null && viewerRead.key === attempt && viewerRead.seat;
  const campaignState = trial.campaign === "loading" ? "loading" : endedNow ? "ended" : trial.campaign?.state ?? null;
  const view = userLoading
    ? "loading"
    : signedIn
      ? lawsOfferViewForViewer(viewer, campaignState)
      : lawsOfferView({ audience: "guest", campaign: campaignState, libraryOpen: null });
  const shown = lawsOfferShownView(view, { timedOut: timedOutAttempt === attempt, campaignFailed: trial.failed });
  const live = trial.campaign !== "loading" && trial.campaign?.state === "live" && !endedNow ? trial.campaign : null;
  // l28: «المرحلة ١ …: يرتفع السعر بعدها إلى ١٥٠ ر.س» — only while the row counts to the free stage's end;
  // worked out on each tick of the countdown, on the server's clock (fix round 1, review M7)
  const liveEndsAt = live?.endsAt ?? null;
  const freeLabelAt = useCallback(
    (serverNowMs: number) =>
      liveEndsAt
        ? freeCountdownLabel({ reply: stageReply, campaignEndsAt: liveEndsAt, nowMs: serverNowMs, lastDayAr: null })
        : null,
    [liveEndsAt, stageReply],
  );
  // a sign-in state that never settled cannot be re-read in place: reload the page then
  const retry = useCallback(() => {
    if (userLoading) window.location.reload();
    else setAttempt((a) => a + 1);
  }, [userLoading]);

  return (
    <div id="activate" className="scroll-mt-24 space-y-5" aria-live="polite">
      {/* l23 (owner 1 Dec §١ item ١, place ٣) + l24 (item ١١ place ٦): «مجاناً» very large and FIRST — above the countdown — while the offer is open to this viewer */}
      {(shown === "guest" || shown === "pending" || shown === "eligible") && (
        <p data-free-headline="activate" className={`${FREE_HEADLINE_CLASS} text-[#E6CD8E]`}>
          {FREE_HEADLINE_AR}
        </p>
      )}

      {live && shown !== "ineligible" && shown !== "active" && shown !== "redeemed" && shown !== "retry" && (
        <CampaignCountdown endsAt={live.endsAt} offsetMs={trial.offsetMs} onEnd={onEnd} labelAt={freeLabelAt} />
      )}

      {shown === "loading" && <p className="text-white/70">{LAWS_OFFER_LOADING_AR}</p>}

      {shown === "retry" && (
        <div className="space-y-3" role="status">
          <p className="text-white/85">{LAWS_OFFER_RETRY_AR}</p>
          <button type="button" onClick={retry} className={ghostBtn}>
            {LAWS_OFFER_RETRY_BUTTON_AR}
          </button>
        </div>
      )}

      {shown === "guest" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <Link href={LIBRARY_TRIAL_REGISTER_HREF} className={goldBtn}>
              سجّل كمحامٍ مرخّص وابدأ ←
            </Link>
            <Link href={`/login?next=${encodeURIComponent("/laws-offer")}`} className={ghostBtn}>
              لديّ حساب — تسجيل الدخول
            </Link>
          </div>
          <p className="text-sm text-white/75">
            بعد توثيق رخصتك تعود إلى هذه الصفحة وتفعّل الشهر والمذكرة مجاناً (٠ ر.س) بكوبون{" "}
            <b dir="ltr" className="font-mono text-[#E6CD8E]">{LIBRARY_TRIAL_COUPON}</b>.
          </p>
        </div>
      )}

      {shown === "pending" && (
        <div className="space-y-3">
          <p className="font-bold text-[#E6CD8E]">خطوة واحدة متبقية: وثّق رخصة المحاماة ليُفتح لك العرض.</p>
          <Link href={LICENCE_VERIFY_HREF} className={goldBtn}>
            ارفع صورة الرخصة الآن ←
          </Link>
          <p className="text-sm text-white/75">
            إن كنت أرسلت صورة الرخصة فهي قيد مراجعة الإدارة، وتظهر لك حالتها في صفحة التوثيق. وبعد اعتمادها يظهر لك زر التفعيل هنا.
          </p>
        </div>
      )}

      {shown === "eligible" && (
        <div className="space-y-3">
          {/* l23 (owner §١ item ١ ٣): his button words, large; a founder-seat holder gets no memo credit, so his button names the month only */}
          <Link href={LIBRARY_TRIAL_ACTIVATE_HREF} className={`${goldBtn} w-full text-center text-lg font-black sm:w-auto sm:text-xl`}>
            {founderSeat ? FREE_ACTIVATE_CTA_FOUNDER_AR : FREE_ACTIVATE_CTA_AR} ←
          </Link>
          <p className="text-sm text-white/75">
            تظهر لك فاتورة الباقة الشهرية ويُطبَّق كوبون{" "}
            <b dir="ltr" className="font-mono text-[#E6CD8E]">{LIBRARY_TRIAL_COUPON}</b> فيصبح المبلغ المستحق صفراً — بلا
            بطاقة بنكية وبلا تجديد تلقائي
            {/* l21 fixer: a founder-seat holder gets no free memo credit (20261220_20) — never promise it to him */}
            {founderSeat ? <>. {LAWS_OFFER_FOUNDER_MEMO_AR}</> : "، ويُضاف لحسابك رصيد مذكرة قانونية مجانية واحدة."}
          </p>
        </div>
      )}

      {shown === "active" && (
        <div className="space-y-3">
          <p className="font-bold text-[#E6CD8E]">مكتبتك القانونية مفتوحة الآن في حسابك.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/laws" className={goldBtn}>
              افتح المكتبة ←
            </Link>
            <Link href="/founder" className={ghostBtn}>
              باقة المحامي المؤسس
            </Link>
          </div>
          <p className="text-sm text-white/75">تفاصيل اشتراكك وأيامك المتبقية في لوحة حسابك.</p>
        </div>
      )}

      {shown === "ineligible" && (
        <div className="space-y-3 rounded-2xl border border-[#E6CD8E]/40 bg-white/5 p-4">
          <p className="leading-7 text-white/90">{ARTICLE_18_REFUSAL_AR}</p>
          <Link href={pricingHrefForAccount(userType, practiceKind)} className={goldBtn}>
            استعراض باقات فئتكم في صفحة التسعير ←
          </Link>
        </div>
      )}

      {shown === "redeemed" && (
        <div className="space-y-3 rounded-2xl border border-[#E6CD8E]/40 bg-white/5 p-4">
          <p className="leading-7 text-white/90">{LIBRARY_TRIAL_REDEEMED_AR}</p>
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

      {shown === "closed" && (
        <div className="space-y-3">
          <p className="font-brand text-xl font-bold text-[#E6CD8E]">{CAMPAIGN_ENDED_AR}</p>
          <p className="text-white/80">انتهت مدة التفعيل في هذه الموجة. يمكنك الاطلاع على باقات المكتبة القانونية أدناه.</p>
        </div>
      )}

      {shown === "not_running" && (
        <p className="text-white/85">عرض المكتبة والمذكرة المجانية غير متاح للتفعيل الآن. تابعنا لموعد الموجة القادمة، أو اطّلع على باقات المكتبة أدناه.</p>
      )}
    </div>
  );
}
