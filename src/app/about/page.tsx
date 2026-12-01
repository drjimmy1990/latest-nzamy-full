"use client";

import { motion } from "framer-motion";
import {
  ShieldCheck,
  Medal,
  Lightbulb,
  Buildings,
  Rocket,
  UsersThree,
  MapPin,
  ArrowLeft,
  Scales,
  CalendarBlank,
} from "@phosphor-icons/react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { useTheme } from "@/components/ThemeProvider";
import { LIBRARY_STAT_LABELS, formatLibraryCount } from "@/lib/library/libraryStats";
import { useLibraryStats } from "@/lib/library/useLibraryStats";
import Link from "next/link";
import { ASHRAF_WEEH } from "@/constants/authors";
import { FOUNDING_YEAR, LEGAL_NAME_AR, LEGAL_NAME_EN } from "@/constants/legalIdentity";

// ─── Data ─────────────────────────────────────────────────────────────────────

// أُزيلت هنا ثلاث "إحصاءات" مُختلَقة: «٣٠٠+ محامٍ ومستشار» (عدد المحامين
// المنشورين في الدليل صفر)، «١٥ ألف+ طلب استشارة»، «١٣ منطقة مغطاة».
// ما بقي محسوبٌ فعلاً: أعداد المكتبة القانونية. هذه الأعداد لا تُكتب هنا حرفياً (٢٠٢٦-٠٩-٢٥): الشيفرة
// نفسها تعمل على قاعدة السحابة (٣٨٦ وثيقة) وعلى الخادم الذاتي (٥٬٩٠١)، فأي رقم
// ثابت خاطئ على إحداهما. تُقرأ من GET /api/library/stats (عدٌّ فعلي، مخزّن ~٢٤
// ساعة) وتُعرض أرضياتٍ بقواعد src/lib/library/libraryStats.ts، كما في
// LegalLibraryBanner.tsx. أثناء التحميل عنصر نائب بلا رقم، وعند الفشل تُحذف.
// لا تُعِد رقماً هنا ما لم يكن محسوباً من بيانات حقيقية.
// Owner ١٠٧ (default «تُحذف الجملة، إلا إن كان التاريخ صحيحاً», batch l12): the
// launch year was never confirmed, so the «٢٠٢٥ — الإطلاق الرسمي» tile, the
// matching timeline step and the «وفي عام ٢٠٢٥، أطلقنا…» sentence were removed
// together (the same claim in three places). Only counted numbers remain.
const LIBRARY_COUNTER_KEYS = ["laws", "articles", "principles"] as const;

const values = [
  {
    icon: ShieldCheck,
    titleAr: "الشفافية",
    titleEn: "Transparency",
    descAr: "نؤمن بالوضوح التام في كل تعاملاتنا — أسعار واضحة، عقود مفهومة، ونتائج موثّقة بلا تعقيد.",
    descEn: "We believe in complete clarity in all our dealings — transparent pricing, understandable contracts, and documented results without complexity.",
    color: "bg-blue-500/10 text-blue-500",
  },
  {
    icon: Medal,
    titleAr: "الموثوقية",
    titleEn: "Reliability",
    descAr: "كل محامٍ على المنصة موثّق ومرخّص. كل إجابة AI مراجعة من خبراء. لا مجال للتخمين في الشأن القانوني.",
    descEn: "Every lawyer on the platform is verified and licensed. Every AI answer is reviewed by experts. No room for guesswork in legal matters.",
    color: "bg-emerald-500/10 text-emerald-500",
  },
  {
    icon: Lightbulb,
    titleAr: "الابتكار",
    titleEn: "Innovation",
    descAr: "نستخدم أحدث تقنيات الذكاء الاصطناعي لجعل القانون أكثر سهولة وأسرع وصولاً لكل شخص في المملكة.",
    descEn: "We leverage the latest AI technologies to make law more accessible and faster to reach for every person in the Kingdom.",
    color: "bg-[#C8A762]/15 text-[#C8A762]",
  },
];

// Owner ٢٦٠: his name and description are the one profile
// (src/constants/authors.ts), with a link to his page.
const team: { nameAr: string; nameEn: string; titleAr: string; titleEn: string; initials: string; href?: string }[] = [
  { nameAr: "م. رامي باقادر", nameEn: "Eng. Rami Baqader", titleAr: "المؤسس والرئيس التنفيذي", titleEn: "Founder & CEO", initials: "رب" },
  { nameAr: ASHRAF_WEEH.nameAr, nameEn: ASHRAF_WEEH.nameEn, titleAr: ASHRAF_WEEH.descriptionAr, titleEn: ASHRAF_WEEH.descriptionEn, initials: "أو", href: ASHRAF_WEEH.path },
];

// Owner ٢٥٩ («وأي أرقام غير موثّقة مشابهة») with the rule of ١٠٧ («تُحذف
// الجملة، إلا إن كان التاريخ صحيحاً»): the steps are named in order, and the
// story says no year or length of time. Owner ٢٦٧ (batch seo4) confirmed ONE
// date, the founding year (FOUNDING_YEAR): the timeline says it once, under
// its heading, and dates no stage.
const timeline = [
  {
    year: "المرحلة الأولى",
    yearEn: "Stage one",
    titleAr: "بذرة الفكرة والبحث",
    titleEn: "The Idea & Research",
    descAr: "رصد الفجوة في السوق القانوني وبدء التخطيط لإنشاء منصة رقمية متكاملة.",
    descEn: "Recognizing the gap in the legal market and planning an integrated digital platform.",
    icon: Lightbulb,
  },
  {
    year: "المرحلة الثانية",
    yearEn: "Stage two",
    titleAr: "البنية التحتية والذكاء الاصطناعي",
    titleEn: "Infrastructure & AI",
    descAr: "بناء أدوات ذكية تعتمد الأنظمة السعودية مصدراً.",
    descEn: "Building smart tools that take Saudi law as their source.",
    icon: Rocket,
  },
  {
    year: "المرحلة الثالثة",
    yearEn: "Stage three",
    titleAr: "تكوين التحالفات الاستراتيجية",
    titleEn: "Strategic Alliances",
    descAr: "استقطاب نخبة من المحامين والمستشارين المرخصين لضمان جودة استثنائية.",
    descEn: "Attracting elite licensed lawyers and consultants to ensure exceptional quality.",
    icon: UsersThree,
  },
];

// ─── Animated Counter ─────────────────────────────────────────────────────────

// كان هذا المكوّن يبدأ بالمحرف «0» ثم يستبدله بالقيمة بعد ٤٠٠ مللي ثانية —
// وهو لا يَعُدّ تصاعدياً أصلاً، بل يؤخّر نصاً ثابتاً. وبعد أن صارت الأرقام أعلاه
// أرقاماً حقيقية من المكتبة، صار ذلك التأخير يعرض «0» غربيّ الشكل في شبكة
// أرقامها عربية-هندية، ويُظهر صفراً في المكان الوحيد الذي أصبح صادقاً.
// فصار يُعرض النص كما هو من أول رسم.
function AnimatedCounter({ end }: { end: string }) {
  return <span>{end}</span>;
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AboutPage() {
  const { lang, theme } = useTheme();
  const isRTL = lang === "ar";
  const isDark = theme === "dark";
  const library = useLibraryStats();
  // null value = still loading → placeholder. A failed count drops the tile.
  const counterStats: { value: string | null; label: string }[] = [
    ...(library.status === "error"
      ? []
      : LIBRARY_COUNTER_KEYS.map((key) => ({
          value: library.status === "ready" ? formatLibraryCount(library.stats[key], isRTL ? "ar" : "en") : null,
          label: isRTL ? LIBRARY_STAT_LABELS[key].ar : LIBRARY_STAT_LABELS[key].en,
        })).filter((s) => library.status === "loading" || s.value !== null)),
  ];

  return (
    <div className={`min-h-screen ${isDark ? "bg-dark-bg" : "bg-slate-50"} overflow-x-hidden`} dir={isRTL ? "rtl" : "ltr"}>
      <Navbar />

      {/* ── 1. Hero ──────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden pb-0 pt-28 md:pt-36">
        {/* Background */}
        <div className="pointer-events-none absolute inset-0">
          <div className={`absolute inset-0 ${isDark ? "bg-gradient-to-b from-[#0B3D2E]/40 via-dark-bg to-dark-bg" : "bg-gradient-to-b from-[#0B3D2E]/5 via-slate-50 to-slate-50"}`} />
        </div>

        <div className="relative mx-auto max-w-[1200px] px-4">
          {/* initial={false} on the hero (badge, heading, text, figures): the
              server HTML draws them as they finally look, so the first paint
              shows them; the sections below still enter on scroll. */}
          <div className="mb-16 text-center">
            <motion.span
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#C8A762]/30 bg-[#C8A762]/10 px-4 py-1.5 text-xs font-semibold text-[#C8A762]"
            >
              <Scales size={13} weight="fill" />
              {isRTL ? "من نحن" : "About Us"}
            </motion.span>

            <motion.h1
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className={`font-brand mb-4 text-4xl font-bold leading-tight md:text-6xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}
            >
              {isRTL ? "نجعل القانون في متناول الجميع" : "Making Law Accessible to Everyone"}
            </motion.h1>

            <motion.p
              initial={false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className={`mx-auto max-w-[50ch] text-lg ${isDark ? "text-gray-400" : "text-slate-500"}`}
            >
              {/* Owner ٢٥٧: who operates the platform and who gives the services. */}
              {isRTL
                ? `نظامي منصة قانونية تشغّلها ${LEGAL_NAME_AR}، وتقدّم الاستشارات والخدمات القانونية بنفسها أو بواسطة المحامين المرخّصين المنضمين إليها، مع مكتبة قانونية وأدوات ذكاء اصطناعي قانوني متخصصة.`
                : `Nezamy is a legal platform operated by ${LEGAL_NAME_EN}. It provides legal consultations and services itself or through the licensed lawyers who have joined it, with a legal library and specialized legal AI tools.`}
            </motion.p>
          </div>

          {/* Counter stats */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {counterStats.map((stat, i) => (
              <motion.div
                key={i}
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 + i * 0.1 }}
                className={`rounded-2xl border p-6 text-center ${
                  isDark ? "border-white/10 bg-dark-card" : "border-slate-100 bg-white"
                }`}
              >
                <div className={`font-brand mb-1 text-3xl font-bold md:text-4xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                  {stat.value !== null ? (
                    <AnimatedCounter end={stat.value} />
                  ) : (
                    <span aria-hidden className={`inline-block h-[0.8em] w-20 rounded-lg align-middle animate-pulse ${isDark ? "bg-white/10" : "bg-slate-200"}`} />
                  )}
                </div>
                <div className={`text-sm ${isDark ? "text-gray-400" : "text-slate-500"}`}>
                  {stat.label}
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 2. Story ─────────────────────────────────────────────────────────── */}
      <section className={`py-24 ${isDark ? "bg-dark-card" : "bg-white"}`}>
        <div className="mx-auto max-w-[1200px] px-4">
          <div className="grid grid-cols-1 items-center gap-12 md:grid-cols-2">
            {/* Text */}
            <motion.div
              initial={{ opacity: 0, x: isRTL ? 30 : -30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
            >
              <h2 className={`font-brand mb-6 text-3xl font-bold md:text-4xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                {isRTL ? "كيف بدأت قصتنا" : "How Our Story Began"}
              </h2>
              <div className={`space-y-4 text-base leading-relaxed ${isDark ? "text-gray-300" : "text-slate-600"}`}>
                <p>
                  {isRTL
                    ? "بدأت رحلتنا فكرةً طموحة لسد الفجوة الرقمية في القطاع القانوني السعودي. أدركنا أن الكثيرين يجدون صعوبة في الوصول إلى خدمات قانونية موثوقة بأسعار شفافة ومناسبة."
                    : "Our journey began as an ambitious idea to bridge the digital gap in the Saudi legal sector. We realized how challenging it was to access reliable legal services with transparent pricing."}
                </p>
                <p>
                  {isRTL
                    ? "ومع البحث والتطوير، وبناء بنية تحتية تقنية متينة تعتمد على أحدث نماذج الذكاء الاصطناعي، تبلورت الرؤية وتأسست الشراكات الاستراتيجية مع نخبة المحامين والمستشارين."
                    : "Through research and development, building a robust tech infrastructure powered by the latest AI models, our vision crystallized and strategic partnerships were formed with elite lawyers."}
                </p>
              </div>
            </motion.div>

            {/* Image placeholder */}
            <motion.div
              initial={{ opacity: 0, x: isRTL ? -30 : 30 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              className="relative"
            >
              <div className={`relative h-80 overflow-hidden rounded-3xl md:h-96 ${isDark ? "bg-dark-bg" : "bg-slate-100"}`}>
                {/* Decorative gradient */}
                <div className="absolute inset-0 bg-gradient-to-br from-[#0B3D2E] via-[#0f5a42] to-[#C8A762]/30" />
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8">
                  <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-white/10">
                    <Scales size={40} weight="duotone" className="text-[#C8A762]" />
                  </div>
                  <p className="text-lg font-bold text-white">{isRTL ? "نظامي" : "Nezamy"}</p>
                  <p className="mt-2 text-sm text-white/70">{isRTL ? "العدالة في متناول الجميع" : "Justice for Everyone"}</p>
                </div>
                {/*
                  حُذفت هنا شارتان عائمتان كانتا تكرران الأرقام المُختلَقة نفسها
                  التي أُزيلت من counterStats أعلاه: «٣٠٠+ محامٍ وخبير» و«١٥ ألف+
                  استشارة». حُذفتا ولم تُستبدلا برقم آخر — لا يوجد رقم حقيقي
                  يقولانه. لا تُعِد شارةً برقم هنا.
                */}
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ── 3. Values ────────────────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-dark-bg" : "bg-slate-50"}`}>
        <div className="mx-auto max-w-[1200px] px-4">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-12 text-center"
          >
            <h2 className={`font-brand mb-3 text-3xl font-bold md:text-4xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
              {isRTL ? "قيمنا الجوهرية" : "Our Core Values"}
            </h2>
          </motion.div>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {values.map((val, i) => {
              const Icon = val.icon;
              return (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.1 }}
                  whileHover={{ y: -4 }}
                  className={`rounded-2xl border p-8 transition-shadow hover:shadow-lg ${
                    isDark ? "border-white/10 bg-dark-card" : "border-slate-100 bg-white"
                  }`}
                >
                  <div className={`mb-5 inline-flex h-14 w-14 items-center justify-center rounded-2xl ${val.color}`}>
                    <Icon size={28} weight="duotone" />
                  </div>
                  <h3 className={`mb-3 text-xl font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                    {isRTL ? val.titleAr : val.titleEn}
                  </h3>
                  <p className={`text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-slate-500"}`}>
                    {isRTL ? val.descAr : val.descEn}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── 4. Team ──────────────────────────────────────────────────────────── */}
      {/* l21 (owner P-09, live check 30 Nov): the team and the timeline below are
          drawn by the server (initial={false}), so the professor's card and the
          founding year show without scrolling, for visitors and crawlers alike. */}
      <section className={`py-20 ${isDark ? "bg-dark-card" : "bg-white"}`}>
        <div className="mx-auto max-w-[1200px] px-4">
          <motion.div
            initial={false}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-12 text-center"
          >
            <h2 className={`font-brand mb-3 text-3xl font-bold md:text-4xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
              {isRTL ? "فريق القيادة" : "Leadership Team"}
            </h2>
            <p className={`text-sm ${isDark ? "text-gray-400" : "text-slate-500"}`}>
              {isRTL ? "الأشخاص الذين يبنون مستقبل القانون الرقمي في المملكة" : "The people building the future of digital law in Saudi Arabia"}
            </p>
          </motion.div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:max-w-3xl lg:mx-auto">
            {team.map((member, i) => (
              <motion.div
                key={i}
                initial={false}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.1 }}
                whileHover={{ y: -4 }}
                className={`group rounded-2xl border p-6 text-center transition-shadow hover:shadow-lg ${
                  isDark ? "border-white/10 bg-dark-bg" : "border-slate-100 bg-slate-50"
                }`}
              >
                {/* Avatar */}
                <div className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-[#0B3D2E] to-[#0f5a42] shadow-lg">
                  <span className="font-brand text-2xl font-bold text-[#C8A762]">{member.initials}</span>
                </div>
                <h3 className={`mb-1 text-base font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                  {isRTL ? member.nameAr : member.nameEn}
                </h3>
                <p className={`text-xs ${isDark ? "text-gray-400" : "text-slate-500"}`}>
                  {isRTL ? member.titleAr : member.titleEn}
                </p>
                {member.href && (
                  <Link
                    href={member.href}
                    className={`mt-3 inline-block text-xs font-bold underline-offset-4 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
                  >
                    {isRTL ? "صفحته التعريفية" : "His profile"}
                  </Link>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 5. Timeline ──────────────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-dark-bg" : "bg-slate-50"}`}>
        <div className="mx-auto max-w-[900px] px-4">
          <motion.div
            initial={false}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-12 text-center"
          >
            <h2 className={`font-brand mb-3 text-3xl font-bold md:text-4xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
              {isRTL ? "رحلتنا عبر الزمن" : "Our Journey"}
            </h2>
            <p className={`text-base ${isDark ? "text-gray-400" : "text-slate-500"}`}>
              {isRTL
                ? `تأسست نظامي عام ${String(FOUNDING_YEAR).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)])}.`
                : `Nezamy was founded in ${FOUNDING_YEAR}.`}
            </p>
          </motion.div>

          <div className="relative">
            {/* Vertical line */}
            <div className={`absolute start-[2.25rem] top-0 bottom-0 w-0.5 ${isDark ? "bg-white/10" : "bg-slate-200"} md:start-1/2 md:-translate-x-0.5`} />

            <div className="space-y-10">
              {timeline.map((item, i) => {
                const Icon = item.icon;
                const isRight = i % 2 === 0;
                return (
                  <motion.div
                    key={i}
                    initial={false}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: i * 0.1 }}
                    className={`relative flex gap-6 md:gap-0 ${isRight ? "md:flex-row" : "md:flex-row-reverse"}`}
                  >
                    {/* Desktop: left/right content */}
                    <div className={`hidden md:block md:w-5/12 ${isRight ? "text-end" : "text-start"}`}>
                      <div className={`rounded-2xl border p-5 ${isDark ? "border-white/10 bg-dark-card" : "border-slate-100 bg-white"} ${isRight ? "me-8" : "ms-8"}`}>
                        <span className="mb-2 block text-sm font-bold text-[#C8A762]">
                          {isRTL ? item.year : item.yearEn}
                        </span>
                        <h3 className={`mb-2 font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                          {isRTL ? item.titleAr : item.titleEn}
                        </h3>
                        <p className={`text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-slate-500"}`}>
                          {isRTL ? item.descAr : item.descEn}
                        </p>
                      </div>
                    </div>

                    {/* Center dot */}
                    <div className="relative z-10 flex md:w-2/12 md:justify-center">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B3D2E] shadow-lg">
                        <Icon size={18} weight="duotone" className="text-[#C8A762]" />
                      </div>
                    </div>

                    {/* Desktop: opposite side spacer */}
                    <div className="hidden md:block md:w-5/12" />

                    {/* Mobile: content next to icon */}
                    <div className={`flex-1 rounded-2xl border p-5 md:hidden ${isDark ? "border-white/10 bg-dark-card" : "border-slate-100 bg-white"}`}>
                      <span className="mb-1 block text-sm font-bold text-[#C8A762]">
                        {isRTL ? item.year : item.yearEn}
                      </span>
                      <h3 className={`mb-1 font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                        {isRTL ? item.titleAr : item.titleEn}
                      </h3>
                      <p className={`text-sm leading-relaxed ${isDark ? "text-gray-400" : "text-slate-500"}`}>
                        {isRTL ? item.descAr : item.descEn}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ── 6. Partners ──────────────────────────────────────────────────────── */}
      <section className={`py-20 ${isDark ? "bg-dark-card" : "bg-white"}`}>
        <div className="mx-auto max-w-[1200px] px-4">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="mb-10 text-center"
          >
            <h2 className={`font-brand mb-3 text-2xl font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
              {isRTL ? "شركاؤنا الاستراتيجيون" : "Our Strategic Partners"}
            </h2>
          </motion.div>

          <div className="grid grid-cols-4 gap-4 md:grid-cols-8">
            {Array.from({ length: 8 }).map((_, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, scale: 0.9 }}
                whileInView={{ opacity: 1, scale: 1 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.06 }}
                whileHover={{ scale: 1.05 }}
                className={`flex h-16 items-center justify-center rounded-2xl border ${
                  isDark ? "border-white/10 bg-dark-bg" : "border-slate-100 bg-slate-50"
                }`}
              >
                <Buildings size={24} weight="duotone" className={isDark ? "text-gray-600" : "text-slate-300"} />
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 7. CTA ───────────────────────────────────────────────────────────── */}
      <section className={`py-24 ${isDark ? "bg-dark-bg" : "bg-slate-50"}`}>
        <div className="mx-auto max-w-[700px] px-4 text-center">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
          >
            <CalendarBlank size={40} weight="duotone" className="mx-auto mb-6 text-[#C8A762]" />
            <h2 className={`font-brand mb-4 text-3xl font-bold md:text-4xl ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
              {isRTL ? "انضم إلى مجتمع نظامي" : "Join the Nezamy Community"}
            </h2>
            <p className={`mb-8 text-base ${isDark ? "text-gray-400" : "text-slate-500"}`}>
              {isRTL
                ? "كن جزءاً من مستقبل الخدمات القانونية الرقمية في المملكة العربية السعودية."
                : "Be part of the future of digital legal services in Saudi Arabia."}
            </p>
            <motion.a
              href="/register"
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#0B3D2E] px-10 py-4 text-base font-bold text-white shadow-[0_8px_32px_-8px_rgba(11,61,46,0.5)]"
            >
              {isRTL ? "انضم إلينا" : "Join Us"}
              <ArrowLeft size={18} weight="bold" className={isRTL ? "" : "rotate-180"} />
            </motion.a>
          </motion.div>
        </div>
      </section>

      <Footer />
          </div>
  );
}
