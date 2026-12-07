/**
 * lawsOfferTerms.ts — the words of /laws-offer-terms (batch l21, owner
 * package v4.5 of 1 Dec 2026, «07_استقاء…» §1 item ٥), built on the same
 * shape as /founder-terms. It covers what the owner listed: who may take
 * the offer (the licensed advocate only), the campaign's window (the
 * campaign row's dates) and the lawyer's own 30 days from activation, the
 * one free memo of any of the seven kinds with its free second review, how
 * the memo is prepared today and later, no card and no renewal, and that
 * the lawyer reviews and approves every memo before filing it.
 *
 * Left out on purpose: the «extra live search, 10 points shown before
 * sending, if any» line — no such charge exists in the code, so the terms do
 * not name one (l21 decision). No figure is typed: prices from the books
 * (lawsOfferV4.ts), dates from the campaign row.
 *
 * Customer wording only (owner 03 §6): never «يدوياً», «المراجعة التشغيلية»
 * or an internal product name.
 *
 * l28 (Track O, the owner's 3-stage spec): in the paid stages (`paid`, from
 * lawsOfferStageCopy.ts) the same sections say the price and its stage, a
 * payment once, no coupon and no renewal — never the coupon, «٠٫٠٠» or «no
 * card». Legacy and free (paid absent or null) are word for word as before.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { LIBRARY_TRIAL_COUPON, WELCOME_QUESTIONS, WELCOME_QUESTIONS_POINTS } from "./libraryTrialOffer.ts";
import { FREE_MEMO_KINDS, FREE_MEMO_METHOD_AR, SAMPLES_NOTE_AR, type LawsOfferSaving } from "./lawsOfferV4.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
import type { LawsOfferPaidCopy } from "./lawsOfferStageCopy.ts";

export const LAWS_OFFER_TERMS_TITLE = `شروط عرض المكتبة القانونية للمحامين (${LIBRARY_TRIAL_COUPON})`;
/** l28: the paid stages sell the offer, no coupon in its name. */
export const LAWS_OFFER_TERMS_PAID_TITLE = "شروط العرض الترحيبي للمحامين — المكتبة القانونية والمذكرة";

export function lawsOfferTermsTitle(paid: LawsOfferPaidCopy | null | undefined): string {
  return paid ? LAWS_OFFER_TERMS_PAID_TITLE : LAWS_OFFER_TERMS_TITLE;
}

export interface LawsOfferTermsItem {
  id: string;
  title: string;
  paragraphs: string[];
}

export interface LawsOfferTermsInput {
  /** The campaign's first and last day, Riyadh, already formatted («١ ديسمبر ٢٠٢٦»); null = unknown. */
  startsOnAr: string | null;
  endsOnAr: string | null;
  saving: LawsOfferSaving | null;
  /** l28: the paid stage's copy; absent or null = legacy / free (the words as before). */
  paid?: LawsOfferPaidCopy | null;
}

export function lawsOfferTermsItems(input: LawsOfferTermsInput): LawsOfferTermsItem[] {
  const { startsOnAr, endsOnAr, saving } = input;
  if (input.paid) return paidTermsItems(input.paid, saving);
  const kinds = FREE_MEMO_KINDS.map((k) => k.label).join("، ");
  const window =
    startsOnAr && endsOnAr
      ? `تبدأ الحملة في ${startsOnAr} وتنتهي في نهاية يوم ${endsOnAr} بتوقيت الرياض، أو عند إيقافها قبل ذلك، أيهما أسبق. ولا يُقبل تفعيل جديد بعد انتهائها.`
      : "تُعلن مدة الحملة في صفحة العرض، وتنتهي في الموعد المعلن هناك أو عند إيقافها قبل ذلك، ولا يُقبل تفعيل جديد بعد انتهائها.";
  return [
    {
      id: "eligibility",
      title: "١. من يحق له العرض",
      paragraphs: [
        "العرض مخصّص حصراً للمحامين المرخّصين الممارسين بعد توثيق رخصة المحاماة في حساباتهم على نظامي، التزاماً بالمادة ١٨ من نظام المحاماة. ولا يشمل حسابات المستشارين ولا الأفراد ولا المنشآت غير المرخّصة محاماة.",
        "يُستفاد من العرض مرة واحدة لكل محامٍ، ولا يُنقل إلى حساب آخر ولا يُستبدل بمقابل مالي.",
      ],
    },
    {
      id: "duration",
      title: "٢. مدّتان منفصلتان",
      paragraphs: [
        `مدة الحملة: ${window}`,
        "مدة استحقاقك: ٣٠ يوماً كاملة من لحظة تفعيلك للعرض، لا من بداية الحملة.",
      ],
    },
    {
      id: "includes",
      title: "٣. ما يشمله العرض",
      paragraphs: [
        saving
          ? `الاشتراك الشهري في المكتبة القانونية (قيمته ${saving.libraryAr} ر.س قبل الضريبة) بـ ٠٫٠٠ ر.س عبر كوبون ${LIBRARY_TRIAL_COUPON}، وقراءة نصوص المكتبة والإحالات طوال مدتك دون شرط على رصيد النقاط.`
          : `الاشتراك الشهري في المكتبة القانونية بـ ٠٫٠٠ ر.س عبر كوبون ${LIBRARY_TRIAL_COUPON}، وقراءة نصوص المكتبة والإحالات طوال مدتك دون شرط على رصيد النقاط.`,
        `صياغة مذكرة قانونية مجانية واحدة لأي نوع من الأنواع السبعة: ${kinds}${saving ? ` (قيمتها من ${saving.memoMinAr} إلى ${saving.memoMaxAr} ر.س بحسب النوع)` : ""}، ومعها مراجعة ثانية مجانية.`,
        `الأسئلة الترحيبية في باحث المكتبة الذكي للمحامي الجديد (${toArabicDigits(WELCOME_QUESTIONS)} أسئلة بقيمة ${toArabicDigits(WELCOME_QUESTIONS_POINTS)} نقطة)، ومن سبق أن استهلك رصيده الترحيبي يُمنح ٢٥ نقطة (٥ أسئلة).`,
      ],
    },
    {
      id: "memo",
      title: "٤. المذكرة المجانية",
      paragraphs: [
        "تُمنح المذكرة المجانية مرة واحدة لكل محامٍ مرخّص غير مشترك في باقة المحامي المؤسس ولم يسبق له الحصول عليها، ويُستخدم رصيدها خلال الثلاثين يوماً من تفعيلك.",
        `تُعدّ المذكرة اليوم بإشراف فريق نظامي: ${FREE_MEMO_METHOD_AR}. وقد يتولاها الصائغ القانوني آلياً عند تفعيله، دون أي تغيير في حقك ولا كلفة عليك.`,
        `${SAMPLES_NOTE_AR} ويبقى المحامي مسؤولاً عن مضمون ما يقدّمه إلى الجهة القضائية.`,
      ],
    },
    {
      id: "no-card",
      title: "٥. بلا بطاقة بنكية وبلا تجديد تلقائي",
      paragraphs: [
        "لا نطلب بطاقتك البنكية عند التفعيل، ولا يُخصم منك أي مبلغ بعد انتهاء الثلاثين يوماً. وإن اخترت الاستمرار فباختيارك وبأسعار الباقات المعلنة وقت اشتراكك.",
        "تبقى مجلداتك وملاحظاتك في «مكتبتي» محفوظة بعد انتهاء المدة، وتعود متاحة للتصفح الكامل عند تفعيل أي اشتراك لاحق.",
      ],
    },
    {
      id: "founder",
      title: "٦. إن اشتركت في باقة المحامي المؤسس",
      paragraphs: [
        "لا تخسر أيامك المجانية: تُضاف مدة المكتبة في باقة المؤسس بعد نهاية شهرك المجاني، وتظهر لك التواريخ في لوحة حسابك.",
      ],
    },
  ];
}

/** l28: the same sections, said of the paid welcome month. */
function paidTermsItems(paid: LawsOfferPaidCopy, saving: LawsOfferSaving | null): LawsOfferTermsItem[] {
  const kinds = FREE_MEMO_KINDS.map((k) => k.label).join("، ");
  return [
    {
      id: "eligibility",
      title: "١. من يحق له العرض",
      paragraphs: [
        "العرض مخصّص حصراً للمحامين المرخّصين الممارسين بعد توثيق رخصة المحاماة في حساباتهم على نظامي، التزاماً بالمادة ١٨ من نظام المحاماة. ولا يشمل حسابات المستشارين ولا الأفراد ولا المنشآت غير المرخّصة محاماة.",
        "يُستفاد من العرض مرة واحدة لكل محامٍ، ولا يُنقل إلى حساب آخر ولا يُستبدل بمقابل مالي. ومن فعّل الشهر المجاني من قبل لا يشتري العرض مرة أخرى، ولا يُشترى العرض أثناء اشتراك سارٍ في المكتبة.",
      ],
    },
    {
      id: "duration",
      title: "٢. السعر والمدة",
      paragraphs: [paid.termsPriceAr, "مدة استحقاقك: ٣٠ يوماً كاملة من لحظة الدفع."],
    },
    {
      id: "includes",
      title: "٣. ما يشمله العرض",
      paragraphs: [
        saving
          ? `الاشتراك الشهري في المكتبة القانونية (قيمته المنفردة ${saving.libraryAr} ر.س قبل الضريبة)، وقراءة نصوص المكتبة والإحالات طوال مدتك دون شرط على رصيد النقاط.`
          : "الاشتراك الشهري في المكتبة القانونية، وقراءة نصوص المكتبة والإحالات طوال مدتك دون شرط على رصيد النقاط.",
        `صياغة مذكرة قانونية واحدة لأي نوع من الأنواع السبعة: ${kinds}${saving ? ` (قيمتها من ${saving.memoMinAr} إلى ${saving.memoMaxAr} ر.س بحسب النوع)` : ""}، ومعها مراجعة ثانية دون مقابل إضافي.`,
        `الأسئلة الترحيبية في باحث المكتبة الذكي للمحامي الجديد (${toArabicDigits(WELCOME_QUESTIONS)} أسئلة بقيمة ${toArabicDigits(WELCOME_QUESTIONS_POINTS)} نقطة)، ومن سبق أن استهلك رصيده الترحيبي يُمنح ٢٥ نقطة (٥ أسئلة).`,
      ],
    },
    {
      id: "memo",
      title: "٤. المذكرة المشمولة بالعرض",
      paragraphs: [
        "تُمنح المذكرة مرة واحدة لكل محامٍ مرخّص غير مشترك في باقة المحامي المؤسس ولم يسبق له الحصول عليها، ويُستخدم رصيدها خلال الثلاثين يوماً من الدفع.",
        `تُعدّ المذكرة اليوم بإشراف فريق نظامي: ${FREE_MEMO_METHOD_AR}. وقد يتولاها الصائغ القانوني آلياً عند تفعيله، دون أي تغيير في حقك ولا كلفة عليك.`,
        `${SAMPLES_NOTE_AR} ويبقى المحامي مسؤولاً عن مضمون ما يقدّمه إلى الجهة القضائية.`,
      ],
    },
    {
      id: "no-card",
      title: "٥. دفعة واحدة بلا تجديد تلقائي",
      paragraphs: [
        "تدفع العرض دفعة واحدة عبر صفحة الدفع، ولا يُخصم منك أي مبلغ بعد انتهاء الثلاثين يوماً، ولا تُطبَّق أكواد الخصم على العرض. وإن اخترت الاستمرار فباختيارك وبأسعار الباقات المعلنة وقت اشتراكك.",
        "تبقى مجلداتك وملاحظاتك في «مكتبتي» محفوظة بعد انتهاء المدة، وتعود متاحة للتصفح الكامل عند تفعيل أي اشتراك لاحق.",
      ],
    },
    {
      id: "founder",
      title: "٦. إن اشتركت في باقة المحامي المؤسس",
      paragraphs: [
        "لا تخسر أيامك: تُضاف مدة المكتبة في باقة المؤسس بعد نهاية شهرك، وتظهر لك التواريخ في لوحة حسابك.",
      ],
    },
  ];
}
