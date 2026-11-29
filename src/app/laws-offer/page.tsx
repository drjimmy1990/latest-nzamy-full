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
import { LawsOfferStatus } from "./_components/LawsOfferStatus";

/**
 * /laws-offer — the landing page of the LAWYER30 «شهر مجاناً» library
 * campaign (batch l20; owner package of 28 Nov 2026: spec v3.4 §2–§3 and
 * «03_نص_صفحة_الهبوط_والإعلانات_CTWA.md» §1), rebuilt as a normal page from
 * the owner's offline preview. What was deliberately NOT ported from that
 * HTML: its five-state switcher bar, the coupon «simulator», every script,
 * inline handler, external link (wa.me, absolute nezamy.sa links, Google
 * Fonts), both QR images, the logo file, the hero video (its file is not in
 * the package), the made-up names and dates of the state previews, the
 * «automatic instant licence check» and «e-mail OTP» lines (the real flow:
 * the licence photo is reviewed by the admin), the day-23/28 alert promise,
 * the VAT-recovery line, and the «+٥٬١٠٠ عدد» / «+٣٠ قسماً» / «أم القرى
 * ١٣٤٣هـ» figures (owner decision ٢٥٩ of 29 Nov: no figure without a
 * source on a public page).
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
 */

export const dynamic = "force-dynamic";

/** One read per request, shared by the metadata and the page. */
const loadCampaign = cache(() => readLibraryTrialCampaign(new Date()));

export async function generateMetadata() {
  const live = (await loadCampaign())?.state === "live";
  return buildMetadata(
    live
      ? {
          titleAr: "عرض المكتبة القانونية للمحامين — شهر مجاناً",
          titleEn: "Legal Library offer for licensed lawyers — one month free",
          descriptionAr:
            "للمحامين المرخّصين الممارسين: شهر كامل في المكتبة القانونية السعودية المنقّحة بكوبون LAWYER30، مع الإحالات الحيّة بجانب كل مادة وأسئلة ترحيبية لباحث المكتبة الذكي، بلا بطاقة بنكية ولا تجديد تلقائي.",
          path: "/laws-offer",
          keywords: ["المكتبة القانونية", "عرض المحامين", "LAWYER30", "الأنظمة السعودية"],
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
const WQ = toArabicDigits(WELCOME_QUESTIONS);
const WQP = toArabicDigits(WELCOME_QUESTIONS_POINTS);

const wrap = "mx-auto max-w-[1180px] px-4 sm:px-6";
const h2 = "font-brand text-[26px] font-extrabold leading-snug text-[#0B3D2E] dark:text-[#E6CD8E] md:text-[34px]";
const sub = "mt-3 max-w-[46em] text-[#4B6158] dark:text-zinc-400";
const light = "bg-[#F2F5F1] py-14 text-[#14261F] dark:bg-[#0c0f12] dark:text-zinc-200 md:py-20";
const card = "rounded-[20px] border border-[#D9E1DB] bg-white p-6 dark:border-white/10 dark:bg-[#161b22]";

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

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: "هل يُطلب إدخال بطاقة بنكية لتفعيل الشهر المجاني؟",
    a: `لا. كوبون ${LIBRARY_TRIAL_COUPON} يجعل فاتورة الباقة الشهرية صفراً، فيُفعَّل الاشتراك دون بطاقة بنكية، ولا يوجد تجديد تلقائي.`,
  },
  {
    q: "كم قيمة ما أوفّره بهذا العرض؟",
    a: TRIAL
      ? `قيمة الاشتراك الشهري للمكتبة ${TRIAL.net} ر.س قبل الضريبة (${TRIAL.total} ر.س شاملة الضريبة)، وتحصل عليه بالعرض لمدة ٣٠ يوماً دون مقابل. ويكتفي المحامي الجديد بأسئلته الترحيبية (${WQ} أسئلة بقيمة ${WQP} نقطة)، ومن سبق أن استهلك رصيده الترحيبي يُمنح ٢٥ نقطة (٥ أسئلة).`
      : `تحصل على اشتراك المكتبة الشهري لمدة ٣٠ يوماً دون مقابل. ويكتفي المحامي الجديد بأسئلته الترحيبية (${WQ} أسئلة بقيمة ${WQP} نقطة)، ومن سبق أن استهلك رصيده الترحيبي يُمنح ٢٥ نقطة (٥ أسئلة).`,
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
    q: "هل يشمل العرض الصائغ القانوني وإدارة المكتب؟",
    a: "لا. العرض للمكتبة القانونية وباحثها الذكي. أما أعمال الصائغ القانوني وإدارة المكتب فضمن باقة المحامي المؤسس وباقات المحامين في صفحة التسعير.",
  },
];

export default async function LawsOfferPage() {
  const live = (await loadCampaign())?.state === "live";
  if (!live) return <OfferUnavailable />;
  return (
    <>
      <Navbar />
      <main dir="rtl" className="font-body text-[17px] leading-[1.85]">
        {/* ── hero ── */}
        <section
          aria-labelledby="laws-offer-h1"
          className="bg-[#06201A] bg-[radial-gradient(1200px_600px_at_85%_-10%,#146047_0%,transparent_60%)] pb-14 pt-24 text-white md:pt-28"
        >
          <div className={`${wrap} grid items-start gap-10 lg:grid-cols-[1.1fr_.9fr]`}>
            <div>
              <span className="mb-5 inline-block rounded-full border border-[#E6CD8E]/50 px-4 py-1.5 text-sm text-[#E6CD8E]">
                حصرياً للمحامين المرخّصين الممارسين (المادة ١٨ من نظام المحاماة)
              </span>
              <h1 id="laws-offer-h1" className="font-brand text-[28px] font-extrabold leading-snug md:text-[42px]">
                {TRIAL ? `وفّر ${TRIAL.net} ر.س — ` : ""}واحصل على شهر كامل (٣٠ يوماً) في المكتبة القانونية مجاناً
              </h1>
              <p className="mt-5 max-w-[36em] text-[#CFE0D7]">
                {TRIAL
                  ? `قيمة الباقة الشهرية ${TRIAL.net} ر.س قبل الضريبة (${TRIAL.total} ر.س شاملة الضريبة) — لك بـ ٠٫٠٠ ر.س عبر كوبون ${LIBRARY_TRIAL_COUPON}، `
                  : `اشتراك المكتبة الشهري لك بـ ٠٫٠٠ ر.س عبر كوبون ${LIBRARY_TRIAL_COUPON}، `}
                ومعه {WQ} أسئلة ترحيبية مجانية في باحث المكتبة الذكي للمحامي الجديد ({WQP} نقطة) — بدون بطاقة بنكية وبدون تجديد تلقائي.
              </p>
              <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#E4EEE8]">
                <li>✓ بدون بطاقة بنكية</li>
                <li>✓ بدون تجديد تلقائي</li>
                <li>✓ يُفعَّل بعد توثيق رخصتك</li>
                <li>✓ قراءة المكتبة دون شرط رصيد نقاط</li>
              </ul>
            </div>
            <div className="rounded-3xl border border-white/15 bg-white/[0.06] p-6 md:p-8">
              <LawsOfferStatus />
            </div>
          </div>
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

        {/* ── how ── */}
        <section aria-labelledby="laws-offer-h2s" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={wrap}>
            <h2 id="laws-offer-h2s" className={h2}>
              ثلاث خطوات ويُفتح لك الشهر
            </h2>
            <ol className="mt-8 grid gap-4 md:grid-cols-3">
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠١</b>
                <h3 className="mt-1 font-bold">سجّل حساب محامٍ مرخّص</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">أنشئ حسابك باختيار «محامٍ» وأكّد بريدك وجوالك.</p>
              </li>
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠٢</b>
                <h3 className="mt-1 font-bold">ارفع صورة رخصة المحاماة</h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">تراجع الإدارة الرخصة، ويظهر لك زر التفعيل بعد اعتمادها.</p>
              </li>
              <li className={card}>
                <b className="font-brand text-2xl text-[#C8A762]">٠٣</b>
                <h3 className="mt-1 font-bold">
                  فعّل بكوبون <span dir="ltr" className="font-mono">{LIBRARY_TRIAL_COUPON}</span>
                </h3>
                <p className="mt-1 text-[15px] text-[#4B6158] dark:text-zinc-400">
                  تظهر فاتورة الباقة الشهرية ويخصمها الكوبون كاملة، فيبدأ شهرك دون بطاقة.
                </p>
              </li>
            </ol>
          </div>
        </section>

        {/* ── transparency + the plans after the month (spec §3: not beside the free CTA) ── */}
        {PLANS.length > 0 && (
          <section id="pricing" aria-labelledby="laws-offer-h2p" className={light}>
            <div className={wrap}>
              <h2 id="laws-offer-h2p" className={h2}>
                بعد انتهاء الشهر: لا خصم تلقائي، والاستمرار باختيارك
              </h2>
              <p className={sub}>
                لا نطلب بطاقتك البنكية عند التفعيل، فلا يُخصم منك أي مبلغ بعد انتهاء الشهر. وإن اخترت الاستمرار فهذه باقات المكتبة
                القانونية (قبل الضريبة)، ويسري عليك أفضل عرض متاح وقت اشتراكك، وتبقى مجلداتك وملاحظاتك في «مكتبتي» محفوظة.
              </p>
              <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {PLANS.map((p) => (
                  <div key={p.id} className={card}>
                    {p.id === TRIAL?.id && (
                      <span className="mb-2 inline-block rounded-full bg-[#0B3D2E] px-3 py-0.5 text-xs font-bold text-white">
                        مشمولة بكوبون {LIBRARY_TRIAL_COUPON}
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

        {/* ── FAQ ── */}
        <section id="faq" aria-labelledby="laws-offer-h2q" className="bg-white py-14 text-[#14261F] dark:bg-[#0f1318] dark:text-zinc-200 md:py-20">
          <div className={`${wrap} max-w-[900px]`}>
            <h2 id="laws-offer-h2q" className={h2}>
              أسئلة شائعة حول العرض
            </h2>
            <div className="mt-6 space-y-2.5">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="rounded-2xl border border-[#D9E1DB] bg-[#FAFBF9] px-5 py-1 dark:border-white/10 dark:bg-[#161b22]">
                  <summary className="min-h-[44px] cursor-pointer py-3 font-bold">{q}</summary>
                  <p className="pb-3.5 text-[#4B6158] dark:text-zinc-400">{a}</p>
                </details>
              ))}
            </div>
            <p className="mt-8 text-center">
              <a href="#activate" className="font-bold text-[#0B3D2E] underline dark:text-[#E6CD8E]">
                العودة إلى التفعيل ↑
              </a>
            </p>
          </div>
        </section>
      </main>
      <Footer />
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
