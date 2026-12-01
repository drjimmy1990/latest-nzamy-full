"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  BookBookmark,
  BookOpen,
  CalendarBlank,
  Check,
  CreditCard,
  FloppyDisk,
  Gear,
  Lock,
  LockOpen,
  Plus,
  Shield,
  Sliders,
  SpinnerGap,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { LibraryPublicGuardSettings } from "./_library-public-guard";
import { LibraryPointsGateSettings } from "./_library-points-gate";
import { LibraryRulesSettings } from "./_library-rules";
import { LibraryReaderDisplaySettings } from "./_library-reader-display";
import { DraftAndAiHistorySettings } from "./_draft-and-ai-history";
import { isBillingCompanyComplete } from "@/lib/payments/moyasarConfig";
import type { GatewayDiagnostic, KeyMode } from "@/lib/payments/gatewayDiagnostic";
import { PaymentRulesCard } from "./_components/PaymentRulesCard";
import { PlatformLicenceCard } from "./_components/PlatformLicenceCard";
import { OfficialProfilesCard } from "./_components/OfficialProfilesCard";
import { FirmRulesCard } from "./_components/FirmRulesCard";
import { SimpleContractPriceCard } from "./_components/SimpleContractPriceCard";
import { DrafterRevisionsCard } from "./_components/DrafterRevisionsCard";
import { SignupPhoneOtpCard } from "./_components/SignupPhoneOtpCard";
import { EmailTestCard } from "./_components/EmailTestCard";
import { IntegrationStatusCard } from "./_components/IntegrationStatusCard";
import { LibraryCounterCard } from "./_components/LibraryCounterCard";

// ─── Types ────────────────────────────────────────────────────────────────────

interface TierLimit {
  tier: string;
  label: string;
  cases: number;
  contracts: number;
  credits: number;
}

interface SettingsData {
  library_free_article_limit?: { default: number };
  library_whitelisted_laws?: { slugs: string[] };
  tier_limits?: TierLimit[];
  payments_gateway?: { status: "disabled" | "test" | "live"; provider?: string | null };
  library_status?: { status: "open" | "closed"; message?: string | null };
  founder_campaign?: { starts_on?: unknown; ends_on?: unknown; library_days?: unknown };
  billing_company?: { legal_name_ar?: unknown; cr_number?: unknown; vat_number?: unknown; address_ar?: unknown };
}

const KEY_MODE_AR: Record<KeyMode, string> = {
  test: "تجريبي",
  live: "مباشر",
  missing: "غير مضبوط",
  other: "صيغة غير صالحة",
};

const isKeyMode = (v: unknown): v is KeyMode => v === "test" || v === "live" || v === "missing" || v === "other";

/** GET /api/v1/admin/payments/gateway-status, or null for any other shape. */
function asGatewayDiagnostic(v: unknown): GatewayDiagnostic | null {
  if (typeof v !== "object" || v === null) return null;
  const d = v as Partial<GatewayDiagnostic>;
  const e = d.effective;
  const k = d.keys;
  if (!e || typeof e.enabled !== "boolean") return null;
  if (e.enabled && e.mode !== "test" && e.mode !== "live") return null;
  if (!e.enabled && (typeof e.reasonAr !== "string" || !e.reasonAr)) return null;
  if (!k || !isKeyMode(k.secretKeyMode) || !isKeyMode(k.publishableKeyMode) || typeof k.webhookSecretSet !== "boolean") {
    return null;
  }
  return d as GatewayDiagnostic;
}

/** The diagnostic, or null when the endpoint fails — never a guessed state. */
async function fetchGatewayDiagnostic(): Promise<GatewayDiagnostic | null> {
  try {
    const res = await fetch("/api/v1/admin/payments/gateway-status", { cache: "no-store" });
    return res.ok ? asGatewayDiagnostic(await res.json()) : null;
  } catch {
    return null;
  }
}

/** The providers the settings route accepts (moyasarConfig.paymentsGatewaySettingIssue). */
type PaymentProvider = "moyasar" | "stub";

/** platform_settings.billing_company, as edited here ("" = not filled). */
interface BillingCompanyForm {
  legal_name_ar: string;
  cr_number: string;
  vat_number: string;
  address_ar: string;
}

const EMPTY_BILLING_COMPANY: BillingCompanyForm = { legal_name_ar: "", cr_number: "", vat_number: "", address_ar: "" };

const BILLING_COMPANY_FIELDS: ReadonlyArray<{ key: keyof BillingCompanyForm; label: string; hint?: string; ltr?: boolean }> = [
  { key: "legal_name_ar", label: "الاسم النظامي للمنشأة" },
  { key: "cr_number", label: "رقم السجل التجاري", ltr: true },
  { key: "vat_number", label: "الرقم الضريبي", hint: "15 رقماً، يبدأ بـ 3 وينتهي بـ 3", ltr: true },
  { key: "address_ar", label: "العنوان" },
];

/** A stored string field, else "" (an empty input). */
function storedText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The form as the setting stores it: trimmed, "" → null. */
function billingCompanyValue(form: BillingCompanyForm) {
  const clean = (v: string) => (v.trim() === "" ? null : v.trim());
  return {
    legal_name_ar: clean(form.legal_name_ar),
    cr_number: clean(form.cr_number),
    vat_number: clean(form.vat_number),
    address_ar: clean(form.address_ar),
  };
}

/** A `YYYY-MM-DD` string from the stored setting, else "" (an empty date field). */
function storedDay(value: unknown): string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
}

const TIER_META: Record<string, { label: string; color: string; bg: string }> = {
  free:       { label: "مجاني",      color: "text-slate-400",  bg: "bg-slate-400/10" },
  ai:         { label: "AI",         color: "text-cyan-400",   bg: "bg-cyan-400/10" },
  pro:        { label: "Pro",        color: "text-blue-500",   bg: "bg-blue-500/10" },
  max:        { label: "Max",        color: "text-violet-500", bg: "bg-violet-500/10" },
  enterprise: { label: "Enterprise", color: "text-amber-500",  bg: "bg-amber-500/10" },
};

const DEFAULT_TIERS: TierLimit[] = [
  { tier: "free",       label: "مجاني",      cases: 5,  contracts: 3,  credits: 20 },
  { tier: "ai",         label: "AI",         cases: 15, contracts: 10, credits: 150 },
  { tier: "pro",        label: "Pro",        cases: -1, contracts: 20, credits: 300 },
  { tier: "max",        label: "Max",        cases: -1, contracts: -1, credits: 1200 },
  { tier: "enterprise", label: "Enterprise", cases: -1, contracts: -1, credits: -1 },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminSettingsPage() {
  // Always true here: the admin layout wraps the console in ForceDarkTheme.
  const { isDark } = useTheme();

  // ── State ──
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "info" } | null>(null);

  // Library settings
  const [freeArticleLimit, setFreeArticleLimit] = useState(5);
  const [whitelistedSlugs, setWhitelistedSlugs] = useState<string[]>([]);
  const [newSlug, setNewSlug] = useState("");

  // Tier limits
  const [tierLimits, setTierLimits] = useState<TierLimit[]>(DEFAULT_TIERS);

  // Payment gateway
  const [paymentStatus, setPaymentStatus] = useState<"disabled" | "test" | "live">("disabled");
  const [paymentProvider, setPaymentProvider] = useState<PaymentProvider>("moyasar");
  // What the server really does with the saved gateway and its keys; null
  // until loaded or when the diagnostic fails (then nothing is shown).
  const [gatewayDiag, setGatewayDiag] = useState<GatewayDiagnostic | null>(null);

  // The receipt's issuer (billing_company); live needs all four filled.
  const [billingCompany, setBillingCompany] = useState<BillingCompanyForm>(EMPTY_BILLING_COMPANY);

  // Legal library open/close switch. Defaults to "open" so a failed settings
  // load never renders this control as if the library were already closed.
  const [libraryStatus, setLibraryStatus] = useState<"open" | "closed">("open");
  const [libraryMessage, setLibraryMessage] = useState<string>("");
  const [confirmCloseLibrary, setConfirmCloseLibrary] = useState(false);

  // Founder campaign dates (owner ٢١٨ / ٢٢٥, 20261021_50). An empty field
  // saves as null = the campaign is off. library_days is not edited here; the
  // loaded value is kept (90 when it is missing or out of range). Since
  // 20261026_01 (owner, 25 Oct) a signup earns nothing from these dates; the
  // paid founder membership (P3) will use them.
  const [founderStartsOn, setFounderStartsOn] = useState("");
  const [founderEndsOn, setFounderEndsOn] = useState("");
  const [founderLibraryDays, setFounderLibraryDays] = useState(90);

  // ── Styles ──
  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";

  const muted = isDark ? "text-zinc-500" : "text-slate-400";

  // ── Toast Helper ──
  const showToast = useCallback((message: string, type: "success" | "error" | "info" = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  // ── Gateway diagnostic ──
  const loadGatewayStatus = useCallback(async () => {
    setGatewayDiag(await fetchGatewayDiagnostic());
  }, []);

  useEffect(() => {
    void fetchGatewayDiagnostic().then(setGatewayDiag);
  }, []);

  // ── Load Settings ──
  useEffect(() => {
    setLoading(true);
    setError(null);
    fetch("/api/v1/admin/settings")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: SettingsData | { data: SettingsData }) => {
        // Route returns { data: {...} }; tolerate either shape.
        const settings = (data as { data?: SettingsData })?.data ?? (data as SettingsData);
        if (settings.library_free_article_limit?.default != null) {
          setFreeArticleLimit(settings.library_free_article_limit.default);
        }
        if (Array.isArray(settings.library_whitelisted_laws?.slugs)) {
          setWhitelistedSlugs(settings.library_whitelisted_laws.slugs);
        }
        if (Array.isArray(settings.tier_limits) && settings.tier_limits.length > 0) {
          setTierLimits(
            settings.tier_limits.map((t) => ({
              ...t,
              label: TIER_META[t.tier]?.label ?? t.tier,
            })),
          );
        }
        if (settings.payments_gateway?.status) {
          setPaymentStatus(settings.payments_gateway.status);
        }
        if (settings.payments_gateway?.provider === "stub") {
          setPaymentProvider("stub");
        }
        if (settings.billing_company && typeof settings.billing_company === "object") {
          const b = settings.billing_company;
          setBillingCompany({
            legal_name_ar: storedText(b.legal_name_ar),
            cr_number: storedText(b.cr_number),
            vat_number: storedText(b.vat_number),
            address_ar: storedText(b.address_ar),
          });
        }
        if (settings.library_status?.status) {
          setLibraryStatus(settings.library_status.status);
        }
        if (typeof settings.library_status?.message === "string") {
          setLibraryMessage(settings.library_status.message);
        }
        if (settings.founder_campaign && typeof settings.founder_campaign === "object") {
          setFounderStartsOn(storedDay(settings.founder_campaign.starts_on));
          setFounderEndsOn(storedDay(settings.founder_campaign.ends_on));
          const days = settings.founder_campaign.library_days;
          if (typeof days === "number" && Number.isInteger(days) && days >= 1 && days <= 3650) {
            setFounderLibraryDays(days);
          }
        }
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load settings:", err);
        setError("تعذر تحميل الإعدادات. يتم عرض القيم الافتراضية.");
        setLoading(false);
      });
  }, []);

  // ── Save Helpers ──
  async function saveSettingKey(key: string, value: unknown, toastMessage: string): Promise<boolean> {
    setSaving(key);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, value }),
      });
      if (!res.ok) {
        // The route's own Arabic reason (e.g. a refused date) — the admin
        // must see why a value was not saved, not a generic failure.
        const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
        if (typeof body?.error === "string" && body.error) {
          showToast(body.error, "error");
          return false;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      showToast(toastMessage, "success");
      return true;
    } catch (err) {
      console.error("Failed to save setting:", err);
      showToast("فشل في حفظ الإعدادات. حاول مرة أخرى.", "error");
      return false;
    } finally {
      setSaving(null);
    }
  }

  function saveLibraryLimit() {
    saveSettingKey("library_free_article_limit", { default: freeArticleLimit }, "تم حفظ عدد المواد المجانية بنجاح.");
  }

  function saveWhitelistedLaws() {
    saveSettingKey("library_whitelisted_laws", { slugs: whitelistedSlugs }, "تم حفظ القوانين المجانية بنجاح.");
  }

  function saveTierLimits() {
    saveSettingKey("tier_limits", tierLimits, "تم حفظ حدود الاستخدام لجميع المستويات.");
  }

  async function savePaymentGateway() {
    // "disabled" is stored with moyasar or null; a disabled stub is just null.
    const provider = paymentStatus === "disabled" && paymentProvider === "stub" ? null : paymentProvider;
    await saveSettingKey(
      "payments_gateway",
      { status: paymentStatus, provider },
      "تم حفظ إعدادات بوابة الدفع.",
    );
    await loadGatewayStatus();
  }

  async function saveBillingCompany() {
    // Live mode depends on billing_company, so the effective state can change.
    await saveSettingKey("billing_company", billingCompanyValue(billingCompany), "تم حفظ بيانات المنشأة.");
    await loadGatewayStatus();
  }

  const billingCompanyComplete = isBillingCompanyComplete(billingCompanyValue(billingCompany));

  function saveLibraryStatus() {
    // Closing takes the entire library offline for every visitor, so require a
    // second deliberate click. Reopening is harmless and saves immediately.
    if (libraryStatus === "closed" && !confirmCloseLibrary) {
      setConfirmCloseLibrary(true);
      return;
    }
    setConfirmCloseLibrary(false);
    saveSettingKey(
      "library_status",
      { status: libraryStatus, message: libraryMessage.trim() || null },
      libraryStatus === "closed"
        ? "تم إغلاق المكتبة القانونية — لن تظهر للزوار."
        : "تم فتح المكتبة القانونية.",
    );
  }

  function saveFounderCampaign() {
    if (founderStartsOn && founderEndsOn && founderStartsOn > founderEndsOn) {
      showToast("تاريخ البداية يجب ألا يكون بعد تاريخ النهاية.", "error");
      return;
    }
    saveSettingKey(
      "founder_campaign",
      {
        starts_on: founderStartsOn || null,
        ends_on: founderEndsOn || null,
        library_days: founderLibraryDays,
      },
      founderStartsOn && founderEndsOn
        ? "تم حفظ تواريخ حملة المحامي المؤسس."
        : "تم الحفظ — الحملة متوقفة لأن أحد التاريخين فارغ.",
    );
  }

  // ── Slug Helpers ──
  function addSlug() {
    const slug = newSlug.trim().toLowerCase().replace(/\s+/g, "-");
    if (!slug) return;
    if (whitelistedSlugs.includes(slug)) {
      showToast("هذا المعرّف موجود بالفعل.", "info");
      return;
    }
    setWhitelistedSlugs((prev) => [...prev, slug]);
    setNewSlug("");
  }

  function removeSlug(slug: string) {
    setWhitelistedSlugs((prev) => prev.filter((s) => s !== slug));
  }

  // ── Tier Limit Update ──
  function updateTierLimit(tier: string, field: "cases" | "contracts" | "credits", value: number) {
    setTierLimits((prev) => prev.map((t) => (t.tier === tier ? { ...t, [field]: value } : t)));
  }

  // ── Loading Skeleton ──
  if (loading) {
    return (
      <div className="p-6 md:p-10 space-y-6 max-w-[1200px] mx-auto pb-32" dir="rtl">
        <div className="flex items-center gap-3 mb-6">
          <div className={`p-2 rounded-xl ${isDark ? "bg-[#0B3D2E]/25" : "bg-[#0B3D2E]/10"}`}>
            <SpinnerGap size={24} className="animate-spin text-[#C8A762]" />
          </div>
          <div>
            <div className={`h-7 w-48 rounded-lg animate-pulse ${isDark ? "bg-white/10" : "bg-slate-200"}`} />
            <div className={`h-4 w-72 rounded-lg animate-pulse mt-2 ${isDark ? "bg-white/5" : "bg-slate-100"}`} />
          </div>
        </div>
        {[1, 2, 3].map((i) => (
          <div key={i} className={`${card} p-6`}>
            <div className={`h-5 w-40 rounded-lg animate-pulse mb-4 ${isDark ? "bg-white/10" : "bg-slate-200"}`} />
            <div className={`h-12 w-full rounded-xl animate-pulse ${isDark ? "bg-white/5" : "bg-slate-100"}`} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="p-6 md:p-10 space-y-6 max-w-[1200px] mx-auto pb-32" dir="rtl">
      {/* ── Toast ── */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-5 py-3 rounded-2xl border shadow-xl text-sm font-bold ${
              toast.type === "success"
                ? isDark
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
                : toast.type === "error"
                  ? isDark
                    ? "border-red-500/30 bg-red-500/15 text-red-300"
                    : "border-red-200 bg-red-50 text-red-800"
                  : isDark
                    ? "border-blue-500/30 bg-blue-500/15 text-blue-300"
                    : "border-blue-200 bg-blue-50 text-blue-800"
            }`}
          >
            {toast.type === "success" ? <Check size={16} weight="bold" /> : toast.type === "error" ? <X size={16} weight="bold" /> : <WarningCircle size={16} weight="fill" />}
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Header ── */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className={`p-2 rounded-xl ${isDark ? "bg-[#0B3D2E]/25 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"}`}>
              <Gear size={24} weight="duotone" />
            </div>
            <h1 className={`text-3xl font-black tracking-tight ${isDark ? "text-white" : "text-gray-900"}`}>
              إعدادات المنصة
            </h1>
          </div>
          <p className={`text-sm leading-relaxed max-w-3xl ${muted}`}>
            تحكم في إعدادات المكتبة القانونية، حدود الاستخدام لكل مستوى اشتراك، والسياسات العامة للمنصة.
          </p>
        </div>
      </motion.div>

      {/* ── Error Banner ── */}
      {error && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`flex items-start gap-2 text-sm p-4 rounded-2xl border ${isDark ? "border-amber-500/20 bg-amber-500/10 text-amber-100" : "border-amber-100 bg-amber-50 text-amber-800"}`}>
          <WarningCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
          <span>{error}</span>
        </motion.div>
      )}

      {/* ── Stats Row ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: "عدد المواد المجانية", value: freeArticleLimit, icon: BookBookmark },
          { label: "القوانين المجانية دائماً", value: whitelistedSlugs.length, icon: Shield },
          { label: "مستويات الاشتراك", value: tierLimits.length, icon: Sliders },
        ].map((stat, index) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.04 }}
            className={`${card} p-5 flex items-center justify-between`}
          >
            <div>
              <p className={`text-xs mb-2 ${muted}`}>{stat.label}</p>
              <p className={`text-2xl font-black font-mono ${isDark ? "text-white" : "text-gray-900"}`}>{stat.value}</p>
            </div>
            <div className={`p-3 rounded-xl ${isDark ? "bg-[#0B3D2E]/20 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"}`}>
              <stat.icon size={22} weight="duotone" />
            </div>
          </motion.div>
        ))}
      </div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* ── Section 1: Library Settings ── */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className={`${card} overflow-hidden`}>
        {/* Section Header */}
        <div className={`px-6 py-4 border-b ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl ${isDark ? "bg-blue-500/10 text-blue-400" : "bg-blue-50 text-blue-600"}`}>
              <BookBookmark size={20} weight="duotone" />
            </div>
            <div>
              <h2 className={`text-base font-black ${isDark ? "text-white" : "text-gray-900"}`}>إعدادات المكتبة القانونية</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>تحكم في المحتوى المجاني وسياسة الوصول للمواد القانونية</p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-8">
          {/* ── Free Article Limit ── */}
          <div>
            <label className={`text-sm font-bold block mb-3 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              عدد المواد المجانية الافتراضي
            </label>
            <div className="flex items-center gap-4">
              <input
                type="range"
                min={1}
                max={50}
                value={freeArticleLimit}
                onChange={(e) => setFreeArticleLimit(Number(e.target.value))}
                className="flex-1 h-2 rounded-full appearance-none cursor-pointer accent-[#0B3D2E]"
                style={{
                  background: isDark
                    ? `linear-gradient(to left, #0B3D2E ${((freeArticleLimit - 1) / 49) * 100}%, #27272a ${((freeArticleLimit - 1) / 49) * 100}%)`
                    : `linear-gradient(to left, #0B3D2E ${((freeArticleLimit - 1) / 49) * 100}%, #e2e8f0 ${((freeArticleLimit - 1) / 49) * 100}%)`,
                }}
              />
              <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border ${isDark ? "border-white/10 bg-[#0d1117]" : "border-gray-200 bg-white"}`}>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={freeArticleLimit}
                  onChange={(e) => {
                    const v = Math.max(1, Math.min(50, Number(e.target.value)));
                    setFreeArticleLimit(v);
                  }}
                  className={`w-12 text-center text-lg font-black font-mono bg-transparent outline-none ${isDark ? "text-white" : "text-gray-900"}`}
                />
                <span className={`text-xs ${muted}`}>مادة</span>
              </div>
            </div>
            <p className={`text-xs mt-2 ${muted}`}>
              عدد المواد القانونية التي يمكن لأي مستخدم قراءتها مجاناً قبل ظهور نظام الاشتراك.
            </p>
            <div className="flex justify-end mt-4">
              <button
                onClick={saveLibraryLimit}
                disabled={saving === "library_free_article_limit"}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
              >
                {saving === "library_free_article_limit" ? (
                  <SpinnerGap size={16} className="animate-spin" />
                ) : (
                  <FloppyDisk size={16} />
                )}
                حفظ
              </button>
            </div>
          </div>

          {/* ── Divider ── */}
          <div className={`border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />

          {/* ── Public library protection (batch l8-libguard, owner item 2) ── */}
          <LibraryPublicGuardSettings isDark={isDark} />

          {/* ── The 50-point library gate (batch l9, register 14 item 48) ── */}
          <div className={`border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />
          <LibraryPointsGateSettings isDark={isDark} />

          {/* ── Reviewed summaries + the individual's free-question tool (batch l12 rules, Q96 / Q121) ── */}
          <div className={`border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />
          <LibraryRulesSettings isDark={isDark} />
          {/* ── Library display choices still open (batch l12: Q101, library question 5) ── */}
          <div className={`border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />
          <LibraryReaderDisplaySettings isDark={isDark} />
          {/* ── Draft caps + AI history retention (batch l12 lib-draft, owner file 03 ل2 / ل11) ── */}
          <div className={`border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />
          <DraftAndAiHistorySettings isDark={isDark} />

          {/* ── Divider ── */}
          <div className={`border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`} />

          {/* ── Whitelisted Laws ── */}
          <div>
            <label className={`text-sm font-bold block mb-3 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              القوانين المجانية دائماً
            </label>
            <p className={`text-xs mb-4 ${muted}`}>
              قوانين يمكن لجميع المستخدمين الوصول إليها بالكامل بدون اشتراك. أضف المعرّف (slug) لكل قانون.
            </p>

            {/* Tags */}
            <div className="flex flex-wrap gap-2 mb-4">
              <AnimatePresence>
                {whitelistedSlugs.map((slug) => (
                  <motion.span
                    key={slug}
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold font-mono ${
                      isDark
                        ? "bg-[#0B3D2E]/20 text-[#C8A762] border border-[#C8A762]/20"
                        : "bg-[#0B3D2E]/5 text-[#0B3D2E] border border-[#0B3D2E]/15"
                    }`}
                  >
                    {slug}
                    <button
                      onClick={() => removeSlug(slug)}
                      className={`p-0.5 rounded-md transition-colors ${isDark ? "hover:bg-white/10" : "hover:bg-red-100"}`}
                    >
                      <X size={12} weight="bold" className={isDark ? "text-zinc-400" : "text-slate-500"} />
                    </button>
                  </motion.span>
                ))}
              </AnimatePresence>
              {whitelistedSlugs.length === 0 && (
                <span className={`text-xs italic ${muted}`}>لا توجد قوانين مضافة</span>
              )}
            </div>

            {/* Add slug input */}
            <div className="flex items-center gap-2">
              <div className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border ${isDark ? "border-white/10 bg-[#0d1117]" : "border-gray-200 bg-white"}`}>
                <input
                  type="text"
                  value={newSlug}
                  onChange={(e) => setNewSlug(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") addSlug(); }}
                  placeholder="أدخل معرّف القانون (slug)..."
                  className={`w-full bg-transparent outline-none text-sm font-mono ${isDark ? "text-white placeholder:text-zinc-600" : "text-gray-900 placeholder:text-gray-400"}`}
                />
              </div>
              <button
                onClick={addSlug}
                className={`p-2.5 rounded-xl border transition-colors ${isDark ? "border-white/10 text-gray-300 hover:bg-white/5" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}
              >
                <Plus size={16} weight="bold" />
              </button>
            </div>

            <div className="flex justify-end mt-4">
              <button
                onClick={saveWhitelistedLaws}
                disabled={saving === "library_whitelisted_laws"}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
              >
                {saving === "library_whitelisted_laws" ? (
                  <SpinnerGap size={16} className="animate-spin" />
                ) : (
                  <FloppyDisk size={16} />
                )}
                حفظ القوانين
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* ── Section 2: Tier Limits ── */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className={`${card} overflow-hidden`}>
        {/* Section Header */}
        <div className={`px-6 py-4 border-b flex items-center justify-between ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl ${isDark ? "bg-violet-500/10 text-violet-400" : "bg-violet-50 text-violet-600"}`}>
              <Shield size={20} weight="duotone" />
            </div>
            <div>
              <h2 className={`text-base font-black ${isDark ? "text-white" : "text-gray-900"}`}>حدود الاستخدام لكل مستوى</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>تعيين الحدود القصوى للقضايا، العقود، ورصيد الذكاء الاصطناعي لكل مستوى اشتراك. -1 = غير محدود</p>
            </div>
          </div>
          <button
            onClick={saveTierLimits}
            disabled={saving === "tier_limits"}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
          >
            {saving === "tier_limits" ? (
              <SpinnerGap size={16} className="animate-spin" />
            ) : (
              <FloppyDisk size={16} />
            )}
            حفظ الكل
          </button>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead>
              <tr className={`text-xs font-bold ${isDark ? "bg-zinc-950/40 text-zinc-500 border-b border-white/[0.06]" : "bg-slate-50 text-slate-400 border-b border-slate-100"}`}>
                <th className="px-6 py-3">المستوى</th>
                <th className="px-6 py-3">حد القضايا</th>
                <th className="px-6 py-3">حد العقود</th>
                <th className="px-6 py-3">رصيد AI</th>
              </tr>
            </thead>
            <tbody>
              {tierLimits.map((tier, index) => {
                const meta = TIER_META[tier.tier] ?? { label: tier.tier, color: "text-gray-400", bg: "bg-gray-400/10" };
                return (
                  <motion.tr
                    key={tier.tier}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.2 + index * 0.04 }}
                    className={`border-b last:border-0 ${isDark ? "border-white/[0.04] hover:bg-white/[0.02]" : "border-slate-50 hover:bg-slate-50"}`}
                  >
                    {/* Tier Name */}
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${meta.bg}`}>
                          <Shield size={16} weight="duotone" className={meta.color} />
                        </div>
                        <div>
                          <p className={`text-sm font-black ${meta.color}`}>{meta.label}</p>
                          <p className={`text-[10px] font-mono ${muted}`}>{tier.tier}</p>
                        </div>
                      </div>
                    </td>

                    {/* Cases */}
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={-1}
                          value={tier.cases}
                          onChange={(e) => updateTierLimit(tier.tier, "cases", Number(e.target.value))}
                          className={inputClass(isDark)}
                        />
                        {tier.cases === -1 && (
                          <span className="text-[10px] font-bold text-emerald-500">∞</span>
                        )}
                      </div>
                    </td>

                    {/* Contracts */}
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={-1}
                          value={tier.contracts}
                          onChange={(e) => updateTierLimit(tier.tier, "contracts", Number(e.target.value))}
                          className={inputClass(isDark)}
                        />
                        {tier.contracts === -1 && (
                          <span className="text-[10px] font-bold text-emerald-500">∞</span>
                        )}
                      </div>
                    </td>

                    {/* Credits */}
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={-1}
                          value={tier.credits}
                          onChange={(e) => updateTierLimit(tier.tier, "credits", Number(e.target.value))}
                          className={inputClass(isDark)}
                        />
                        {tier.credits === -1 && (
                          <span className="text-[10px] font-bold text-emerald-500">∞</span>
                        )}
                      </div>
                    </td>
                  </motion.tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Legend */}
        <div className={`px-6 py-3 border-t flex items-center gap-4 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold text-emerald-500">∞</span>
            <span className={`text-[11px] ${muted}`}>= غير محدود (-1)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Trash size={12} className={muted} />
            <span className={`text-[11px] ${muted}`}>أدخل -1 لإلغاء الحد</span>
          </div>
        </div>
      </motion.div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* ── Section 3: Payment Gateway ── */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.18 }} className={`${card} overflow-hidden`}>
        {/* Section Header */}
        <div className={`px-6 py-4 border-b flex items-center justify-between ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl ${isDark ? "bg-amber-500/10 text-amber-400" : "bg-amber-50 text-amber-600"}`}>
              <CreditCard size={20} weight="duotone" />
            </div>
            <div>
              <h2 className={`text-base font-black ${isDark ? "text-white" : "text-gray-900"}`}>بوابة الدفع</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>تحكم في تفعيل مدفوعات المنصة عبر ميسّر</p>
            </div>
          </div>
          <button
            onClick={savePaymentGateway}
            disabled={saving === "payments_gateway"}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
          >
            {saving === "payments_gateway" ? (
              <SpinnerGap size={16} className="animate-spin" />
            ) : (
              <FloppyDisk size={16} />
            )}
            حفظ
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Status selector */}
          <div>
            <label className={`text-sm font-bold block mb-3 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              حالة البوابة
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {([
                { key: "disabled", label: "معطّلة", desc: "لا توجد مدفوعات — يُحظر الدفع الإلكتروني", color: "red" },
                { key: "test", label: "تجريبي", desc: "مدفوعات ميسّر بمفاتيح الاختبار (لا يُخصم مال حقيقي)", color: "amber" },
                { key: "live", label: "مباشر", desc: "مدفوعات حقيقية، ولا يُتاح حتى تكتمل بيانات المنشأة", color: "emerald" },
              ] as const).map((opt) => {
                const active = paymentStatus === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPaymentStatus(opt.key)}
                    className={`text-right p-4 rounded-2xl border-2 transition-all ${
                      active
                        ? opt.color === "red"
                          ? "border-red-500 bg-red-500/5"
                          : opt.color === "amber"
                            ? "border-amber-500 bg-amber-500/5"
                            : "border-emerald-500 bg-emerald-500/5"
                        : isDark
                          ? "border-white/10 hover:border-white/20"
                          : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <p className={`text-sm font-black mb-1 ${
                      active
                        ? opt.color === "red" ? "text-red-500"
                          : opt.color === "amber" ? "text-amber-500"
                          : "text-emerald-500"
                        : isDark ? "text-zinc-200" : "text-slate-700"
                    }`}>{opt.label}</p>
                    <p className={`text-[11px] leading-relaxed ${muted}`}>{opt.desc}</p>
                  </button>
                );
              })}
            </div>
            {gatewayDiag ? (
              <div className="mt-3 space-y-1">
                <p
                  className={`text-xs font-bold ${
                    gatewayDiag.effective.enabled
                      ? isDark ? "text-emerald-400" : "text-emerald-600"
                      : isDark ? "text-amber-400" : "text-amber-600"
                  }`}
                >
                  {gatewayDiag.effective.enabled
                    ? `الحالة الفعلية: مفعّلة (${gatewayDiag.effective.mode === "live" ? "مباشر" : "تجريبي"})`
                    : `الحالة الفعلية: معطّلة — ${gatewayDiag.effective.reasonAr}`}
                </p>
                <p className={`text-[11px] ${muted}`}>
                  {`المفتاح السري: ${KEY_MODE_AR[gatewayDiag.keys.secretKeyMode]} · المفتاح العام: ${KEY_MODE_AR[gatewayDiag.keys.publishableKeyMode]} · سر Webhook: ${gatewayDiag.keys.webhookSecretSet ? "مضبوط" : "غير مضبوط"}`}
                </p>
              </div>
            ) : null}
          </div>

          {/* Provider */}
          <div className={`border-t pt-6 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
            <label htmlFor="payment-provider" className={`text-sm font-bold block mb-3 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              مزود الدفع
            </label>
            <select
              id="payment-provider"
              value={paymentProvider}
              onChange={(e) => setPaymentProvider(e.target.value === "stub" ? "stub" : "moyasar")}
              className={`w-full px-4 py-2.5 rounded-xl border text-sm outline-none ${
                isDark
                  ? "bg-[#0d1117] border-white/10 text-white focus:border-[#C8A762]/40"
                  : "bg-white border-slate-200 text-gray-900 focus:border-[#0B3D2E]/40"
              }`}
            >
              <option value="moyasar">ميسّر (Moyasar)</option>
              <option value="stub">محوّل تجريبي داخلي (stub) — بيئة التطوير فقط</option>
            </select>
            <p className={`text-xs mt-2 ${muted}`}>
              يعمل الوضع المختار فقط إذا طابقت مفاتيح ميسّر في الخادم هذا الوضع (مفاتيح الاختبار للتجريبي، والمفاتيح الحقيقية للمباشر)؛ وإلا يبقى الدفع متوقفاً.
            </p>
            <p className={`text-xs mt-2 ${muted}`}>
              عند ضبط الحالة على «معطّلة»، تُحظر جميع إجراءات الدفع في المنصة ويعرض المستخدمون رسالة «الدفع الإلكتروني غير متاح حالياً».
            </p>
          </div>

          {/* Billing company (the receipt's issuer) */}
          <div className={`border-t pt-6 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
            <div className="flex items-center justify-between gap-3 mb-3">
              <div>
                <p className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>بيانات المنشأة</p>
                <p className={`text-xs mt-0.5 ${muted}`}>تظهر في إيصال الدفع، ولا يُتاح الوضع المباشر حتى تكتمل الحقول الأربعة.</p>
              </div>
              <button
                onClick={saveBillingCompany}
                disabled={saving === "billing_company"}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
              >
                {saving === "billing_company" ? (
                  <SpinnerGap size={16} className="animate-spin" />
                ) : (
                  <FloppyDisk size={16} />
                )}
                حفظ
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {BILLING_COMPANY_FIELDS.map((field) => (
                <div key={field.key}>
                  <label htmlFor={`billing-${field.key}`} className={`text-xs font-bold block mb-1.5 ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
                    {field.label}
                  </label>
                  <input
                    id={`billing-${field.key}`}
                    type="text"
                    dir={field.ltr ? "ltr" : undefined}
                    inputMode={field.ltr ? "numeric" : undefined}
                    value={billingCompany[field.key]}
                    onChange={(e) => setBillingCompany((prev) => ({ ...prev, [field.key]: e.target.value }))}
                    className={`w-full px-4 py-2.5 rounded-xl border text-sm outline-none ${field.ltr ? "font-mono" : ""} ${
                      isDark
                        ? "bg-[#0d1117] border-white/10 text-white focus:border-[#C8A762]/40"
                        : "bg-white border-slate-200 text-gray-900 focus:border-[#0B3D2E]/40"
                    }`}
                  />
                  {field.hint ? <p className={`text-[11px] mt-1 ${muted}`}>{field.hint}</p> : null}
                </div>
              ))}
            </div>
            <p className={`text-xs mt-3 font-bold ${
              billingCompanyComplete ? "text-emerald-500" : isDark ? "text-amber-400" : "text-amber-600"
            }`}>
              {billingCompanyComplete
                ? "بيانات المنشأة مكتملة."
                : "بيانات المنشأة غير مكتملة — لا يمكن تفعيل الوضع المباشر."}
            </p>
          </div>
        </div>
      </motion.div>

      {/* ── l8 payref: top-up minimum, founder discount rate + length, extra-seat price ── */}
      <PaymentRulesCard />

      {/* ── l9 public: the platform licence number + issuer (owner file 20 row 4) ── */}
      <PlatformLicenceCard />
      {/* ── seo3: the official accounts (owner ٢٥٨) — only switched-on ones are published ── */}
      <OfficialProfilesCard />

      {/* ── l12 firm: firm roles that see only assigned cases (Q112), founder storage fair use (N21) ── */}
      <FirmRulesCard />
      {/* ── l12 simpledraft: the simplified contract drafter's price (owner ١٢٣, default 100) ── */}
      <SimpleContractPriceCard />
      {/* ── l13 aiadmin: the drafter's section edits included in a memo's price (owner ١٦٦, default 5) ── */}
      <DrafterRevisionsCard />
      {/* ── l15: the WhatsApp sign-up code — switch, diagnostic, test send (user decisions 2026-11-24) ── */}
      <SignupPhoneOtpCard />
      {/* ── l19 (LIVE-18): the app's e-mail — diagnostic + test send to the admin's own address ── */}
      <EmailTestCard />
      {/* ── l21 (owner file 02 §3): «حالة الربط» — green / red per link, names only, no secret ── */}
      <IntegrationStatusCard />
      {/* ── l21 counter (owner file 04 §1): the library + founder counters, super admin only ── */}
      <LibraryCounterCard />

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* ── Section 4: Legal Library Open/Close ── */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.19 }} className={`${card} overflow-hidden`}>
        <div className={`px-6 py-4 border-b flex items-center justify-between ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-xl ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-[#C8A762]/10 text-[#C8A762]"}`}>
              <BookOpen size={20} weight="duotone" />
            </div>
            <div>
              <h2 className={`text-base font-black ${isDark ? "text-white" : "text-gray-900"}`}>المكتبة القانونية</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>افتح أو أغلق المكتبة بالكامل — يسري فوراً بدون إعادة نشر</p>
            </div>
          </div>
          <button
            onClick={saveLibraryStatus}
            disabled={saving === "library_status"}
            className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50 transition-colors ${
              confirmCloseLibrary ? "bg-red-600 hover:bg-red-700" : "bg-[#0B3D2E] hover:bg-[#0a3328]"
            }`}
          >
            {saving === "library_status" ? (
              <SpinnerGap size={16} className="animate-spin" />
            ) : (
              <FloppyDisk size={16} />
            )}
            {confirmCloseLibrary ? "تأكيد الإغلاق" : "حفظ"}
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Status selector */}
          <div>
            <label className={`text-sm font-bold block mb-3 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              حالة المكتبة
            </label>
            <div className="grid grid-cols-2 gap-3">
              {([
                { value: "open",   label: "مفتوحة", desc: "الزوار يتصفحون المكتبة بشكل طبيعي", Icon: LockOpen, tone: "emerald" },
                { value: "closed", label: "مغلقة",  desc: "تُخفى المكتبة عن الجميع عدا المسؤولين", Icon: Lock, tone: "red" },
              ] as const).map((opt) => {
                const active = libraryStatus === opt.value;
                return (
                  <button
                    key={opt.value}
                    onClick={() => {
                      setLibraryStatus(opt.value);
                      setConfirmCloseLibrary(false);
                    }}
                    className={`flex items-start gap-3 rounded-xl border p-4 text-right transition-all ${
                      active
                        ? opt.tone === "red"
                          ? "border-red-500/50 bg-red-500/10"
                          : "border-emerald-500/50 bg-emerald-500/10"
                        : isDark
                          ? "border-white/10 hover:border-white/20"
                          : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <opt.Icon
                      size={18}
                      weight="duotone"
                      className={active ? (opt.tone === "red" ? "text-red-500" : "text-emerald-500") : muted}
                    />
                    <span className="flex-1">
                      <span className={`block text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>{opt.label}</span>
                      <span className={`block text-[11px] mt-0.5 ${muted}`}>{opt.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Closure message */}
          <div className={`border-t pt-6 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
            <label className={`text-sm font-bold block mb-3 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
              رسالة الإغلاق (اختيارية)
            </label>
            <textarea
              value={libraryMessage}
              onChange={(e) => setLibraryMessage(e.target.value)}
              rows={2}
              placeholder="اتركها فارغة لاستخدام الرسالة الافتراضية"
              className={`w-full px-4 py-2.5 rounded-xl border text-sm outline-none resize-y ${
                isDark
                  ? "bg-[#0d1117] border-white/10 text-white placeholder:text-zinc-600 focus:border-[#C8A762]/40"
                  : "bg-white border-slate-200 text-gray-900 placeholder:text-slate-400 focus:border-[#0B3D2E]/40"
              }`}
            />
            <p className={`text-xs mt-2 ${muted}`}>
              عند الإغلاق تُرجع جميع واجهات المكتبة الحالة 503 ويُمنع عرض أي نص نظامي — لا يقتصر الأمر على إخفاء الروابط. المسؤولون يحتفظون بالوصول لمراجعة المحتوى.
            </p>
            {confirmCloseLibrary && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3">
                <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-red-500" />
                <p className="text-xs font-bold text-red-500">
                  سيتم إغلاق المكتبة القانونية بالكامل لجميع الزوار فوراً. اضغط «تأكيد الإغلاق» للمتابعة.
                </p>
              </div>
            )}
          </div>
        </div>
      </motion.div>

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* ── Section 5: Founder-lawyer campaign dates (owner ٢١٨ / ٢٢٥) ── */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}

      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.195 }} className={`${card} overflow-hidden`}>
        <div className={`px-6 py-4 border-b flex items-center justify-between ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-[#C8A762]/10 text-[#C8A762]">
              <CalendarBlank size={20} weight="duotone" />
            </div>
            <div>
              <h2 className={`text-base font-black ${isDark ? "text-white" : "text-gray-900"}`}>حملة المحامي المؤسس</h2>
              <p className={`text-xs mt-0.5 ${muted}`}>تاريخا بداية الحملة ونهايتها بتوقيت الرياض — يسري خلال دقائق بدون إعادة نشر</p>
            </div>
          </div>
          <button
            onClick={saveFounderCampaign}
            disabled={saving === "founder_campaign"}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-[#0B3D2E] hover:bg-[#0a3328] disabled:opacity-50 transition-colors"
          >
            {saving === "founder_campaign" ? (
              <SpinnerGap size={16} className="animate-spin" />
            ) : (
              <FloppyDisk size={16} />
            )}
            حفظ
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="founder-starts-on" className={`text-sm font-bold block mb-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
                تاريخ البداية
              </label>
              <input
                id="founder-starts-on"
                type="date"
                value={founderStartsOn}
                onChange={(e) => setFounderStartsOn(e.target.value)}
                className={`w-full px-4 py-2.5 rounded-xl border text-sm outline-none ${
                  isDark ? "bg-[#0d1117] border-white/10 text-white" : "bg-white border-slate-200 text-gray-900"
                }`}
              />
            </div>
            <div>
              <label htmlFor="founder-ends-on" className={`text-sm font-bold block mb-2 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
                تاريخ النهاية (يشمل هذا اليوم)
              </label>
              <input
                id="founder-ends-on"
                type="date"
                value={founderEndsOn}
                onChange={(e) => setFounderEndsOn(e.target.value)}
                className={`w-full px-4 py-2.5 rounded-xl border text-sm outline-none ${
                  isDark ? "bg-[#0d1117] border-white/10 text-white" : "bg-white border-slate-200 text-gray-900"
                }`}
              />
            </div>
          </div>
          <p className={`text-xs ${muted}`}>
            بقرار المالك (٢٥ أكتوبر) لا يمنح التسجيل المجاني شارة «المحامي المؤسس» ولا أيام المكتبة، فلا يُمنح عدد أيام المكتبة المحفوظ ({founderLibraryDays} يوماً) لأحد عند التسجيل. ستُمنح الشارة بعضوية المحامي المؤسس المدفوعة بعد توثيق الرخصة، ولا يظهر شريط الحملة للزوار حتى تُتاح هذه العضوية. التاريخان محفوظان لها، وإفراغ أي منهما يوقف الحملة.
          </p>
        </div>
      </motion.div>

      {/* ── Summary Card ── */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className={`${card} p-5`}>
        <p className={`text-sm font-black mb-3 ${isDark ? "text-white" : "text-slate-800"}`}>ملاحظات هامة</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className={`p-3 rounded-xl ${isDark ? "bg-white/[0.03] text-zinc-300" : "bg-slate-50 text-slate-600"}`}>
            تغييرات الحدود تؤثر على المستخدمين الجدد فوراً. المستخدمون الحاليون يتأثرون عند تجديد اشتراكهم.
          </div>
          <div className={`p-3 rounded-xl ${isDark ? "bg-white/[0.03] text-zinc-300" : "bg-slate-50 text-slate-600"}`}>
            القوانين المجانية دائماً تتجاوز نظام الاشتراك ويمكن لأي زائر قراءتها كاملة.
          </div>
          <div className={`p-3 rounded-xl ${isDark ? "bg-white/[0.03] text-zinc-300" : "bg-slate-50 text-slate-600"}`}>
            المصدر: <code className="font-mono text-[11px]">GET/PATCH /api/v1/admin/settings</code>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function inputClass(isDark: boolean) {
  return `w-20 rounded-xl border px-3 py-2 text-sm font-mono text-center outline-none ${isDark ? "bg-[#0d1117] border-white/10 text-white" : "bg-white border-gray-200 text-gray-900"}`;
}
