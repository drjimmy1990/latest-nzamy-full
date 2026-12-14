import { cache } from "react";
import Image from "next/image";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { buildMetadata } from "@/lib/seo";
import { toArabicDigits } from "@/lib/services/arabicCount";
import {
  LIBRARY_TRIAL_COUPON,
  WELCOME_QUESTIONS,
  WELCOME_QUESTIONS_POINTS,
  libraryPlanPrices,
  trialPlanPrice,
} from "@/lib/campaigns/libraryTrialOffer";
import { readLibraryTrialCampaign } from "@/lib/campaigns/libraryTrialCampaignServer";
import { readLawsOfferStage, readLawsOfferVatPercent } from "@/lib/campaigns/lawsOfferServer";
import { isPaidStage, lastInstantMs } from "@/lib/campaigns/lawsOfferStage";
import {
  LAWS_OFFER_FAQ_ONCE_Q,
  LAWS_OFFER_FAQ_PRICE_Q,
  LAWS_OFFER_FAQ_RENEW_Q,
  LAWS_OFFER_PAID_PAGE_AR,
  lawsOfferFreeStageCopy,
  lawsOfferPaidCopy,
  type LawsOfferPaidCopy,
} from "@/lib/campaigns/lawsOfferStageCopy";
import {
  FREE_HEADLINE_AR,
  FREE_HEADLINE_CLASS,
  FREE_MAIN_AR,
  FREE_MEMO_HREF,
  FREE_MEMO_METHOD_AR,
  FREE_NO_PAY_AR,
  HERO_FREE_CLASS,
  HERO_OFFER_CLASS,
  INSTEAD_OF_AR,
  LAWS_OFFER_BANNER_AR,
  LAWS_OFFER_TERMS_PATH,
  SAMPLES_NOTE_AR,
  freeMemoKinds,
  lawsOfferDurationAnswerAr,
  lawsOfferPulseCopy,
  lawsOfferSaving,
  licenceStepCopy,
} from "@/lib/campaigns/lawsOfferV4";
import { readSignupProviderConfig } from "@/lib/lawyerSignup/providerConfig";
import { riyadhDateAr } from "@/lib/founder/founderWindow";
import { buildLibraryOfferJsonLd, serializeJsonLd } from "@/lib/publicSeo/structuredData";
import { PulseCard } from "@/components/marketing/PulseCard";
import { LibraryGifs } from "@/app/founder/_components/LibraryGifs";
import { SampleMemos } from "@/app/founder/_components/SampleMemos";
import { LawsOfferStatus } from "./_components/LawsOfferStatus";
import { LawsOfferPaidStatus } from "./_components/LawsOfferPaidStatus";
import { LawsOfferVideo } from "./_components/LawsOfferVideo";
import LibraryCounter from "@/components/marketing/LibraryCounter";
import VerifiedReviewsSection from "@/components/reviews/VerifiedReviewsSection";

/**
 * /laws-offer — the landing page of the LAWYER30 «شهر مجاناً» library
 * campaign (batch l20; owner package of 28 Nov 2026: spec v3.4 §2–§3 and
 * «03_نص_صفحة_الهبوط_والإعلانات_CTWA.md» §1), rebuilt as a normal page from
 * the owner's offline preview. What was deliberately NOT ported from that
 * HTML: its five-state switcher bar, the coupon «simulator», every script,
 * inline handler, external link (wa.me, absolute nezamy.sa links, Google
 * Fonts), both QR images, the logo file, the made-up names and dates of the
 * state previews, the day-23/28 alert promise, the VAT-recovery line, and the
 * «+٥٬١٠٠ عدد» / «+٣٠ قسماً» / «أم القرى ١٣٤٣هـ» figures (owner decision ٢٥٩
 * of 29 Nov: no figure without a source on a public page).
 *
 * l21 (owner package v4.5 of 1 Dec 2026, «03_…LAWYER30_v4…» §1 / §6,
 * «07_استقاء…» §1, P-06): the offer is now a month of the library + ONE free
 * memo of any of the seven kinds — the banner «للمحامي المرخّص فقط · ولفترة
 * محدودة قبل اكتمال العدد», «وفّر حتى …» from the books (lawsOfferV4.ts), the
 * free-memo section linking to /ai/draft?use=free-memo (the memo builder's
 * flow), the founder page's two complete blacked-out samples (imported, not
 * copied — owner §12.3), its two live recordings, the shared pulse card, the
 * owner's 16:9 hero video (preload="none" + poster), /laws-offer-terms and
 * the Product + Offer JSON-LD. Everything new sits in the LIVE branch only.
 * The licence step says «التحقق الآلي من الرخصة» only while the operator has
 * the AI check and the instant approval switched on (providerConfig.ts,
 * read per request); otherwise the team reviews the photo and the page says
 * so — the code exists (geminiLicence.ts / service.ts), its switch is an
 * operator step.
 *
 * Numbers: every price from the price book (libraryPlanPrices / quote()); the
 * monthly plan lib-m1 and its «وفّر …» headline show once the book sells it
 * (the campaign builder's part of l20) — until then the page names no
 * amount. The welcome questions from free_questions' default (10 = 50
 * points). The countdown, the campaign state and the viewer's state are
 * read after mount (LawsOfferStatus): nothing time-dependent is in the HTML.
 * The screenshots are the owner's real captures (public/media/laws-offer/),
 * each captioned with what it shows.
 *
 * l20 fixer (review F4): the page reads the campaign row itself, on the
 * server, per request (readLibraryTrialCampaign — the countdown route's
 * reader). While the campaign is not live (seeded closed, not started yet,
 * ended, or unreadable) it presents NO offer: «العرض غير متاح حالياً» with a
 * link to /pricing, the library's screenshots and its plans. It is an ad
 * landing page: noindex, and not in the sitemap. `force-dynamic` (no ISR; the
 * route has no URL params): the state is never baked in at build time.
 *
 * l28 (Track O; the owner's 3-stage spec, 6 Dec 2026): the page reads the
 * offer's STAGE first (platform_settings.laws_offer_stage1_starts_at,
 * lawsOfferStage.ts). legacy (no start set): exactly as before. free: as
 * before plus the price-rise line under the free sub-line (and the
 * countdown's label in LawsOfferStatus). paid150 / paid300: PaidOfferPage —
 * the LAWYER30 row has ended then, so the campaign row is not read at all
 * and the page never says «غير متاح» while the paid offer is on sale. The
 * words per stage: lawsOfferStageCopy.ts. Ends are exclusive (the setter
 * stores 20 Dec 00:00 Riyadh): the day named is that of ends_at − 1 ms.
 * Time-dependent HTML is fine here: force-dynamic + «private, no-store»
 * (next.config.ts), and the countdowns read the server's clock after mount.
 */

export const dynamic = "force-dynamic";

/** One read per request, shared by the metadata and the page. */
const loadCampaign = cache(() => readLibraryTrialCampaign(new Date()));
/** l28: the offer's stage, one read per request (before the campaign row). */
const loadStage = cache(() => readLawsOfferStage(new Date()));
/** l28: the paid stage's words and prices (VAT read like checkout), or null in legacy / free. */
const loadPaid = cache(async (): Promise<LawsOfferPaidCopy | null> => {
  const info = await loadStage();
  if (!isPaidStage(info.stage)) return null;
  return lawsOfferPaidCopy({
    stage: info.stage,
    vatPercent: await readLawsOfferVatPercent(),
    saving: SAVING,
    stageLastDayAr: riyadhDateAr(lastInstantMs(info.endsAt)),
  });
});

export async function generateMetadata() {
  const paid = await loadPaid();
  const live = paid !== null || (await loadCampaign())?.state === "live";
  return buildMetadata(
    live
      ? {
          titleAr: paid ? paid.metaTitleAr : "عرض المكتبة القانونية للمحامين — شهر مجاناً ومذكرة مجانية",
          titleEn: paid ? "Legal Library welcome offer for licensed lawyers" : "Legal Library offer for licensed lawyers — one month free",
          descriptionAr: paid
            ? paid.descriptionAr
            : "للمحامين المرخّصين الممارسين: شهر كامل في المكتبة القانونية السعودية المنقّحة وصياغة مذكرة قانونية مجانية لأي نوع بكوبون LAWYER30، مع الإحالات الحيّة بجانب كل مادة وأسئلة ترحيبية لباحث المكتبة الذكي، بلا بطاقة بنكية ولا تجديد تلقائي.",
          path: "/laws-offer",
          keywords: paid
            ? ["المكتبة القانونية", "عرض المحامين", "الأنظمة السعودية"]
            : ["المكتبة القانونية", "عرض المحامين", "LAWYER30", "الأنظمة السعودية"],
          noIndex: true,
        }
      : {
          titleAr: "عرض المكتبة القانونية للمحامين — غير متاح حالياً",
          titleEn: "Legal Library offer for lawyers — not available now",
          descriptionAr: "عرض المكتبة القانونية للمحامين غير متاح حالياً. اطّلع على باقات المكتبة القانونية وباقات المحامين في صفحة التسعير.",
          path: "/laws-offer",
          noIndex: true,
        },
  );
}

const PLANS = libraryPlanPrices();
const TRIAL = trialPlanPrice();
/** l21: «وفّر حتى ٢٬٦٩٩» = lib-m1 + the dearest memo kind, from the books (lawsOfferV4.ts). */
const SAVING = lawsOfferSaving();
const MEMO_KINDS = freeMemoKinds();
const PULSE = lawsOfferPulseCopy(SAVING);
/**
 * l21 (P-06): the owner's 16:9 library + researcher video (1280×720, 100.5 s) and a frame of its title card.
 * l24 (owner item ١١ place ٢): his 1 Dec cut (6.8 MB) — only the closing card changed (from 91.5 s:
 * «مجاناً بالكامل — ٠ ر.س», memo 200–1,500); published under a NEW name so no cache keeps the old card.
 */
const HERO_VIDEO_SRC = "/media/laws-offer/library-researcher-v2-16x9-720p.mp4";
const HERO_POSTER_SRC = "/media/laws-offer/library-researcher-poster-16x9.jpg";
const OFFER_DESCRIPTION =
  "للمحامين المرخّصين الممارسين: شهر في المكتبة القانونية السعودية المنقّحة وصياغة مذكرة قانونية مجانية لأي نوع بكوبون LAWYER30، بلا بطاقة بنكية ولا تجديد تلقائي.";
const WQ = toArabicDigits(WELCOME_QUESTIONS);
const WQP = toArabicDigits(WELCOME_QUESTIONS_POINTS);

const wrap = "mx-auto max-w-[1180px] px-4 sm:px-6";
const h2 = "font-brand text-[26px] font-extrabold leading-snug text-[#0B3D2E] dark:text-[#E6CD8E] md:text-[34px]";
const sub = "mt-3 max-w-[46em] text-[#4B6158] dark:text-zinc-400";
const light = "bg-[#F2F5F1] py-14 text-[#14261F] dark:bg-[#0c0f12] dark:text-zinc-200 md:py-20";
const card = "rounded-[20px] border border-[#D9E1DB] bg-white p-6 dark:border-white/10 dark:bg-[#161b22]";
const chip =
  "rounded-full border border-[#D9E1DB] bg-[#FAFBF9] px-[18px] py-2 font-brand text-[14.5px] text-[#0B3D2E] dark:border-white/10 dark:bg-white/5 dark:text-[#E6CD8E]";
const goldBtn =
  "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-6 py-3 font-bold text-[#2A1F07] shadow-[0_8px_24px_rgba(200,167,98,.35)] hover:brightness-105";

const HIGHLIGHTS: string[] = [
  "الأنظمة واللوائح مدمجة في مكان واحد",
  "الإحالات الحيّة بجانب كل مادة",
  "حالة السريان والتعديلات أمامك",
  `${WQ} أسئلة ترحيبية (${WQP} نقطة)`,
];

const FEATURES: Array<{ title: string; text: string; bullets: string[]; shots: Array<{ src: string; alt: string }> }> = [
  {
    title: "من المادة إلى منظومتها في شاشة واحدة",
    text: "تقف عند المادة فتظهر لائحتها التنفيذية تحتها، وتفتح لوحة «الإحالات المرتبطة» لتجمع المواد المتقاربة وروابط النظام كله.",
    bullets: ["المادة ولائحتها التنفيذية معاً", "إحالات إلى المواد المتقاربة في الأنظمة الأخرى", "حالة سريان النظام ظاهرة قبل أن تستشهد به"],
    shots: [{ src: "/media/laws-offer/03-live-cross-references.png", alt: "لوحة الإحالات المرتبطة بجانب مادة في نظام الإثبات" }],
  },
  {
    title: "باحث المكتبة الذكي",
    text: "اسأل بأسلوبك، فيجيبك الباحث من نصوص المكتبة ويذكر مصادره، وتفتح المصدر بنقرة لتقرأ نصه قبل أن تعتمد عليه.",
    bullets: [
      `يبدأ المحامي الجديد بـ${WQ} أسئلة ترحيبية (${WQP} نقطة، والسؤال بخمس نقاط)`,
      "المصادر مرقّمة تحت الإجابة وتُفتح في نافذة",
      "الإجابات استرشادية، والاعتماد على النص نفسه",
    ],
    shots: [
      { src: "/media/laws-offer/08-smart-agent-answer.png", alt: "إجابة باحث المكتبة الذكي مع مصادرها" },
      { src: "/media/laws-offer/09-citation-modal.png", alt: "نافذة نص المصدر من إجابة الباحث" },
    ],
  },
  {
    title: "قارئ النظام",
    text: "النظام مادةً مادة مع بيانات إصداره، والفهرس بجانبه، والبحث داخل النظام وحده، ووضع قراءة هادئ.",
    bullets: ["بيانات الإصدار والجهة وحالة السريان", "اللائحة التنفيذية تحت مادتها", "بحث داخل النظام ونسخ وإرسال إلى الصائغ"],
    shots: [
      { src: "/media/laws-offer/04-law-reader.png", alt: "قارئ نظام الإثبات مع بيانات الإصدار والفهرس" },
      { src: "/media/laws-offer/05-law-reader-regulation.png", alt: "مواد نظام الإثبات ولائحتها التنفيذية تحتها" },
    ],
  },
  {
    title: "«مكتبتي» لقضاياك",
    text: "مجلداتك وملاحظاتك وسجل قراءتك في مكان واحد، تنظّم بها ما تحتاجه لكل قضية.",
    bullets: ["مجلدات بأسماء القضايا أو العملاء", "ملاحظات وتظليل على المواد", "سجل ما قرأته مؤخراً"],
    shots: [
      { src: "/media/laws-offer/10-my-library.png", alt: "صفحة مكتبتي: المجلدات والملاحظات وسجل القراءة" },
      { src: "/media/laws-offer/01-library-overview.png", alt: "واجهة المكتبة القانونية وأقسامها" },
    ],
  },
];

/** l26: built per request — «كم مدة العرض؟» names the campaign's last day from its row. */
function lawsOfferFaq(endsOnAr: string | null): Array<{ q: string; a: string }> {
  return [
    {
      q: "هل يُطلب إدخال بطاقة بنكية لتفعيل الشهر المجاني؟",
      a: `لا. كوبون ${LIBRARY_TRIAL_COUPON} يجعل فاتورة الباقة الشهرية صفراً، فيُفعَّل الاشتراك دون بطاقة بنكية، ولا يوجد تجديد تلقائي.`,
    },
    {
      q: "كم قيمة ما أوفّره بهذا العرض؟",
      a: SAVING
        ? `تدفع ٠ ر.س، فالعرض مجاني بالكامل، وقيمة ما تحصل عليه حتى ${SAVING.totalAr} ر.س: قيمة الاشتراك الشهري للمكتبة ${SAVING.libraryAr} ر.س قبل الضريبة (${SAVING.libraryTotalAr} ر.س شاملة الضريبة) تحصل عليه لمدة ٣٠ يوماً دون مقابل، ومذكرة قانونية مجانية واحدة قيمتها من ${SAVING.memoMinAr} إلى ${SAVING.memoMaxAr} ر.س بحسب النوع الذي تختاره. ويكتفي المحامي الجديد بأسئلته الترحيبية (${WQ} أسئلة بقيمة ${WQP} نقطة)، ومن سبق أن استهلك رصيده الترحيبي يُمنح ٢٥ نقطة (٥ أسئلة).`
        : `تدفع ٠ ر.س، فالعرض مجاني بالكامل: تحصل على اشتراك المكتبة الشهري لمدة ٣٠ يوماً دون مقابل. ويكتفي المحامي الجديد بأسئلته الترحيبية (${WQ} أسئلة بقيمة ${WQP} نقطة)، ومن سبق أن استهلك رصيده الترحيبي يُمنح ٢٥ نقطة (٥ أسئلة).`,
    },
    {
      q: "هل قراءة المكتبة مقيدة برصيد نقاط؟",
      a: "لا. قراءة نصوص المكتبة والإحالات مفتوحة طوال مدة اشتراكك دون شرط على رصيد النقاط؛ النقاط لأدوات الذكاء الاصطناعي فقط، والسؤال الواحد لباحث المكتبة بخمس نقاط.",
    },
    {
      q: "من يحق له الاستفادة من العرض؟",
      a: "المحامون المرخّصون الممارسون بعد توثيق رخصة المحاماة في حساباتهم. ولا يشمل العرض المستشارين ولا الأفراد ولا المنشآت غير المرخّصة محاماة، التزاماً بالمادة ١٨ من نظام المحاماة.",
    },
    {
      q: "ماذا لو اشتركت في باقة المحامي المؤسس قبل انتهاء الشهر؟",
      a: "لا تخسر أيامك المجانية: تُضاف مدة المكتبة في باقة المؤسس بعد نهاية شهرك المجاني، وتظهر لك التواريخ في لوحة حسابك.",
    },
    {
      q: "ماذا يحدث لمجلداتي وملاحظاتي بعد انتهاء الشهر؟",
      a: "تبقى محفوظة في حسابك، وتعود متاحة للتصفح الكامل عند تفعيل أي اشتراك لاحق.",
    },
    {
      q: "ما المذكرة المجانية، وكيف أستخدمها؟",
      a: `مذكرة قانونية واحدة لأي نوع من الأنواع السبعة (${MEMO_KINDS.map((k) => k.label).join("، ")})، مرة واحدة لكل محامٍ، ومعها مراجعة ثانية مجانية. تبدأها من زر «ابدأ مذكرتك المجانية» بعد تفعيل العرض، وتُعدّ ${FREE_MEMO_METHOD_AR}، ويراجعها المحامي ويعتمدها قبل تقديمها.`,
    },
    {
      q: "كم مدة العرض؟",
      a: lawsOfferDurationAnswerAr(endsOnAr),
    },
    {
      q: "هل يشمل العرض إدارة المكتب وبقية أعمال الصائغ القانوني؟",
      a: "يشمل العرض المكتبة القانونية وباحثها الذكي ومذكرة قانونية مجانية واحدة. أما بقية أعمال الصائغ القانوني وإدارة المكتب فضمن باقة المحامي المؤسس وباقات المحامين في صفحة التسعير.",
    },
  ];
}

/**
 * l28: the paid stages' questions — the stage's own (price, once, renewal)
 * and the shared ones that stay true, the memo and the founder answers said
 * of a paid month.
 */
function lawsOfferPaidFaq(paid: LawsOfferPaidCopy): Array<{ q: string; a: string }> {
  const shared = new Map(lawsOfferFaq(null).map((x) => [x.q, x]));
  const keep = (q: string) => shared.get(q) ?? null;
  const stageQ = new Map(paid.faq.map((x) => [x.q, x]));
  return [
    stageQ.get(LAWS_OFFER_FAQ_PRICE_Q) ?? null,
    paid.faq.find((x) => x.q !== LAWS_OFFER_FAQ_PRICE_Q && x.q !== LAWS_OFFER_FAQ_ONCE_Q && x.q !== LAWS_OFFER_FAQ_RENEW_Q) ?? null,
    keep("هل قراءة المكتبة مقيدة برصيد نقاط؟"),
    keep("من يحق له الاستفادة من العرض؟"),
    { q: "ماذا لو اشتركت في باقة المحامي المؤسس قبل انتهاء الشهر؟", a: LAWS_OFFER_PAID_PAGE_AR.founderAnswer },
    keep("ماذا يحدث لمجلداتي وملاحظاتي بعد انتهاء الشهر؟"),
    {
      q: "ما المذكرة المشمولة بالعرض، وكيف أستخدمها؟",
      a: `مذكرة قانونية واحدة لأي نوع من الأنواع السبعة (${MEMO_KINDS.map((k) => k.label).join("، ")})، مرة واحدة لكل محامٍ (لا تشمل الأعضاء المؤسسين)، ومعها مراجعة ثانية دون مقابل إضافي. ${LAWS_OFFER_PAID_PAGE_AR.memoAnswerTail}، وتُعدّ ${FREE_MEMO_METHOD_AR}، ويراجعها المحامي ويعتمدها قبل تقديمها.`,
    },
    stageQ.get(LAWS_OFFER_FAQ_ONCE_Q) ?? null,
    stageQ.get(LAWS_OFFER_FAQ_RENEW_Q) ?? null,
    {
      q: "هل يشمل العرض إدارة المكتب وبقية أعمال الصائغ القانوني؟",
      a: "يشمل العرض المكتبة القانونية وباحثها الذكي ومذكرة قانونية واحدة. أما بقية أعمال الصائغ القانوني وإدارة المكتب فضمن باقة المحامي المؤسس وباقات المحامين في صفحة التسعير.",
    },
  ].filter((x): x is { q: string; a: string } => x !== null);
}

export default async function LawsOfferPage() {
  const paid = await loadPaid();
  if (paid) return <PaidOfferPage paid={paid} endsAt={(await loadStage()).endsAt} />;
  const campaign = await loadCampaign();
  if (campaign?.state !== "live") return <OfferUnavailable />;
  const info = await loadStage();
  // l28: stage 1 with the start set — «يرتفع السعر بعدها تلقائياً إلى ١٥٠ ر.س»; null in legacy
  const freeLine = lawsOfferFreeStageCopy(info, Date.now(), riyadhDateAr(lastInstantMs(info.endsAt)), await readLawsOfferVatPercent());
  const signup = readSignupProviderConfig(process.env);
  const licence = licenceStepCopy(signup.ai && signup.instantApproval);
  // l28: ends are exclusive — the day named is that of ends_at − 1 ms (a 23:59:59 end keeps its day)
  const faq = lawsOfferFaq(riyadhDateAr(lastInstantMs(campaign.endsAt)));
  // l28: the owner's «كم سعر الباقة الترحيبية ومدة المرحلة الحالية؟» first, once the start is set
  if (freeLine) faq.unshift(freeLine.faq);
  const jsonLd = buildLibraryOfferJsonLd({
    description: OFFER_DESCRIPTION,
    couponCode: LIBRARY_TRIAL_COUPON,
    endsAt: campaign.endsAt,
  });
  return (
    <>
      <OfferJsonLd jsonLd={jsonLd} />
      <Navbar />
      <main dir="rtl" className="font-body text-[17px] leading-[1.85]">
        {/* ── hero ── */}
        <section
          aria-labelledby="laws-offer-h1"
          className="bg-[#06201A] bg-[radial-gradient(1200px_600px_at_85%_-10%,#146047_0%,transparent_60%)] pb-14 pt-24 text-white md:pt-28"
        >
          <div className={`${wrap} grid items-start gap-10 lg:grid-cols-[1.1fr_.9fr]`}>
            <div>
              {/* l21: the owner's exclusivity banner (03 §1 item ٢), bold */}
              <p className="mb-5 inline-block rounded-2xl border border-[#E6CD8E]/60 bg-[#E6CD8E]/10 px-4 py-2 text-[15px] font-extrabold text-[#E6CD8E]">
                {LAWS_OFFER_BANNER_AR}
                <span className="ms-1.5 text-xs font-medium text-[#E6CD8E]/80">(المادة ١٨ من نظام المحاماة)</span>
              </p>
              {/* l24 (owner item ١١ place ٢): «مجاناً بالكامل — ٠ ر.س» is the h1's FIRST line and the biggest text on the page; the value
                  follows as «بدلاً من حتى …» so nobody reads ٢٬٦٩٩ as a fee — the hero is dark in both themes */}
              <h1 id="laws-offer-h1">
                <span data-free-headline="hero" className={`${HERO_FREE_CLASS} text-[#E6CD8E]`}>
                  {FREE_MAIN_AR}
                </span>
                <span className={HERO_OFFER_CLASS}>شهر كامل (٣٠ يوماً) في المكتبة القانونية + صياغة مذكرة قانونية مجانية لأي نوع</span>
              </h1>
              <p data-free-sub="hero" className="mt-3 text-lg font-bold text-[#E6CD8E]">
                {FREE_NO_PAY_AR}
              </p>
              {freeLine && (
                <p data-stage-line="free" className="mt-2 inline-block rounded-xl border border-[#E6CD8E]/50 bg-[#E6CD8E]/10 px-3 py-1.5 text-[15px] font-bold text-[#E6CD8E]">
                  {freeLine.heroLineAr}
                </p>
              )}
              {SAVING && (
                <p data-instead-of="hero" className="mt-1 text-base text-[#CFE0D7]">
                  {INSTEAD_OF_AR} <s>{SAVING.totalAr} ر.س</s>
                </p>
              )}
              <p className="mt-5 max-w-[36em] text-[#CFE0D7]">
                {SAVING
                  ? `قيمة الباقة الشهرية ${SAVING.libraryAr} ر.س قبل الضريبة (${SAVING.libraryTotalAr} ر.س شاملة الضريبة) + مذكرة قانونية واحدة لأي نوع من الأنواع السبعة (قيمتها ${SAVING.memoMinAr}–${SAVING.memoMaxAr} ر.س) — لك بـ ٠٫٠٠ ر.س عبر كوبون ${LIBRARY_TRIAL_COUPON}، `
                  : `اشتراك المكتبة الشهري ومذكرة قانونية واحدة لأي نوع لك بـ ٠٫٠٠ ر.س عبر كوبون ${LIBRARY_TRIAL_COUPON}، `}
                ومعه {WQ} أسئلة ترحيبية مجانية في باحث المكتبة الذكي للمحامي الجديد ({WQP} نقطة) — بدون بطاقة بنكية وبدون تجديد تلقائي.
              </p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#E4EEE8]">
                <li>✓ مذكرة مجانية لأي نوع{SAVING ? ` (${SAVING.memoMinAr}–${SAVING.memoMaxAr} ر.س)` : ""}</li>
                <li>✓ بدون بطاقة بنكية ولا تجديد تلقائي</li>
                <li>✓ {licence.badge}</li>
                <li>✓ ٣٠ يوماً كاملة من لحظة تفعيلك</li>
                <li>✓ قراءة المكتبة دون شرط رصيد نقاط</li>
              </ul>
              <p className="mt-4 text-sm text-white/75">
                <Link href={LAWS_OFFER_TERMS_PATH} className="font-bold text-[#E6CD8E] underline">
                  شروط العرض
                </Link>
              </p>
              {/* l21 integration (counter builder's mount): the library counter in the hero */}
              <LibraryCounter variant="laws-offer" tone="onDark" className="mt-5" />
            </div>
            <div className="rounded-3xl border border-white/15 bg-white/[0.06] p-6 md:p-8">
              <LawsOfferStatus />
            </div>
          </div>

          {/* l21 (P-06): the owner's 16:9 video — controls, no autoplay; only the poster loads before play */}
          <figure className={`${wrap} mt-11 flex flex-col items-center`}>
            <video
              controls
              preload="none"
              playsInline
              poster={HERO_POSTER_SRC}
              width={1280}
              height={720}
              aria-label="فيديو المكتبة القانونية والباحث الذكي"
              className="block aspect-video h-auto w-full max-w-[880px] rounded-[22px] border border-white/15 bg-black"
            >
              <source src={HERO_VIDEO_SRC} type="video/mp4" />
              متصفحك لا يدعم تشغيل الفيديو.
            </video>
            <figcaption className="mt-3 text-sm text-[#BFD3C9]">شاهد المكتبة والباحث الذكي في نحو دقيقة وأربعين ثانية — اضغط للتشغيل</figcaption>
          </figure>
        </section>

        {/* ── highlights (no unsourced figure — owner ٢٥٩) ── */}
        <section aria-label="ما يُفتح لك" className="bg-[#0B3D2E] py-6 text-white">
          <ul className={`${wrap} grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
            {HIGHLIGHTS.map((h) => (
              <li key={h} className="rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-center font-bold text-[#E6CD8E]">
                {h}
              </li>
            ))}
          </ul>
        </section>

        {/* ── l21: the free memo (03 §1 item ٣, 07 §1 item ١) ── */}
        <section id="free-memo" aria-labelledby="laws-offer-h2m" className="scroll-mt-20 bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={wrap}>
            <h2 id="laws-offer-h2m" className={h2}>
              صياغة مذكرة قانونية مجانية لأي نوع من الأنواع السبعة
            </h2>
            <p className={sub}>
              مع العرض تحصل على مذكرة قانونية واحدة مجانية، تختار نوعها بنفسك من الأنواع السبعة دون فرق في السعر عليك، ومعها مراجعة ثانية
              مجانية: {FREE_MEMO_METHOD_AR}. ويبقى رصيد المذكرة صالحاً طوال مدة عرضك.
            </p>
            {/* l23 (owner 1 Dec §١ item ١, place ٢): the free-memo box — «مجاناً» very large, readable in both themes */}
            <p
              data-free-headline="memo"
              className={`mt-6 rounded-2xl border-2 border-[#C8A762] bg-[#FFF8E6] px-5 py-4 ${FREE_HEADLINE_CLASS} text-[#0B3D2E] dark:border-[#E6CD8E]/60 dark:bg-[#E6CD8E]/10 dark:text-[#E6CD8E]`}
            >
              {FREE_HEADLINE_AR}
            </p>
            <ul aria-label="الأنواع السبعة المشمولة بالمذكرة المجانية" className="mt-6 flex flex-wrap gap-2.5">
              {MEMO_KINDS.map((k) => (
                <li key={k.label} className={chip}>
                  {k.label} <s className="text-[#9A3B2E] dark:text-[#F3B4A8]">{k.priceAr} ر.س</s> ←{" "}
                  <b className="text-base font-black">مجاناً ٠ ر.س</b>
                </li>
              ))}
            </ul>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href={FREE_MEMO_HREF} className={goldBtn}>
                ابدأ مذكرتك المجانية ←
              </Link>
              <a href="#samples" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                شاهد نموذجين كاملين
              </a>
            </div>
            <p className="mt-3 text-sm text-[#4B6158] dark:text-zinc-400">
              تُستخدم المذكرة المجانية بعد تفعيل العرض بكوبون <span dir="ltr" className="font-mono">{LIBRARY_TRIAL_COUPON}</span>، مرة واحدة لكل محامٍ.
            </p>
          </div>
        </section>

        <Showcase samplesTitle="هكذا تبدو المذكرة المؤصَّلة التي تحصل عليها مجاناً" />

        {/* ── how ── */}
        <section aria-labelledby="laws-offer-h2s" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={wrap}>
            <h2 id="laws-offer-h2s" className={h2}>
              ثلاث خطوات ويُفتح لك الشهر والمذكرة
            </h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-3">
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠١</b>
                <h3 className="mt-1 font-bold">سجّل حساب محامٍ مرخّص</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">أنشئ حسابك باختيار «محامٍ» وأكّد رقم جوالك، ثم أكمل توثيق رخصتك.</p>
              </li>
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠٢</b>
                <h3 className="mt-1 font-bold">{licence.title}</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">{licence.text}</p>
              </li>
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠٣</b>
                <h3 className="mt-1 font-bold">
                  فعّل بكوبون <span dir="ltr" className="font-mono">{LIBRARY_TRIAL_COUPON}</span>
                </h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">
                  تظهر فاتورة الباقة الشهرية ويخصمها الكوبون كاملة، فيبدأ شهرك دون بطاقة، ويُضاف لحسابك رصيد مذكرة قانونية مجانية واحدة.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <AfterMonthPlans
          text="لا نطلب بطاقتك البنكية عند التفعيل، فلا يُخصم منك أي مبلغ بعد انتهاء الشهر. وإن اخترت الاستمرار فهذه باقات المكتبة القانونية (قبل الضريبة)، ويسري عليك أفضل عرض متاح وقت اشتراكك، وتبقى مجلداتك وملاحظاتك في «مكتبتي» محفوظة."
          badge={`مشمولة بكوبون ${LIBRARY_TRIAL_COUPON}`}
        />

        {/* l21 integration: verified reviews (hidden while none is approved) */}
        <VerifiedReviewsSection className="mx-auto max-w-6xl px-4 py-12" />

        {/* ── FAQ ── */}
        <section id="faq" aria-labelledby="laws-offer-h2q" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={`${wrap} max-w-[900px]`}>
            <h2 id="laws-offer-h2q" className={h2}>
              أسئلة شائعة حول العرض
            </h2>
            <div className="mt-6 space-y-2.5">
              {faq.map(({ q, a }) => (
                <details key={q} className="rounded-2xl border border-[#D9E1DB] bg-[#FAFBF9] px-5 py-1 dark:border-white/10 dark:bg-[#161b22]">
                  <summary className="min-h-[44px] cursor-pointer py-3 font-bold">{q}</summary>
                  <p className="pb-3.5 text-[#4B6158] dark:text-zinc-400">{a}</p>
                </details>
              ))}
            </div>
            <p className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-center">
              <a href="#activate" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                العودة إلى التفعيل ↑
              </a>
              <Link href={LAWS_OFFER_TERMS_PATH} className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                شروط العرض
              </Link>
            </p>
          </div>
        </section>
      </main>
      <Footer />
      <PulseCard targetId="activate" offerActive title={PULSE.title} text={PULSE.text} cta={PULSE.cta} />
    </>
  );
}

/** l28: the Product + Offer JSON-LD of either page (one script line in the file). */
function OfferJsonLd({ jsonLd }: { jsonLd: Record<string, unknown> | null }) {
  return jsonLd ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} /> : null;
}

/**
 * l28: the samples, the live recordings and the screenshots — the same in
 * every stage; only the samples' title says «مجاناً» (free) or «مع العرض» (paid).
 */
function Showcase({ samplesTitle }: { samplesTitle: string }) {
  return (
    <>
      {/* ── l21: the two complete blacked-out samples (owner §12.3: never shortened) ── */}
      <section id="samples" aria-labelledby="laws-offer-h2x" className={`${light} scroll-mt-20`}>
        <div className={wrap}>
          <h2 id="laws-offer-h2x" className={h2}>
            {samplesTitle}
          </h2>
          <p className={sub}>
            عينتان من مذكرات سابقة، طُمست فيهما كل البيانات التي قد يُستدل بها: الأسماء والهويات والأرقام والتواريخ والمبالغ ووقائع
            القضية. وهما بكامل بنيتهما وتأصيلهما وأسبابهما ونصوصهما النظامية.
          </p>
          <div className="mt-9 rounded-3xl border border-[#D9E1DB] bg-white p-4 shadow-[0_18px_50px_rgba(11,61,46,.07)] dark:border-white/10 dark:bg-[#161b22] sm:p-7">
            <SampleMemos />
            <p className="mt-4 text-sm text-[#4B6158] dark:text-zinc-400">
              <b className="text-[#0B3D2E] dark:text-[#E6CD8E]">ملاحظة:</b> {SAMPLES_NOTE_AR}
            </p>
          </div>
        </div>
      </section>

      {/* ── l21: the two live recordings (07 §1 item ٢) ── */}
      <section aria-labelledby="laws-offer-h2g" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
        <div className={wrap}>
          <h2 id="laws-offer-h2g" className={h2}>
            تسجيلات حيّة من داخل المكتبة
          </h2>
          <p className={sub}>ابحث، ثم افتح المادة ولائحتها، واسأل الباحث الذكي فيجيبك بأرقام المواد.</p>
          <LibraryGifs />
        </div>
      </section>

      {/* ── features, real screenshots ── */}
      <section id="features" aria-labelledby="laws-offer-h2f" className={light}>
        <div className={wrap}>
          <h2 id="laws-offer-h2f" className={h2}>
            لقطات حقيقية لما يُفتح في حسابك
          </h2>
          <p className={sub}>شاشات المكتبة وباحثها الذكي كما تظهر داخل نظامي.</p>
          <div className="mt-10 space-y-12">
            {FEATURES.map((f) => (
              <article key={f.title} className="grid items-start gap-6 lg:grid-cols-[.8fr_1.2fr]">
                <div>
                  <h3 className="font-brand text-xl font-bold text-[#0B3D2E] dark:text-[#E6CD8E]">{f.title}</h3>
                  <p className="mt-2 text-[#4B6158] dark:text-zinc-400">{f.text}</p>
                  <ul className="mt-3 list-disc space-y-1 ps-5 text-[15px]">
                    {f.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
                <div className={`grid gap-4 ${f.shots.length > 1 ? "sm:grid-cols-2" : ""}`}>
                  {f.shots.map((s) => (
                    <figure key={s.src} className="overflow-hidden rounded-2xl border border-[#D9E1DB] bg-white dark:border-white/10 dark:bg-[#161b22]">
                      <Image src={s.src} alt={s.alt} width={1024} height={640} sizes="(min-width: 1024px) 40vw, 100vw" className="h-auto w-full" />
                      <figcaption className="px-3 py-2 text-sm text-[#4B6158] dark:text-zinc-400">{s.alt}</figcaption>
                    </figure>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}

/** l28: the plans after the month — the paid stages say «تدفع مرة واحدة», not «لا نطلب بطاقتك». */
function AfterMonthPlans({ text, badge }: { text: string; badge: string }) {
  return (
    <>
      {/* ── transparency + the plans after the month (spec §3: not beside the free CTA) ── */}
      {PLANS.length > 0 && (
        <section id="pricing" aria-labelledby="laws-offer-h2p" className={light}>
          <div className={wrap}>
            <LibraryCounter variant="laws-offer" className="mb-6" />
            <h2 id="laws-offer-h2p" className={h2}>
              بعد انتهاء الشهر: لا خصم تلقائي، والاستمرار باختيارك
            </h2>
            <p className={sub}>{text}</p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {PLANS.map((p) => (
                <div key={p.id} className={card}>
                  {p.id === TRIAL?.id && (
                    <span className="mb-2 inline-block rounded-full bg-[#0B3D2E] px-3 py-0.5 text-xs font-bold text-white">
                      {badge}
                    </span>
                  )}
                  <h3 className="font-bold">{p.label}</h3>
                  <p className="mt-1 font-brand text-3xl font-extrabold text-[#0B3D2E] dark:text-[#E6CD8E]">
                    {p.net} <small className="text-base font-medium">ر.س</small>
                  </p>
                  <p className="text-sm text-[#4B6158] dark:text-zinc-400">{p.total} ر.س شاملة الضريبة</p>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[15px]">
              وللمحامي المرخّص أيضاً{" "}
              <Link href="/founder" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                باقة المحامي المؤسس
              </Link>
              {" "}أو{" "}
              <Link href="/pricing?audience=lawyers" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                باقات المحامين
              </Link>
              .
            </p>
          </div>
        </section>
      )}
    </>
  );
}

/**
 * l28 (Track O; the owner's 3-stage spec): /laws-offer in stage 2 (150 SAR)
 * and stage 3 (300 SAR). The LAWYER30 row has ended by then, so this page
 * never asks it: the offer is sold through checkout
 * (/checkout?item=laws-offer&billing=once), priced from the stage on the
 * database clock. No coupon, no «free» and no 0 SAR anywhere here; every
 * amount from the price book (lawsOfferStageCopy.ts). The video's free
 * closing card is covered (LawsOfferVideo). The card is LawsOfferPaidStatus
 * (the checkout gate, read after mount).
 */
function PaidOfferPage({ paid, endsAt }: { paid: LawsOfferPaidCopy; endsAt: string | null }) {
  const signup = readSignupProviderConfig(process.env);
  const licence = licenceStepCopy(signup.ai && signup.instantApproval);
  const faq = lawsOfferPaidFaq(paid);
  const jsonLd = buildLibraryOfferJsonLd({
    description: paid.descriptionAr,
    endsAt: paid.stage === "paid150" ? endsAt : null,
    paid: { netHalalas: paid.price.netHalalas, nameAr: paid.jsonLdNameAr },
  });
  return (
    <>
      <OfferJsonLd jsonLd={jsonLd} />
      <Navbar />
      <main dir="rtl" className="font-body text-[17px] leading-[1.85]">
        {/* ── hero: the stage's price first and biggest, its total with VAT under it ── */}
        <section
          aria-labelledby="laws-offer-h1"
          className="bg-[#06201A] bg-[radial-gradient(1200px_600px_at_85%_-10%,#146047_0%,transparent_60%)] pb-14 pt-24 text-white md:pt-28"
        >
          <div className={`${wrap} grid items-start gap-10 lg:grid-cols-[1.1fr_.9fr]`}>
            <div>
              <p className="mb-5 inline-block rounded-2xl border border-[#E6CD8E]/60 bg-[#E6CD8E]/10 px-4 py-2 text-[15px] font-extrabold text-[#E6CD8E]">
                {/* fix round 1 (review M2): the owner's 3-stage eyebrow — no «لفترة محدودة قبل اكتمال العدد» once it is paid */}
                {LAWS_OFFER_PAID_PAGE_AR.eyebrow}
                <span className="ms-1.5 text-xs font-medium text-[#E6CD8E]/80">(المادة ١٨ من نظام المحاماة)</span>
              </p>
              {paid.badgeAr && (
                <p data-paid-badge="hero" className="mb-2 text-sm font-bold text-[#E6CD8E]">
                  {paid.badgeAr}
                </p>
              )}
              <h1 id="laws-offer-h1">
                <span data-paid-headline="hero" className={`${HERO_FREE_CLASS} text-[#E6CD8E]`}>
                  {paid.priceAr}
                </span>
                <span className={HERO_OFFER_CLASS}>{paid.headlineAr}</span>
              </h1>
              <p data-paid-total="hero" className="mt-3 text-lg font-bold text-[#E6CD8E]">
                {paid.totalLineAr}
              </p>
              {paid.value && (
                <p data-paid-value="hero" className="mt-1 text-base text-[#CFE0D7]">
                  {paid.value.prefixAr} {paid.value.struck ? <s>{paid.value.amountAr}</s> : paid.value.amountAr}
                </p>
              )}
              <p className="mt-5 max-w-[36em] text-[#CFE0D7]">{paid.leadAr}</p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#E4EEE8]">
                <li>✓ مذكرة قانونية لأي نوع{SAVING ? ` (${SAVING.memoMinAr}–${SAVING.memoMaxAr} ر.س)` : ""} ضمن العرض</li>
                <li>✓ دفعة واحدة دون تجديد تلقائي</li>
                <li>✓ {licence.badge}</li>
                <li>✓ ٣٠ يوماً كاملة من لحظة الدفع</li>
                <li>✓ قراءة المكتبة دون شرط رصيد نقاط</li>
              </ul>
              <p className="mt-4 text-sm text-white/75">
                <Link href={LAWS_OFFER_TERMS_PATH} className="font-bold text-[#E6CD8E] underline">
                  شروط العرض
                </Link>
              </p>
              <LibraryCounter variant="laws-offer" tone="onDark" className="mt-5" />
            </div>
            <div className="rounded-3xl border border-white/15 bg-white/[0.06] p-6 md:p-8">
              <LawsOfferPaidStatus
                stage={paid.stage}
                priceAr={paid.priceAr}
                totalLineAr={paid.totalLineAr}
                ctaAr={paid.ctaAr}
                ctaHref={paid.ctaHref}
                countdownLabelAr={paid.countdownLabelAr}
              />
            </div>
          </div>

          <figure className={`${wrap} mt-11 flex flex-col items-center`}>
            <LawsOfferVideo
              src={HERO_VIDEO_SRC}
              poster={HERO_POSTER_SRC}
              overlay={{ priceAr: paid.priceAr, totalLineAr: paid.totalLineAr, headlineAr: paid.headlineAr }}
            />
            <figcaption className="mt-3 text-sm text-[#BFD3C9]">شاهد المكتبة والباحث الذكي في نحو دقيقة وأربعين ثانية — اضغط للتشغيل</figcaption>
          </figure>
        </section>

        <section aria-label="ما يُفتح لك" className="bg-[#0B3D2E] py-6 text-white">
          <ul className={`${wrap} grid gap-3 sm:grid-cols-2 lg:grid-cols-4`}>
            {HIGHLIGHTS.map((h) => (
              <li key={h} className="rounded-2xl border border-white/15 bg-white/5 px-4 py-3 text-center font-bold text-[#E6CD8E]">
                {h}
              </li>
            ))}
          </ul>
        </section>

        {/* ── the memo included in the offer ── */}
        <section id="free-memo" aria-labelledby="laws-offer-h2m" className="scroll-mt-20 bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={wrap}>
            <h2 id="laws-offer-h2m" className={h2}>
              {LAWS_OFFER_PAID_PAGE_AR.memoTitle}
            </h2>
            <p className={sub}>
              {LAWS_OFFER_PAID_PAGE_AR.memoText}: {FREE_MEMO_METHOD_AR}. ويبقى رصيد المذكرة صالحاً طوال مدة عرضك.
            </p>
            <ul aria-label="الأنواع السبعة المشمولة بالمذكرة" className="mt-6 flex flex-wrap gap-2.5">
              {MEMO_KINDS.map((k) => (
                <li key={k.label} className={chip}>
                  {k.label} <s className="text-[#9A3B2E] dark:text-[#F3B4A8]">{k.priceAr} ر.س</s> ←{" "}
                  <b className="text-base font-black">{LAWS_OFFER_PAID_PAGE_AR.memoChip}</b>
                </li>
              ))}
            </ul>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href={FREE_MEMO_HREF} className={goldBtn}>
                {LAWS_OFFER_PAID_PAGE_AR.memoButton}
              </Link>
              <a href="#samples" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                شاهد نموذجين كاملين
              </a>
            </div>
            <p className="mt-3 text-sm text-[#4B6158] dark:text-zinc-400">{LAWS_OFFER_PAID_PAGE_AR.memoNote}</p>
          </div>
        </section>

        <Showcase samplesTitle={LAWS_OFFER_PAID_PAGE_AR.samplesTitle} />

        {/* ── how: the third step is the payment ── */}
        <section aria-labelledby="laws-offer-h2s" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={wrap}>
            <h2 id="laws-offer-h2s" className={h2}>
              {LAWS_OFFER_PAID_PAGE_AR.howTitle}
            </h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-3">
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠١</b>
                <h3 className="mt-1 font-bold">سجّل حساب محامٍ مرخّص</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">أنشئ حسابك باختيار «محامٍ» وأكّد رقم جوالك، ثم أكمل توثيق رخصتك.</p>
              </li>
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠٢</b>
                <h3 className="mt-1 font-bold">{licence.title}</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">{licence.text}</p>
              </li>
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠٣</b>
                <h3 className="mt-1 font-bold">{paid.stepAr.title}</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">{paid.stepAr.text}</p>
              </li>
            </ol>
          </div>
        </section>

        <AfterMonthPlans text={LAWS_OFFER_PAID_PAGE_AR.afterMonthText} badge={LAWS_OFFER_PAID_PAGE_AR.planBadge} />

        <VerifiedReviewsSection className="mx-auto max-w-6xl px-4 py-12" />

        {/* ── FAQ ── */}
        <section id="faq" aria-labelledby="laws-offer-h2q" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={`${wrap} max-w-[900px]`}>
            <h2 id="laws-offer-h2q" className={h2}>
              أسئلة شائعة حول العرض
            </h2>
            <div className="mt-6 space-y-2.5">
              {faq.map(({ q, a }) => (
                <details key={q} className="rounded-2xl border border-[#D9E1DB] bg-[#FAFBF9] px-5 py-1 dark:border-white/10 dark:bg-[#161b22]">
                  <summary className="min-h-[44px] cursor-pointer py-3 font-bold">{q}</summary>
                  <p className="pb-3.5 text-[#4B6158] dark:text-zinc-400">{a}</p>
                </details>
              ))}
            </div>
            <p className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-center">
              <a href="#activate" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                العودة إلى الاشتراك ↑
              </a>
              <Link href={LAWS_OFFER_TERMS_PATH} className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                شروط العرض
              </Link>
            </p>
          </div>
        </section>
      </main>
      <Footer />
      <PulseCard targetId="activate" offerActive title={paid.pulse.title} text={paid.pulse.text} cta={paid.pulse.cta} />
    </>
  );
}

/** l20 fixer (review F4): the campaign is not open — no offer, no coupon, no countdown. */
function OfferUnavailable() {
  return (
    <>
      <Navbar />
      <main dir="rtl" className="font-body text-[17px] leading-[1.85]">
        <section
          aria-labelledby="laws-offer-h1"
          className="bg-[#06201A] bg-[radial-gradient(1200px_600px_at_85%_-10%,#146047_0%,transparent_60%)] pb-14 pt-24 text-white md:pt-28"
        >
          <div className={wrap}>
            <h1 id="laws-offer-h1" className="font-brand text-[28px] font-extrabold leading-snug md:text-[42px]">
              العرض غير متاح حالياً
            </h1>
            <p className="mt-5 max-w-[36em] text-[#CFE0D7]">
              عرض المكتبة القانونية للمحامين غير متاح للتفعيل الآن. يمكنك الاطلاع على باقات المكتبة القانونية وباقات المحامين في صفحة التسعير.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/pricing"
                className="inline-flex min-h-[46px] items-center justify-center rounded-full bg-gradient-to-l from-[#E6CD8E] to-[#C8A762] px-6 py-3 font-bold text-[#2A1F07]"
              >
                صفحة التسعير ←
              </Link>
              <Link href="/laws" className="inline-flex min-h-[46px] items-center justify-center rounded-full border-[1.5px] border-white/40 px-6 py-3 font-bold text-white hover:bg-white/10">
                تصفّح المكتبة القانونية
              </Link>
            </div>
          </div>
        </section>
        {PLANS.length > 0 && (
          <section aria-labelledby="laws-offer-h2p" className={light}>
            <div className={wrap}>
              <h2 id="laws-offer-h2p" className={h2}>
                باقات المكتبة القانونية
              </h2>
              <p className={sub}>الأسعار قبل الضريبة، ويظهر المبلغ شاملاً الضريبة تحت كل باقة.</p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {PLANS.map((p) => (
                  <div key={p.id} className={card}>
                    <h3 className="font-bold">{p.label}</h3>
                    <p className="mt-1 font-brand text-3xl font-extrabold text-[#0B3D2E] dark:text-[#E6CD8E]">
                      {p.net} <small className="text-base font-medium">ر.س</small>
                    </p>
                    <p className="text-sm text-[#4B6158] dark:text-zinc-400">{p.total} ر.س شاملة الضريبة</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
