"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect } from "react";
import Link from "next/link";
import {
  Wallet,
  Clock,
  Coins,
  Receipt,
  ArrowDown,
  ArrowUp,
  Tag,
  Info,
  ArrowUpRight,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { apiGet, isSupabaseMode } from "@/lib/services/api";
import IndividualTopupCard from "@/components/payments/IndividualTopupCard";
import { useIndividualTopup } from "@/hooks/useIndividualTopup";
import { WALLET_TOPUP_BELOW_AR } from "@/lib/payments/individualTopup";
import { RedeemCodeBox } from "@/components/payments/RedeemCodeBox";
import { useBillingData } from "@/components/payments/useBillingData";
import { arabicDigits, billingDateAr, pointsSummary } from "@/lib/payments/billingView";
import { DASHBOARD_HOME_HREF } from "../_intakeLinks";

// ─── Types & Data ─────────────────────────────────────────────────────────────
// These are the shapes /api/v1/wallet sends. `descEn` is optional: the DB
// stores a single Arabic description, so only the mock rows below carry one.
// The route also sends `coupons: []` (nothing is listed there since P7); this
// page no longer reads it — C-23, see the «أكواد وعروض» tab.

interface TxRow {
  id: string;
  type: "credit" | "debit" | "system";
  amountAr: string;
  amountEn: string;
  descAr: string;
  descEn?: string;
  date: string;
}

/**
 * EXACTLY what GET /api/v1/wallet returns — no more.
 *
 * There used to be a `stats` member here (`successfulReferrals`,
 * `activeOffers`, `totalSaved`, `referralEarnings`, `spentOnServices`,
 * `pendingReferralReward`) and six places on this page read it. The route
 * (src/app/api/v1/wallet/route.ts) sends `{ balance, pendingBalance,
 * transactions, coupons }` and has never sent a `stats` key at all, so every
 * one of those reads resolved to `undefined`: three hero tiles printed a
 * hard-coded «٠» — «٠ إحالات ناجحة», «٠ عروض نشطة», «وفّرت ٠ ر.س حتى الآن» —
 * and three balance rows printed «—» under a «(قريباً)» label, permanently.
 * A rendered ٠ is a claim about the client's account exactly as much as a
 * rendered ٤٢ is. The type is now the contract, so a field with no source
 * cannot be read by accident.
 */
interface WalletApiResponse {
  data: {
    /**
     * `null` when the route could not sum the ledger — see BALANCE_SCAN_MAX in
     * src/app/api/v1/wallet/route.ts. It used to be summed over the same
     * `.limit(50)` that fed the history list, so a client with 51 movements
     * was shown the sum of his newest 50 in the hero, as his balance. That is
     * not a short list, it is a wrong total, and the type says so now: a
     * number that may be absent cannot be read as a number by accident.
     */
    balance?: number | null;
    pendingBalance?: number | null;
    transactions?: TxRow[];
    /** كم حركة على الحساب فعلاً — لا طول القائمة المعروضة. */
    transactionsTotal?: number | null;
  };
}

const transactions: TxRow[] = [
  {
    id: "W1",
    type: "credit",
    amountAr: "+٥٠ ر.س",
    amountEn: "+50 SAR",
    descAr: "مكافأة إحالة — أحمد العتيبي",
    descEn: "Referral reward — Ahmed Al-Otaibi",
    date: "٥ أبريل ٢٠٢٦",
  },
  {
    id: "W2",
    type: "debit",
    amountAr: "−٥٠ ر.س",
    amountEn: "−50 SAR",
    descAr: "خصم على استشارة قانون العمل",
    descEn: "Discount applied — Labor law consultation",
    date: "٧ أبريل ٢٠٢٦",
  },
  {
    id: "W3",
    type: "credit",
    amountAr: "+٥٠ ر.س",
    amountEn: "+50 SAR",
    descAr: "مكافأة إحالة — سارة القحطاني",
    descEn: "Referral reward — Sara Al-Qahtani",
    date: "١٢ أبريل ٢٠٢٦",
  },
  {
    id: "W4",
    type: "credit",
    amountAr: "+٥٠ ر.س",
    amountEn: "+50 SAR",
    descAr: "مكافأة إحالة — فهد الشمري",
    descEn: "Referral reward — Fahad Al-Shammari",
    date: "١٥ أبريل ٢٠٢٦",
  },
  {
    id: "W5",
    type: "debit",
    amountAr: "−٣٠ ر.س",
    amountEn: "−30 SAR",
    descAr: "خصم على مراجعة عقد إيجار",
    descEn: "Discount applied — Lease contract review",
    date: "١٨ أبريل ٢٠٢٦",
  },
  {
    id: "W6",
    type: "credit",
    amountAr: "+٥٠ ر.س",
    amountEn: "+50 SAR",
    descAr: "مكافأة إحالة — خالد الدوسري",
    descEn: "Referral reward — Khaled Al-Dosari",
    date: "١٩ أبريل ٢٠٢٦",
  },
  {
    id: "W7",
    type: "system",
    amountAr: "+٥٠ ر.س",
    amountEn: "+50 SAR معلقة",
    descAr: "مكافأة معلقة — نورة البقمي (لم تشترك بعد)",
    descEn: "Pending reward — Noura Al-Baqmi (not subscribed yet)",
    date: "٢٠ أبريل ٢٠٢٦",
  },
];

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  visible: (i: number) => ({
    opacity: 1, y: 0,
    transition: { delay: i * 0.07, duration: 0.4, ease: "easeOut" as const },
  }),
};

// ─── Points balance (C-07) ───────────────────────────────────────────────────

/**
 * The points balance on the wallet (profile audit 2026-12-10, C-07). The page
 * sells point packs (IndividualTopupCard) but bought points showed only on
 * /dashboard/billing and in Settings.
 *
 * Read from GET /api/v1/billing — the same own-rows read as the billing page.
 * A number is printed only from a "ready" read; a failed one says so and can
 * be retried. Not PointsBalanceCard: its top-up button points at the price
 * list's packs, and the wallet links to none (l26) — its own card is below.
 */
function WalletPointsCard({ isDark, refreshKey = 0 }: { isDark: boolean; refreshKey?: number }) {
  const { state: points, reload: reloadPoints } = useBillingData();
  // C-13: a code redeemed on this page (RedeemCodeBox onRedeemed) re-reads the balance.
  useEffect(() => {
    if (refreshKey > 0) reloadPoints();
  }, [refreshKey, reloadPoints]);
  const shell = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl"
    : "bg-white border border-zinc-100 rounded-2xl shadow-sm";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const summary = points.status === "ready" ? pointsSummary(points.data) : null;
  return (
    <section aria-label="رصيد النقاط" className={`${shell} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className={`flex h-11 w-11 items-center justify-center rounded-2xl ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"}`}>
            <Coins size={22} weight="fill" />
          </div>
          <div>
            <p className={`text-xs font-semibold ${muted}`}>رصيد النقاط</p>
            {summary ? (
              <>
                <p className={`text-2xl font-extrabold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>
                  {arabicDigits(summary.balance)} <span className={`text-sm font-bold ${muted}`}>نقطة</span>
                </p>
                <p className={`mt-0.5 text-xs ${muted}`}>
                  {summary.nearestExpiry ? `أقرب انتهاء: ${billingDateAr(summary.nearestExpiry)}` : "لا توجد نقاط صالحة للاستخدام حالياً."}
                </p>
              </>
            ) : points.status === "error" ? (
              <p role="status" className={`mt-0.5 text-sm ${isDark ? "text-amber-300" : "text-amber-700"}`}>
                تعذّرت قراءة رصيد النقاط الآن.{" "}
                <button type="button" onClick={reloadPoints} className="font-bold underline underline-offset-2">
                  إعادة المحاولة
                </button>
              </p>
            ) : (
              <p className={`mt-0.5 text-sm ${muted}`}>جارٍ التحميل…</p>
            )}
          </div>
        </div>
        <Link
          href="/dashboard/billing"
          className={`text-xs font-bold hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
        >
          تفاصيل النقاط والفوترة
        </Link>
      </div>
    </section>
  );
}

// ─── Page ──────────────────────────────────────────────────────────────────────

export default function WalletPage() {
  const { isDark } = useTheme();
  // l26: the top-up card's answer, read once — the card draws it and the line above says «أدناه» only with it.
  const topup = useIndividualTopup();
  const [walletBalance, setWalletBalance] = useState(0);
  const [pendingBalance, setPendingBalance] = useState(0);
  /**
   * True only once /api/v1/wallet has answered successfully.
   *
   * The balance starts at 0 and is only meaningful after the call returns, so
   * without this the hero prints «٠ ر.س» to every client for the length of the
   * round trip and forever after a failed one — a specific claim about their
   * money, made before we know it and again when we cannot. Until it is true
   * the figure renders as «—».
   *
   * The balance itself IS real: the route sums this user's own
   * `wallet_transactions` rows (credits minus debits, `pending` kept separate),
   * and src/lib/entitlements.ts:212 is the code that writes a credit. A zero
   * that comes back from that sum is a fact and is shown as one.
   */
  const [balanceKnown, setBalanceKnown] = useState(false);
  // Live arrays start empty — mock data is only shown while `loading` is true.
  const [liveTransactions, setLiveTransactions] = useState<TxRow[]>([]);
  /** كم حركة على الحساب فعلاً، أو null إن لم يُرسل الخادم عدداً. */
  const [transactionsTotal, setTransactionsTotal] = useState<number | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [walletError, setWalletError] = useState<string | null>(null);
  /**
   * The read SUCCEEDED and the balance is still unknown.
   *
   * A third state, and deliberately not folded into `walletError`: that string
   * says «تعذر تحميل», which would be false here — the transactions below it
   * are on screen and real. What is unknown is only the sum, because the
   * ledger is longer than the window the route sums over. Two different facts
   * need two different sentences.
   */
  const [balanceUncountable, setBalanceUncountable] = useState(false);

  useEffect(() => {
    apiGet<WalletApiResponse>("/api/v1/wallet")
      .then((res) => {
        setWalletError(null);
        // `typeof === "number"`, not `!== undefined`: the route now answers
        // `balance: null` when it could not sum the whole ledger, and `null
        // !== undefined` is true — the old test would have written null into a
        // number state and printed it as «٠». A balance is either a number we
        // computed over every row, or it is not a balance.
        const balance = res.data?.balance;
        const pending = res.data?.pendingBalance;
        const known = typeof balance === "number";
        if (known) setWalletBalance(balance);
        if (typeof pending === "number") setPendingBalance(pending);
        setBalanceKnown(known);
        // `=== null` and NOT `!known`: null is the route's explicit "I read the
        // ledger and it is longer than I can sum" signal, and that is the only
        // thing the sentence below explains. A `balance` key that is missing
        // altogether is some other failure we have no account of, and giving it
        // this explanation would be inventing a reason. It gets «—» with
        // nothing claimed about why, which is the lesser of the two.
        setBalanceUncountable(balance === null);
        // Always replace with the API result (which may be []) — never keep mock
        // data after the call resolves.
        setLiveTransactions(res.data?.transactions ?? []);
        setTransactionsTotal(
          typeof res.data?.transactionsTotal === "number" ? res.data.transactionsTotal : null,
        );
      })
      .catch((err) => {
        console.error("[wallet] failed to load:", err);
        setWalletError("تعذر تحميل رصيد المحفظة. حاول مرة أخرى لاحقاً.");
        // On failure show nothing rather than fake rows — and do not claim a
        // balance we could not read.
        setBalanceKnown(false);
        // The failure banner already covers this case; raising the "too many
        // movements" line as well would give one failure two explanations,
        // only one of which is true.
        setBalanceUncountable(false);
        setLiveTransactions([]);
        setTransactionsTotal(null);
      })
      .finally(() => setWalletLoading(false));
  }, []);
  const [activeTab, setActiveTab] = useState<"overview" | "codes" | "history">("overview");
  // C-13: bumped by a redeemed code so the points card re-reads its balance.
  const [redeemRound, setRedeemRound] = useState(0);

  // Arabic-Indic digits, so the page's own figures read the same way as every
  // amount the API formats for it (`amountAr`, `discount`).
  function toArDigits(n: number): string {
    return String(n).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
  }

  const card = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl"
    : "bg-white border border-zinc-100 rounded-2xl shadow-sm";

  const tabs = [
    { id: "overview" as const, labelAr: "نظرة عامة", icon: Wallet },
    { id: "codes" as const, labelAr: "أكواد وعروض", icon: Tag },
    { id: "history" as const, labelAr: "سجل المعاملات", icon: Receipt },
  ];

  /**
   * هل «سجل المعاملات» هو كل السجل؟
   *
   * الخادم يعرض أحدث ٥٠ حركة ويرسل العدد الحقيقي معها. المقارنة بالعدد المرسل
   * لا بالسقف: السقف رقم في ملف آخر، والعدد هو ما يصف هذه القراءة بالذات.
   */
  const transactionsTruncated =
    transactionsTotal !== null && transactionsTotal > liveTransactions.length;

  return (
    <div dir="rtl" className={`min-h-screen pb-24 ${isDark ? "bg-zinc-950 text-zinc-100" : "bg-slate-50 text-zinc-900"}`}>
      <div className="mx-auto max-w-[760px] px-4 py-8 space-y-6">

        {/* ── Breadcrumb ── */}
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          {/* D-11: this page is also /dashboard/micro/wallet — /dashboard
              sends each account to its own home. */}
          <Link href={DASHBOARD_HOME_HREF} className="hover:text-emerald-600 transition-colors">
            لوحة التحكم
          </Link>
          <span>/</span>
          <span className={isDark ? "text-zinc-300" : "text-zinc-600"}>محفظتي والمكافآت</span>
        </div>

        {/* ── Load Error Banner ── */}
        {walletError && (
          <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border text-[12px] ${
            isDark
              ? "bg-red-900/10 border-red-700/20 text-red-400"
              : "bg-red-50 border-red-200 text-red-700"
          }`}>
            <Clock size={16} weight="duotone" className="flex-shrink-0" />
            <span>{walletError}</span>
          </div>
        )}

        {/* ── Hero Balance Card ── */}
        <motion.div
          custom={0} variants={fadeUp} initial="hidden" animate="visible"
          className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0B3D2E] to-[#0a5040] p-7 shadow-xl"
        >
          {/* Decorative blobs */}
          <div className="pointer-events-none absolute -top-12 -end-12 h-48 w-48 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-8 -start-8 h-36 w-36 rounded-full bg-amber-400/10 blur-2xl" />

          <div className="relative">
            <div className="flex items-center gap-2 mb-1">
              <Wallet size={18} weight="fill" className="text-amber-400" />
              <p className="text-sm text-white/60 font-medium">رصيد المحفظة</p>
            </div>
            <div className="flex items-end gap-3 mb-4">
              <span className="text-5xl font-extrabold text-white font-mono">
                {balanceKnown ? toArDigits(walletBalance) : "—"}
              </span>
              <span className="text-xl font-bold text-white/70 mb-1">ر.س</span>
              {balanceKnown && pendingBalance > 0 && (
                <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold bg-amber-400/20 border border-amber-400/30 text-amber-300 rounded-full px-2.5 py-0.5">
                  <Clock size={11} />
                  {toArDigits(pendingBalance)} ر.س معلقة
                </span>
              )}
            </div>

            {/*
              WHAT USED TO BE HERE. Three tiles reading «٠ إحالات ناجحة»,
              «٠ عروض نشطة» and «وفّرت ٠ ر.س حتى الآن» — all three off a `stats`
              object the wallet route does not send — then the line «يُطبَّق
              الرصيد تلقائياً عند الدفع لأي خدمة» over a button to the lawyer
              directory. There is no payment step anywhere in the product for
              the balance to be applied at: the gateway is behind an admin flag
              and no provider has been chosen. Saying so is the fix; the tiles
              had no source at all, so they are gone rather than zeroed.
            */}
            {/*
              لماذا قد يظهر «—» فوق مع أن القراءة نجحت.

              كان الرصيد يُجمع من أحدث ٥٠ حركة فقط — وهي نفس الخمسين المعروضة
              في «سجل المعاملات» — فمن تجاوزت حركاته الخمسين رأى في هذا المكان،
              بخط كبير وبوصفه «رصيد المحفظة»، مجموعَ آخر خمسين حركة له. ذلك ليس
              رصيده. الرقم الآن لا يُطبع إلا إذا جُمع من كل حركة على الحساب،
              وإلا قيل ذلك صراحةً. الصمت هنا كان سيعني «—» بلا تفسير، وهو في
              شاشة تخصّ مال العميل أسوأ من الرقم الخاطئ في وضوحه على الأقل.
            */}
            {balanceUncountable && !walletError && (
              <p className="mb-4 text-xs leading-relaxed rounded-xl bg-amber-400/10 border border-amber-400/25 text-amber-200 px-3 py-2">
                تعذّر احتساب الرصيد: عدد الحركات على حسابك أكبر مما يمكن جمعه في قراءة واحدة، ولن نعرض
                رقماً غير مؤكد. الحركات أدناه صحيحة، وللحصول على الرصيد تواصل مع إدارة نظامي.
              </p>
            )}

            <p className="text-xs text-white/60 leading-relaxed border-t border-white/10 pt-4">
              {/* l19: the gateway is live (Moyasar); what is still true is that this balance is not spent at checkout.
                  l26 (owner 4 Dec): the top-up sentence only while the card is drawn below it. Otherwise no
                  pointer at all: no pack this account can buy is drawn anywhere it could be sent (controller ruling). */}
              الرصيد محفوظ على حسابك، ولا يُخصم منه بعد في صفحة الدفع.
              {topup.state === "shown" && <> {WALLET_TOPUP_BELOW_AR}</>}
            </p>
          </div>
        </motion.div>

        {/* ── Honest note on what the balance can and cannot do ── */}
        <motion.div custom={1} variants={fadeUp} initial="hidden" animate="visible"
          className={`flex items-start gap-3 rounded-2xl border p-4 ${
            isDark ? "bg-amber-950/30 border-amber-700/20" : "bg-amber-50 border-amber-200"
          }`}
        >
          <Info size={18} weight="fill" className="text-amber-500 mt-0.5 shrink-0" />
          <div className={`text-sm leading-relaxed ${isDark ? "text-amber-300" : "text-amber-800"}`}>
            {/*
              Only the balance is described here. The coupons clause that
              followed it («أمّا الكوبونات فهي عروض عامة…») described a list
              the route has not filled since P7; the «أكواد وعروض» tab now
              holds the code box that really activates a code (C-23).
            */}
            <p>
              <strong>متى أستطيع استخدام الرصيد؟</strong> لا تخصم صفحة الدفع في المنصة من هذا الرصيد بعد؛
              رصيدك يبقى مسجّلاً على حسابك وسيُتاح استخدامه فور ربطه بالدفع. طلباتك القانونية حتى ذلك الحين
              تُنسَّق مع فريق نظامي مباشرة.
            </p>
            <Link
              href="/dashboard/client/services"
              className={`mt-3 inline-flex items-center gap-1.5 text-[13px] font-bold ${
                isDark ? "text-amber-200 hover:text-amber-100" : "text-amber-900 hover:text-amber-700"
              }`}
            >
              تصفّح الخدمات القانونية
              <ArrowUpRight size={14} weight="bold" />
            </Link>
          </div>
        </motion.div>

        {/* ── C-07 (audit 2026-12-10): the points balance the packs below fill ── */}
        <WalletPointsCard isDark={isDark} refreshKey={redeemRound} />

        {/* ── ق٢٦-٦ (l19): the individual's point packs (100 / 250) ── */}
        <IndividualTopupCard isDark={isDark} topup={topup} />

        {/* ── Tabs ── */}
        <div className="flex gap-1 rounded-2xl border border-zinc-200/40 bg-white p-1.5 dark:border-white/10 dark:bg-zinc-900 flex-wrap">
          {tabs.map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-all ${
                  activeTab === tab.id
                    ? "bg-[#0B3D2E] text-white shadow-sm"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                <Icon size={14} weight={activeTab === tab.id ? "fill" : "regular"} />
                {tab.labelAr}
              </button>
            );
          })}
        </div>

        {/* ── Tab Content ── */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >

            {/* ── Overview ── */}
            {activeTab === "overview" && (
              <div className="space-y-4">
                {/*
                  Balance breakdown — only the two figures the route actually
                  computes. It used to carry three more rows («مكتسب من
                  الإحالات», «مُستخدم على خدمات سابقة», «رصيد معلق») whose
                  amounts came off the absent `stats` object, so all three
                  printed «—» beside a «(قريباً)» label for every client,
                  forever. A row that can never carry a number is not a row.
                  Underneath them sat a card offering «٥٠ ر.س لكل صديق ينضم» —
                  a reward nobody has approved, for a referral programme that
                  records nothing (see ../referral/page.tsx). Both are gone.
                */}
                <div className={`${card} p-5`}>
                  <h3 className={`font-bold text-sm mb-4 ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                    تفاصيل الرصيد
                  </h3>
                  <div className="space-y-3">
                    <div className={`flex items-center gap-3 rounded-xl p-3 ${isDark ? "bg-emerald-900/20" : "bg-emerald-50"}`}>
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0">
                        <Wallet size={16} weight="duotone" className="text-emerald-500" />
                      </div>
                      <p className={`flex-1 text-sm ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>الرصيد المتاح</p>
                      <span className="font-bold text-sm font-mono text-emerald-500">
                        {balanceKnown ? `${toArDigits(walletBalance)} ر.س` : "—"}
                      </span>
                    </div>

                    {/* Shown only when there is something pending. `pending` is
                        its own `wallet_transactions.kind`, so this figure is
                        read off real rows exactly like the balance is. */}
                    {balanceKnown && pendingBalance > 0 && (
                      <div className={`flex items-center gap-3 rounded-xl p-3 ${isDark ? "bg-amber-900/20" : "bg-amber-50"}`}>
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0">
                          <Clock size={16} weight="duotone" className="text-amber-400" />
                        </div>
                        <p className={`flex-1 text-sm ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                          رصيد معلّق — لم يُفرج عنه بعد
                        </p>
                        <span className="font-bold text-sm font-mono text-amber-400">
                          {toArDigits(pendingBalance)} ر.س
                        </span>
                      </div>
                    )}
                  </div>

                  <p className={`mt-4 pt-4 border-t text-[12px] leading-relaxed ${
                    isDark ? "border-white/10 text-zinc-500" : "border-zinc-100 text-zinc-500"
                  }`}>
                    {/* «كل حركة مسجّلة في سجل المعاملات» صحيحة في التسجيل
                        وموهِمة في العرض: التبويب يعرض أحدث ٥٠ فقط. تُصحَّح
                        الجملة عند الاقتطاع وحده حتى لا تحمل كل محفظة صغيرة
                        تحفّظاً لا ينطبق عليها. */}
                    يُضاف الرصيد إلى حسابك من إدارة نظامي. كل حركة عليه مسجّلة في «سجل المعاملات»
                    {transactionsTruncated && transactionsTotal !== null
                      ? `، ويُعرض منها أحدث ${toArDigits(liveTransactions.length)} من ${toArDigits(transactionsTotal)}.`
                      : "."}
                  </p>
                </div>
              </div>
            )}

            {/* ── Codes and offers (C-23, audit 2026-12-10) ──
                The coupons list this tab used to draw could only ever be
                empty: /api/v1/wallet sends `coupons: []`. What a client can
                really do with a code is activate it here, through the same
                box as /dashboard/billing; the live offers have their own
                page, filtered for the account by the server. */}
            {activeTab === "codes" && (
              <div className="space-y-3">
                <RedeemCodeBox onRedeemed={() => setRedeemRound((n) => n + 1)} />
                <Link
                  href="/dashboard/offers"
                  className={`${card} flex items-center justify-between gap-3 p-4 text-sm font-bold transition-colors ${
                    isDark ? "text-zinc-200 hover:text-white" : "text-zinc-700 hover:text-[#0B3D2E]"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Tag size={16} weight="duotone" className="text-emerald-500" />
                    العروض الحالية على المنصة
                  </span>
                  <ArrowUpRight size={14} weight="bold" />
                </Link>
              </div>
            )}

            {/* ── History ── */}
            {activeTab === "history" && (
              <div className={`${card} overflow-hidden`}>
                <div className={`px-5 py-4 border-b ${isDark ? "border-white/[0.06]" : "border-zinc-100"}`}>
                  <h3 className={`font-bold text-sm ${isDark ? "text-zinc-200" : "text-zinc-700"}`}>
                    سجل معاملات المحفظة
                  </h3>
                  {/*
                    الجملة مكتوبة هنا ولم تُؤخذ من truncationNoticeAr() في
                    src/lib/services/listRead.ts: خاتمتها «استخدم البحث للوصول
                    إلى الباقي»، ولا يوجد في هذه الصفحة مربع بحث أصلاً — لا في
                    هذا التبويب ولا في غيره. فلا وجهة تُذكر: يُقال العدد ويُقال
                    إن الأقدم غير معروضة، ويُسكت.

                    وأرقامها بـ toArDigits المحلية في هذه الصفحة، وهي نفس
                    الدالة التي يُطبع بها الرصيد فوق، لا بـ toLocaleString التي
                    تستخدمها الدالة المشتركة — حتى لا تختلف أرقام التنبيه عن
                    أرقام الشاشة التي يصفها.
                  */}
                  {transactionsTruncated && transactionsTotal !== null && (
                    <p className={`mt-1.5 text-[11px] leading-relaxed ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                      يُعرض أحدث {toArDigits(liveTransactions.length)} حركة من {toArDigits(transactionsTotal)} —
                      الحركات الأقدم غير معروضة على هذه الشاشة.
                    </p>
                  )}
                </div>
                <div className="divide-y divide-dashed divide-zinc-100 dark:divide-white/[0.05]">
                  {(walletLoading && !isSupabaseMode ? transactions : liveTransactions).length === 0 ? (
                    <div className={`text-center text-sm py-10 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                      {walletLoading ? "جارٍ التحميل…" : "لا توجد معاملات بعد."}
                    </div>
                  ) : null}
                  {(walletLoading && !isSupabaseMode ? transactions : liveTransactions).map((tx, i) => (
                    <motion.div
                      key={tx.id}
                      custom={i}
                      variants={fadeUp}
                      initial="hidden"
                      animate="visible"
                      className={`flex items-center gap-3 px-5 py-3.5 transition-colors ${
                        isDark ? "hover:bg-white/[0.02]" : "hover:bg-zinc-50"
                      }`}
                    >
                      {/* Icon */}
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${
                        tx.type === "credit"
                          ? isDark ? "bg-emerald-900/30" : "bg-emerald-50"
                          : tx.type === "debit"
                          ? isDark ? "bg-red-900/20" : "bg-red-50"
                          : isDark ? "bg-amber-900/20" : "bg-amber-50"
                      }`}>
                        {tx.type === "credit" ? (
                          <ArrowDown size={15} weight="bold" className="text-emerald-500" />
                        ) : tx.type === "debit" ? (
                          <ArrowUp size={15} weight="bold" className="text-red-400" />
                        ) : (
                          <Clock size={15} weight="duotone" className="text-amber-400" />
                        )}
                      </div>

                      {/* Description */}
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-medium truncate ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                          {tx.descAr}
                        </p>
                        <p className={`text-xs ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>
                          {tx.date}
                        </p>
                      </div>

                      {/* Amount */}
                      <span className={`font-bold text-sm font-mono flex-shrink-0 ${
                        tx.type === "credit"
                          ? "text-emerald-500"
                          : tx.type === "debit"
                          ? "text-red-400"
                          : "text-amber-400"
                      }`}>
                        {tx.amountAr}
                      </span>
                    </motion.div>
                  ))}
                </div>
              </div>
            )}

          </motion.div>
        </AnimatePresence>

      </div>
    </div>
  );
}
