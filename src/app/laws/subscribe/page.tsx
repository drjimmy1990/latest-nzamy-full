"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import LibrarySubscriptionTimelineCard from "@/components/library/LibrarySubscriptionTimelineCard";
import { useRouter } from "next/navigation";
import {
  BookOpen, Check, ArrowLeft, ArrowRight, MagnifyingGlass,
  Bell, Lock, Scales, Gavel, Buildings, ShieldCheck,
  Lightning, Star, FileText, Users, Gift,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import InvitationModal from "@/components/InvitationModal";
import { LIBRARY_INVITES_CLOSED } from "@/lib/library/libraryInvitesClosed";
import { useUser } from "@/hooks/useUser";
import { usePaymentsStatus } from "@/hooks/usePaymentsStatus";
import { buyButtonAction, gatewayAllowsCheckout } from "@/lib/payments/checkoutView";
import { isSupabaseMode } from "@/lib/services/api";
import { requestEntitlement } from "@/lib/services/entitlementService";
import { planFromParam } from "@/lib/pricing/planRequest";
import { LIBRARY_STAT_KEYS, LIBRARY_STAT_LABELS, formatLibraryCount } from "@/lib/library/libraryStats";
import { useLibraryStats } from "@/lib/library/useLibraryStats";
import { useLibraryFullAccess } from "@/lib/library/useLibraryFullAccess";
import { LibraryGrantStatusCard, useMyLibraryGrant } from "@/components/library/LibraryGrantStatusCard";
import { VAT_NOTICE } from "@/lib/pricing/vatNotice";
import { bookPriceText } from "@/lib/pricing/priceBook";
import { libraryPlanPointsLine } from "@/lib/points/pointsSettings";

// ─── Plan features (N05-L10, batch l11) ─────────────────────────────────────
// The free card says what a visitor is actually served; the paid cards share
// one list, because every paid plan opens the same library for its own length.

const FREE_PLAN_FEATURES = {
  ar: [
    "فهرس المكتبة كاملاً: عناوين الأنظمة واللوائح والأحكام وموجزاتها",
    "معاينة مجانية لأول ٣ إلى ٥ مواد من كل نظام أو لائحة",
    "حكمان كاملان من كل مجموعة أحكام، والباقي عناوين",
    "نصوص بقية المواد والمبادئ والفقه للمشتركين",
  ],
  en: [
    "The whole catalogue: titles and summaries of laws, regulations and rulings",
    "A free preview of the first 3 to 5 articles of every law or regulation",
    "Two full rulings in every collection; the rest by title",
    "The other articles, principles and fiqh are for subscribers",
  ],
} as const;

const PAID_PLAN_FEATURES = {
  ar: [
    "نصوص الأنظمة واللوائح والأحكام والمبادئ القضائية والفقه كاملة",
    "الإصدارات السابقة للمواد المعدّلة مع إظهار الفروق",
    // L20-02 (owner ٢٤٥): the 50-point browse rule is removed — open for the whole plan.
    "مفتوحة طوال مدة الاشتراك دون أي شرط على رصيد النقاط",
  ],
  en: [
    "Full texts of laws, regulations, rulings, principles and fiqh",
    "Previous versions of amended articles, with the changes shown",
    "Open for the whole plan, with no condition on your points balance",
  ],
} as const;

// ─── Bilingual ──────────────────────────────────────────────────────────────

const txt = {
  ar: {
    heroTag: "المكتبة القانونية",
    heroTitle: "كل نظام ولائحة في المملكة — في مكان واحد",
    heroSub: "بحث بالنص الكامل في الأنظمة واللوائح السعودية والسوابق والمبادئ القضائية.",
    // The hero tiles are the library's live counts (useLibraryStats), never
    // literals. «27 قسم قانوني» (no such division exists), «يومي — تحديث
    // الأنظمة» (nothing watches for new legislation; the library is loaded by
    // hand) and «AI — بحث ذكي» (search is Postgres full-text) were removed.
    plansTitle: "اختر خطتك",
    plansSub: "اختر الخطة المناسبة — يُراجع طلبك ويُفعَّل الاشتراك بعد الموافقة.",
    // While the Moyasar gateway is on (gatewayAllowsCheckout) a plan is paid
    // online and activated by the payment, not by a review (Task 7 ruling).
    plansSubPaid: "اختر الخطة المناسبة — يُفعَّل الاشتراك فور إتمام الدفع الإلكتروني.",
    // N05-L10 (batch l11): no «شهري / سنوي» toggle. Every plan is a one-off
    // payment for a fixed period (price book: 1,990 / 3,790 / 6,990), so a
    // toggle had nothing to change.
    subscribe: "اشترك الآن",
    exploreFree: "تصفح المجاني",
    // Owner ٢٥٨: every price is VAT-exclusive, the library included — one sentence.
    vatNote: VAT_NOTICE.exclusive.ar,
    plans: [
      {
        id: "free",
        name: "مجاني",
        price: "0 ر.س",
        desc: "ما يتاح دون اشتراك، للزائر ولكل حساب تُفتح له المكتبة",
        icon: BookOpen,
        color: "from-zinc-600 to-zinc-500",
        // N05-L10: what the code serves a non-subscriber today — the catalogue
        // and its summaries, the free preview of every document (owner ١٨٤:
        // previewLimit.ts, 3 to 5 articles), and 2 full rulings per collection
        // (register 14 item 13: public_full_rulings_per_collection). No search
        // quota exists: the old «5 عمليات/يوم» promised one.
        features: [...FREE_PLAN_FEATURES.ar],
        cta: "ابدأ مجاناً",
        featured: false,
      },
      {
        id: "lib-m1",
        name: "شهري (٣٠ يوماً)",
        price: `${bookPriceText("lib-m1", "once", "ar")} ر.س / شهر`,
        desc: "المكتبة كاملة لمدة شهر، دفعة واحدة بلا تجديد تلقائي",
        icon: MagnifyingGlass,
        color: "from-[#0B3D2E] to-emerald-600",
        features: [
          // l20 (LAWYER30 v3.4 §2.1): 25 points with the monthly pass
          libraryPlanPointsLine("lib-m1", "ar"),
          ...PAID_PLAN_FEATURES.ar,
        ],
        cta: "اشترك الآن",
        featured: false,
      },
      {
        id: "lib-q1",
        name: "ربع سنوي (٣ أشهر)",
        price: `${bookPriceText("lib-q1", "once", "ar")} ر.س / ٣ أشهر`,
        desc: "المكتبة كاملة لمدة ثلاثة أشهر",
        icon: MagnifyingGlass,
        color: "from-[#0B3D2E] to-emerald-600",
        // N05-L10: the three plans open the same library (one grant, its own
        // length); they differ in length and points only. No plan-only
        // feature is listed: the old lists sold the rulings from the half-year
        // plan up and a «(diff)» / PDF export on the annual plan only.
        features: [
          // l9 (file 15 row 13): the points the plan includes
          libraryPlanPointsLine("lib-q1", "ar"),
          ...PAID_PLAN_FEATURES.ar,
        ],
        cta: "اشترك الآن",
        featured: false,
      },
      {
        id: "lib-q2",
        name: "نصف سنوي (٦ أشهر)",
        price: `${bookPriceText("lib-q2", "once", "ar")} ر.س / ٦ أشهر`,
        desc: "المكتبة كاملة لمدة ستة أشهر",
        icon: Scales,
        color: "from-[#C8A762] to-amber-600",
        features: [
          // l9 (file 15 row 13): the points the plan includes
          libraryPlanPointsLine("lib-q2", "ar"),
          ...PAID_PLAN_FEATURES.ar,
        ],
        cta: "اشترك الآن",
        featured: true,
      },
      {
        id: "lib-annual",
        name: "سنوي (١٢ شهر)",
        price: `${bookPriceText("lib-annual", "once", "ar")} ر.س / سنة`,
        desc: "المكتبة كاملة لمدة سنة",
        icon: Buildings,
        color: "from-purple-700 to-purple-500",
        features: [
          // l9 (file 15 row 13): the points the plan includes
          libraryPlanPointsLine("lib-annual", "ar"),
          ...PAID_PLAN_FEATURES.ar,
        ],
        cta: "اشترك الآن",
        featured: false,
      },
    ],
    faqTitle: "أسئلة شائعة",
    faqs: [
      {
        q: "كيف يتم تفعيل الاشتراك؟",
        a: "عند الضغط على «اشترك الآن» يُرسَل طلبك للمراجعة، ويقوم فريقنا بتفعيل خطتك بعد الموافقة عليه.",
        aPaid: "بعد الدفع الإلكتروني يُفعَّل الاشتراك تلقائياً؛ وما زال بإمكانك تقديم طلب يراجعه الفريق.",
      },
      { q: "ماذا أستطيع أن أقرأ دون اشتراك؟", a: "فهرس المكتبة كاملاً بعناوينه وموجزاته، ومعاينة لأول ٣ إلى ٥ مواد من كل نظام أو لائحة، وحكمين كاملين من كل مجموعة أحكام. ويفتح الاشتراك نصوص المكتبة كلها." },
      { q: "هل يمكنني ترقية أو تنزيل خطتي في أي وقت؟", a: "يمكنك طلب الترقية أو التغيير في أي وقت؛ يراجع الفريق الطلب ويفعّله يدوياً." },
      { q: "هل المكتبة تشمل الأنظمة الملغاة؟", a: "نعم. نحتفظ بجميع الأنظمة بما فيها الملغاة والمعدلة مع إشارة واضحة لحالة كل نظام وتاريخ التعديل." },
    ],
    backToLibrary: "العودة للمكتبة",
  },
  en: {
    heroTag: "Legal Library",
    heroTitle: "Every Saudi Law & Regulation — In One Place",
    heroSub: "Full-text search across Saudi laws, regulations, judicial precedents and legal principles.",
    plansTitle: "Choose Your Plan",
    plansSub: "Choose the plan that fits — your request is reviewed and activated once approved.",
    plansSubPaid: "Choose the plan that fits — your subscription is activated as soon as the online payment completes.",
    subscribe: "Subscribe Now",
    exploreFree: "Browse Free",
    vatNote: VAT_NOTICE.exclusive.en,
    plans: [
      {
        id: "free",
        name: "Free",
        price: "0 SAR",
        desc: "What you can read without a plan: visitors, and accounts the library is open to",
        icon: BookOpen,
        color: "from-zinc-600 to-zinc-500",
        features: [...FREE_PLAN_FEATURES.en],
        cta: "Start Free",
        featured: false,
      },
      {
        id: "lib-m1",
        name: "Monthly (30 days)",
        price: `SAR ${bookPriceText("lib-m1", "once", "en")} / Month`,
        desc: "The full library for one month, one payment, no auto-renewal",
        icon: MagnifyingGlass,
        color: "from-[#0B3D2E] to-emerald-600",
        features: [
          // l20 (LAWYER30 v3.4 §2.1): 25 points with the monthly pass
          libraryPlanPointsLine("lib-m1", "en"),
          ...PAID_PLAN_FEATURES.en,
        ],
        cta: "Subscribe Now",
        featured: false,
      },
      {
        id: "lib-q1",
        name: "Quarterly (3 Months)",
        price: `SAR ${bookPriceText("lib-q1", "once", "en")} / 3 Months`,
        desc: "The full library for three months",
        icon: MagnifyingGlass,
        color: "from-[#0B3D2E] to-emerald-600",
        features: [
          // l9 (file 15 row 13): the points the plan includes
          libraryPlanPointsLine("lib-q1", "en"),
          ...PAID_PLAN_FEATURES.en,
        ],
        cta: "Subscribe Now",
        featured: false,
      },
      {
        id: "lib-q2",
        name: "Semi-Annual (6 Months)",
        price: `SAR ${bookPriceText("lib-q2", "once", "en")} / 6 Months`,
        desc: "The full library for six months",
        icon: Scales,
        color: "from-[#C8A762] to-amber-600",
        features: [
          // l9 (file 15 row 13): the points the plan includes
          libraryPlanPointsLine("lib-q2", "en"),
          ...PAID_PLAN_FEATURES.en,
        ],
        cta: "Subscribe Now",
        featured: true,
      },
      {
        id: "lib-annual",
        name: "Annual (12 Months)",
        price: `SAR ${bookPriceText("lib-annual", "once", "en")} / Year`,
        desc: "The full library for a year",
        icon: Buildings,
        color: "from-purple-700 to-purple-500",
        features: [
          // l9 (file 15 row 13): the points the plan includes
          libraryPlanPointsLine("lib-annual", "en"),
          ...PAID_PLAN_FEATURES.en,
        ],
        cta: "Subscribe Now",
        featured: false,
      },
    ],
    faqTitle: "Frequently Asked Questions",
    faqs: [
      {
        q: "How does activation work?",
        a: "Clicking \"Subscribe Now\" sends your request for review, and our team activates your plan once it's approved.",
        aPaid: "After online payment the subscription is activated automatically; you can still send a request for the team to review.",
      },
      { q: "What can I read without a plan?", a: "The whole catalogue with its titles and summaries, a preview of the first 3 to 5 articles of every law or regulation, and two full rulings in every collection. A plan opens every text in the library." },
      { q: "Can I upgrade or downgrade anytime?", a: "You can request an upgrade or a change at any time; the team reviews the request and activates it manually." },
      { q: "Does the library include repealed laws?", a: "Yes. We maintain all laws including repealed and amended ones with clear status indicators and modification dates." },
    ],
    backToLibrary: "Back to Library",
  },
};

// ─── Component ──────────────────────────────────────────────────────────────

export default function LawsSubscribePage() {
  const { isDark, lang } = useTheme();
  const { isLoggedIn } = useUser();
  const payments = usePaymentsStatus();
  const router = useRouter();
  // The review copy (intro, activation FAQ) holds only while payment is off.
  const payOnline = gatewayAllowsCheckout(payments);
  const libraryAccess = useLibraryFullAccess();
  // GET /api/v1/library/my-grant: the current library subscription (its card,
  // owner note ١٨ C05) and whether this account type may BUY the library
  // (LIVE-F05 — legal professionals only). `purchase` null = unknown (a guest
  // or a failed read): the plans stay, and the server still refuses.
  const myGrant = useMyLibraryGrant();
  const purchaseRefusal =
    myGrant.answer?.purchase && myGrant.answer.purchase.eligible === false ? myGrant.answer.purchase : null;
  const isAr = lang === "ar";
  const t = isAr ? txt.ar : txt.en;
  const Arrow = isAr ? ArrowLeft : ArrowRight;
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);
  // `?plan=` from the paywall or a /pricing CTA (lib-q1 / lib-annual): the plan
  // the visitor chose is marked and scrolled into view. Nothing is requested on
  // arrival — the request still waits for «اشترك الآن». Read in an effect, not
  // with useSearchParams (that needs a Suspense boundary for `next build`).
  const [chosenPlanId, setChosenPlanId] = useState<string | null>(null);
  useEffect(() => {
    const chosen = planFromParam(
      new URLSearchParams(window.location.search).get("plan"),
      txt.ar.plans.map((p) => p.id).filter((id) => id !== "free"),
    );
    setChosenPlanId(chosen);
    if (chosen) document.getElementById(`plan-${chosen}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, []);

  // The four tiles are the live floors of the library's tables (GET
  // /api/library/stats), as on /login. «5,000+ نظام ولائحة» was a literal and
  // the wrong noun: the table holds every instrument type («وثيقة نظامية»).
  // Loading → placeholders; a failed count → no tiles at all, never a number;
  // a count too small to floor (formatLibraryCount → null) → no tile.
  const library = useLibraryStats();
  const statTiles: { val: string | null; label: string }[] =
    library.status === "error"
      ? []
      : LIBRARY_STAT_KEYS.map((key) => ({
          val: library.status === "ready" ? formatLibraryCount(library.stats[key], isAr ? "ar" : "en") : null,
          label: isAr ? LIBRARY_STAT_LABELS[key].ar : LIBRARY_STAT_LABELS[key].en,
        })).filter((tile) => library.status === "loading" || tile.val !== null);

  // The full library is the server's answer (GET /api/v1/library/access): a
  // Pro+ tier, an active library grant, or an admin. The client's tier-only
  // gate told a library subscriber to redeem a code.
  // The code-redeem CTA can only ever succeed for a signed-in user in
  // Supabase mode (redeemLibraryInvitation throws in demo mode), and it waits
  // for the answer so it never flashes for a subscriber.
  // Owner ٩٣ (batch l12): invitation codes are stopped — the CTA is gone with them.
  const canRedeemCode = !LIBRARY_INVITES_CLOSED && isLoggedIn && isSupabaseMode && !libraryAccess.loading && !libraryAccess.hasFullAccess;

  function handleSubscribe(planId: string) {
    if (planId === "free") {
      window.location.href = "/laws";
      return;
    }
    // LIVE-F05: an individual (or another non-professional account) is told
    // why, and nothing is requested or charged. The server refuses too (the
    // request approval, and checkout once the price book lists the buyers).
    if (purchaseRefusal) {
      setToast({ ok: false, msg: purchaseRefusal.messageAr });
      window.setTimeout(() => setToast(null), 6000);
      return;
    }
    // Logged-in users with the Moyasar gateway on pay online: the library
    // plans are one-off payments (PAYABLE_ITEMS lib-*).
    const action = buyButtonAction(planId, "once", payments, isLoggedIn);
    if (action.kind === "wait") return; // the gateway status has not loaded yet
    if (action.kind === "checkout") {
      router.push(action.href);
      return;
    }
    // Otherwise (gateway off — owner ٢٤٦): send an entitlement request
    // instead of the local subscription mock. Admin approves it later.
    if (isLoggedIn) {
      void requestEntitlement({ kind: "library", requested_ref: planId }).then((res) => {
        setToast(
          res.ok
            ? { ok: true, msg: "تم إرسال طلبك للمراجعة" }
            : { ok: false, msg: res.error ?? "تعذّر إرسال الطلب" },
        );
        window.setTimeout(() => setToast(null), 4000);
      });
      return;
    }
    // Guests: no gateway and no entitlement request without a session — the
    // old fallback here created a fake local "subscription" and handed out
    // 3 fabricated referral links (src/lib/invitationStore.ts). The honest
    // action is to send them to sign in first — and back here, with the plan
    // they chose (`next`, read by /login through postLoginPath).
    setToast({ ok: false, msg: "يلزم تسجيل الدخول للاشتراك في المكتبة" });
    window.setTimeout(() => {
      window.location.href = `/login?next=${encodeURIComponent(`/laws/subscribe?plan=${planId}`)}`;
    }, 1400);
  }

  const card = isDark
    ? "bg-zinc-900/80 border border-white/[0.06]"
    : "bg-white border border-zinc-100 shadow-sm";

  const fadeUp = {
    hidden: { opacity: 0, y: 18 },
    show: (i: number) => ({
      opacity: 1, y: 0,
      transition: { delay: i * 0.08, duration: 0.45, ease: "easeOut" as const },
    }),
  };

  return (
    <div
      dir={isAr ? "rtl" : "ltr"}
      className={`min-h-[100dvh] ${isDark ? "bg-[#0c0f12] text-zinc-100" : "bg-zinc-50 text-zinc-900"}`}
    >
      <div className="max-w-[1200px] mx-auto px-4 py-8 md:py-16 space-y-16">

        {/* ── Back Link ──────────────────────────────────────────────── */}
        <Link
          href="/laws"
          className={`inline-flex items-center gap-1.5 text-sm font-medium transition-colors ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-400 hover:text-zinc-700"}`}
        >
          <Arrow size={14} className={isAr ? "" : "rotate-180"} />
          {t.backToLibrary}
        </Link>

        {/* l20 (LAWYER30 v3.4 §4): the stacked periods of a signed-in subscriber (nothing otherwise) */}
        {isAr ? <LibrarySubscriptionTimelineCard className="max-w-2xl" /> : null}

        {/* ── Hero ────────────────────────────────────────────────────── */}
        <motion.section variants={fadeUp} initial="hidden" animate="show" custom={0}>
          <div className="flex flex-col lg:flex-row items-start gap-8">
            <div className="flex-1">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold mb-4 ${
                isDark ? "bg-indigo-500/15 text-indigo-400 border border-indigo-500/20" : "bg-indigo-100 text-indigo-700"
              }`}>
                <BookOpen size={12} weight="fill" /> {t.heroTag}
              </span>
              <h1 className={`text-3xl md:text-4xl font-bold tracking-tight mb-4 ${isDark ? "text-white" : "text-zinc-900"}`}>
                {t.heroTitle}
              </h1>
              <p className={`text-base leading-relaxed max-w-[60ch] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                {t.heroSub}
              </p>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 gap-3 w-full lg:w-auto lg:min-w-[280px]">
              {statTiles.map((s, i) => (
                <motion.div key={i} variants={fadeUp} initial="hidden" animate="show" custom={i + 1}
                  className={`rounded-2xl p-4 text-center ${card}`}
                >
                  <p className={`text-xl font-bold font-mono mb-0.5 ${isDark ? "text-indigo-400" : "text-indigo-700"}`}>
                    {s.val ?? <span aria-hidden className="inline-block h-[0.8em] w-14 rounded-md align-middle animate-pulse bg-zinc-400/20" />}
                  </p>
                  <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{s.label}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.section>

        {/* ── Plans heading (N05-L10: no «شهري / سنوي» toggle; each plan is
            one payment for its own period) ─────────────────────────────── */}
        <motion.div variants={fadeUp} initial="hidden" animate="show" custom={5} className="text-center space-y-3">
          <h2 className={`text-2xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{t.plansTitle}</h2>
          <p className={`text-sm ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{payOnline ? t.plansSubPaid : t.plansSub}</p>
        </motion.div>

        {/* ── The current library subscription (owner note ١٨ C05) ─────
            Nothing for a guest or a user without a library grant. The renew
            link is hidden: the plans are right below. */}
        <LibraryGrantStatusCard answer={myGrant.answer} showRenew={false} />

        {/* ── Who may buy (LIVE-F05) ─────────────────────────────────────
            The owner restricts the library to legal professionals. An
            individual sees why instead of a checkout; the plans stay visible
            (prices are public) but their buttons explain instead of buying. */}
        {purchaseRefusal && (
          <div
            role="note"
            className={`rounded-2xl border p-5 text-[13px] leading-7 ${
              isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-300 bg-amber-50 text-amber-900"
            }`}
          >
            <p className="font-bold mb-1">{isAr ? "الاشتراك غير متاح لنوع حسابك" : "Not available for your account type"}</p>
            <p>{purchaseRefusal.messageAr}</p>
          </div>
        )}

        {/* ── Plans Grid ──────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
          {t.plans.map((plan, i) => {
            const Icon = plan.icon;
            return (
              <motion.div
                key={plan.name}
                id={`plan-${plan.id}`}
                variants={fadeUp} initial="hidden" animate="show" custom={i + 6}
                whileHover={{ y: -4, transition: { type: "spring", stiffness: 200, damping: 20 } }}
                className={`relative rounded-2xl border p-6 transition-all ${
                  chosenPlanId === plan.id ? "outline outline-2 outline-offset-2 outline-[#C8A762] " : ""
                }${
                  plan.featured
                    ? isDark
                      ? "bg-gradient-to-b from-[#C8A762]/10 to-zinc-900/80 border-[#C8A762]/30 ring-1 ring-[#C8A762]/20"
                      : "bg-gradient-to-b from-amber-50/80 to-white border-[#C8A762]/40 ring-1 ring-[#C8A762]/20 shadow-lg"
                    : isDark
                      ? "bg-zinc-900/80 border-white/[0.06] hover:border-white/[0.12]"
                      : "bg-white border-zinc-100 hover:border-zinc-200 shadow-sm"
                }`}
              >
                {/* No «الأكثر طلباً» badge (owner, Q164, 2026-10-03): no
                    subscription data supports a popularity claim. The card
                    keeps its `featured` emphasis styling. The struck-through
                    "was" prices it used to show (٦٠٠ / ٢,٤٠٠ ﷼) are gone too:
                    no real price list ever carried them. */}

                {chosenPlanId === plan.id && (
                  <span className="absolute top-4 end-4 rounded-full border border-[#C8A762]/40 bg-[#C8A762]/10 px-2.5 py-1 text-[11px] font-bold text-[#9b6f12] dark:text-[#C8A762]">
                    الخطة التي اخترتها
                  </span>
                )}

                <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${plan.color} flex items-center justify-center mb-4 shadow`}>
                  <Icon size={20} weight="fill" className="text-white" />
                </div>

                <h3 className={`text-lg font-bold mb-1 ${isDark ? "text-white" : "text-zinc-900"}`}>{plan.name}</h3>
                <p className={`text-[12px] mb-4 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{plan.desc}</p>

                <div className="flex items-baseline gap-1.5 mb-5 flex-wrap">
                  <span className={`text-2xl font-bold font-mono ${isDark ? "text-white" : "text-zinc-900"}`}>
                    {plan.price}
                  </span>
                </div>

                <div className="space-y-2.5 mb-6">
                  {plan.features.map((f, fi) => (
                    <div key={fi} className="flex items-start gap-2">
                      <Check size={13} weight="bold" className={`mt-0.5 shrink-0 ${plan.featured ? "text-[#C8A762]" : isDark ? "text-emerald-500" : "text-emerald-600"}`} />
                      <span className={`text-[12px] leading-snug ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>{f}</span>
                    </div>
                  ))}
                </div>

                <motion.button
                  whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
                  onClick={() => handleSubscribe(plan.id)}
                  className={`w-full py-2.5 rounded-xl text-[13px] font-bold transition-all ${
                    plan.featured
                      ? "bg-[#0B3D2E] text-[#C8A762] shadow-md hover:bg-[#155e41]"
                      : isDark
                        ? "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1] border border-white/[0.06]"
                        : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 border border-zinc-200"
                  }`}
                >
                  {purchaseRefusal && plan.id !== "free" ? (isAr ? "غير متاح لنوع حسابك" : "Not available for your account") : plan.cta}
                </motion.button>
              </motion.div>
            );
          })}
        </div>
        <p className={`-mt-10 text-center text-[12px] font-medium ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
          {t.vatNote}
        </p>

        {/* ── Redeem an invitation code ──────────────────────────────────
            Only for a signed-in user without the full library (canRedeemCode
            above) — the code grants the legal library for its own days, 30 when
            it has none (a library grant, not a plan; owner ٢٠١–٢٠٣, q378) via
            POST /api/v1/library/invitations/redeem (admin-issued,
            src/lib/services/libraryInvitationsService.ts). Nothing here is
            offered to a guest or to a user who already has the library. */}
        {canRedeemCode && (
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={9} className="text-center">
            <button
              onClick={() => setModalOpen(true)}
              className={`inline-flex items-center gap-2 text-[13px] font-bold px-4 py-2.5 rounded-xl border transition-colors ${
                isDark
                  ? "border-[#C8A762]/30 bg-[#C8A762]/10 text-[#C8A762] hover:bg-[#C8A762]/15"
                  : "border-[#0B3D2E]/20 bg-[#0B3D2E]/5 text-[#0B3D2E] hover:bg-[#0B3D2E]/10"
              }`}
            >
              <Gift size={16} weight="fill" />
              لديك كود دعوة؟ فعّله هنا
            </button>
          </motion.div>
        )}

        {/* ── FAQ ──────────────────────────────────────────────────────── */}
        <motion.section variants={fadeUp} initial="hidden" animate="show" custom={10}>
          <h2 className={`text-xl font-bold mb-6 text-center ${isDark ? "text-white" : "text-zinc-900"}`}>
            {t.faqTitle}
          </h2>
          <div className="max-w-2xl mx-auto space-y-3">
            {t.faqs.map((faq, i) => (
              <div key={i} className={`rounded-xl border overflow-hidden transition-all ${
                isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-zinc-100 bg-white shadow-sm"
              }`}>
                <button
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className={`w-full flex items-center justify-between px-5 py-4 text-start text-[14px] font-semibold transition-colors ${
                    isDark ? "text-zinc-200 hover:bg-white/[0.02]" : "text-zinc-800 hover:bg-zinc-50"
                  }`}
                >
                  {faq.q}
                  <motion.span
                    animate={{ rotate: openFaq === i ? 180 : 0 }}
                    className="shrink-0"
                  >
                    <Arrow size={14} className="rotate-90" />
                  </motion.span>
                </button>
                {openFaq === i && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    className={`px-5 pb-4 text-[13px] leading-relaxed ${isDark ? "text-zinc-500" : "text-zinc-500"}`}
                  >
                    {payOnline && faq.aPaid ? faq.aPaid : faq.a}
                  </motion.div>
                )}
              </div>
            ))}
          </div>
        </motion.section>

      </div>

      {/* Entitlement-request toast (logged-in subscribe) */}
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed bottom-6 inset-x-0 z-50 flex justify-center px-4"
        >
          <div
            className={`flex items-center gap-2.5 rounded-2xl px-5 py-3.5 text-sm font-bold text-white shadow-xl ${
              toast.ok ? "bg-[#0B3D2E]" : "bg-rose-600"
            }`}
          >
            <Check size={18} weight="bold" className={toast.ok ? "text-[#C8A762]" : "text-white"} />
            {toast.msg}
          </div>
        </motion.div>
      )}

      <InvitationModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </div>
  );
}
