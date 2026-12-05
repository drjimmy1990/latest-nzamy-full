/**
 * lawsOfferV4.ts — the words and numbers of the LAWYER30 offer v4 on
 * /laws-offer, /laws-offer-terms and the /founder bridge (batch l21, owner
 * package v4.5 of 1 Dec 2026: «03_…LAWYER30_v4…» §1 and §6, «07_استقاء…» §1–§3,
 * «00_ملف_التيست…» section 2).
 *
 * Nothing here is typed by hand that the books already know:
 *   - the monthly library plan (lib-m1) from the price book through quote();
 *   - the seven memo kinds' prices from the drafter's code prices
 *     (draftKinds.ts DRAFT_KINDS, 1 point = 1 SAR before VAT);
 *   - the founder seat cap from the campaign manifest (landingCopy.ts).
 * «وفّر حتى ٢٬٦٩٩ ر.س» is therefore lib-m1 (1,199) + the dearest of the seven
 * kinds (1,500). The welcome questions (10 = 50 points) are a separate line:
 * every new lawyer gets them, so they are not added into the «up to» figure
 * (l21 decision; the owner's own figure is 2,699, not 2,749).
 *
 * The free memo itself (the credit, /ai/draft?use=free-memo, the request it
 * creates) is the memo builder's part of batch l21; these pages only link to
 * it.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { quote, PAYABLE_ITEMS, type PayableItem } from "../payments/catalog.ts";
import { DRAFT_KINDS, type DraftKindId } from "../ai/draftKinds.ts";
import { FREE_MEMO_KINDS as MEMO_KIND_IDS, freeMemoKindLabel } from "../membership/freeMemo.ts";
import { amountAr, FOUNDER_MANIFEST_CAPACITY } from "../founder/landingCopy.ts";
import { toArabicDigits } from "../services/arabicCount.ts";

export const LAWS_OFFER_TERMS_PATH = "/laws-offer-terms";

/** The free-memo entry point and the method's wording: one source, freeMemo.ts (l21 fixer). */
export { FREE_MEMO_HREF, FREE_MEMO_METHOD_AR } from "../membership/freeMemo.ts";

/** The owner's banner on /laws-offer (03 §1 item ٢), word for word. */
export const LAWS_OFFER_BANNER_AR = "⚖️ للمحامي المرخّص فقط · ولفترة محدودة قبل اكتمال العدد";

/**
 * l23 (owner replies of 1 Dec 2026, §١ item ١: «عايزين نوضح مجاناً بخط وفونت
 * كبير عشان اللي خايفين يدفعوا فلوس»): the owner's sentence, word for word,
 * shown very large (FREE_HEADLINE_CLASS) in the three places he names on
 * /laws-offer — the hero beside «وفّر حتى …», the free-memo box, and the
 * LAWYER30 activation card. True as written: LAWYER30 brings lib-m1's
 * invoice to 0 SAR and the month is activated with no card and no Moyasar
 * (checkoutCore.ts → libraryTrialCore.ts), the plan is bought `billing=once`
 * (LIBRARY_TRIAL_ACTIVATE_HREF: nothing renews), and the memo is a free credit.
 */
export const FREE_HEADLINE_AR = "مجاناً بالكامل — ٠ ر.س · بلا بطاقة بنكية ولا تجديد تلقائي";

/**
 * l24 (owner replies of 1–2 Dec 2026, item ١١: «مجاناً بالكامل — ٠ ر.س»
 * as the FIRST and BIGGEST element everywhere the offer is shown, so nobody
 * reads «٢٬٦٩٩» as a fee): the head of FREE_HEADLINE_AR on its own, shown
 * larger than anything around it, and its two tails.
 */
export const FREE_MAIN_AR = "مجاناً بالكامل — ٠ ر.س";
export const FREE_SUB_AR = "بلا بطاقة بنكية ولا تجديد تلقائي";
/** The owner's «(لا تدفع ريالاً واحداً · بلا بطاقة بنكية)», as the 1 Dec video's closing card words it. */
export const FREE_NO_PAY_AR = "لا تدفع ريالاً واحداً · بلا بطاقة بنكية ولا تجديد تلقائي";
/** «بدلاً من حتى» — the struck value follows it (the owner's «بدلاً من حتى ٢٬٦٩٩ ر.س ← مجاناً بالكامل ٠ ر.س»). */
export const INSTEAD_OF_AR = "بدلاً من حتى";

/**
 * /laws-offer's h1 (l24): FREE_MAIN_AR is its first line and the biggest
 * text on the page (40 → 60 px); the offer's own words follow, smaller
 * (22 → 30 px). l23 had the free line UNDER the h1 at 30/36 px, smaller than
 * the h1's 42 px «وفّر حتى …» — the owner's complaint.
 */
export const HERO_FREE_CLASS = "block font-brand text-[40px] font-black leading-tight md:text-[60px]";
export const HERO_OFFER_CLASS = "mt-3 block font-brand text-[22px] font-extrabold leading-snug md:text-[30px]";

/** Very large and black-weight (≈ text-3xl sm:text-4xl font-black); the colour is the caller's, per background. */
export const FREE_HEADLINE_CLASS = "font-brand text-3xl font-black leading-snug sm:text-4xl";

/** The main activation button (owner §١ item ١ ٣), word for word. */
export const FREE_ACTIVATE_CTA_AR = "فعّل شهرك ومذكرتك المجانية الآن — ٠ ر.س بلا بطاقة";

/**
 * The same button for a founder-seat holder: he gets the free month but NO
 * free-memo credit (20261220_20, l21 fixer) — so the button never promises
 * him a memo.
 */
export const FREE_ACTIVATE_CTA_FOUNDER_AR = "فعّل شهرك المجاني الآن — ٠ ر.س بلا بطاقة";

/** «١٬٠٩٦» — the manifest's founder capacity. */
export const FOUNDER_CAP_AR = amountAr(FOUNDER_MANIFEST_CAPACITY * 100);

/**
 * The owner's banner on /founder, word for word (00 §2 / 03 §1 item ٢; l21
 * fixer, review L6): the same sentence as /laws-offer. The seat cap is shown
 * by the page's own seats meter, never inside the banner.
 */
export const FOUNDER_BANNER_AR = "⚖️ للمحامي المرخّص فقط · ولفترة محدودة قبل اكتمال العدد";

/** The samples' note (07 §3 item ١), word for word. */
export const SAMPLES_NOTE_AR = "المقصود بالعرض مستوى البناء والتأصيل. يراجع المحامي كل مذكرة ويعتمدها قبل تقديمها.";

/**
 * The seven kinds the free memo covers, in the owner's order and with his
 * names («الأنواع السبعة», file 03 §2) — read from freeMemo.ts, the one list
 * the memo flow, the popup and the admin screen also read (l21 fixer). Each
 * is tied to the drafter kind whose price it shows.
 */
export const FREE_MEMO_KINDS: ReadonlyArray<{ label: string; kind: DraftKindId }> = Object.freeze(
  MEMO_KIND_IDS.map((kind) => Object.freeze({ label: freeMemoKindLabel(kind), kind })),
);

export interface FreeMemoKindView {
  label: string;
  /** SAR = points (1 point = 1 SAR before VAT). */
  price: number;
  /** «١٬٥٠٠» */
  priceAr: string;
}

const groupedAr = (n: number) => amountAr(Math.round(n) * 100);

export function freeMemoKinds(): FreeMemoKindView[] {
  return FREE_MEMO_KINDS.map(({ label, kind }) => {
    const price = DRAFT_KINDS[kind].price;
    return { label, price, priceAr: groupedAr(price) };
  });
}

export interface LawsOfferSaving {
  /** lib-m1 before VAT, in SAR. */
  librarySar: number;
  /** The cheapest and dearest memo kind, in SAR. */
  memoMinSar: number;
  memoMaxSar: number;
  /** librarySar + memoMaxSar. */
  totalSar: number;
  libraryAr: string;
  libraryTotalAr: string;
  memoMinAr: string;
  memoMaxAr: string;
  totalAr: string;
}

/** «وفّر حتى …» — null while the book does not sell lib-m1 (then the page names no amount). */
export function lawsOfferSaving(catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS): LawsOfferSaving | null {
  const q = quote("lib-m1", "once", catalog);
  if (!q.ok) return null;
  const prices = freeMemoKinds().map((k) => k.price);
  const memoMinSar = Math.min(...prices);
  const memoMaxSar = Math.max(...prices);
  const librarySar = q.netHalalas / 100;
  const totalSar = librarySar + memoMaxSar;
  return {
    librarySar,
    memoMinSar,
    memoMaxSar,
    totalSar,
    libraryAr: amountAr(q.netHalalas),
    libraryTotalAr: amountAr(q.totalHalalas),
    memoMinAr: groupedAr(memoMinSar),
    memoMaxAr: groupedAr(memoMaxSar),
    totalAr: amountAr(q.netHalalas + memoMaxSar * 100),
  };
}

/**
 * The licence step, true in both modes: the AI licence check runs only when
 * the operator switched it on (providerConfig.ts: LAWYER_LICENCE_AI + key, and
 * LAWYER_INSTANT_APPROVAL for the instant approval). While it is off the
 * team reviews the photo — the page must not promise an automatic check then.
 */
export function licenceStepCopy(automatic: boolean): { title: string; text: string; badge: string } {
  return automatic
    ? {
        title: "ارفع صورة رخصة المحاماة",
        text: "التحقق الآلي من الرخصة مع تأكيد البريد الإلكتروني، ويُفتح لك زر التفعيل فور اعتمادها. وإن لم تتضح الصورة راجعها فريق نظامي قبل التفعيل.",
        badge: "التحقق الآلي من الرخصة",
      }
    : {
        title: "ارفع صورة رخصة المحاماة",
        text: "يراجع فريق نظامي الرخصة، ويظهر لك زر التفعيل بعد اعتمادها.",
        badge: "يُفعَّل بعد توثيق رخصتك",
      };
}

/**
 * The pulse card on /laws-offer (07 §1 item ٤): the offer, never a seat count
 * or a date. l24 (owner item ١١ place ٢): «مجاناً بالكامل — ٠ ر.س» is the
 * card's title (its biggest line), «لا تدفع ريالاً واحداً» opens the text, and
 * the value comes after as «بدلاً من حتى …» — never «وفّر حتى …» first.
 */
export function lawsOfferPulseCopy(saving: LawsOfferSaving | null): { title: string; text: string; cta: string } {
  return {
    title: FREE_MAIN_AR,
    text: saving
      ? `⚖️ للمحامي المرخّص فقط — لا تدفع ريالاً واحداً، بلا بطاقة بنكية: شهر في المكتبة القانونية + صياغة مذكرة قانونية مجانية لأي نوع، ${INSTEAD_OF_AR} ${saving.totalAr} ر.س، لفترة محدودة.`
      : "⚖️ للمحامي المرخّص فقط — لا تدفع ريالاً واحداً، بلا بطاقة بنكية: شهر في المكتبة القانونية + صياغة مذكرة قانونية مجانية لأي نوع، لفترة محدودة.",
    cta: "فعّل العرض مجاناً (٠ ر.س)",
  };
}

/** /founder's pulse text (07 §3 item ٢): seats and the cap, never a date or «شهر فقط». */
export function founderPulseText(seatsPhrase: string | null, preOpening: boolean): string {
  if (preOpening) return `يفتح الاشتراك قريباً، لفترة محدودة وحتى اكتمال ${FOUNDER_CAP_AR} مقعداً.`;
  return seatsPhrase
    ? `المتبقي ${seatsPhrase}، لفترة محدودة وحتى اكتمال ${FOUNDER_CAP_AR} مقعداً.`
    : `المقاعد محدودة: لفترة محدودة وحتى اكتمال ${FOUNDER_CAP_AR} مقعداً.`;
}

/** The /founder line that replaces the dated window line (07 §2 item ١). */
export const FOUNDER_WINDOW_LINE_AR = `العرض لفترة محدودة وحتى اكتمال ${FOUNDER_CAP_AR} مقعداً.`;

/**
 * The 6 + 1 = 7 bridge (07 §3 item ٢), shown on /founder only to a lawyer who
 * activated the library offer (his free month running or used).
 */
export const FOUNDER_MEMO_BRIDGE = Object.freeze({
  title: `٦ + ١ = ٧ أعمال`,
  text: "باقة المحامي المؤسس تضيف ستة أعمال قضائية كبرى كاملة فوق مذكرتك المجانية الأولى، وتُضاف سنة المكتبة بعد نهاية شهرك المجاني دون أن تخسر يوماً منه، أي حتى ١٣ شهراً متصلة.",
});

/** «٣٠» */
export const OFFER_DAYS_AR = toArabicDigits(30);

/**
 * l26 (owner 4 Dec, file 01): /laws-offer's «كم مدة العرض؟» said the
 * campaign's countdown shows at the top of the page, but a viewer the offer is
 * not for sees none. The answer names the campaign's last Riyadh day instead,
 * from its row (the page passes riyadhDateAr(campaign.endsAt), as
 * /laws-offer-terms does), so no date is typed here; with no readable end it
 * names none.
 */
export function lawsOfferDurationAnswerAr(endsOnAr: string | null): string {
  const campaign = endsOnAr
    ? `الحملة نفسها لفترة محدودة تنتهي في نهاية يوم ${endsOnAr} بتوقيت الرياض`
    : "الحملة نفسها لفترة محدودة";
  return `مدتان منفصلتان: ${campaign}، أما أنت فتحصل على ${OFFER_DAYS_AR} يوماً كاملة من لحظة تفعيلك لا من بداية الحملة.`;
}
