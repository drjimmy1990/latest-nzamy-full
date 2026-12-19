"use client";

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import LimitRefusalLink from "@/components/limits/LimitRefusalLink";
import { motion, AnimatePresence } from "framer-motion";
import {
  Receipt, CheckCircle, Clock, Warning, Plus, MagnifyingGlass,
  ChartLine, Wallet, TrendUp, ChartBar, Scales, ArrowClockwise,
  X, Coins, FileText, CalendarBlank, Bank
} from "@phosphor-icons/react";
import { usePathname } from "next/navigation";
import { useTheme } from "@/components/ThemeProvider";
import confetti from "canvas-confetti";

import { type FinanceTab, type InvoiceStatus, type FeeType, type Period, STATUS_CFG } from "@/constants/lawyerFinanceData";
import { apiGet, apiMutate, ApiTimeoutError, isSupabaseMode } from "@/lib/services/api";
import { usePaymentsStatus } from "@/hooks/usePaymentsStatus";
import { AreaBarChart, DonutChart } from "@/components/dashboard/lawyer/FinanceCharts";
import { groupInvoices, lastMonthsBuckets, remainderOf } from "./chartBuckets";
import { createLawyerClient, type LawyerClient } from "@/lib/services/lawyerClientsService";
import { useWorkSpace } from "@/hooks/useWorkSpace";
import {
  clientOptionValue, clientOptionLabel, parseClientOptionValue, orderPickable, ensureClientCard,
  type PickableClient,
} from "@/lib/services/clientPickOptions";
import { getContracts, getContract, type Contract } from "@/lib/services/contractsService";
import { getLawyerCaseOptions } from "@/lib/services/casesService";
import { caseSearchNote, caseSearchTerm, withSelectedCase } from "@/lib/services/casesServicePicker";
import { listFromApi, type ApiListResponse } from "@/lib/services/listRead";
import { readInvoiceIntent, initialInvoiceAmount, INVOICE_PAGE } from "@/lib/services/invoiceFromContract";
// N01-11..14 (owner 17-Nov, Q484): VAT, print on the letterhead, send, void.
import {
  useIssuerVat, IssuerVatCard, VatPreview, InvoiceVatLine, InvoiceRowActions,
  InvoicePrintDocument, VoidedInvoicesList, type FinanceInvoice,
} from "./_components/invoiceTools";
import { LedgerTabBody } from "@/components/dashboard/financeLedger/FinanceLedgerTabs";
import { statementReference } from "@/lib/finance/invoiceMessage";
import { invoiceMatchesSearch, vatIncludedRiyals } from "@/lib/finance/financePageRules";
import { manualStatementAmounts } from "@/lib/finance/statementVatPreview";
import { latinAmountInput } from "@/lib/forms/latinDigits";

/** Owner ٤٣٠: the label every fee statement carries (not a ZATCA e-invoice). DB/API names stay «invoice». */
const FEE_STATEMENT_LABEL = "بيان أتعاب — ليست فاتورة ضريبية إلكترونية";

// ── تحصيل الفاتورة ──
// تحصيل المكتب من موكليه لا يمرّ عبر بوابة دفع: قيد يدوي لمبلغ استُلم نقداً أو بتحويل بنكي.
type CollectMethod = "cash" | "bank_transfer";

const COLLECT_METHODS = [
  { key: "cash" as CollectMethod,          label: "نقداً",        icon: Coins, hint: "استلمت المبلغ نقداً من العميل" },
  { key: "bank_transfer" as CollectMethod, label: "تحويل بنكي", icon: Bank,  hint: "وصل المبلغ إلى حساب المكتب البنكي" },
] as const;

/**
 * PATCH /api/v1/lawyer/finance لا يقبل إلا صف دفع حالته `requires_payment`،
 * وهي الحالة التي تُعرض هنا «معلقة» أو «مسدّدة جزئياً». أما «مسدّدة كاملاً»
 * فقد حُصّلت، و«متأخرة» تعني failed في قاعدة البيانات ويردّها الخادم بـ 409.
 */
const isCollectable = (inv: any) =>
  (inv?.status === "pending" || inv?.status === "partial") &&
  (Number(inv?.paidAmount) || 0) < (Number(inv?.totalFee) || 0);

/** رسائل الخادم إنجليزية — نعرضها للمحامي بالعربية. */
const COLLECT_ERROR_AR: Record<string, string> = {
  "Invoice not found": "لم يُعثر على بيان الأتعاب هذا — قد يكون حُذف.",
  "Forbidden": "لا تملك صلاحية تحصيل بيان الأتعاب هذا.",
  "Invoice is not collectable": "بيان الأتعاب هذا لم يعد قابلاً للتحصيل — قد يكون حُصّل بالفعل. حدّث الصفحة.",
  "paymentId required": "تعذّر تحديد بيان الأتعاب المطلوب.",
  "method must be cash or bank_transfer": "طريقة التحصيل غير صالحة.",
  "amountHalalas must be a whole number of halalas greater than 0":
    "أدخل مبلغاً صحيحاً أكبر من صفر، بخانتين عشريتين على الأكثر.",
};

/**
 * مهلة انتظار الكتابة والقراءة (CODE-F23). انتهاء المهلة لا يعني الفشل: قد
 * تكون الكتابة نُفِّذت في الخادم. لا تُعاد الكتابة تلقائياً أبداً — يعيدها
 * المحامي بالضغط، بالمفتاح نفسه، فلا تُسجَّل مرتين.
 */
const WRITE_TIMEOUT_MS = 20_000;
const READ_TIMEOUT_MS = 15_000;
const COLLECT_UNCERTAIN_AR =
  "لم يصل رد الخادم، فلا نعرف إن كانت الدفعة قد سُجّلت. أعدنا قراءة الأرقام من الخادم — إن لم تظهر الدفعة فاضغط «تسجيل» مرة أخرى: النموذج نفسه لا يُسجَّل مرتين.";
const CREATE_UNCERTAIN_AR =
  "لم يصل رد الخادم، فلا نعرف إن كان بيان الأتعاب قد صدر. أعدنا قراءة القائمة من الخادم — إن لم تظهر فاضغط «حفظ» مرة أخرى: النموذج نفسه لا يُصدر بيانَين.";
/** الرسالة الإنجليزية الوحيدة الباقية من إصدار الفاتورة؛ البقية يكتبها الخادم بالعربية. */
const CREATE_ERROR_AR: Record<string, string> = {
  Forbidden: "هذا الموكّل أو هذه القضية ليست في ملفاتك، فلم يصدر بيان الأتعاب.",
};
const hasArabic = (text: string) => /[\u0600-\u06FF]/.test(text);

// أسماء الشهور الميلادية وتسميات المحور: chartBuckets.ts (GREGORIAN_MONTHS_AR).

/**
 * تصنيف حركة المحفظة. العمود `amount` في wallet_transactions بلا إشارة،
 * والاتجاه يعيش في `kind` — ونفس القراءة مطبقة في /api/v1/wallet
 * (credit = دخول، وما عداه من debit/reversal = خروج، و pending محجوز).
 */
const WALLET_KIND_CFG: Record<string, { label: string; sign: string; color: string; bg: string }> = {
  credit:   { label: "إيداع",      sign: "+", color: "text-emerald-500", bg: "bg-emerald-500/10" },
  debit:    { label: "خصم",        sign: "−", color: "text-red-500",     bg: "bg-red-500/10"     },
  reversal: { label: "عكس قيد",   sign: "−", color: "text-orange-500",  bg: "bg-orange-500/10"  },
  pending:  { label: "معلّق",      sign: "",  color: "text-amber-500",   bg: "bg-amber-500/10"   },
};

/** مفتاح عدم التكرار لنموذج تحصيل واحد (يُولَّد عند فتحه). */
const newCollectKey = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/**
 * بطاقة «لا توجد بيانات» — تُعرض فقط بعد قراءة ناجحة، فهي تقول «لا يوجد»
 * لا «تعذّرت القراءة». حالة الخطأ لها بطاقتها المستقلة مع زر إعادة المحاولة.
 */
function EmptyCard({ text, cardCls }: { text: string; cardCls: string }) {
  return (
    <div className={`${cardCls} p-12 text-center text-slate-400 dark:text-zinc-500 text-xs font-semibold leading-relaxed`}>
      {text}
    </div>
  );
}


/** صفوف القراءتين التي يعرض منها نموذج الإصدار الموكّل وقضاياه (CODE-F21). */
type CrmClientRow = {
  id?: unknown; name?: unknown; clientType?: string | null; source?: string; clientUserId?: string | null;
  phone?: string | null; commercialRegisterNo?: string | null; unifiedNumber700?: string | null;
};
/** N01-8 / N01-10: a contract the fee statement can bill. */
type ContractOption = { id: string; title: string; lawyerClientId: string | null; valueSar: number | null };
type CaseRow = { id?: unknown; title?: unknown; type?: string; metadata?: Record<string, unknown> | null };
type FinanceRead = {
  invoices?: any[];
  invoicesTotal?: number | null;
  /** N01-14: voided statements — their own list, never in `invoices` or a total. */
  voidedInvoices?: FinanceInvoice[];
  voidedInvoicesTotal?: number | null;
  walletTransactions?: any[];
  walletTransactionsTotal?: number | null;
};

export default function FinancePage() {
  const { isDark } = useTheme();
  // File 15 row 49 (l9): the firm's «الأتعاب» (/dashboard/firm/fees) renders
  // this page — the routes already serve lawyer and firm — so its own address
  // and the statement link follow the dashboard it is opened in.
  const firmView = usePathname()?.startsWith("/dashboard/firm/") === true;
  const { spaceScope } = useWorkSpace();
  const invoicePage = firmView ? "/dashboard/firm/fees" : INVOICE_PAGE;
  const statementHref = firmView ? "/dashboard/firm/finance/statement" : `${INVOICE_PAGE}/statement`;
  const payments = usePaymentsStatus();
  const [activeTab, setActiveTab] = useState<FinanceTab>("overview");
  const [period,    setPeriod]    = useState<Period>("monthly");
  const [filter,    setFilter]    = useState<InvoiceStatus | "all">("all");
  const [search,    setSearch]    = useState("");

  // الحالات التفاعلية للبيانات الحية
  const [invoices, setInvoices] = useState<any[]>([]);
  const [walletTxns, setWalletTxns] = useState<any[]>([]);
  /**
   * العدد الحقيقي للصفوف في قاعدة البيانات، أو null إن لم يُرسله الخادم.
   *
   * عدّادان منفصلان لأن القائمتين قراءتان مستقلتان لجدولين مختلفين، ولكلٍّ
   * سقفها الخاص (MAX_ROWS في الخادم): يمكن أن تُقتطع الفواتير وحدها أو حركات
   * المحفظة وحدها. عدّاد واحد كان سيضع عدد الفواتير فوق قائمة المحفظة.
   */
  const [invoicesTotal, setInvoicesTotal] = useState<number | null>(null);
  const [walletTotal, setWalletTotal] = useState<number | null>(null);
  // N01-14: voided statements, kept apart from `invoices` (every total sums that array).
  const [voidedInvoices, setVoidedInvoices] = useState<FinanceInvoice[]>([]);
  const [voidedTotal, setVoidedTotal] = useState<number | null>(null);
  // N01-11: the issuer and its VAT state (the SQL's answer); N01-12: the statement being printed.
  const { issuer, reload: reloadIssuer } = useIssuerVat();
  const [printTarget, setPrintTarget] = useState<FinanceInvoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  /**
   * ثلاث حالات مفصولة: جارٍ التحميل / تعذّرت القراءة / لا توجد بيانات فعلاً.
   *
   * كانت القراءة الفاشلة تُبتلع في ثلاث طبقات (الخادم يردّ 200 بأصفار، و
   * `.catch` هنا يتجاهل الخطأ، و`loading` معلن ولا يُعرض)، فيقرأ المحامي «لا
   * توجد فواتير» و«٠ ﷼» أثناء عطل في قاعدة البيانات ويظنّ أنه لم يُصدر شيئاً.
   */
  const loadFinance = useCallback(() => {
    // isSupabaseMode ثابت على مستوى الوحدة، فهذا الفرع يُحذف من حزمة الإنتاج.
    if (!isSupabaseMode) { setLoading(false); return; }
    setLoading(true);
    setLoadError(null);
    apiGet<FinanceRead>("/api/v1/lawyer/finance")
      .then((data) => {
        // إسناد غير مشروط: الشرط القديم `if (data.invoices?.length)` كان يُبقي
        // القائمة السابقة معروضة حين يردّ الخادم قائمة فارغة عن حق.
        setInvoices(Array.isArray(data?.invoices) ? data.invoices : []);
        setWalletTxns(Array.isArray(data?.walletTransactions) ? data.walletTransactions : []);
        // رقمٌ فقط يُقبل كرقم. الغياب يبقى null فلا يظهر التنبيه أصلاً — ولا
        // يُملأ العدد من طول القائمة المعروضة، فذلك يجعل كل قراءة مقتطعة تبدو
        // كاملة وهو عين العيب الذي يُغلق هنا.
        setInvoicesTotal(typeof data?.invoicesTotal === "number" ? data.invoicesTotal : null);
        setWalletTotal(
          typeof data?.walletTransactionsTotal === "number" ? data.walletTransactionsTotal : null,
        );
        setVoidedInvoices(Array.isArray(data?.voidedInvoices) ? data.voidedInvoices : []);
        setVoidedTotal(typeof data?.voidedInvoicesTotal === "number" ? data.voidedInvoicesTotal : null);
        setLoading(false);
      })
      .catch((err: any) => {
        console.error("[finance] load failed:", err);
        setLoadError("تعذّرت قراءة بياناتك المالية من الخادم، فلا تُعرض أي أرقام على هذه الشاشة. هذا عطل في القراءة وليس معناه أنك لم تُصدر بيانات أتعاب — أعد المحاولة.");
        // القراءة فشلت فلا عدد معلوماً: تُمسح الأعداد كما تبقى القوائم فارغة،
        // حتى لا يبقى «من ٧٤٠» من قراءة سابقة معلّقاً فوق شاشة لا تعرض شيئاً.
        setInvoicesTotal(null);
        setWalletTotal(null);
        setLoading(false);
      });
  }, []);

  useEffect(() => { loadFinance(); }, [loadFinance]);

  /**
   * قراءة صامتة لا تُفرغ الشاشة: للملخص الحديث عند فتح نموذج التحصيل (UX04)،
   * وبعد كتابة رُفضت أو انقطع ردّها. فشلها لا يمسح ما هو معروض.
   */
  const refreshSilently = useCallback(async (): Promise<boolean> => {
    if (!isSupabaseMode) return true;
    try {
      const data = await apiGet<FinanceRead>("/api/v1/lawyer/finance", undefined, { timeoutMs: READ_TIMEOUT_MS });
      setInvoices(Array.isArray(data?.invoices) ? data.invoices : []);
      setWalletTxns(Array.isArray(data?.walletTransactions) ? data.walletTransactions : []);
      setInvoicesTotal(typeof data?.invoicesTotal === "number" ? data.invoicesTotal : null);
      setWalletTotal(
        typeof data?.walletTransactionsTotal === "number" ? data.walletTransactionsTotal : null,
      );
      setVoidedInvoices(Array.isArray(data?.voidedInvoices) ? data.voidedInvoices : []);
      setVoidedTotal(typeof data?.voidedInvoicesTotal === "number" ? data.voidedInvoicesTotal : null);
      return true;
    } catch (err) {
      console.error("[finance] silent refresh failed:", err);
      return false;
    }
  }, []);

  // حالات النوافذ المنبثقة
  const [isInvoiceModalOpen, setIsInvoiceModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // نموذج الفاتورة الجديدة
  const [newInvClient, setNewInvClient] = useState("");
  const [newInvDesc, setNewInvDesc] = useState("");
  const [newInvFee, setNewInvFee] = useState("");
  // Rule ح٢: what the office paid in the client's own name; owed, and outside the VAT.
  const [newInvOnBehalf, setNewInvOnBehalf] = useState("");
  const [newInvType, setNewInvType] = useState<FeeType>("full");
  const [newInvCase, setNewInvCase] = useState("");
  const [invoiceError, setInvoiceError] = useState<string | null>(null);
  // مفتاح عدم التكرار لنموذج الإصدار (CODE-F22). يبقى بعد انقطاع الرد حتى لا
  // تُصدر إعادة الضغط فاتورة ثانية، ويتجدد مع كل نموذج جديد.
  const [createKey, setCreateKey] = useState("");
  const [createUncertain, setCreateUncertain] = useState(false);
  // الربط بالمعرّفات (CODE-F21): بطاقة الموكّل من الدليل وقضيته. نوع العميل
  // يأتي من البطاقة، أو يحدده المحامي صراحةً — لا «شركة» افتراضية.
  // N01-2 / N01-8: cards AND platform accounts with no card yet (a picked
  // platform account gets its card filed first — ensureClientCard).
  const [crmClients, setCrmClients] = useState<PickableClient[] | null>(null);
  const [clientPickBusy, setClientPickBusy] = useState(false);
  // N01-8 / N01-10: the contract this statement bills (optional).
  const [crmContracts, setCrmContracts] = useState<ContractOption[] | null>(null);
  // A-56: the contract list is bounded too. When it came back cut, picking a
  // client reads all of that client's contracts, and a search box asks the
  // server by title (`q`) — so a contract with no client card is reachable.
  const [contractsCut, setContractsCut] = useState(false);
  const [contractQuery, setContractQuery] = useState("");
  const [contractResults, setContractResults] = useState<string[] | null>(null);
  const [contractResultCut, setContractResultCut] = useState(false);
  const [contractsSearching, setContractsSearching] = useState(false);
  const contractSearchFor = useRef("");
  // A-56: a failed search (or a failed read of one client's contracts) is said
  // under its own box, with a retry that asks the same thing again.
  const [searchFailed, setSearchFailed] = useState<{ cases?: boolean; contracts?: boolean; clientContracts?: boolean }>({});
  const contractSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [newInvContractId, setNewInvContractId] = useState("");
  const [newInvClientId, setNewInvClientId] = useState("");
  const [newInvClientType, setNewInvClientType] = useState<"" | "individual" | "company">("");
  const [clientCases, setClientCases] = useState<Array<{ id: string; title: string }>>([]);
  const [newInvCaseId, setNewInvCaseId] = useState("");
  // A-56: the case list is bounded (latest 100). A search box asks the server
  // for any other case (`q`); a picked case keeps its title even when a later
  // search does not return it (caseTitles).
  const [caseQuery, setCaseQuery] = useState("");
  const [caseResultCut, setCaseResultCut] = useState(false);
  const [casesSearching, setCasesSearching] = useState(false);
  const [caseTitles, setCaseTitles] = useState<Record<string, string>>({});
  const caseSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A-24: a read behind the issue form that failed — said in the form with a
  // retry. The list stays unread (null), so the retry or the next open reads
  // it again instead of keeping an empty picker that looks like "no clients".
  const [pickerFailed, setPickerFailed] = useState<{ clients?: boolean; contracts?: boolean; cases?: boolean }>({});

  // نافذة تسجيل التحصيل (نقداً أو تحويل بنكي) — الفاتورة المستهدفة وحالتها
  const [collectTarget, setCollectTarget] = useState<any | null>(null);
  // لا طريقة مختارة مسبقاً (UX04): يختار المحامي نقداً أو تحويلاً بنفسه.
  const [collectMethod, setCollectMethod] = useState<CollectMethod | null>(null);
  const [collectAmount, setCollectAmount] = useState("");
  const [collectError, setCollectError] = useState<string | null>(null);
  const [isCollecting, setIsCollecting] = useState(false);
  // مفتاح يُولَّد مرة واحدة عند فتح النموذج: إعادة إرسال النموذج نفسه (نقرة
  // مزدوجة، انقطاع شبكة) تُسجَّل دفعةً واحدة لا دفعتين.
  const [collectKey, setCollectKey] = useState("");
  // لا يُفعَّل زر التسجيل قبل أن تصل قراءة حديثة من الخادم (UX04).
  const [collectFresh, setCollectFresh] = useState(false);

  // النموذج المفتوح يقرأ الفاتورة من القائمة الحالية لا من نسخة وقت فتحه: بعد
  // رفضٍ تُعاد فيه قراءة الخادم يعرض المحصّل والمتبقي الجديدين — وإلا بقي يعرض
  // القديم ويُرفض مرة أخرى.
  const liveCollectTarget = collectTarget
    ? invoices.find((x) => x.id === collectTarget.id) ?? collectTarget
    : null;

  const cardCls = isDark
    ? "rounded-[2rem] border border-white/[0.06] bg-zinc-900/60 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    : "rounded-[2rem] border border-slate-200/50 bg-white shadow-[0_20px_40px_-15px_rgba(0,0,0,0.04)]";

  // ── حساب المجاميع الحية ──
  // كل هذه المبالغ من نفس النوع (ريالات من إجمالي المفوتر)، ومجموع
  // المحصّل + المتبقيات الثلاثة = إجمالي الأتعاب. كان الرسم الدائري قبل ذلك
  // يخلط أتعاباً كاملة مع «متبقي» الفواتير الجزئية في مقام واحد، فيعلن نسبة
  // تحصيل تخالف بطاقة المؤشر التي تبعد عنها عشرين بكسلاً.
  const totalAll         = useMemo(() => invoices.reduce((s, b) => s + (Number(b.totalFee) || 0), 0), [invoices]);
  // A-23: totalFee is what the client owes, VAT included where the statement
  // carries it; this is that VAT, from each statement's own snapshot.
  const vatIncluded = useMemo(() => vatIncludedRiyals(invoices), [invoices]);
  const totalCollected   = useMemo(() => invoices.reduce((s, b) => s + (Number(b.paidAmount) || 0), 0), [invoices]);
  const pendingRemainder = useMemo(() => invoices.filter(i => i.status === "pending").reduce((s, b) => s + remainderOf(b), 0), [invoices]);
  const partialRemainder = useMemo(() => invoices.filter(i => i.status === "partial").reduce((s, b) => s + remainderOf(b), 0), [invoices]);
  const overdueRemainder = useMemo(() => invoices.filter(i => i.status === "overdue").reduce((s, b) => s + remainderOf(b), 0), [invoices]);
  const collectedPct     = totalAll > 0 ? Math.round((totalCollected / totalAll) * 100) : 0;

  const feeSegments = useMemo(() => [
    { label: "محصّل",                 value: totalCollected,   color: "#10b981" },
    { label: "متبقٍ (جزئية)",         value: partialRemainder, color: "#3b82f6" },
    { label: "متبقٍ (معلقة)",         value: pendingRemainder, color: "#f59e0b" },
    { label: "متبقٍ (متأخرة)",        value: overdueRemainder, color: "#ef4444" },
  ], [totalCollected, partialRemainder, pendingRemainder, overdueRemainder]);

  // ── بيانات الرسم البياني الحية (فترات مشتقة من تواريخ الفواتير) ──
  // N07-64: ستة أشهر متتالية دائماً (الشهر الخالي = ٠) تنتهي بالشهر الحالي.
  // الساعة ساعة المتصفح: الفواتير تُقرأ في المتصفح، فعرض الخادم يأخذ مسار القائمة الفارغة.
  const monthlyData = useMemo(() => lastMonthsBuckets(invoices, 6, new Date()), [invoices]);

  const quarterlyData = useMemo(() => groupInvoices(invoices, (inv) => {
    const y = Number(inv.year); const q = Number(inv.quarter);
    if (!Number.isFinite(y) || !Number.isFinite(q) || q < 1 || q > 4) return null;
    return { key: `${y}-Q${q}`, sort: y * 4 + q, label: `الربع ${q} — ${y}` };
  }, 4), [invoices]);

  const annualData = useMemo(() => groupInvoices(invoices, (inv) => {
    const y = Number(inv.year);
    if (!Number.isFinite(y)) return null;
    return { key: `${y}`, sort: y, label: `عام ${y}` };
  }, 5), [invoices]);

  const chartData = period === "quarterly" ? quarterlyData : period === "annual" ? annualData : monthlyData;
  const chartScopeLabel =
    period === "quarterly" ? "آخر أربعة أرباع فيها بيانات أتعاب"
    : period === "annual"  ? "آخر خمس سنوات فيها بيانات أتعاب"
    : "آخر ستة أشهر";

  // ── تصفية الفواتير ──
  // الترتيب بـ createdAt لا بـ id: معرّف الفاتورة UUID عشوائي، وترتيب القائمة
  // به كان يعني أن «أحدث فاتورة» في أعلى الشاشة اختيار عشوائي.
  const filteredInvoices = useMemo(() =>
    invoices.filter(inv => {
      const ms = filter === "all" || inv.status === filter;
      // A-54: also the reference the client receives, in any letter case.
      const mq = invoiceMatchesSearch(inv, search);
      return ms && mq;
    }).sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))),
  [invoices, filter, search]);

  // ── معالجة إضافة فاتورة جديدة ──
  // ── فتح نموذج الإصدار ──
  const openInvoiceModal = () => {
    setInvoiceError(null);
    // بعد انقطاع رد يبقى المفتاح نفسه؛ وإلا نموذج جديد بمفتاح جديد.
    if (!createUncertain || !createKey) setCreateKey(newCollectKey());
    setIsInvoiceModalOpen(true);
    loadPickers();
    // N01-8: القضايا تُعرض حتى قبل اختيار موكّل.
    if (isSupabaseMode && !newInvClientId && clientCases.length === 0 && caseQuery === "") loadCases("");
  };

  // ── A-24: قراءات النموذج (الموكلون والعقود) — الفشل يُقال ولا يُعرض فراغاً ──
  const loadPickers = () => {
    if (isSupabaseMode && crmClients === null) {
      setPickerFailed((f) => ({ ...f, clients: false }));
      apiGet<{ data?: CrmClientRow[] }>("/api/v1/lawyer/clients", undefined, { timeoutMs: READ_TIMEOUT_MS })
        .then((res) =>
          setCrmClients(
            // N01-2: صفوف «حساب منصة» تُعرض أيضاً؛ اختيار أحدها يُنشئ بطاقته أولاً.
            orderPickable(
              (res?.data ?? [])
                .filter((c) => c?.source === "card" || c?.source === "profile")
                .map((c): PickableClient => ({
                  id: String(c.id),
                  source: c.source === "profile" ? "profile" : "card",
                  clientUserId: c.clientUserId ?? null,
                  clientType: c.clientType === "company" ? "company" : c.clientType === "individual" ? "individual" : null,
                  name: String(c.name ?? ""),
                  phone: c.phone ?? null,
                  commercialRegisterNo: c.commercialRegisterNo ?? null,
                  unifiedNumber700: c.unifiedNumber700 ?? null,
                })),
            ),
          ),
        )
        .catch((err) => {
          console.error("[finance] CRM clients read failed:", err);
          setPickerFailed((f) => ({ ...f, clients: true }));
        });
    }
    if (isSupabaseMode && crmContracts === null) {
      setPickerFailed((f) => ({ ...f, contracts: false }));
      getContracts({ limit: 200 })
        .then((read) => {
          if (!read.ok) {
            setPickerFailed((f) => ({ ...f, contracts: true }));
            return;
          }
          const listed: ContractOption[] = read.items.map((k) => ({ id: k.id, title: k.title || "عقد بدون عنوان", lawyerClientId: k.lawyerClientId, valueSar: k.valueSar }));
          // A contract already put here (opened from «إصدار بيان أتعاب») stays.
          setCrmContracts((prev) => [...listed, ...(prev ?? []).filter((p) => !listed.some((k) => k.id === p.id))]);
          setContractsCut(read.truncated);
          if (read.truncated && newInvClientId) loadClientContracts(newInvClientId);
        })
        .catch((err) => {
          console.error("[finance] contracts read failed:", err);
          setPickerFailed((f) => ({ ...f, contracts: true }));
        });
    }
  };

  // A-56: one client card's contracts, read whole (the route filters by the
  // card), merged into the list — used when the full list came back cut.
  const loadClientContracts = (clientId: string) => {
    if (!isSupabaseMode || !clientId) return;
    setSearchFailed((f) => ({ ...f, clientContracts: false }));
    void getContracts({ lawyerClientId: clientId, limit: 200 }).then((read) => {
      if (!read.ok) {
        setSearchFailed((f) => ({ ...f, clientContracts: true }));
        return;
      }
      const listed: ContractOption[] = read.items.map((k) => ({ id: k.id, title: k.title || "عقد بدون عنوان", lawyerClientId: k.lawyerClientId, valueSar: k.valueSar }));
      setCrmContracts((prev) => [...(prev ?? []), ...listed.filter((k) => !(prev ?? []).some((p) => p.id === k.id))]);
    });
  };

  const retryPickers = () => {
    const casesFailed = pickerFailed.cases === true;
    setPickerFailed({});
    loadPickers();
    if (casesFailed) loadCases(newInvClientId);
  };

  // ── قضايا المحامي (كلها، أو قضايا موكّل واحد) ──
  const casesFor = useRef("");
  const loadCases = (clientId: string) => {
    if (!isSupabaseMode) return;
    casesFor.current = clientId;
    setPickerFailed((f) => ({ ...f, cases: false }));
    apiGet<{ data?: CaseRow[]; degraded?: boolean }>(
      "/api/v1/service-requests",
      { receiver: "lawyer", ...(clientId ? { lawyer_client_id: clientId } : {}), limit: 100 },
      { timeoutMs: READ_TIMEOUT_MS },
    )
      .then((res) => {
        // a slower answer for another client never replaces the current list
        if (casesFor.current !== clientId) return;
        // R5-1 (A-24): on a database error the route answers 200 with
        // `degraded: true` and no rows — a failed read, said with a retry,
        // not an empty picker that looks like "no cases".
        if (res?.degraded) {
          setClientCases([]);
          setPickerFailed((f) => ({ ...f, cases: true }));
          return;
        }
        setClientCases(
          (res?.data ?? [])
            .filter((r) => {
              const m = r?.metadata ?? {};
              return r?.type === "service" && m.task !== true && m.client !== true && m.invoice !== true && m.hearing !== true;
            })
            .map((r) => ({ id: String(r.id), title: String(r.title ?? "") })),
        );
      })
      .catch((err) => {
        console.error("[finance] client cases read failed:", err);
        if (casesFor.current === clientId) {
          setClientCases([]);
          setPickerFailed((f) => ({ ...f, cases: true }));
        }
      });
  };

  // A-56: a case past the latest 100 — asked of the server by title, client
  // name or court (getLawyerCaseOptions, the case list's own rule). It shares
  // `casesFor` with loadCases, so whichever read was asked last fills the
  // list; a failed or degraded read is said under the box (searchFailed).
  const loadCaseSearch = (clientId: string, term: string) => {
    if (!isSupabaseMode) return;
    const key = `${clientId}\u0000${term}`;
    casesFor.current = key;
    setSearchFailed((f) => ({ ...f, cases: false }));
    setCasesSearching(true);
    void getLawyerCaseOptions({ lawyerClientId: clientId || undefined, q: term, timeoutMs: READ_TIMEOUT_MS }).then((read) => {
      if (casesFor.current !== key) return;
      setCasesSearching(false);
      if (!read.ok) {
        setClientCases([]);
        setSearchFailed((f) => ({ ...f, cases: true }));
        return;
      }
      setCaseTitles((prev) => ({ ...prev, ...Object.fromEntries(read.options.map((c) => [c.id, c.title])) }));
      setClientCases(read.options);
      setCaseResultCut(read.cut);
    });
  };

  // A-56: the case search box — debounced; an emptied box reads the list again.
  const searchCases = (q: string) => {
    setCaseQuery(q);
    if (caseSearchTimer.current) clearTimeout(caseSearchTimer.current);
    const term = caseSearchTerm(q);
    caseSearchTimer.current = setTimeout(() => {
      if (term) loadCaseSearch(newInvClientId, term);
      else {
        setCasesSearching(false);
        setSearchFailed((f) => ({ ...f, cases: false }));
        loadCases(newInvClientId);
      }
    }, term ? 300 : 0);
  };

  // A-56: a contract past the cut list — asked of the server by title. The
  // answers join crmContracts (pickContract reads them there); the select
  // shows them while the term stands.
  const loadContractSearch = (term: string) => {
    if (!isSupabaseMode) return;
    contractSearchFor.current = term;
    setSearchFailed((f) => ({ ...f, contracts: false }));
    setContractsSearching(true);
    void apiGet<ApiListResponse<Contract>>("/api/v1/lawyer/contracts", { q: term, limit: 200 }, { timeoutMs: READ_TIMEOUT_MS })
      .then((body) => listFromApi(body))
      .catch(() => ({ ok: false as const }))
      .then((read) => {
        if (contractSearchFor.current !== term) return;
        setContractsSearching(false);
        if (!read.ok) {
          setContractResults([]);
          setSearchFailed((f) => ({ ...f, contracts: true }));
          return;
        }
        const listed: ContractOption[] = read.items.map((k) => ({ id: k.id, title: k.title || "عقد بدون عنوان", lawyerClientId: k.lawyerClientId, valueSar: k.valueSar }));
        setCrmContracts((prev) => [...(prev ?? []), ...listed.filter((k) => !(prev ?? []).some((p) => p.id === k.id))]);
        setContractResults(listed.map((k) => k.id));
        setContractResultCut(read.truncated);
      });
  };

  const searchContracts = (q: string) => {
    setContractQuery(q);
    if (contractSearchTimer.current) clearTimeout(contractSearchTimer.current);
    const term = caseSearchTerm(q);
    if (!term) {
      contractSearchFor.current = "";
      setContractsSearching(false);
      setContractResults(null);
      setSearchFailed((f) => ({ ...f, contracts: false }));
      return;
    }
    contractSearchTimer.current = setTimeout(() => loadContractSearch(term), 300);
  };

  // A-56: another client card — the case search starts over (pickClient
  // already reads his cases), and a cut contract list reads his contracts.
  useEffect(() => {
    if (caseSearchTimer.current) clearTimeout(caseSearchTimer.current);
    setCaseQuery("");
    setCasesSearching(false);
    setSearchFailed((f) => ({ ...f, cases: false, clientContracts: false }));
    if (contractsCut && newInvClientId) loadClientContracts(newInvClientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newInvClientId]);

  // ── اختيار موكّل من الدليل: تُقرأ قضاياه ليختار المحامي إحداها ──
  const pickClient = (id: string) => {
    setNewInvClientId(id);
    setNewInvCaseId("");
    setClientCases([]);
    loadCases(id);
  };

  // A client the LAWYER picks: a contract of another client does not stay
  // selected out of sight. (Not run when a contract picks its own client —
  // that would clear the contract just chosen.)
  const dropForeignContract = (clientId: string) => {
    const k = crmContracts?.find((c) => c.id === newInvContractId);
    if (k && clientId && k.lawyerClientId && k.lawyerClientId !== clientId) setNewInvContractId("");
  };

  // N01-2: اختيار من القائمة — «حساب منصة» تُنشأ له بطاقة موكّل ثم يُختار.
  const pickClientOption = async (value: string) => {
    setInvoiceError(null);
    const parsed = parseClientOptionValue(value);
    if (!parsed) { pickClient(""); return; }
    const row = crmClients?.find((c) => c.source === parsed.source && c.id === parsed.id);
    if (!row) return;
    if (row.source === "card") { dropForeignContract(row.id); pickClient(row.id); return; }
    setClientPickBusy(true);
    try {
      const created = await ensureClientCard<PickableClient>(row, async (input) => {
        const c: LawyerClient = await createLawyerClient({ ...input, ...spaceScope });
        return {
          id: c.id, source: "card", clientUserId: c.clientUserId, clientType: c.clientType, name: c.name,
          phone: c.phone, commercialRegisterNo: c.commercialRegisterNo, unifiedNumber700: c.unifiedNumber700,
        };
      });
      setCrmClients((prev) => (prev ?? []).map((c) => (c.source === "profile" && c.id === row.id ? created : c)));
      dropForeignContract(created.id);
      pickClient(created.id);
    } catch (err) {
      setInvoiceError(err instanceof Error && err.message ? err.message : "تعذّر إنشاء بطاقة لهذا الموكّل.");
    } finally {
      setClientPickBusy(false);
    }
  };

  // N01-10: اختيار العقد يملأ موكّله وقيمته ووصفه — الحقول الفارغة، أو ما
  // ملأه عقدٌ سابق ولم يغيّره المحامي؛ ما كتبه المحامي بنفسه لا يُستبدل.
  const contractAutoFill = useRef<{ fee: string; desc: string }>({ fee: "", desc: "" });
  const pickContract = (id: string, linkAmount: number | null = null, known?: ContractOption) => {
    setNewInvContractId(id);
    const k = known ?? crmContracts?.find((c) => c.id === id);
    if (!k) return;
    if (k.lawyerClientId && k.lawyerClientId !== newInvClientId) pickClient(k.lawyerClientId);
    const prevFill = contractAutoFill.current;
    const amount = initialInvoiceAmount(linkAmount, k.valueSar);
    if (amount && (linkAmount !== null || !newInvFee.trim() || newInvFee === prevFill.fee)) {
      setNewInvFee(amount);
      prevFill.fee = amount;
    }
    const desc = `أتعاب عقد: ${k.title}`;
    if (!newInvDesc.trim() || newInvDesc === prevFill.desc) {
      setNewInvDesc(desc);
      prevFill.desc = desc;
    }
  };

  // N01-10 (owner 13-Nov): «إصدار بيان أتعاب» from a contract lands here with
  // ?newInvoice=1&contractId=…[&amount=…] — the form opens with the contract,
  // its client card and the amount filled. The query is dropped from the
  // address at once, so a reload does not open a second form.
  const invoiceIntentRead = useRef(false);
  useEffect(() => {
    if (invoiceIntentRead.current || !isSupabaseMode || typeof window === "undefined") return;
    invoiceIntentRead.current = true;
    const intent = readInvoiceIntent(window.location.search);
    if (!intent) return;
    window.history.replaceState(null, "", invoicePage);
    openInvoiceModal();
    getContract(intent.contractId)
      .then((k) => {
        const opt: ContractOption = { id: k.id, title: k.title || "عقد بدون عنوان", lawyerClientId: k.lawyerClientId, valueSar: k.valueSar };
        setCrmContracts((prev) => (prev ? (prev.some((c) => c.id === opt.id) ? prev : [opt, ...prev]) : [opt]));
        pickContract(opt.id, intent.amountSar, opt);
      })
      .catch((err) => {
        console.error("[finance] contract for the new fee statement failed to load:", err);
        setInvoiceError("تعذّر تحميل العقد المطلوب — اختره من القائمة أو أكمل البيان يدوياً.");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const pickedCard = newInvClientId
      ? (crmClients?.find((c) => c.source === "card" && c.id === newInvClientId)
         ?? { id: newInvClientId, source: "card" as const, clientUserId: null, clientType: null, name: "", phone: null, commercialRegisterNo: null, unifiedNumber700: null })
      : null;
    const pickedContract = crmContracts?.find((c) => c.id === newInvContractId) ?? null;
    if (!pickedCard && !newInvClient.trim()) {
      setInvoiceError("اختر الموكّل من دليلك أو اكتب اسمه.");
      return;
    }
    if (!pickedCard && !newInvClientType) {
      setInvoiceError("حدّد نوع العميل: فرد أو شركة.");
      return;
    }
    // A-56: a case picked before a later search keeps its title (caseTitles).
    const pickedCase = clientCases.find((c) => c.id === newInvCaseId)
      ?? (newInvCaseId ? { id: newInvCaseId, title: caseTitles[newInvCaseId] ?? "" } : null);

    // قيمة سالبة أو صفرية كانت تمرّ إلى قاعدة البيانات (لا CHECK على
    // payments.amount) وتُطرح من كل مجموع في الصفحة، ولا توجد أداة إلغاء هنا.
    const amounts = manualStatementAmounts(newInvFee, newInvOnBehalf);
    if (!amounts.ok) {
      setInvoiceError(amounts.error);
      return;
    }
    const onBehalfOnly = amounts.totalHalalas === amounts.onBehalfHalalas;
    const desc = newInvDesc || (onBehalfOnly ? "مبالغ مدفوعة باسم الموكّل" : "أتعاب نظامية متفق عليها");

    setInvoiceError(null);
    setIsSubmitting(true);

    if (isSupabaseMode) {
      try {
        const res = await apiMutate<{ data: any }>("/api/v1/lawyer/finance", "POST", {
          idempotencyKey: createKey,
          amountHalalas: amounts.totalHalalas,
          ...(amounts.onBehalfHalalas > 0 ? { paidOnBehalfHalalas: amounts.onBehalfHalalas } : {}),
          ...(pickedCard
            ? { clientId: pickedCard.id }
            : { client: newInvClient.trim(), clientType: newInvClientType }),
          ...(pickedCase ? { caseId: pickedCase.id } : { caseTitle: newInvCase || undefined }),
          ...(pickedContract ? { contractId: pickedContract.id } : {}),
          description: desc,
          feeType: newInvType,
        }, { timeoutMs: WRITE_TIMEOUT_MS });
        const d = res?.data;
        if (d) {
          // إعادةُ نموذجٍ انقطع ردّه تُرجع الفاتورة نفسها: تُستبدل ولا تُكرَّر.
          setInvoices(prev => prev.some(x => x.id === d.id) ? prev.map(x => (x.id === d.id ? d : x)) : [d, ...prev]);
          window.dispatchEvent(new CustomEvent("nzamy-workflow-updated"));
        }
        setIsSubmitting(false);
        setIsInvoiceModalOpen(false);
        setCreateUncertain(false);
        setCreateKey("");

        // تفريغ الحقول
        setNewInvClient("");
        setNewInvDesc("");
        setNewInvFee("");
        setNewInvOnBehalf("");
        setNewInvCase("");
        setNewInvClientId("");
        setNewInvClientType("");
        setNewInvCaseId("");
        setNewInvContractId("");
        setClientCases([]);
        if (caseSearchTimer.current) clearTimeout(caseSearchTimer.current);
        setCaseQuery("");
        searchContracts("");

        // إطلاق كرات الاحتفال بالنجاح
        confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
      } catch (err: any) {
        console.error("[finance] create invoice failed:", err);
        const raw = err?.message || "";
        if (err instanceof ApiTimeoutError) {
          setCreateUncertain(true);
          setInvoiceError(CREATE_UNCERTAIN_AR);
          refreshSilently();
        } else {
          // رفضٌ صريح لم يكتب شيئاً — إلا تكرار المفتاح ببيانات أخرى، فنبدأ مفتاحاً جديداً.
          if (raw.includes("يكرّر طلب إصدار سابقاً")) {
            setCreateUncertain(false);
            setCreateKey(newCollectKey());
            refreshSilently();
          }
          setInvoiceError(CREATE_ERROR_AR[raw] || (hasArabic(raw) ? raw : "تعذّر إصدار بيان الأتعاب. حاول مرة أخرى."));
        }
        setIsSubmitting(false);
      }
    } else {
      // Demo fallback: local only (محذوف من حزمة الإنتاج عبر isSupabaseMode)
      const now = new Date();
      const month = now.getMonth() + 1;
      setInvoices(prev => [{
        id: `INV-0${prev.length + 1}`,
        client: pickedCard?.name ?? newInvClient,
        clientType: pickedCard?.clientType ?? newInvClientType,
        caseTitle: pickedCase?.title ?? (newInvCase || "—"),
        desc,
        totalFee: amounts.totalHalalas / 100,
        paidAmount: 0,
        feeType: newInvType,
        status: "pending",
        date: now.toLocaleDateString("ar-SA", { day: "numeric", month: "long", year: "numeric" }),
        month,
        quarter: Math.ceil(month / 3),
        year: now.getFullYear(),
        createdAt: now.toISOString(),
      }, ...prev]);
      setIsSubmitting(false);
      setIsInvoiceModalOpen(false);

      setNewInvClient("");
      setNewInvDesc("");
      setNewInvFee("");
      setNewInvOnBehalf("");
      setNewInvCase("");

      confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
    }
  };

  // ── فتح نافذة تأكيد التحصيل ──
  const openCollectModal = (inv: any) => {
    setCollectTarget(inv);
    setCollectMethod(null);
    setCollectAmount("");
    setCollectError(null);
    setCollectKey(newCollectKey());
    // ملخص خادمي حديث قبل التأكيد (UX04): لا يُعتمد على أرقام مخبأة في الصفحة.
    setCollectFresh(false);
    refreshSilently().then((ok) => {
      if (!ok) {
        setCollectError("تعذّر تحديث الأرقام من الخادم — المعروض من آخر قراءة، والخادم يرفض أي نموذج متقادم.");
      }
      setCollectFresh(true);
    });
  };

  // ── تسجيل تحصيل فاتورة (نقداً / تحويل بنكي) ──
  // يُرسَل مبلغ هذه الدفعة وحدها بالهللات، مع المحصّل الذي عرضه النموذج عند
  // فتحه. الخادم يقفل الفاتورة ويرفض النموذج إن سُجّلت بعده دفعة أخرى، ويرفض ما
  // يتجاوز المتبقي، ثم يضيف الدفعة (CODE-F02 / LIVE-F36). كان المتصفح يرسل
  // إجمالياً تراكمياً يحسبه من نموذج قد يكون قديماً، فيمحو دفعة سابقة.
  const handleCollect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!liveCollectTarget || isCollecting) return;

    const inv = liveCollectTarget;
    const alreadyCollected = Number(inv.paidAmount) || 0;
    const totalFee = Number(inv.totalFee) || 0;
    const remaining = totalFee - alreadyCollected;

    if (remaining <= 0) {
      setCollectError("لا يوجد مبلغ متبقٍ على بيان الأتعاب هذا.");
      return;
    }

    // المبلغ صريح دائماً (UX04): الحقل الفارغ لم يعد يعني «المتبقي كاملاً».
    if (!collectMethod) {
      setCollectError("اختر طريقة استلام المبلغ: نقداً أو تحويل بنكي.");
      return;
    }
    if (!collectAmount.trim()) {
      setCollectError("أدخل المبلغ المستلم الآن.");
      return;
    }
    const collectedNow = parseFloat(collectAmount);
    if (!Number.isFinite(collectedNow) || collectedNow <= 0) {
      setCollectError("أدخل مبلغاً صحيحاً أكبر من صفر.");
      return;
    }
    if (collectedNow > remaining) {
      setCollectError(`المبلغ يتجاوز المتبقي على بيان الأتعاب (${remaining.toLocaleString()} ر.س).`);
      return;
    }

    const cumulative = alreadyCollected + collectedNow;

    setCollectError(null);
    setIsCollecting(true);

    if (isSupabaseMode) {
      try {
        const res = await apiMutate<{ data: any }>("/api/v1/lawyer/finance", "PATCH", {
          paymentId: inv.id,
          method: collectMethod,
          amountHalalas: Math.round(collectedNow * 100),
          expectedPaidHalalas: Math.round(alreadyCollected * 100),
          idempotencyKey: collectKey,
        }, { timeoutMs: WRITE_TIMEOUT_MS });
        const d = res?.data;
        // نستبدل الصف بما أعاده الخادم حتى تبقى المجاميع مطابقة لقاعدة البيانات
        if (d) setInvoices(prev => prev.map(x => (x.id === d.id ? d : x)));
        setIsCollecting(false);
        setCollectTarget(null);
        window.dispatchEvent(new CustomEvent("nzamy-workflow-updated"));
        confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 } });
      } catch (err: any) {
        console.error("[finance] collect invoice failed:", err);
        const raw = err?.message || "";
        // رسائل الرفض المالية (دفعة سُجّلت بعد فتح النموذج، مبلغ يتجاوز
        // المتبقي) يكتبها الخادم بالعربية ومعها المتبقي الفعلي — تُعرض كما هي.
        // انقطاع الرد ليس فشلاً: قد تكون الدفعة سُجّلت (CODE-F23). المفتاح يبقى،
        // فإعادة الضغط على النموذج نفسه لا تسجّلها مرتين.
        setCollectError(
          err instanceof ApiTimeoutError
            ? COLLECT_UNCERTAIN_AR
            : COLLECT_ERROR_AR[raw] || (hasArabic(raw) ? raw : "تعذّر تسجيل التحصيل. حاول مرة أخرى."),
        );
        setIsCollecting(false);
        // ما على الشاشة قد يكون قديماً — تُعاد قراءته من الخادم دون إفراغ الصفحة.
        refreshSilently();
      }
    } else {
      // وضع العرض التجريبي: التحديث محلي فقط بنفس منطق الخادم
      setInvoices(prev => prev.map(x => x.id === inv.id
        ? { ...x, paidAmount: cumulative, status: cumulative >= totalFee ? "paid" : "partial" }
        : x));
      setIsCollecting(false);
      setCollectTarget(null);
      confetti({ particleCount: 80, spread: 70, origin: { y: 0.7 } });
    }
  };

  /**
   * هل ما على الشاشة هو كل ما في الحساب؟
   *
   * كل مبلغ في هذه الصفحة — «إجمالي الأتعاب المفوترة»، «المبالغ المحصّلة
   * فعلياً»، نسبة التحصيل، الرسم الدائري، أعمدة الأشهر، وملخص الأتعاب — مجموعٌ
   * من مصفوفة `invoices` نفسها. والخادم يقرأ أحدث MAX_ROWS فاتورة فقط، فإن
   * تجاوز عددها ذلك السقف صار كل رقم يحمل كلمة «إجمالي» أقلَّ من الحقيقة بلا
   * أي إشارة. المقارنة بـ `>` لا بـ `!==`: عدد أصغر من المعروض لا معنى له وليس
   * سبباً لادّعاء الاقتطاع.
   */
  const invoicesTruncated = invoicesTotal !== null && invoicesTotal > invoices.length;
  const walletTruncated = walletTotal !== null && walletTotal > walletTxns.length;

  const hasInvoices = invoices.length > 0;
  // فواتير موجودة لكن بمجموع صفر (صفوف payments.amount = 0 كان يمكن إنشاؤها
  // قبل إضافة شرط «أكبر من صفر» في الخادم) تجعل الرسم الدائري يعود null
  // فيظهر إطار فارغ بلا تفسير — نقولها صراحةً بدلاً من ذلك.
  const hasFeeAmounts = totalAll > 0;

  return (
    <div className="max-w-[1400px] mx-auto px-4 md:px-8 py-10 space-y-8 text-right" dir="rtl">

      {/* ── ثلاثة مسارات مالية منفصلة (UX03) ──
          كان هنا بانر يقول إن بوابة الدفع لم تُفعَّل بعد، فيربط تحصيل المكتب
          اليدوي بحالة بوابة المنصة، وهما أمران لا علاقة بينهما. كل مسار يُعرض
          الآن بحالته من مصدره: التحصيل اليدوي متاح دائماً، ومدفوعات المنصة من
          /api/v1/payments/status (تختلف بحسب الحساب)، ورصيد المحفظة لا يُخصم
          في أي دفع بعد (لا يقرؤه مسار الدفع). */}
      <section aria-label="المسارات المالية الثلاثة" className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
        {[
          {
            icon: Coins,
            title: "تحصيل مكتبك من موكليك",
            badge: "متاح",
            tone: "emerald",
            text: "قيود يدوية لما استلمته نقداً أو بتحويل بنكي — هذه الصفحة. لا يمرّ عبر أي بوابة دفع.",
          },
          {
            icon: Receipt,
            title: "مدفوعات المنصة (اشتراكك)",
            badge: payments.loading
              ? "جارٍ التحقق…"
              : payments.status === "live"
                ? "مفعّلة"
                : payments.status === "test"
                  ? "تجريبي — لا خصم حقيقي"
                  : "غير متاحة لحسابك حالياً",
            tone: payments.status === "live" ? "emerald" : "amber",
            text: "الدفع الإلكتروني لباقات نظامي عبر ميسّر. منفصل تماماً عن بيانات أتعاب موكليك.",
          },
          {
            icon: Wallet,
            title: "رصيد محفظة المنصة",
            badge: "لا يُستخدم في الدفع بعد",
            tone: "amber",
            text: "رصيد تضيفه إدارة نظامي، وحركاته في تبويب «حركات محفظة المنصة». لا يُخصم منه شيء في أي عملية دفع حتى الآن.",
          },
        ].map((path) => {
          const PIcon = path.icon;
          const good = path.tone === "emerald";
          return (
            <div
              key={path.title}
              className={`rounded-2xl p-4 border ${isDark ? "border-white/[0.06] bg-zinc-900/50" : "border-slate-200 bg-white"}`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="flex items-center gap-2">
                  <PIcon size={16} weight="duotone" className="text-[#C8A762]" />
                  <span className={`text-[12px] font-black ${isDark ? "text-zinc-200" : "text-slate-800"}`}>{path.title}</span>
                </span>
                <span
                  className={`text-[9px] font-black px-2 py-0.5 rounded-full whitespace-nowrap ${
                    good
                      ? isDark ? "bg-emerald-500/15 text-emerald-400" : "bg-emerald-50 text-emerald-700"
                      : isDark ? "bg-amber-500/15 text-amber-400" : "bg-amber-50 text-amber-700"
                  }`}
                >
                  {path.badge}
                </span>
              </div>
              <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-slate-500"}`}>{path.text}</p>
            </div>
          );
        })}
      </section>

      {/* ── الرأس وتوزيع عناصرها بغير تماثل ── */}
      <motion.div
        initial={{ opacity: 0, y: -15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 100, damping: 18 }}
        className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 pb-6 border-b border-zinc-200/50 dark:border-white/[0.06]"
      >
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-2xl bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/25 text-[#C8A762]">
              <Coins size={22} weight="duotone" />
            </span>
            <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-slate-800 dark:text-zinc-100">
              بيانات الأتعاب والتحصيل
            </h1>
          </div>
          {/* الوصف السابق كان يعد بـ«تحليلات ضريبية متوافقة مع هيئة الزكاة
              والضريبة والجمارك» — لا تحتسب المنصة ضريبة ولا تسجّل مصروفات. */}
          <p className="text-[13px] text-slate-500 dark:text-zinc-500 leading-relaxed">
            {/* Owner ٤٣٠: what is issued here is a fee statement, not a ZATCA e-invoice. */}
            بيانات الأتعاب التي أصدرتها لموكليك وما سجّلته من تحصيلها — {FEE_STATEMENT_LABEL}. التحصيل هنا قيود يدوية لا تمرّ عبر بوابة الدفع.
          </p>
        </div>

        <motion.button
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.97 }}
          onClick={openInvoiceModal}
          className="flex items-center gap-2 px-5 py-3 rounded-2xl text-xs font-black bg-[#0B3D2E] text-[#C8A762] hover:bg-[#082d22] shadow-lg shadow-[#0B3D2E]/15 transition-all self-start md:self-auto cursor-pointer"
        >
          <Plus size={14} weight="bold" /> إصدار بيان أتعاب جديد
        </motion.button>
      </motion.div>

      {/* ── جارٍ التحميل ── */}
      {loading && (
        <div className={`${cardCls} p-12 flex flex-col items-center justify-center gap-4`}>
          <motion.span
            className="w-8 h-8 rounded-full border-[3px] border-[#C8A762]/25 border-t-[#C8A762]"
            animate={{ rotate: 360 }}
            transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
          />
          <p className="text-[12px] font-bold text-slate-500 dark:text-zinc-400">جارٍ قراءة بياناتك المالية...</p>
        </div>
      )}

      {/* ── تعذّرت القراءة ── */}
      {!loading && loadError && (
        <div className={`${cardCls} p-8 flex flex-col sm:flex-row items-center gap-4 border-red-500/20`}>
          <span className="p-3 rounded-2xl bg-red-500/10 text-red-500 flex-shrink-0">
            <Warning size={22} weight="duotone" />
          </span>
          <div className="flex-1 space-y-1 text-center sm:text-right">
            <p className={`text-[13px] font-black ${isDark ? "text-zinc-200" : "text-slate-800"}`}>تعذّر تحميل البيانات المالية</p>
            <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-slate-500"}`}>{loadError}</p>
          </div>
          <motion.button
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={loadFinance}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 text-red-500 text-[11px] font-black border border-red-500/20 hover:bg-red-500/20 transition-all cursor-pointer flex-shrink-0"
          >
            <ArrowClockwise size={13} weight="bold" /> إعادة المحاولة
          </motion.button>
        </div>
      )}

      {!loading && !loadError && (
        <>
          {/* ── تنبيه الاقتطاع ──
              فوق التبويبات لا داخل أحدها، لأن الفواتير المقروءة تغذّي أربعة
              تبويبات: المؤشرات والرسوم في «نظرة عامة»، القائمة في «إدارة
              الفواتير»، والملخص في «ملخص الأتعاب». تنبيه داخل تبويب واحد يترك
              الأرقام في الثلاثة الأخرى تدّعي أنها إجمالي.

              الجملة لا تُؤخذ من truncationNoticeAr() في
              src/lib/services/listRead.ts: خاتمتها «استخدم البحث للوصول إلى
              الباقي» كاذبة هنا. مربع البحث وشرائح الحالة كلاهما يصفّي مصفوفة
              `invoices` في الذاكرة (انظر filteredInvoices)، ولا يُرسل أيٌّ
              منهما إلى الخادم، فلا سبيل في هذه الشاشة إلى الفاتورة رقم ٥٠١.
              لذلك تقف الجملة عند حدّ ما هو صحيح ولا تعد بمخرج غير موجود.

              والأرقام بـ toLocaleString() المجرّدة، وهي نفس الدالة التي تطبع
              بها بطاقات المؤشرات مبالغها على بُعد بضعة بكسلات — فلا يمكن أن
              يختلف تنسيق التنبيه عن تنسيق الرقم الذي يتحدث عنه. */}
          {invoicesTruncated && invoicesTotal !== null && (
            <div className={`rounded-2xl p-4 border flex items-start gap-3 ${
              isDark ? "border-amber-500/20 bg-amber-900/10" : "border-amber-200 bg-amber-50"
            }`}>
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${
                isDark ? "bg-amber-500/15" : "bg-amber-100"}`}>
                <Warning size={18} weight="fill" className="text-amber-500" />
              </span>
              <div className="space-y-1">
                <p className={`text-[13px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                  هذه الشاشة تقرأ أحدث {invoices.length.toLocaleString()} بيان أتعاب من {invoicesTotal.toLocaleString()}
                </p>
                <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-amber-700/70"}`}>
                  كل المبالغ والنِّسَب والرسوم في هذه الصفحة محسوبة على بيانات الأتعاب هذه وحدها، فهي ليست إجمالي
                  ما أصدره مكتبك. والبحث وشرائح التصفية تعمل على المعروض فقط، فلا تصل إلى بيانات الأتعاب الأقدم.
                </p>
              </div>
            </div>
          )}

          {/* ── شريط التبويبات الفخم مع الكبسولة المنزلقة ── */}
          <div className={`p-1.5 rounded-3xl flex gap-1 ${isDark ? "bg-zinc-800/50" : "bg-slate-100/80"}`}>
            {([
              { key: "overview"  as FinanceTab, label: "نظرة عامة",              short: "نظرة",     icon: ChartBar },
              { key: "invoices"  as FinanceTab, label: "إدارة بيانات الأتعاب",    short: "البيانات",  icon: Receipt },
              { key: "expenses"  as FinanceTab, label: "حركات محفظة المنصة",   short: "المحفظة",  icon: Wallet },
              { key: "pl"        as FinanceTab, label: "ملخص الأتعاب والتحصيل", short: "الملخص",   icon: Scales },
              // l6-ledger (owner F3/F4): time, client trust, office expenses.
              { key: "time"           as FinanceTab, label: "الوقت",     short: "الوقت",     icon: Clock },
              { key: "trust"          as FinanceTab, label: "الأمانات",  short: "الأمانات",  icon: Bank },
              { key: "lawyerExpenses" as FinanceTab, label: "المصروفات", short: "المصروفات", icon: Coins },
            ] as const).map(tab => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  onClick={() => setActiveTab(tab.key)}
                  // UX01: على الجوال يختفي النص الكامل، فالاسم والاختيار يُعلنان صراحةً.
                  aria-label={tab.label}
                  aria-pressed={isActive}
                  className="relative flex-1 flex flex-col md:flex-row items-center justify-center gap-1 md:gap-2 py-2.5 md:py-3 rounded-2xl text-[12px] font-black transition-all cursor-pointer overflow-hidden"
                  style={{ color: isActive ? (isDark ? "#ffffff" : "#0B3D2E") : (isDark ? "#71717a" : "#64748b") }}
                >
                  {isActive && (
                    <motion.div
                      layoutId="activeTabPill"
                      className={`absolute inset-0 z-0 ${isDark ? "bg-zinc-700/60" : "bg-white shadow-sm border border-slate-200/50"}`}
                      transition={{ type: "spring", stiffness: 140, damping: 20 }}
                    />
                  )}
                  <span className="relative z-10">
                    <tab.icon size={14} weight={isActive ? "fill" : "regular"} className={isActive ? "text-[#C8A762]" : ""} />
                  </span>
                  <span className="relative z-10 md:hidden text-[9px]" aria-hidden="true">{tab.short}</span>
                  <span className="relative z-10 hidden md:block">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* ── التفاعل الحركي للتبويبات ── */}
          <AnimatePresence mode="wait">

            {/* ── تبويب النظرة العامة (Bento Grid 2.0) ── */}
            {activeTab === "overview" && (
              <motion.div
                key="overview"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {!hasInvoices ? (
                  <EmptyCard cardCls={cardCls} text="لم يُسجَّل أي بيان أتعاب على حسابك بعد. أصدر أول بيان أتعاب من الزر أعلى الصفحة." />
                ) : (
                  <>
                    {/* أزرار اختيار النطاق الزمني */}
                    <div className="flex justify-end">
                      <div className={`p-1 rounded-2xl flex gap-1 ${isDark ? "bg-zinc-800/80 border border-white/[0.06]" : "bg-slate-100 border border-slate-200"}`}>
                        {([
                          { key: "monthly", label: "تقرير شهري" },
                          { key: "quarterly", label: "تقرير ربع سنوي" },
                          { key: "annual", label: "تقرير سنوي" }
                        ] as const).map(p => {
                          const isActive = period === p.key;
                          return (
                            <button
                              key={p.key}
                              onClick={() => setPeriod(p.key)}
                              className="relative px-4 py-1.5 rounded-xl text-[11px] font-black cursor-pointer transition-all"
                              style={{ color: isActive ? (isDark ? "#ffffff" : "#0f172a") : (isDark ? "#52525b" : "#64748b") }}
                            >
                              {isActive && (
                                <motion.div
                                  layoutId="activePeriodPill"
                                  className={`absolute inset-0 z-0 ${isDark ? "bg-zinc-700" : "bg-white shadow-sm border border-slate-200"}`}
                                  transition={{ type: "spring", stiffness: 150, damping: 20 }}
                                />
                              )}
                              <span className="relative z-10">{p.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* الصف الأول من Bento Grid: الرسوم البيانية (60/40) */}
                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">

                      {/* الرسم البياني للأعمدة والتحصيل (3/5) */}
                      <div className={`${cardCls} lg:col-span-3 p-6 flex flex-col justify-between`}>
                        <div className="flex items-start justify-between mb-6">
                          <div className="space-y-1">
                            <p className={`text-[14px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>توزيع الإيرادات والتحصيل</p>
                            <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>{chartScopeLabel} — بالتقويم الميلادي</p>
                          </div>
                          <div className="flex gap-3 text-[10px] font-bold">
                            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#0B3D2E]" />محصّل</span>
                            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#b8974f]" />غير محصّل</span>
                          </div>
                        </div>
                        <div className="flex-1 flex items-center">
                          <AreaBarChart data={chartData} isDark={isDark} />
                        </div>
                      </div>

                      {/* الرسم الدائري لتوزيع الحالات (2/5) */}
                      <div className={`${cardCls} lg:col-span-2 p-6 flex flex-col justify-between`}>
                        <div className="space-y-1 mb-6">
                          <p className={`text-[14px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>موقف بيانات الأتعاب العام</p>
                          <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>توزيع إجمالي الأتعاب المفوترة بين ما حُصّل وما تبقّى</p>
                        </div>
                        <div className="flex-1 flex items-center justify-center">
                          {hasFeeAmounts ? (
                            <DonutChart segments={feeSegments} centerPct={collectedPct} centerLabel="محصّل" />
                          ) : (
                            <p className="text-[11px] text-center text-slate-400 dark:text-zinc-500 leading-relaxed">
                              لا توجد مبالغ لعرضها — كل بيانات الأتعاب المسجلة قيمتها ٠ ر.س.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* الصف الثاني من Bento Grid: كروت المؤشرات المالية (KPI Cards) */}
                    {/* كل بطاقة من قاعدة البيانات؛ ٢+٣+٤ = ١ بالضبط. حُذفت بطاقتا
                        «إجمالي المصروفات» و«صافي أرباح المكتب»: لا تسجّل المنصة
                        مصروفات مكتب، وكانت الأولى تجمع إيداعات المحفظة (نقداً
                        داخلاً) كأنها مصروفات، والثانية تطرحها من الأرباح. */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      {[
                        { label: vatIncluded > 0 ? "إجمالي الأتعاب المفوترة (شاملة الضريبة)" : "إجمالي الأتعاب المفوترة", value: totalAll, icon: ChartLine, color: "text-emerald-500", bg: "bg-emerald-500/10 dark:bg-emerald-500/25" },
                        { label: "المبالغ المحصّلة فعلياً", value: totalCollected, icon: TrendUp, color: "text-[#C8A762]", bg: "bg-[#C8A762]/10 dark:bg-[#C8A762]/20", pct: `${collectedPct}% التحصيل`, pulse: true },
                        { label: "متبقٍ تحت التحصيل", value: pendingRemainder + partialRemainder, icon: Clock, color: "text-amber-500", bg: "bg-amber-500/10 dark:bg-amber-500/20" },
                        { label: "متبقٍ على بيانات أتعاب متأخرة", value: overdueRemainder, icon: Warning, color: "text-red-500", bg: "bg-red-500/10 dark:bg-red-500/20" },
                      ].map((k, i) => {
                        const Icon = k.icon;
                        return (
                          <motion.div
                            key={i}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ type: "spring", stiffness: 100, damping: 18, delay: i * 0.05 }}
                            whileHover={{ y: -4, scale: 1.01 }}
                            className={`${cardCls} p-5 relative overflow-hidden`}
                          >
                            {k.pulse && (
                              <span className="absolute top-4 left-4 flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                              </span>
                            )}
                            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center mb-4 ${k.bg}`}>
                              <Icon size={18} weight="duotone" className={k.color} />
                            </div>
                            <p className="text-[11px] font-bold text-slate-400 dark:text-zinc-500 mb-1">{k.label}</p>
                            <p className="text-xl font-black font-mono tracking-tight text-slate-800 dark:text-zinc-100">
                              {k.value.toLocaleString()} <span className="text-xs font-normal font-sans">ر.س</span>
                            </p>
                            {k.pct && (
                              <span className={`inline-block text-[9px] font-black px-2 py-0.5 rounded-full mt-2 ${k.bg} ${k.color}`}>
                                {k.pct}
                              </span>
                            )}
                          </motion.div>
                        );
                      })}
                    </div>

                    {/* توزيع السداد — نفس تقسيم الرسم الدائري، فتبلغ النسب ١٠٠٪ */}
                    {hasFeeAmounts && (
                    <div className={`${cardCls} p-6 space-y-4`}>
                      <div className="space-y-1">
                        <p className={`text-[13px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>توزيع الأتعاب حسب طبيعة السداد</p>
                        <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>نِسَب من إجمالي الأتعاب المفوترة{vatIncluded > 0 ? " شاملة الضريبة" : ""} ({totalAll.toLocaleString()} ر.س)</p>
                      </div>
                      <div className="space-y-4 pt-2">
                        {[
                          { label: "أتعاب محصّلة فعلياً", value: totalCollected, color: "bg-emerald-500" },
                          { label: "متبقٍ على بيانات أتعاب مسدّدة جزئياً", value: partialRemainder, color: "bg-blue-400" },
                          { label: "متبقٍ على بيانات أتعاب معلقة", value: pendingRemainder, color: "bg-amber-400" },
                          { label: "متبقٍ على بيانات أتعاب متأخرة", value: overdueRemainder, color: "bg-red-500" },
                        ].map(row => {
                          const pct = totalAll > 0 ? Math.round((row.value / totalAll) * 100) : 0;
                          return (
                            <div key={row.label} className="space-y-1.5">
                              <div className={`flex items-center justify-between text-[11px] ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
                                <span className="font-bold">{row.label}</span>
                                <span className="font-mono font-bold text-slate-800 dark:text-zinc-200">{row.value.toLocaleString()} ر.س ({pct}%)</span>
                              </div>
                              <div className={`h-2 rounded-full overflow-hidden ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`}>
                                <motion.div
                                  className={`h-full rounded-full ${row.color}`}
                                  initial={{ width: 0 }}
                                  animate={{ width: `${pct}%` }}
                                  transition={{ duration: 0.8, ease: "easeOut" }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    )}

                    {/* تنبيه بالمتأخرات — الزر ينقل إلى الفواتير المتأخرة فعلاً.
                        كان زر «إرسال تذكير بالسداد فوراً» يعرض alert يؤكد أن
                        إشعارات «متوافقة مع الأنظمة» أُرسلت لعدد من العملاء، ولا
                        يوجد في المستودع كله ما يرسل تذكيراً بالسداد. */}
                    {overdueRemainder > 0 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className={`${cardCls} p-5 flex flex-col sm:flex-row items-center justify-between gap-4 border-red-500/20 bg-red-500/[0.01]`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="p-2.5 rounded-2xl bg-red-500/10 text-red-500">
                            <Wallet size={20} weight="duotone" />
                          </span>
                          <div className="space-y-0.5">
                            <p className={`text-[13px] font-bold ${isDark ? "text-zinc-200" : "text-slate-800"}`}>مستحقات متأخرة معلقة</p>
                            <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                              متبقٍ على بيانات أتعاب متأخرة بقيمة <strong className="font-mono text-xs">{overdueRemainder.toLocaleString()} ر.س</strong>. متابعة العميل تتم خارج المنصة — لا تُرسل المنصة تذكيرات سداد.
                            </p>
                          </div>
                        </div>
                        <motion.button
                          whileHover={{ scale: 1.03 }}
                          whileTap={{ scale: 0.97 }}
                          onClick={() => { setFilter("overdue"); setActiveTab("invoices"); }}
                          className="px-4 py-2.5 rounded-xl bg-red-500/10 text-red-500 text-[11px] font-black border border-red-500/20 hover:bg-red-500/20 transition-all cursor-pointer flex-shrink-0"
                        >
                          عرض بيانات الأتعاب المتأخرة
                        </motion.button>
                      </motion.div>
                    )}
                  </>
                )}
              </motion.div>
            )}

            {/* ── تبويب إدارة الفواتير ── */}
            {activeTab === "invoices" && (
              <motion.div
                key="invoices"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {/* N01-11 (Q484): جهة الإصدار ورقمها الضريبي — ١٥٪ معه، «غير خاضع» بدونه */}
                <IssuerVatCard issuer={issuer} isDark={isDark} onSaved={() => { void reloadIssuer(); }} />

                {/* الفلاتر والبحث الجمالي */}
                <div className="flex flex-col xl:flex-row gap-4">

                  {/* شريط البحث */}
                  <div className={`flex items-center gap-2 flex-1 px-4 py-3 rounded-2xl border transition-all focus-within:border-[#C8A762]/50 ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-200 bg-white shadow-sm"}`}>
                    <MagnifyingGlass size={16} className={isDark ? "text-zinc-500" : "text-slate-400"} />
                    <input
                      value={search}
                      onChange={e => setSearch(e.target.value)}
                      placeholder="بحث في بيانات الأتعاب (اسم العميل، رقم البيان، التفاصيل)..."
                      className={`flex-1 bg-transparent text-[13px] outline-none ${isDark ? "text-zinc-200 placeholder:text-zinc-700" : "text-slate-700 placeholder:text-slate-400"}`}
                    />
                  </div>

                  {/* شريط التصفية السريع بالكبسولة المنزلقة */}
                  <div className={`p-1.5 rounded-2xl flex gap-1 flex-wrap md:flex-nowrap overflow-x-auto ${isDark ? "bg-zinc-800/80 border border-white/[0.06]" : "bg-slate-100 border border-slate-200"}`}>
                    {(["all", "paid", "partial", "pending", "overdue"] as const).map(s => {
                      const isActive = filter === s;
                      return (
                        <button
                          key={s}
                          onClick={() => setFilter(s)}
                          className="relative px-4 py-2 rounded-xl text-[11px] font-black cursor-pointer transition-all flex-shrink-0"
                          style={{ color: isActive ? (isDark ? "#ffffff" : "#0f172a") : (isDark ? "#52525b" : "#64748b") }}
                        >
                          {isActive && (
                            <motion.div
                              layoutId="activeFilterPill"
                              className={`absolute inset-0 z-0 ${isDark ? "bg-zinc-700" : "bg-white shadow-sm border border-slate-200"}`}
                              transition={{ type: "spring", stiffness: 150, damping: 20 }}
                            />
                          )}
                          <span className="relative z-10">
                            {s === "all" ? "كافة بيانات الأتعاب" : STATUS_CFG[s].label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* قائمة الفواتير التفاعلية — owner ٤٣٠: the full label above the list */}
                <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">{FEE_STATEMENT_LABEL}</p>
                <div className="space-y-3">
                  <AnimatePresence mode="popLayout">
                    {filteredInvoices.length === 0 ? (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className={`${cardCls} p-12 text-center text-slate-400 dark:text-zinc-500 text-xs font-semibold`}
                      >
                        {/* التمييز مهم: «لا توجد نتائج للفلتر» غير «لم تُصدر فاتورة قط». */}
                        {hasInvoices
                          ? "لا توجد بيانات أتعاب مطابقة لمعايير البحث والتصفية المحددة."
                          : "لم يصدر أي بيان أتعاب بعد."}
                      </motion.div>
                    ) : (
                      filteredInvoices.map((inv) => {
                        const sc = STATUS_CFG[inv.status as InvoiceStatus];
                        const StatusIcon = sc.icon;
                        const payPct = inv.totalFee ? Math.round(inv.paidAmount / inv.totalFee * 100) : 0;
                        return (
                          <motion.div
                            key={inv.id}
                            layout
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.98 }}
                            transition={{ type: "spring", stiffness: 100, damping: 18 }}
                          >
                            <div className={`${cardCls} p-5 hover:border-[#C8A762]/30 transition-all shadow-[0_4px_20px_-10px_rgba(0,0,0,0.02)]`}>
                              <div className="flex flex-col sm:flex-row items-start justify-between gap-4">
                                <div className="flex items-start gap-4 flex-1 min-w-0">
                                  <span className={`p-2.5 rounded-2xl flex-shrink-0 mt-0.5 ${isDark ? "bg-white/[0.04]" : "bg-slate-50"}`}>
                                    <Receipt size={18} weight="duotone" className="text-[#C8A762]" />
                                  </span>
                                  <div className="space-y-1.5 flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <h3 className={`text-[14px] font-black truncate ${isDark ? "text-zinc-200" : "text-slate-800"}`}>{inv.client}</h3>
                                      <span className={`text-[9px] font-black px-2.5 py-0.5 rounded-full border flex items-center gap-1 flex-shrink-0 ${sc.color}`}>
                                        <StatusIcon size={9} weight="fill" /> {sc.label}
                                      </span>
                                      <span className={`text-[9px] font-black px-2 py-0.5 rounded-full flex-shrink-0 ${
                                        inv.feeType === "full"
                                          ? isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-700"
                                          : isDark ? "bg-blue-500/10 text-blue-400" : "bg-blue-50 text-blue-700"
                                      }`}>
                                        {inv.feeType === "full" ? "أتعاب كاملة" : "دفعة جزئية"}
                                      </span>
                                    </div>
                                    <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-500" : "text-slate-500"}`}>{inv.desc}</p>
                                    <InvoiceVatLine inv={inv} />
                                    <div className={`flex items-center gap-2 text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                                      {inv.caseTitle !== "—" && (
                                        <>
                                          <span className="flex items-center gap-1"><FileText size={11} /> {inv.caseTitle}</span>
                                          <span>·</span>
                                        </>
                                      )}
                                      <span className="flex items-center gap-1"><CalendarBlank size={11} /> {inv.date}</span>
                                      <span>·</span>
                                      <span className="font-mono" title={inv.id}>{statementReference(inv.id)}</span>
                                    </div>

                                    {inv.status === "partial" && (
                                      <div className="pt-2 max-w-md">
                                        <div className={`flex justify-between text-[9px] mb-1 font-bold ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                                          <span>محصّل: {inv.paidAmount.toLocaleString()} ر.س</span>
                                          <span>متبقي: {(inv.totalFee - inv.paidAmount).toLocaleString()} ر.س</span>
                                        </div>
                                        <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`}>
                                          <div className="h-full rounded-full bg-blue-500" style={{ width: `${payPct}%` }} />
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <div className="flex sm:flex-col items-end justify-between sm:justify-start w-full sm:w-auto border-t sm:border-0 pt-3 sm:pt-0 mt-2 sm:mt-0 flex-shrink-0">
                                  <p className="text-[17px] font-black font-mono tracking-tight text-slate-800 dark:text-zinc-100">
                                    {inv.totalFee.toLocaleString()} <span className="text-xs font-normal font-sans">ر.س</span>
                                  </p>
                                  {inv.status === "partial" && <span className="text-[10px] font-black text-blue-500 mt-1">{payPct}% محصّل</span>}
                                  {isCollectable(inv) && (
                                    <motion.button
                                      whileHover={{ scale: 1.04 }}
                                      whileTap={{ scale: 0.96 }}
                                      onClick={() => openCollectModal(inv)}
                                      aria-label={`تسجيل تحصيل على بيان أتعاب ${inv.client}`}
                                      className={`mt-2 flex items-center gap-1.5 px-3 py-2 rounded-xl text-[10px] font-black border transition-all cursor-pointer ${
                                        isDark
                                          ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20"
                                          : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                                      }`}
                                    >
                                      <CheckCircle size={11} weight="fill" /> تسجيل تحصيل
                                    </motion.button>
                                  )}
                                </div>
                              </div>
                              {/* N01-12 / N01-13 / N01-14: طباعة · إرسال للموكّل · إلغاء بسبب */}
                              <InvoiceRowActions inv={inv} isDark={isDark} onPrint={setPrintTarget} onVoided={() => { void refreshSilently(); }} />
                            </div>
                          </motion.div>
                        );
                      })
                    )}
                  </AnimatePresence>
                </div>

                {/* N01-14: البيانات الملغاة محفوظة للسجل، منفصلة عن كل المجاميع */}
                <VoidedInvoicesList items={voidedInvoices} total={voidedTotal} onPrint={setPrintTarget} cardCls={cardCls} />
              </motion.div>
            )}

            {/* ── حركات محفظة المنصة ──
                هذا التبويب كان اسمه «سجل المصروفات»، وكان يعرض صفوف
                wallet_transactions كأنها مصروفات مكتب: يجمعها في «إجمالي
                المصروفات»، ويطرحها من «صافي أرباح المكتب»، ويحسب عليها استرجاع
                ضريبة. الجدول لا يحمل عمود فئة ولا عمود ضريبة، والكاتب الوحيد له
                في المستودع (src/lib/entitlements.ts) يكتب kind = 'credit' — أي
                نقداً داخلاً — فكان الإيداع يُطرح من الأرباح بدل أن يُضاف. لا
                توجد في المنصة أي جهة تسجّل مصروفات مكتب، فحُذف الادعاء كله. */}
            {activeTab === "expenses" && (
              <motion.div
                key="expenses"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-4"
              >
                <div className={`${cardCls} p-5 flex items-start gap-3`}>
                  <span className="p-2.5 rounded-2xl bg-[#C8A762]/10 text-[#C8A762] flex-shrink-0">
                    <Wallet size={18} weight="duotone" />
                  </span>
                  <div className="space-y-1">
                    <p className={`text-[13px] font-black ${isDark ? "text-zinc-200" : "text-slate-800"}`}>حركات محفظتك على منصة نظامي</p>
                    <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                      هذه حركات رصيدك داخل المنصة (مثل الإيداعات الإدارية) وليست مصروفات مكتبك.
                      مصروفات مكتبك تُسجَّل في تبويب «المصروفات»، وضريبة القيمة المضافة تظهر على كل بيان أتعاب؛ ولا تُعرض هنا أرباح صافية ولا مسترجع ضريبي.
                    </p>
                  </div>
                </div>

                {/* سقف مستقل عن سقف الفواتير وقراءة مستقلة، فتنبيهه هنا داخل
                    تبويبه لا فوق الصفحة. ولا وجهة تُذكر: لا بحث في هذا التبويب
                    ولا تصفية ولا صفحة تالية، فالجملة تقول العدد وتقف. */}
                {walletTruncated && walletTotal !== null && (
                  <p className={`text-[11px] leading-relaxed rounded-2xl border px-4 py-3 ${
                    isDark ? "border-amber-500/20 bg-amber-900/10 text-amber-400"
                      : "border-amber-200 bg-amber-50 text-amber-700"}`}>
                    يُعرض أحدث {walletTxns.length.toLocaleString()} حركة من {walletTotal.toLocaleString()}؛
                    الأقدم منها غير معروضة على هذه الشاشة.
                  </p>
                )}

                {walletTxns.length === 0 ? (
                  <EmptyCard cardCls={cardCls} text="لا توجد حركات على محفظتك في المنصة." />
                ) : (
                  <div className="space-y-2">
                    {walletTxns.map((t) => {
                      const cfg = WALLET_KIND_CFG[String(t.kind)] ?? {
                        // نوع غير معروف: نعرضه كما ورد بلا افتراض اتجاه.
                        label: String(t.kind || "حركة"), sign: "", color: "text-slate-500", bg: "bg-slate-500/10",
                      };
                      return (
                        <div
                          key={t.id}
                          className={`${cardCls} p-4 flex items-center justify-between gap-4`}
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <span className={`w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 ${cfg.bg}`}>
                              <Wallet size={18} weight="duotone" className={cfg.color} />
                            </span>
                            <div className="min-w-0 space-y-1">
                              <p className={`text-[13px] font-black truncate ${isDark ? "text-zinc-200" : "text-slate-800"}`}>{t.desc || "—"}</p>
                              <div className={`flex items-center gap-2 text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                                <span className={`px-2 py-0.5 rounded-full font-black text-[9px] ${cfg.bg} ${cfg.color}`}>{cfg.label}</span>
                                <span>·</span><span>{t.date}</span>
                              </div>
                            </div>
                          </div>
                          <p className={`text-[15px] font-black font-mono flex-shrink-0 ${cfg.color}`}>
                            {cfg.sign}{Number(t.amount || 0).toLocaleString()} <span className="text-xs font-normal font-sans">ر.س</span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}

            {/* ── ملخص الأتعاب والتحصيل ──
                كان هذا التبويب «قائمة الأرباح والخسائر»، بترويسة ثابتة «الربع
                الثاني ٢٠٢٦» فوق أرقام غير محدودة بفترة، وبند ضريبة قيمة مضافة
                لا مصدر له، وسطر «صافي الأرباح التشغيلية» يطرح إيداعات المحفظة.
                ما بقي هنا كله مقروء من صفوف payments فعلية. */}
            {activeTab === "pl" && (
              <motion.div
                key="pl"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="space-y-6"
              >
                {!hasInvoices ? (
                  <EmptyCard cardCls={cardCls} text="لا توجد بيانات أتعاب لتلخيصها بعد." />
                ) : (
                  <div className={`${cardCls} p-6 md:p-8 space-y-6 shadow-xl shadow-slate-200/20 dark:shadow-none`}>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-zinc-200/50 dark:border-white/[0.06] pb-4">
                      <p className={`text-[12px] font-black uppercase tracking-wider ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>
                        ملخص الأتعاب والتحصيل
                      </p>
                      {/* «جميع الفواتير المسجلة على حسابك» هي أوضح جملة على
                          هذه الشاشة يمكن اقتباسها، وأول ما يكذب عند الاقتطاع:
                          الملخص أسفلها مجموعٌ من المعروض لا من الحساب كله.
                          الجزء الصحيح دائماً — «بدون تحديد فترة» — يبقى في
                          الحالتين، ويتغيّر الجزء الذي يدّعي الشمول وحده. */}
                      <span className="text-[10px] font-bold text-slate-400 dark:text-zinc-500 flex items-center gap-1">
                        <CalendarBlank size={12} />
                        {invoicesTruncated && invoicesTotal !== null
                          ? `أحدث ${invoices.length.toLocaleString()} بيان أتعاب من ${invoicesTotal.toLocaleString()} — بدون تحديد فترة`
                          : "جميع بيانات الأتعاب المسجلة على حسابك — بدون تحديد فترة"}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {[
                        { label: vatIncluded > 0 ? "إجمالي الأتعاب المقيدة في بيانات الأتعاب (شاملة الضريبة)" : "إجمالي الأتعاب المقيدة في بيانات الأتعاب", value: totalAll, indent: false, muted: false, highlight: false },
                        ...(vatIncluded > 0 ? [{ label: "منها ضريبة القيمة المضافة", value: vatIncluded, indent: true, muted: true, highlight: false }] : []),
                        { label: "الأتعاب المحصلة فعلياً (نقداً أو تحويلاً بنكياً)", value: totalCollected, indent: true, muted: false, highlight: true },
                        { label: "المتبقي على بيانات أتعاب معلقة وجزئية", value: pendingRemainder + partialRemainder, indent: true, muted: true },
                        { label: "المتبقي على بيانات أتعاب متأخرة", value: overdueRemainder, indent: true, muted: true },
                      ].map(row => (
                        <div key={row.label} className={`flex items-center justify-between py-2.5 ${row.indent ? "ps-5 border-dashed" : ""} border-b ${isDark ? "border-white/[0.03]" : "border-slate-50"} ${row.highlight ? "bg-emerald-500/[0.02] dark:bg-emerald-500/[0.04] px-2 rounded-xl" : ""}`}>
                          <span className={`text-[12px] ${row.highlight ? "font-bold text-emerald-500" : row.muted ? isDark ? "text-zinc-500" : "text-slate-400" : isDark ? "text-zinc-300" : "text-slate-700"}`}>{row.label}</span>
                          <span className={`font-mono text-[12px] font-black ${row.highlight ? "text-emerald-500" : row.muted ? isDark ? "text-zinc-500" : "text-slate-400" : isDark ? "text-zinc-200" : "text-slate-700"}`}>{row.value.toLocaleString()} ر.س</span>
                        </div>
                      ))}
                    </div>

                    {/* لماذا لا يوجد صافي ربح هنا: لا مصدر لمصروفات المكتب. */}
                    <div className={`p-4 rounded-2xl border flex items-start gap-2.5 text-[11px] leading-relaxed ${
                      isDark ? "border-amber-500/20 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"
                    }`}>
                      <Warning size={14} weight="fill" className="flex-shrink-0 mt-0.5" />
                      <span>
                        هذا ملخص تحصيل وليس قائمة أرباح وخسائر. المبالغ أعلاه كما صدرت في بيانات الأتعاب.
                        {vatIncluded > 0 && " تشمل المبالغ ضريبة القيمة المضافة المبيّنة في تلك البيانات."}
                        ومصروفات المكتب تُسجَّل في تبويب «المصروفات» ولا تُطرح منها، فلا يُحتسب هنا صافي ربح ولا هامش.
                        احتساب الأرباح والإقرار الضريبي يتمّان في دفاتر مكتبك.
                      </span>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* ── l6-ledger: الوقت · الأمانات · المصروفات (components/dashboard/financeLedger) ── */}
            {(activeTab === "time" || activeTab === "trust" || activeTab === "lawyerExpenses") && (
              <motion.div key={activeTab} initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                <LedgerTabBody kind={activeTab === "lawyerExpenses" ? "expenses" : activeTab} isDark={isDark} statementHref={statementHref} />
              </motion.div>
            )}

          </AnimatePresence>
        </>
      )}

      {/* ── النافذة الزجاجية التفاعلية المنبثقة: إنشاء فاتورة جديدة ── */}
      <AnimatePresence>
        {isInvoiceModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">

            {/* الخلفية المعتمة والزجاج المشوش */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsInvoiceModalOpen(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-md"
            />

            {/* محتوى النافذة المنبثقة مع spring physics */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              transition={{ type: "spring", stiffness: 120, damping: 18 }}
              className={`relative z-10 w-full max-w-lg p-6 md:p-8 rounded-[2.5rem] border text-right shadow-2xl ${
                isDark
                  ? "bg-zinc-950/90 border-white/10 text-zinc-100"
                  : "bg-white border-slate-200 text-slate-800"
              }`}
            >

              {/* إغلاق */}
              <button
                onClick={() => setIsInvoiceModalOpen(false)}
                aria-label="إغلاق نافذة إصدار بيان الأتعاب"
                className="absolute top-6 left-6 p-2 rounded-2xl bg-black/[0.04] dark:bg-white/[0.04] hover:bg-black/[0.08] transition-colors cursor-pointer"
              >
                <X size={14} className={isDark ? "text-zinc-400" : "text-slate-500"} />
              </button>

              <div className="flex items-center gap-2 mb-6">
                <span className="p-2.5 rounded-2xl bg-[#0B3D2E]/10 dark:bg-[#0B3D2E]/25 text-[#C8A762]">
                  <Receipt size={18} weight="duotone" />
                </span>
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight">إصدار بيان أتعاب جديد</h2>
                  {/* Owner ٤٣٠: the full label on the issue modal. */}
                  <p className="mt-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">{FEE_STATEMENT_LABEL}</p>
                </div>
              </div>

              <AnimatePresence mode="wait">
                {isSubmitting ? (
                  // شاشة الانتظار أثناء الحفظ على الخادم.
                  // النص السابق كان يعد بـ«فحص المطابقة وحساب الضريبة بالذكاء
                  // الاصطناعي»؛ الطلب يكتب صف فاتورة واحداً ولا يحسب ضريبة.
                  <motion.div
                    key="shimmer"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="py-12 space-y-6 text-center"
                  >
                    <div className="relative w-16 h-16 mx-auto">
                      <motion.div
                        className="absolute inset-0 rounded-full border-4 border-[#C8A762]/20 border-t-[#C8A762]"
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                      />
                    </div>
                    <div className="space-y-2">
                      <p className="text-sm font-bold text-slate-700 dark:text-zinc-300">
                        جارٍ حفظ بيان الأتعاب...
                      </p>
                      <p className="text-[11px] text-slate-400 dark:text-zinc-500 max-w-xs mx-auto leading-relaxed">
                        يتم تسجيل بيان الأتعاب في سجلّك المالي على المنصة.
                      </p>
                    </div>
                  </motion.div>
                ) : (
                  // نموذج المدخلات التفاعلي
                  <motion.form
                    key="form"
                    onSubmit={handleCreateInvoice}
                    className="space-y-4"
                  >
                    {/* A-24: قائمة لم تُقرأ لا تُعرض فارغة كأنها لا شيء */}
                    {(pickerFailed.clients || pickerFailed.contracts || pickerFailed.cases) && (
                      <div role="alert" className={`flex flex-wrap items-center gap-2 rounded-2xl border px-4 py-3 text-[11px] font-bold ${
                        isDark ? "border-amber-500/20 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"
                      }`}>
                        <Warning size={14} weight="fill" className="flex-shrink-0" />
                        <span className="flex-1 min-w-0">
                          تعذّر تحميل {[pickerFailed.clients && "دليل الموكلين", pickerFailed.contracts && "العقود", pickerFailed.cases && "القضايا"].filter(Boolean).join(" و")}، فلا تظهر في القوائم أدناه.
                        </span>
                        <button type="button" onClick={retryPickers} className="underline underline-offset-2">
                          إعادة المحاولة
                        </button>
                      </div>
                    )}

                    {/* الموكّل من الدليل (CODE-F21): الاسم والنوع يقرؤهما الخادم من البطاقة */}
                    {crmClients && crmClients.length > 0 && (
                      <div className="space-y-1.5">
                        <label htmlFor="inv-client-card" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">الموكّل من دليل موكليك:</label>
                        <select
                          id="inv-client-card"
                          value={newInvClientId ? clientOptionValue({ source: "card", id: newInvClientId }) : ""}
                          disabled={clientPickBusy}
                          onChange={(e) => { void pickClientOption(e.target.value); }}
                          className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-bold ${
                            isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          <option value="">
                            {clientPickBusy ? "جارٍ إنشاء بطاقة الموكّل..." : "— عميل غير مسجّل في الدليل (اكتب اسمه أدناه) —"}
                          </option>
                          {newInvClientId && !crmClients.some((c) => c.source === "card" && c.id === newInvClientId) && (
                            <option value={clientOptionValue({ source: "card", id: newInvClientId })}>موكّل العقد المختار</option>
                          )}
                          {crmClients.map((c) => (
                            <option key={clientOptionValue(c)} value={clientOptionValue(c)}>
                              {clientOptionLabel(c)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* N01-8 / N01-10: العقد الذي يُصدر عنه البيان (اختياري) */}
                    {crmContracts && crmContracts.length > 0 && (
                      <div className="space-y-1.5">
                        <label htmlFor="inv-contract" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">العقد (اختياري):</label>
                        {/* A-56: a cut contract list carries a search by title that asks the server */}
                        {(contractsCut || contractQuery !== "") && (
                          <input
                            type="search"
                            value={contractQuery}
                            maxLength={80}
                            onChange={(e) => searchContracts(e.target.value)}
                            placeholder="ابحث عن عقد بعنوانه…"
                            aria-label="ابحث عن عقد"
                            className={`w-full rounded-2xl border px-4 py-2.5 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right ${
                              isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                            }`}
                          />
                        )}
                        <select
                          id="inv-contract"
                          value={newInvContractId}
                          onChange={(e) => pickContract(e.target.value)}
                          className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-bold ${
                            isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          <option value="">{contractsSearching ? "جارٍ التحميل…" : "— بلا عقد —"}</option>
                          {withSelectedCase(
                            contractResults === null ? crmContracts : crmContracts.filter((k) => contractResults.includes(k.id)),
                            newInvContractId,
                            crmContracts.find((k) => k.id === newInvContractId) ?? null,
                          )
                            .filter((k) => !newInvClientId || !k.lawyerClientId || k.lawyerClientId === newInvClientId || k.id === newInvContractId)
                            .map((k) => (
                              <option key={k.id} value={k.id}>{k.title}</option>
                            ))}
                        </select>
                        {/* A-56: what the list is, then what the search found */}
                        {contractsCut && contractQuery === "" && (
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                            تعرض القائمة أحدث العقود فقط — ابحث بعنوان العقد، أو اختر الموكّل من الدليل لتظهر كل عقوده.
                          </p>
                        )}
                        {searchFailed.contracts && (
                          <p role="alert" className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                            تعذّر البحث في العقود.
                            <button type="button" onClick={() => loadContractSearch(caseSearchTerm(contractQuery))} className="underline underline-offset-2">إعادة المحاولة</button>
                          </p>
                        )}
                        {searchFailed.clientContracts && (
                          <p role="alert" className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                            تعذّر تحميل كل عقود هذا الموكّل.
                            <button type="button" onClick={() => loadClientContracts(newInvClientId)} className="underline underline-offset-2">إعادة المحاولة</button>
                          </p>
                        )}
                        {contractResults !== null && !contractsSearching && !searchFailed.contracts && (contractResults.length === 0 || contractResultCut) && (
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                            {contractResults.length === 0 ? "لا توجد عقود مطابقة." : "النتائج أكثر مما يُعرض — زد كلمات البحث."}
                          </p>
                        )}
                      </div>
                    )}

                    {/* حقل العميل — حين لا يُختار موكّل من الدليل */}
                    {!newInvClientId && (
                    <>
                    <div className="space-y-1.5">
                      <label htmlFor="inv-client-name" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">اسم العميل (فرد أو جهة):</label>
                      <input
                        id="inv-client-name"
                        required
                        type="text"
                        value={newInvClient}
                        onChange={(e) => setNewInvClient(e.target.value)}
                        placeholder="اسم الفرد أو الاسم التجاري للجهة..."
                        className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right ${
                          isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      />
                    </div>

                    {/* نوع العميل — يُحدَّد صراحةً، لا افتراض */}
                    <div className="space-y-1.5" role="radiogroup" aria-labelledby="inv-client-type-label">
                      <p id="inv-client-type-label" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">نوع العميل:</p>
                      <div className="grid grid-cols-2 gap-3">
                        {([
                          { key: "individual" as const, label: "فرد" },
                          { key: "company" as const, label: "شركة أو جهة" },
                        ]).map((t) => {
                          const on = newInvClientType === t.key;
                          return (
                            <button
                              key={t.key}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              onClick={() => setNewInvClientType(t.key)}
                              className={`rounded-2xl border px-4 py-2.5 text-[12px] font-black transition-all cursor-pointer ${
                                on
                                  ? "border-[#C8A762] bg-[#C8A762]/10 text-[#C8A762]"
                                  : isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-300" : "border-slate-200 bg-slate-50 text-slate-700"
                              }`}
                            >
                              {t.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    </>
                    )}

                    {/* قضية الموكّل المختار (CODE-F21): تُربط بالمعرّف، وعنوانها من القضية نفسها */}
                    {/* A-56: the list is his latest cases; the search box asks the server for any other */}
                    {isSupabaseMode && (
                      <div className="space-y-1.5">
                        <label htmlFor="inv-case" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">القضية (اختياري):</label>
                        <input
                          type="search"
                          value={caseQuery}
                          maxLength={80}
                          onChange={(e) => searchCases(e.target.value)}
                          placeholder="ابحث عن قضية بالعنوان أو اسم الموكل…"
                          aria-label="ابحث عن قضية"
                          className={`w-full rounded-2xl border px-4 py-2.5 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right ${
                            isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        />
                        <select
                          id="inv-case"
                          value={newInvCaseId}
                          onChange={(e) => {
                            // A-56: the picked case keeps its title when a later search hides it
                            const id = e.target.value;
                            const title = clientCases.find((c) => c.id === id)?.title;
                            if (id && title !== undefined) setCaseTitles((prev) => ({ ...prev, [id]: title }));
                            setNewInvCaseId(id);
                          }}
                          className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-bold ${
                            isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          <option value="">{casesSearching ? "جارٍ التحميل…" : "— بلا قضية محددة —"}</option>
                          {withSelectedCase(
                            clientCases,
                            newInvCaseId,
                            newInvCaseId ? { id: newInvCaseId, title: caseTitles[newInvCaseId] ?? "القضية المختارة" } : null,
                          ).map((c) => (
                            <option key={c.id} value={c.id}>{c.title}</option>
                          ))}
                        </select>
                        {searchFailed.cases && (
                          <p role="alert" className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-amber-700 dark:text-amber-400">
                            تعذّر البحث في القضايا.
                            <button type="button" onClick={() => loadCaseSearch(newInvClientId, caseSearchTerm(caseQuery))} className="underline underline-offset-2">إعادة المحاولة</button>
                          </p>
                        )}
                        {caseQuery !== "" && !searchFailed.cases && (() => {
                          const note = caseSearchNote({
                            offered: true,
                            query: caseQuery,
                            searching: casesSearching,
                            resultCount: clientCases.length,
                            resultCut: caseResultCut,
                          });
                          return note ? <p className="text-[11px] text-slate-500 dark:text-zinc-400">{note}</p> : null;
                        })()}
                      </div>
                    )}

                    {/* حقل القضية النصي — حين لا تُختار قضية بالمعرّف */}
                    {!newInvCaseId && (
                    <div className="space-y-1.5">
                      <label htmlFor="inv-case-title" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">القضية أو المعاملة المرتبطة بها (اختياري):</label>
                      <input
                        id="inv-case-title"
                        type="text"
                        value={newInvCase}
                        onChange={(e) => setNewInvCase(e.target.value)}
                        placeholder="مثال: نزاع تجاري، استشارة عمالية..."
                        className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right ${
                          isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      />
                    </div>
                    )}

                    {/* حقل الوصف وقيمة الأتعاب في سطر واحد */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label htmlFor="inv-fee" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">قيمة الأتعاب المقررة قبل الضريبة (ر.س):</label>
                        <input
                          id="inv-fee"
                          required={!newInvOnBehalf.trim()}
                          type="text"
                          inputMode="decimal"
                          dir="ltr"
                          value={newInvFee}
                          onChange={(e) => setNewInvFee(latinAmountInput(e.target.value))}
                          placeholder="مثال: ٢٥٠٠٠"
                          className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-semibold font-mono ${
                            isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">طريقة احتساب الدفعة:</label>
                        <select
                          value={newInvType}
                          onChange={(e) => setNewInvType(e.target.value as FeeType)}
                          className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-bold ${
                            isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          <option value="full">أتعاب أصلية كاملة</option>
                          <option value="partial">دفعة جزئية (مرحلية)</option>
                        </select>
                      </div>
                    </div>

                    {/* القاعدة ح٢: ما دفعه المكتب باسم الموكّل يُستحق عليه ولا يدخل في وعاء الضريبة */}
                    <div className="space-y-1.5">
                      <label htmlFor="inv-on-behalf" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">مدفوعات باسم الموكّل (ر.س) — اختياري:</label>
                      <input
                        id="inv-on-behalf"
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        value={newInvOnBehalf}
                        onChange={(e) => setNewInvOnBehalf(latinAmountInput(e.target.value))}
                        aria-describedby="inv-on-behalf-hint"
                        placeholder="مثال: ٥٠٠"
                        className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-semibold font-mono ${
                          isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      />
                      <p id="inv-on-behalf-hint" className="text-[10px] leading-relaxed text-slate-500 dark:text-zinc-400">
                        رسوم أو مبالغ دفعتها وإيصالها باسم الموكّل نفسه: تُضاف إلى المستحق عليه ولا تُحسب عليها ضريبة.
                        إن كان الإيصال باسمك أو باسم المكتب فاكتبها ضمن الأتعاب.
                        وما سجّلته في تبويب «المصروفات» يصدر من بيان الأتعاب هناك، فلا تكرّره هنا.
                      </p>
                    </div>

                    {/* N01-11 (Q484): الضريبة ١٥٪ فقط مع رقم ضريبي، وإلا «غير خاضع» — من جواب الخادم نفسه */}
                    <VatPreview feeText={newInvFee} onBehalfText={newInvOnBehalf} issuer={issuer} />

                    {/* حقل تفاصيل الفاتورة */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">تفاصيل الخدمة أو البند:</label>
                      <textarea
                        value={newInvDesc}
                        onChange={(e) => setNewInvDesc(e.target.value)}
                        placeholder="اكتب بنود بيان الأتعاب باختصار... مثل: أتعاب المرافعة في الدعوى التجارية عن الجلسة الأولى..."
                        rows={3}
                        className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right resize-none leading-relaxed ${
                          isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                        }`}
                      />
                    </div>

                    {invoiceError && (
                      <div className={`p-3 rounded-xl flex items-center gap-2 text-[11px] font-semibold ${isDark ? "bg-red-500/10 border border-red-500/20 text-red-400" : "bg-red-50 border border-red-200 text-red-700"}`}>
                        <Warning size={14} weight="fill" className="flex-shrink-0" />
                        <span>{invoiceError}{" "}<LimitRefusalLink message={invoiceError} /></span>
                      </div>
                    )}

                    <div className="pt-4 flex gap-3">
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        type="submit"
                        className="flex-1 py-3 rounded-2xl text-xs font-black bg-[#0B3D2E] text-[#C8A762] hover:bg-[#07241b] shadow-lg shadow-[#0B3D2E]/10 cursor-pointer"
                      >
                        حفظ بيان الأتعاب وإصداره
                      </motion.button>
                      <motion.button
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        type="button"
                        onClick={() => setIsInvoiceModalOpen(false)}
                        className={`px-6 py-3 rounded-2xl text-xs font-black border cursor-pointer ${
                          isDark ? "border-white/[0.08] bg-zinc-900 text-zinc-400" : "border-slate-200 bg-slate-50 text-slate-500"
                        }`}
                      >
                        إلغاء
                      </motion.button>
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── نافذة تأكيد تحصيل الفاتورة (نقداً / تحويل بنكي) ── */}
      <AnimatePresence>
        {liveCollectTarget && (() => {
          const alreadyCollected = Number(liveCollectTarget.paidAmount) || 0;
          const totalFee = Number(liveCollectTarget.totalFee) || 0;
          const remaining = totalFee - alreadyCollected;
          const closeCollect = () => { if (!isCollecting) setCollectTarget(null); };
          // زر التسجيل يحمل المبلغ نفسه (UX04): «تسجيل ١٥٠ ر.س».
          const amountNum = parseFloat(collectAmount);
          const amountValid = Number.isFinite(amountNum) && amountNum > 0 && amountNum <= remaining;
          const canSubmit = collectFresh && !!collectMethod && amountValid && !isCollecting;

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">

              {/* الخلفية المعتمة */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={closeCollect}
                className="absolute inset-0 bg-black/60 backdrop-blur-md"
              />

              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                transition={{ type: "spring", stiffness: 120, damping: 18 }}
                className={`relative z-10 w-full max-w-md p-6 md:p-7 rounded-[2.5rem] border text-right shadow-2xl ${
                  isDark
                    ? "bg-zinc-950/90 border-white/10 text-zinc-100"
                    : "bg-white border-slate-200 text-slate-800"
                }`}
              >
                {/* إغلاق */}
                <button
                  onClick={closeCollect}
                  disabled={isCollecting}
                  aria-label="إغلاق نافذة تسجيل التحصيل"
                  className="absolute top-6 left-6 p-2 rounded-2xl bg-black/[0.04] dark:bg-white/[0.04] hover:bg-black/[0.08] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <X size={14} className={isDark ? "text-zinc-400" : "text-slate-500"} />
                </button>

                <div className="flex items-center gap-2 mb-5">
                  <span className="p-2.5 rounded-2xl bg-emerald-500/10 text-emerald-500">
                    <CheckCircle size={18} weight="duotone" />
                  </span>
                  <h2 className="text-lg font-extrabold tracking-tight">تسجيل تحصيل بيان الأتعاب</h2>
                </div>

                <form onSubmit={handleCollect} className="space-y-4">

                  {/* ملخص الفاتورة المستهدفة */}
                  <div className={`rounded-2xl border p-4 space-y-2 ${isDark ? "border-white/[0.06] bg-zinc-900/50" : "border-slate-200 bg-slate-50"}`}>
                    <div className="flex items-center justify-between gap-3">
                      <span className={`text-[12px] font-black truncate ${isDark ? "text-zinc-200" : "text-slate-800"}`}>{liveCollectTarget.client}</span>
                      <span className={`text-[9px] font-mono ${isDark ? "text-zinc-600" : "text-slate-400"}`} title={liveCollectTarget.id}>{statementReference(liveCollectTarget.id)}</span>
                    </div>
                    <div className={`flex items-center justify-between text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                      <span>إجمالي بيان الأتعاب</span>
                      <span className="font-mono font-bold text-slate-700 dark:text-zinc-300">{totalFee.toLocaleString()} ر.س</span>
                    </div>
                    {alreadyCollected > 0 && (
                      <div className={`flex items-center justify-between text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                        <span>محصّل سابقاً</span>
                        <span className="font-mono font-bold text-blue-500">{alreadyCollected.toLocaleString()} ر.س</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className={isDark ? "text-zinc-400" : "text-slate-600"}>المتبقي للتحصيل</span>
                      <span className="font-mono font-black text-emerald-500">{remaining.toLocaleString()} ر.س</span>
                    </div>
                  </div>

                  {/* طريقة استلام المبلغ */}
                  <div className="space-y-2">
                    <p id="collect-method-label" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">كيف استلمت المبلغ؟ (اختر واحدة)</p>
                    <div className="grid grid-cols-2 gap-3" role="group" aria-labelledby="collect-method-label">
                      {COLLECT_METHODS.map(m => {
                        const MIcon = m.icon;
                        const isActive = collectMethod === m.key;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => setCollectMethod(m.key)}
                            disabled={isCollecting}
                            aria-pressed={isActive}
                            className={`rounded-2xl border p-3 text-right transition-all cursor-pointer disabled:cursor-not-allowed ${
                              isActive
                                ? "border-[#C8A762] bg-[#C8A762]/10"
                                : isDark ? "border-white/[0.08] bg-zinc-900/60 hover:border-white/20" : "border-slate-200 bg-slate-50 hover:border-slate-300"
                            }`}
                          >
                            <MIcon size={18} weight="duotone" className={isActive ? "text-[#C8A762]" : isDark ? "text-zinc-500" : "text-slate-400"} />
                            <p className={`text-[12px] font-black mt-1.5 ${isActive ? "text-[#C8A762]" : isDark ? "text-zinc-300" : "text-slate-700"}`}>{m.label}</p>
                            <p className={`text-[9px] leading-relaxed mt-0.5 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>{m.hint}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* المبلغ المستلم الآن — صريح دائماً (UX04) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="collect-amount" className="block text-[11px] font-bold text-slate-500 dark:text-zinc-400">
                        المبلغ المستلم الآن (ر.س):
                      </label>
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setCollectAmount(String(Math.round(remaining * 100) / 100))}
                          disabled={isCollecting}
                          className="text-[10px] font-black text-[#C8A762] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          المتبقي كاملاً ({remaining.toLocaleString()} ر.س)
                        </button>
                      )}
                    </div>
                    <input
                      id="collect-amount"
                      required
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={collectAmount}
                      onChange={(e) => setCollectAmount(latinAmountInput(e.target.value))}
                      disabled={isCollecting}
                      placeholder="مثال: ١٥٠"
                      className={`w-full rounded-2xl border px-4 py-3 text-[12px] outline-none focus:border-[#C8A762]/50 transition-all text-right font-semibold font-mono disabled:opacity-60 ${
                        isDark ? "border-white/[0.08] bg-zinc-900/60 text-zinc-200" : "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    />
                  </div>

                  {/* تنبيه: القيد نهائي ولا يمكن التراجع عنه من هنا */}
                  <div className={`p-3 rounded-xl border flex items-start gap-2 text-[10px] leading-relaxed ${
                    isDark ? "border-amber-500/20 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"
                  }`}>
                    <Warning size={13} weight="fill" className="flex-shrink-0 mt-0.5" />
                    <span>
                      هذا قيد محاسبي يدوي لمبلغ استلمته خارج المنصة، وليس عملية دفع إلكتروني.
                      لا يمكن التراجع عنه من هذه الصفحة بعد التأكيد.
                    </span>
                  </div>

                  {collectError && (
                    <div className={`p-3 rounded-xl flex items-center gap-2 text-[11px] font-semibold ${isDark ? "bg-red-500/10 border border-red-500/20 text-red-400" : "bg-red-50 border border-red-200 text-red-700"}`}>
                      <Warning size={14} weight="fill" className="flex-shrink-0" />
                      <span>{collectError}</span>
                    </div>
                  )}

                  <div className="pt-2 flex gap-3">
                    <motion.button
                      whileHover={isCollecting ? undefined : { scale: 1.02 }}
                      whileTap={isCollecting ? undefined : { scale: 0.98 }}
                      type="submit"
                      disabled={!canSubmit}
                      className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl text-xs font-black bg-[#0B3D2E] text-[#C8A762] hover:bg-[#07241b] shadow-lg shadow-[#0B3D2E]/10 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
                    >
                      {isCollecting ? (
                        <>
                          <motion.span
                            className="w-3.5 h-3.5 rounded-full border-2 border-[#C8A762]/30 border-t-[#C8A762]"
                            animate={{ rotate: 360 }}
                            transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                          />
                          جارٍ تسجيل التحصيل...
                        </>
                      ) : !collectFresh ? "جارٍ تحديث الأرقام من الخادم..."
                        : amountValid ? `تسجيل ${amountNum.toLocaleString()} ر.س`
                        : "تسجيل تحصيل"}
                    </motion.button>
                    <motion.button
                      whileHover={isCollecting ? undefined : { scale: 1.02 }}
                      whileTap={isCollecting ? undefined : { scale: 0.98 }}
                      type="button"
                      onClick={closeCollect}
                      disabled={isCollecting}
                      className={`px-6 py-3 rounded-2xl text-xs font-black border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        isDark ? "border-white/[0.08] bg-zinc-900 text-zinc-400" : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      إلغاء
                    </motion.button>
                  </div>
                </form>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

      {/* N01-12: بيان الأتعاب على الورق المروّس لجهة الإصدار — «طباعة / حفظ PDF» من المتصفح */}
      {printTarget && (
        <InvoicePrintDocument
          inv={printTarget}
          scope={printTarget.vat?.scope ?? (issuer.status === "ready" ? issuer.scope : "lawyer")}
          issuerName={issuer.status === "ready" ? issuer.name : ""}
          onDone={() => setPrintTarget(null)}
        />
      )}
    </div>
  );
}
