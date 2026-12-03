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
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useUser } from "@/hooks/useUser";
import { pricingHrefForAccount } from "@/lib/pricing/pricingFounderSurface";
import {
  ARTICLE_18_REFUSAL_AR,
  CAMPAIGN_ENDED_AR,
  LIBRARY_TRIAL_ACTIVATE_HREF,
  LIBRARY_TRIAL_COUPON,
  LIBRARY_TRIAL_REGISTER_HREF,
  LIBRARY_TRIAL_REDEEMED_AR,
  LIBRARY_TRIAL_VIEWER_ENDPOINT,
  LICENCE_VERIFY_HREF,
  LAWS_OFFER_FOUNDER_MEMO_AR,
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

const goldBtn =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-6 py-3 font-bold text-[#2A1F07] shadow-[0_8px_24px_rgba(200,167,98,.35)] hover:brightness-105";
const ghostBtn =
  "inline-flex min-h-[46px] items-center justify-center rounded-full border-[1.5px] border-white/40 px-6 py-3 font-bold text-white hover:bg-white/10";

export function LawsOfferStatus() {
  const { loading: userLoading, isLoggedIn, userType, practiceKind } = useUser();
  const signedIn = !userLoading && isLoggedIn;
  const [viewer, setViewer] = useState<LibraryTrialViewerState | "loading" | "unknown">("loading");
  const [founderSeat, setFounderSeat] = useState(false);
  const trial = useLibraryTrial(true);
  const [endedNow, setEndedNow] = useState(false);
  const onEnd = useCallback(() => setEndedNow(true), []);

  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    fetch(LIBRARY_TRIAL_VIEWER_ENDPOINT, { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        return { v: parseLibraryTrialViewer(res.ok, body), seat: libraryTrialViewerFounderSeat(res.ok, body) };
      })
      .catch(() => ({ v: "unknown" as const, seat: false }))
      .then(({ v, seat }) => {
        if (!alive) return;
        setViewer(v);
        setFounderSeat(seat);
      });
    return () => {
      alive = false;
    };
  }, [signedIn]);

  const campaignState = trial.campaign === "loading" ? "loading" : endedNow ? "ended" : trial.campaign?.state ?? null;
  const view = userLoading
    ? "loading"
    : signedIn
      ? lawsOfferViewForViewer(viewer, campaignState)
      : lawsOfferView({ audience: "guest", campaign: campaignState, libraryOpen: null });
  const live = trial.campaign !== "loading" && trial.campaign?.state === "live" && !endedNow ? trial.campaign : null;

  return (
    <div id="activate" className="scroll-mt-24 space-y-5" aria-live="polite">
      {live && view !== "ineligible" && view !== "active" && view !== "redeemed" && (
        <CampaignCountdown endsAt={live.endsAt} offsetMs={trial.offsetMs} onEnd={onEnd} />
      )}

      {/* l23 (owner 1 Dec §١ item ١, place ٣): the activation card says «مجاناً» very large while the offer is open to this viewer */}
      {(view === "guest" || view === "pending" || view === "eligible") && (
        <p data-free-headline="activate" className={`${FREE_HEADLINE_CLASS} text-[#E6CD8E]`}>
          {FREE_HEADLINE_AR}
        </p>
      )}

      {view === "loading" && <p className="text-white/70">جارٍ التحقق من حالة العرض…</p>}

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
          <p className="text-sm text-white/75">
            بعد توثيق رخصتك تعود إلى هذه الصفحة وتفعّل الشهر بكوبون{" "}
            <b dir="ltr" className="font-mono text-[#E6CD8E]">{LIBRARY_TRIAL_COUPON}</b>.
          </p>
        </div>
      )}

      {view === "pending" && (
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

      {view === "eligible" && (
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

      {view === "active" && (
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

      {view === "ineligible" && (
        <div className="space-y-3 rounded-2xl border border-[#E6CD8E]/40 bg-white/5 p-4">
          <p className="leading-7 text-white/90">{ARTICLE_18_REFUSAL_AR}</p>
          <Link href={pricingHrefForAccount(userType, practiceKind)} className={goldBtn}>
            استعراض باقات فئتكم في صفحة التسعير ←
          </Link>
        </div>
      )}

      {view === "redeemed" && (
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

      {view === "closed" && (
        <div className="space-y-3">
          <p className="font-brand text-xl font-bold text-[#E6CD8E]">{CAMPAIGN_ENDED_AR}</p>
          <p className="text-white/80">انتهت مدة التفعيل في هذه الموجة. يمكنك الاطلاع على باقات المكتبة القانونية أدناه.</p>
        </div>
      )}

      {view === "not_running" && (
        <p className="text-white/85">عرض الشهر المجاني غير متاح للتفعيل الآن. تابعنا لموعد الموجة القادمة، أو اطّلع على باقات المكتبة أدناه.</p>
      )}

      {view === "unknown" && <p className="text-white/85">تعذّر قراءة حالة حسابك الآن. حدّث الصفحة بعد قليل.</p>}
    </div>
  );
}
