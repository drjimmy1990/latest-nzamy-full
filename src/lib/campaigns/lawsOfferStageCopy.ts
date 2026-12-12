/**
 * lawsOfferStageCopy.ts — what /laws-offer and /laws-offer-terms say in each
 * stage of the welcome offer (batch l28, Track O; the owner's 3-stage HTML
 * spec «معاينة_عرض_المكتبة_المتدرج_3_مراحل_laws_offer.html», 6 Dec 2026).
 *
 *   legacy   → null everywhere: the pages render exactly as before l28.
 *   free     → the page as today (LAWYER30, 0 SAR) plus the price-rise line
 *              and the countdown's label (lawsOfferFreeStageCopy), naming the
 *              free stage's last day (l30, owner package v3 12-11: the stage
 *              lengths are gone — free until 31 Dec 2026, an admin setting).
 *   paid150  → the owner's stage-2 hero, CTA to checkout, and — only once the
 *              admin set the paid300 date — its end and countdown label;
 *   paid300  → the owner's stage-3 hero and CTA, no countdown.
 *
 * Every amount comes from the price book (catalog.quoteLawsOffer — the price
 * checkout charges) and the VAT rule; the «٢٬٦٩٩» value from lawsOfferSaving.
 * Dates are passed in already formatted (the page formats the stage's last
 * Riyadh day), so this module needs no clock and no Intl.
 *
 * The paid card's view per viewer comes from the SQL gate checkout asks
 * (laws_offer_paid_check), returned by GET /api/v1/library/trial as
 * `lawsOffer` — so the card never offers what checkout would refuse.
 *
 * Pure: relative imports only, so `node --test` and the browser load it.
 */
import {
  LAWS_OFFER_FREE_DAYS,
  LAWS_OFFER_ITEM_ID,
  isPaidStage,
  type LawsOfferPaidStage,
  type LawsOfferStage,
  type LawsOfferStageInfo,
  type LawsOfferStageReply,
  lastInstantMs,
} from "./lawsOfferStage.ts";
import { PAYABLE_ITEMS, VAT_PERCENT, quoteLawsOffer, type PayableItem } from "../payments/catalog.ts";
import { amountAr } from "../founder/landingCopy.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
import { INSTEAD_OF_AR, type LawsOfferSaving } from "./lawsOfferV4.ts";
import { LAWS_OFFER_PENDING_AR, lawsOfferGateForDisplay, parseLawsOfferGate, type LawsOfferGate } from "./lawsOfferCheckout.ts";

type Catalog = Readonly<Record<string, PayableItem>>;

/** The paid stages' one action: checkout prices it from the stage on the DATABASE clock. */
export const LAWS_OFFER_CHECKOUT_HREF = `/checkout?item=${LAWS_OFFER_ITEM_ID}&billing=once`;

/** «١٧٢٫٥٠» — SAR with two decimals always (the owner writes «٣٤٥٫٠٠»). */
export function sarFixedAr(halalas: number): string {
  const sar = Math.floor(halalas / 100);
  const fraction = String(halalas % 100).padStart(2, "0");
  return toArabicDigits(`${String(sar).replace(/\B(?=(\d{3})+(?!\d))/g, "٬")}٫${fraction}`);
}

/** The last instant inside an exclusive end (lawsOfferStage.ts; re-exported for the pages). */
export { lastInstantMs };

export interface LawsOfferPaidPrice {
  stage: LawsOfferPaidStage;
  netHalalas: number;
  totalHalalas: number;
  /** 15 or 0 (the quote's). */
  vatPercent: number;
  /** «١٥٠» */
  netAr: string;
  /** «١٧٢٫٥٠» */
  totalAr: string;
  /** «١٥» */
  vatAr: string;
}

/** The price checkout would charge in a paid stage; null in free and legacy (or when the book has no entry). */
export function lawsOfferPaidPrice(stage: LawsOfferStage, vatPercent: number, catalog: Catalog = PAYABLE_ITEMS): LawsOfferPaidPrice | null {
  if (!isPaidStage(stage)) return null;
  const vat = vatPercent === 0 ? 0 : VAT_PERCENT;
  const q = quoteLawsOffer(stage, catalog, vat);
  if (!q.ok) return null;
  return {
    stage,
    netHalalas: q.netHalalas,
    totalHalalas: q.totalHalalas,
    vatPercent: vat,
    netAr: amountAr(q.netHalalas),
    totalAr: sarFixedAr(q.totalHalalas),
    vatAr: toArabicDigits(vat),
  };
}

const sarAr = (halalas: number) => `${amountAr(halalas)} ر.س`;

/** The book's net price of a paid stage, «١٥٠ ر.س»; null when the book has none. */
function stageNetAr(stage: LawsOfferPaidStage, catalog: Catalog): string | null {
  const p = lawsOfferPaidPrice(stage, VAT_PERCENT, catalog);
  return p ? sarAr(p.netHalalas) : null;
}

// ── stage 1: free, with the start known ─────────────────────────────────────

export interface LawsOfferFreeStageCopy {
  /** Under «لا تدفع ريالاً واحداً…» in the hero. */
  heroLineAr: string;
  /** The countdown's label (it counts to the free end: the campaign row's end after the setter). */
  countdownLabelAr: string;
  /** The owner's «كم سعر الباقة الترحيبية ومدة المرحلة الحالية؟», said of stage 1. */
  faq: { q: string; a: string };
}

/**
 * Stage 1 with the start set: the line that says the price rises after the
 * countdown. null in legacy (empty key: the page as before) and in the paid
 * stages. `freeLastDayAr` is the free end's last Riyadh day («١٩ ديسمبر ٢٠٢٦»).
 * Fix round 1 (review M3): `vatPercent` (readLawsOfferVatPercent / the stage
 * API's) — 0 says the bare price, anything else «… + الضريبة» (as quote():
 * unknown is 15), so the line never promises less than checkout charges.
 * l30 (owner package v3 12-11): the stage lengths are gone — the free end is
 * the admin's paid150 start (31 Dec 2026 inclusive), not «١٠ أيام», and paid150
 * has no length until the 300 date is set — so the line is always the dated
 * one, whatever the day. `nowMs` stays for the callers; it no longer decides.
 */
export function lawsOfferFreeStageCopy(
  info: LawsOfferStageInfo,
  nowMs: number,
  freeLastDayAr: string | null,
  vatPercent: number,
  catalog: Catalog = PAYABLE_ITEMS,
): LawsOfferFreeStageCopy | null {
  if (info.stage !== "free" || !info.startsAt) return null;
  const net = stageNetAr("paid150", catalog);
  const next = net && vatPercent !== 0 ? `${net} + الضريبة` : net;
  const fixed = stageNetAr("paid300", catalog);
  if (!next || !fixed) return null;
  const until = freeLastDayAr ? `حتى نهاية يوم ${freeLastDayAr} بتوقيت الرياض` : "لفترة محدودة";
  const faq = {
    q: LAWS_OFFER_FAQ_PRICE_Q,
    // N-07 (owner package v3): the 300 date is not decided, so 300 comes «في موعد يُعلن لاحقاً»
    a: `العرض اليوم بـ ٠ ر.س ${until}، ثم ${net} قبل الضريبة، ثم ${fixed} قبل الضريبة في موعد يُعلن لاحقاً. والعرض مرة واحدة لكل محامٍ مرخّص، دون تجديد تلقائي.`,
  };
  return {
    heroLineAr: `المرحلة الترحيبية الأولى: سارٍ مجاناً ${until} — يرتفع السعر بعدها تلقائياً إلى ${next}`,
    countdownLabelAr: `المرحلة ١ (مجاناً): فعّل قبل انتهاء العدّاد — يرتفع السعر بعدها إلى ${next}`,
    faq,
  };
}

/**
 * The free countdown's label on /laws-offer, from the stage API (read on the
 * client, so a cached page never shows a stale stage). Only in the free stage,
 * and only when the campaign row counts to the same end as the stage (after
 * the setter they are equal; a row edited by hand gets no price-rise promise).
 * The start is the stage end − 10 days (the API carries the end only).
 */
export function freeCountdownLabel(input: {
  reply: LawsOfferStageReply | null;
  campaignEndsAt: string;
  nowMs: number;
  lastDayAr: string | null;
  catalog?: Catalog;
}): string | null {
  const r = input.reply;
  if (!r || r.stage !== "free" || !r.endsAt) return null;
  const end = Date.parse(r.endsAt);
  if (!Number.isFinite(end) || end !== Date.parse(input.campaignEndsAt)) return null;
  const info: LawsOfferStageInfo = {
    stage: "free",
    startsAt: new Date(end - LAWS_OFFER_FREE_DAYS * 86_400_000).toISOString(),
    endsAt: r.endsAt,
  };
  return lawsOfferFreeStageCopy(info, input.nowMs, input.lastDayAr, r.vatPercent, input.catalog)?.countdownLabelAr ?? null;
}

// ── stages 2 and 3: paid ────────────────────────────────────────────────────

/**
 * At a stage's zero the card re-renders the page on the server this long
 * after the client's estimate: a server a few hundred ms behind it would
 * render the SAME stage again, and React keeps the card's ended state.
 */
export const LAWS_OFFER_REFRESH_DELAY_MS = 2_000;

/**
 * Fix round 1 (review M7): a server clock more than LAWS_OFFER_REFRESH_DELAY_MS
 * behind the estimate renders the SAME stage, and the card stayed on «انتهت…»
 * until a manual reload. So after the zero refresh the stage API is read again
 * LAWS_OFFER_REFRESH_RETRY_MS apart, at most LAWS_OFFER_REFRESH_TRIES times
 * (useLawsOfferZeroRefresh); the card unmounts — and the tries stop — once
 * the server renders the next stage.
 */
export const LAWS_OFFER_REFRESH_RETRY_MS = 3_000;
export const LAWS_OFFER_REFRESH_TRIES = 3;

/**
 * Try `tryNo` (1-based) after a stage's zero: `from` is the stage the card
 * counted down. refresh — the stage API already answers another stage, so the
 * server renders it now; next — another try is still allowed (kept after a
 * refresh too, in case that refresh was served stale). An unreadable answer
 * refreshes nothing: no re-render on a guess.
 */
export function lawsOfferZeroRetry(
  from: LawsOfferStage,
  reply: LawsOfferStageReply | null,
  tryNo: number,
): { refresh: boolean; next: boolean } {
  return { refresh: reply !== null && reply.stage !== from, next: tryNo < LAWS_OFFER_REFRESH_TRIES };
}

/** The owner's video shows its «مجاناً بالكامل — ٠ ر.س» closing card from here (l24); the paid stages cover it. */
export const LAWS_OFFER_VIDEO_CARD_AT_S = 91.5;

/** What stopPaidVideoForCard touches on a <video> (an HTMLVideoElement fits; iOS adds the webkit pair). */
export interface PaidVideoLike {
  paused: boolean;
  pause(): void;
  webkitDisplayingFullscreen?: boolean;
  webkitExitFullscreen?: () => void;
}

/** What it touches on the document (the Fullscreen API; absent in old browsers). */
export interface PaidVideoDocLike {
  fullscreenElement?: unknown;
  exitFullscreen?: () => Promise<void>;
}

/**
 * Fix round 1 (review I1): a sibling cover is not drawn over a native
 * fullscreen (or picture-in-picture) video, so from 91.5 s and at the end the
 * paid-stage video is paused and fullscreen is left — the standard API on the
 * document, and iOS's own on the element — BEFORE the cover shows. Each step
 * only when it applies (no InvalidStateError), and none can throw.
 */
export function stopPaidVideoForCard(video: PaidVideoLike, doc: PaidVideoDocLike): void {
  try {
    if (!video.paused) video.pause();
  } catch {
    // the fullscreen exit below still runs
  }
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === "function") void doc.exitFullscreen().catch(() => {});
  } catch {
    // never throws into the player's event
  }
  try {
    if (video.webkitDisplayingFullscreen && typeof video.webkitExitFullscreen === "function") video.webkitExitFullscreen();
  } catch {
    // iOS refused: the cover still lands
  }
}

/**
 * l28 N1: the paid video stops here, before its closing card. The cover alone
 * was not enough: it is not drawn over native fullscreen or Firefox's
 * picture-in-picture (Firefox ignores disablePictureInPicture), and a player
 * paused or ended ON the card showed it as soon as fullscreen was pressed. Now
 * the element never rests on a card frame. The stop is 0.3 s before the card:
 * timeupdate comes only every ~250 ms (a background tab draws no frames to
 * check), so it always fires before 91.5 s at normal speed.
 */
export const LAWS_OFFER_VIDEO_STOP_AT_S = 91.2;
/** A position this close past the stop counts as the stop: no seek there, so the seek's own timeupdate cannot loop. */
export const LAWS_OFFER_VIDEO_STOP_SLACK_S = 0.05;

/** What holdPaidVideoAtStop reads and moves on a <video>. */
export interface PaidVideoClockLike extends PaidVideoLike {
  currentTime: number;
  ended: boolean;
}

/**
 * At or past the stop, or ended: pause and leave fullscreen (stopPaidVideoForCard),
 * then, when it went past the stop, put it back on the stop frame. True when it
 * was held (the page then shows its cover); false before the stop, touching
 * nothing. Never throws into the player's event.
 */
export function holdPaidVideoAtStop(video: PaidVideoClockLike, doc: PaidVideoDocLike): boolean {
  const at = video.currentTime;
  if (!video.ended && !(at >= LAWS_OFFER_VIDEO_STOP_AT_S)) return false;
  stopPaidVideoForCard(video, doc);
  if (video.ended || at > LAWS_OFFER_VIDEO_STOP_AT_S + LAWS_OFFER_VIDEO_STOP_SLACK_S) {
    try {
      video.currentTime = LAWS_OFFER_VIDEO_STOP_AT_S;
    } catch {
      // the browser refused the seek: the video is paused and the cover still lands
    }
  }
  return true;
}

/**
 * Final review m-3: where no frames are drawn (a background tab with Firefox's
 * picture-in-picture, iOS native fullscreen) only timeupdate checks the stop,
 * every ≤ 250 ms of wall time. Above this speed one tick could carry the video
 * from before the stop onto the card, so the paid player never plays faster.
 */
export const LAWS_OFFER_VIDEO_MAX_RATE = 1.2;

/** Brings a faster speed down to LAWS_OFFER_VIDEO_MAX_RATE; slower ones are kept. Never throws into the player's event. */
export function capPaidVideoRate(video: { playbackRate: number }): void {
  try {
    if (video.playbackRate > LAWS_OFFER_VIDEO_MAX_RATE) video.playbackRate = LAWS_OFFER_VIDEO_MAX_RATE;
  } catch {
    // the browser refused the change: the frame and timeupdate checks still stop the video
  }
}

/** Play pressed at the stop starts again from 0, as a native ended video does; null = play on from here. */
export function paidVideoReplayFrom(currentTime: number): number | null {
  return currentTime >= LAWS_OFFER_VIDEO_STOP_AT_S - LAWS_OFFER_VIDEO_STOP_SLACK_S ? 0 : null;
}

export interface LawsOfferPaidCopy {
  stage: LawsOfferPaidStage;
  price: LawsOfferPaidPrice;
  /** The hero's biggest line: «١٥٠ ر.س». */
  priceAr: string;
  /** «(١٧٢٫٥٠ ر.س شاملة الضريبة ١٥٪) · لمرة واحدة» */
  totalLineAr: string;
  /** «بدلاً من حتى ~~٢٬٦٩٩ ر.س~~» (paid150) / «قيمة منفردة حتى ٢٬٦٩٩ ر.س» (paid300); null while the book does not sell lib-m1. */
  value: { prefixAr: string; amountAr: string; struck: boolean } | null;
  /** paid300's label above the price; null in paid150. */
  badgeAr: string | null;
  headlineAr: string;
  leadAr: string;
  /** paid150 only: the countdown to the fixed price. */
  countdownLabelAr: string | null;
  /** The button's words (the page adds «←»). */
  ctaAr: string;
  ctaHref: string;
  /** The «how» section's third step. */
  stepAr: { title: string; text: string };
  /** The pulse card. */
  pulse: { title: string; text: string; cta: string };
  /** The page's <title> / description and the JSON-LD's. */
  metaTitleAr: string;
  descriptionAr: string;
  jsonLdNameAr: string;
  /** The stage-specific questions (the page keeps its shared ones). */
  faq: Array<{ q: string; a: string }>;
  /** /laws-offer-terms: the price paragraph. */
  termsPriceAr: string;
}

export interface LawsOfferPaidCopyInput {
  stage: LawsOfferStage;
  /** 15 or 0 (vatPercentFor of the VAT state; unknown → 15). */
  vatPercent: number;
  saving: LawsOfferSaving | null;
  /** paid150: the stage's last Riyadh day («١٨ يناير ٢٠٢٧»); null = not named. */
  stageLastDayAr: string | null;
  catalog?: Catalog;
}

export const LAWS_OFFER_FAQ_PRICE_Q = "كم سعر الباقة الترحيبية ومدة المرحلة الحالية؟";
export const LAWS_OFFER_FAQ_ONCE_Q = "هل يمكن الاستفادة من العرض أكثر من مرة؟";
export const LAWS_OFFER_FAQ_RENEW_Q = "هل يوجد تجديد تلقائي بعد انتهاء الشهر؟";

export function lawsOfferPaidCopy(input: LawsOfferPaidCopyInput): LawsOfferPaidCopy | null {
  const catalog = input.catalog ?? PAYABLE_ITEMS;
  if (!isPaidStage(input.stage)) return null;
  const price = lawsOfferPaidPrice(input.stage, input.vatPercent, catalog);
  const fixed = stageNetAr("paid300", catalog);
  if (!price || !fixed) return null;
  const stage = input.stage;
  const priceAr = sarAr(price.netHalalas);
  const withVat =
    price.vatPercent === 0 ? `(المبلغ النهائي ${price.totalAr} ر.س)` : `(${price.totalAr} ر.س شاملة الضريبة ${price.vatAr}٪)`;
  const withVatFaq =
    price.vatPercent === 0
      ? `${priceAr} (المبلغ النهائي ${price.totalAr} ر.س)`
      : `${priceAr} قبل الضريبة (${price.totalAr} ر.س شاملة ضريبة القيمة المضافة ${price.vatAr}٪)`;
  const saving = input.saving;
  const until = input.stageLastDayAr ? ` حتى نهاية يوم ${input.stageLastDayAr} بتوقيت الرياض` : "";
  // N-07 fix pass (owner package v3): no paid300 date set → 300 comes «في موعد يُعلن لاحقاً», never an
  // undated «then 300»; with the date, `until` already names when this stage ends.
  const fixedWhen = until ? "" : " في موعد يُعلن لاحقاً";
  const is150 = stage === "paid150";

  const headlineAr = is150
    ? `احصل على شهر في المكتبة القانونية + مذكرة قانونية متكاملة بـ ${priceAr} فقط`
    : `الباقة الترحيبية للمحامي الجديد: مذكرة قانونية + شهر كامل بالمكتبة بـ ${priceAr}`;
  const descriptionAr = `للمحامين المرخّصين الممارسين: شهر كامل في المكتبة القانونية السعودية المنقّحة وصياغة مذكرة قانونية لأي نوع بـ ${priceAr} قبل الضريبة، دفعة واحدة دون تجديد تلقائي.`;

  return {
    stage,
    price,
    priceAr,
    totalLineAr: `${withVat} · ${is150 ? "لمرة واحدة" : "سعر ثابت عند التسجيل"}`,
    value: saving
      ? is150
        ? { prefixAr: INSTEAD_OF_AR, amountAr: `${saving.totalAr} ر.س`, struck: true }
        : { prefixAr: "قيمة منفردة حتى", amountAr: `${saving.totalAr} ر.س`, struck: false }
      : null,
    badgeAr: is150 ? null : "السعر الترحيبي الثابت (متاح لمرة واحدة عند التسجيل لكل محامٍ مرخّص جديد)",
    headlineAr,
    leadAr: is150
      ? `عرض المرحلة الثانية${until}، ويُمنح لمرة واحدة فقط عند التسجيل للمحامي المرخّص قبل تثبيت السعر النهائي على ${fixed}${fixedWhen}.`
      : "عرض ثابت لمرة واحدة فقط عند التسجيل للمحامي المرخّص: تشمل صياغة مذكرة كاملة عبر الصائغ القانوني + اشتراك ٣٠ يوماً في المكتبة القانونية بلا تجديد تلقائي.",
    // l30: paid150 ends only at the admin's paid300 date — no date set, no countdown
    countdownLabelAr: is150 && until ? `المرحلة ٢ (سعر ${priceAr}): متبقٍ على التثبيت الدائم بسعر ${fixed}` : null,
    ctaAr: is150 ? `اشترك بالعرض الترحيبي (${priceAr}) الآن` : `فعّل الباقة الترحيبية (${priceAr}) الآن`,
    ctaHref: LAWS_OFFER_CHECKOUT_HREF,
    stepAr: {
      title: `ادفع ${priceAr} مرة واحدة`,
      text: `تظهر لك فاتورة العرض ${withVat}، وبعد الدفع يُفتح شهرك في المكتبة فوراً، ويُضاف لحسابك رصيد مذكرة قانونية واحدة (لغير الأعضاء المؤسسين).`,
    },
    pulse: {
      title: `${priceAr} — شهر في المكتبة + مذكرة قانونية`,
      text: `⚖️ للمحامي المرخّص فقط — شهر في المكتبة القانونية + صياغة مذكرة قانونية لأي نوع بـ ${priceAr} قبل الضريبة، دفعة واحدة دون تجديد تلقائي.`,
      cta: is150 ? `اشترك بالعرض (${priceAr})` : `فعّل الباقة (${priceAr})`,
    },
    metaTitleAr: `عرض المكتبة القانونية للمحامين — شهر ومذكرة قانونية بـ ${priceAr}`,
    descriptionAr,
    jsonLdNameAr: `عرض المكتبة القانونية والمذكرة — للمحامي المرخّص (${priceAr})`,
    faq: [
      {
        q: LAWS_OFFER_FAQ_PRICE_Q,
        a: is150
          ? `في المرحلة الحالية ${withVatFaq} تُدفع مرة واحدة${until}، ثم يثبت السعر على ${fixed} قبل الضريبة${fixedWhen} للمحامي المرخّص عند تسجيله. ويسري عليك السعر الظاهر في صفحة الدفع وقت الشراء.`
          : `سعر الباقة الترحيبية ثابت: ${withVatFaq} تُدفع مرة واحدة، للمحامي المرخّص عند تسجيله.`,
      },
      {
        q: "ماذا أحصل عليه بهذا السعر؟",
        a: saving
          ? `اشتراك المكتبة القانونية لمدة ٣٠ يوماً (قيمته المنفردة ${saving.libraryAr} ر.س قبل الضريبة) ومذكرة قانونية واحدة لأي نوع من الأنواع السبعة (قيمتها من ${saving.memoMinAr} إلى ${saving.memoMaxAr} ر.س بحسب النوع)، أي قيمة منفردة حتى ${saving.totalAr} ر.س، بـ ${priceAr} قبل الضريبة.`
          : `اشتراك المكتبة القانونية لمدة ٣٠ يوماً ومذكرة قانونية واحدة لأي نوع من الأنواع السبعة، بـ ${priceAr} قبل الضريبة.`,
      },
      {
        q: LAWS_OFFER_FAQ_ONCE_Q,
        a: "لا. العرض الترحيبي مرة واحدة لكل محامٍ مرخّص على حسابه في نظامي، ولا يُنقل إلى حساب آخر. ومن فعّل الشهر المجاني من قبل لا يشتريه مرة أخرى.",
      },
      {
        q: LAWS_OFFER_FAQ_RENEW_Q,
        a: "لا. تدفع مرة واحدة، ولا يُخصم منك أي مبلغ بعد انتهاء الثلاثين يوماً. وإن اخترت الاستمرار فباختيارك وبأسعار الباقات المعلنة وقت اشتراكك.",
      },
    ],
    termsPriceAr: is150
      ? `سعر العرض في المرحلة الحالية ${withVatFaq}${until}، ثم ${fixed} قبل الضريبة${fixedWhen}. يسري عليك السعر الظاهر في صفحة الدفع وقت الشراء.`
      : `سعر العرض ${withVatFaq}، سعر ثابت يُدفع مرة واحدة.`,
  };
}

/**
 * The page's other paid-stage words (not stage-specific): what replaces the
 * free month's «مجاناً ٠ ر.س», «بكوبون LAWYER30» and «لا نطلب بطاقتك».
 */
export const LAWS_OFFER_PAID_PAGE_AR = Object.freeze({
  memoTitle: "صياغة مذكرة قانونية لأي نوع من الأنواع السبعة — مشمولة في العرض",
  memoText:
    "مع العرض تحصل على مذكرة قانونية واحدة، تختار نوعها بنفسك من الأنواع السبعة دون فرق في السعر عليك، ومعها مراجعة ثانية دون مقابل إضافي",
  memoChip: "مشمولة في العرض",
  memoButton: "ابدأ مذكرتك المشمولة بالعرض ←",
  memoNote: "تُستخدم المذكرة بعد شراء العرض، مرة واحدة لكل محامٍ (لا تشمل الأعضاء المؤسسين).",
  samplesTitle: "هكذا تبدو المذكرة المؤصَّلة التي تحصل عليها مع العرض",
  howTitle: "ثلاث خطوات ويُفتح لك الشهر والمذكرة",
  afterMonthText:
    "تدفع العرض مرة واحدة، فلا يُخصم منك أي مبلغ بعد انتهاء الشهر. وإن اخترت الاستمرار فهذه باقات المكتبة القانونية (قبل الضريبة)، ويسري عليك أفضل عرض متاح وقت اشتراكك، وتبقى مجلداتك وملاحظاتك في «مكتبتي» محفوظة.",
  planBadge: "مشمولة بالعرض الترحيبي",
  founderAnswer: "لا تخسر أيامك: تُضاف مدة المكتبة في باقة المؤسس بعد نهاية شهرك، وتظهر لك التواريخ في لوحة حسابك.",
  memoAnswerTail: "تبدأها من زر «ابدأ مذكرتك المشمولة بالعرض» بعد شراء العرض",
  guestNote: "بعد توثيق رخصتك تعود إلى هذه الصفحة وتشترك في العرض الترحيبي بالدفع مرة واحدة.",
  claimed: "سبق أن حصلت على العرض الترحيبي على حسابك؛ العرض مرة واحدة لكل محامٍ.",
  active: "مكتبتك القانونية مفتوحة الآن في حسابك، والعرض الترحيبي للمحامين الذين لا يملكون اشتراكاً سارياً في المكتبة.",
  eligibleNote: "تظهر لك فاتورة العرض في صفحة الدفع الآمنة، دفعة واحدة دون تجديد تلقائي، ولا تُطبَّق عليها أكواد الخصم.",
  article18:
    "نعتذر منك — العرض الترحيبي للمكتبة وباقة المحامي المؤسس مخصّصان حصراً للمحامين المرخّصين الممارسين التزاماً بالمادة ١٨ من نظام المحاماة السعودي. لا تشمل هذه الحملة حسابات المستشارين أو الأفراد أو المنشآت غير المرخّصة محاماة.",
  verify: "خطوة واحدة متبقية: وثّق رخصة المحاماة ليُتاح لك شراء العرض.",
  stageEnded: "انتهت هذه المرحلة — جارٍ تحديث الصفحة بالسعر الجديد…",
  /** Fix round 1 (review M2): the owner's 3-stage spec eyebrow — no «لفترة محدودة قبل اكتمال العدد» once it is paid. */
  eyebrow: "⚖️ للمحامي المرخّص فقط · لمرة واحدة فقط عند التسجيل",
  /** Fix round 1 (review I2a): a paid order waiting for its grant — checkout's own refusal. */
  pending: LAWS_OFFER_PENDING_AR,
});

// ── the paid card's view per viewer ─────────────────────────────────────────

export type LawsOfferPaidView =
  | "loading"
  | "retry"
  | "guest"
  | "eligible"
  | "ineligible"
  | "verify"
  | "verify_pending"
  | "claimed"
  | "active"
  | "pending";

/**
 * The paid card's read of GET /api/v1/library/trial: `lawsOffer=1` asks for the
 * gate too — the counter, the founder bridge and the free card do not, so they
 * pay no extra RPC (and log nothing before 20261229_10 runs).
 */
export const LAWS_OFFER_VIEWER_ENDPOINT = "/api/v1/library/trial?lawsOffer=1";

/** The gate as GET /api/v1/library/trial sends it: laws_offer_paid_check's own (snake_case) shape. */
export function lawsOfferGateWire(gate: LawsOfferGate): Record<string, unknown> {
  if (gate.ok) return { ok: true, stage: gate.stage };
  return {
    ok: false,
    error: gate.error,
    ...(gate.verificationStatus !== undefined ? { verification_status: gate.verificationStatus } : {}),
    ...(gate.userType !== undefined && gate.userType !== null ? { user_type: gate.userType } : {}),
    ...(gate.orderStatus !== undefined ? { order_status: gate.orderStatus } : {}),
    ...(gate.stage !== undefined ? { stage: gate.stage } : {}),
  };
}

/** GET /api/v1/library/trial's `lawsOffer` (laws_offer_paid_check's answer), parsed as checkout parses it; null when absent. */
export function viewerLawsOfferGate(ok: boolean, body: unknown): LawsOfferGate | null {
  if (!ok || !body || typeof body !== "object" || Array.isArray(body)) return null;
  return parseLawsOfferGate((body as Record<string, unknown>).lawsOffer);
}

/**
 * The paid card's view: a visitor registers, a signed-in viewer sees what the
 * gate says — the same gate checkout asks, so the card never offers what
 * checkout would refuse. An unknown answer, or a wait past the timeout, is
 * «retry» (no button and no price promise while the viewer is unknown).
 */
export function lawsOfferPaidViewFor(input: {
  userLoading: boolean;
  signedIn: boolean;
  gate: LawsOfferGate | null | "loading";
  timedOut: boolean;
}): LawsOfferPaidView {
  if (input.userLoading) return input.timedOut ? "retry" : "loading";
  if (!input.signedIn) return "guest";
  const g = input.gate;
  if (g === "loading") return input.timedOut ? "retry" : "loading";
  if (g === null) return "retry";
  // fix round 1 (review I2a): his own OPEN order is checkout's to supersede (lawsOfferGateForDisplay)
  const shown = lawsOfferGateForDisplay(g);
  if (shown.ok) return "eligible";
  switch (shown.error) {
    case "not_advocate_lawyer":
      return "ineligible";
    case "license_verification_required":
      return shown.verificationStatus === "pending" ? "verify_pending" : "verify";
    case "already_claimed":
      return "claimed";
    case "order_pending":
      return "pending";
    case "library_active":
      return "active";
    default:
      return "retry";
  }
}
