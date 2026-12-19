"use client";

import { motion } from "framer-motion";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  MagnifyingGlass, Check, X, Clock, Warning,
  FileText, Eye,
  CheckCircle, IdentificationCard,
  SpinnerGap, ArrowClockwise,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import ReasonDialog from "@/components/admin/ReasonDialog";
import {
  getVerificationRequests,
  approveVerification,
  rejectVerification,
  setLicenceExpiry,
} from "@/lib/services/adminService";
import type { VerificationRequest } from "@/lib/services/adminService";
import { accountTypeLabelAr } from "@/lib/admin/accountTypeConvert";
import { describeRegistryMatch, type RegistryMatch, type Tone } from "@/lib/registry/registryMatch";
import { describeSignupView, type SignupVerificationView } from "@/lib/lawyerSignup/adminView";
import { approveBlockedReason, isIncompleteLicenceDoc, typedLicenceLineAr, uploadedDocsLineAr } from "@/lib/lawyerSignup/licencePhoto";
import {
  listOk,
  listFailed,
  listViewState,
  itemsOf,
  type ListRead,
} from "@/lib/services/listRead";

/* ── Registry line (20261122_40) ─────────────────────────────────────────────── */

const REGISTRY_TONE: Record<Tone, { dark: string; light: string }> = {
  good: { dark: "text-emerald-400", light: "text-emerald-700" },
  warn: { dark: "text-amber-400", light: "text-amber-700" },
  bad: { dark: "text-red-400", light: "text-red-700" },
  neutral: { dark: "text-zinc-400", light: "text-slate-500" },
};

function RegistryLine({ match, isDark }: { match: RegistryMatch; isDark: boolean }) {
  const { line, notes, tone } = describeRegistryMatch(match);
  const cls = isDark ? REGISTRY_TONE[tone].dark : REGISTRY_TONE[tone].light;
  return (
    <div className="mt-2 text-[11px] leading-relaxed">
      <p className={`font-bold ${cls}`}>{line}</p>
      {notes.length > 0 && (
        <ul className={`mt-0.5 list-disc ps-4 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
          {notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      <p className={`mt-0.5 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
        مطابقة السجل لا تثبت أن صاحب الطلب هو صاحب الترخيص؛ القرار للمراجع.
      </p>
    </div>
  );
}

/**
 * Owner ٢٠–٢١ (20261124_70): the signup verification of a lawyer — decision,
 * reasons, code status, AI pre-check and the signup licence photo. The photo
 * link is signed for 5 minutes when the list is read; past 4 minutes a click
 * re-reads the list instead.
 */
const SIGNUP_LINK_FRESH_MS = 4 * 60 * 1000;

function SignupLine({ view, accountStatus, profileLicenceOnFile, isDark, readAt, onStale }: { view: SignupVerificationView; accountStatus: string; profileLicenceOnFile: boolean; isDark: boolean; readAt: { current: number }; onStale: () => void }) {
  const { headline, tone, lines } = describeSignupView(view, accountStatus, profileLicenceOnFile);
  const cls = isDark ? REGISTRY_TONE[tone].dark : REGISTRY_TONE[tone].light;
  return (
    <div className="mt-2 text-[11px] leading-relaxed">
      <p className={`font-bold ${cls}`}>توثيق التسجيل: {headline}</p>
      <ul className={`mt-0.5 list-disc ps-4 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
        {lines.map((l) => <li key={l}>{l}</li>)}
      </ul>
      {view.image?.url && (
        <a
          href={view.image.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            if (Date.now() - readAt.current > SIGNUP_LINK_FRESH_MS) {
              e.preventDefault();
              onStale();
            }
          }}
          className="mt-1 inline-flex items-center gap-1 font-bold text-blue-400 hover:underline"
        >
          <Eye size={11} /> صورة الترخيص من التسجيل{view.image.purpose === "mobile_change" ? " (طلب تغيير الرقم)" : ""}
        </a>
      )}
    </div>
  );
}

/* ── Config ──────────────────────────────────────────────────────────────────── */

const TYPE_CFG: Record<string,{label:string;color:string}> = {
  firm:{ label:"شركة محاماة", color:"text-[#C8A762]" },
  // l24 (owner item ١٤): a lawyer row here is an advocate unless practiceKind
  // says consultant (CONSULTANT_BADGE below) — the shared label, never «محامي».
  lawyer:{ label:accountTypeLabelAr("lawyer", "advocate"), color:"text-blue-400" },
  notary:{ label:"موثّق", color:"text-emerald-400" },
  arbitrator:{ label:"محكّم", color:"text-purple-400" },
  bailiff:{ label:"مراجع حكومي", color:"text-orange-400" },
};

/**
 * A lawyer row whose practice_kind is 'consultant' (owner answer ٢١٩) reads
 * «مستشار قانوني» in place of «محامي» — the two side by side would contradict
 * each other.
 */
const CONSULTANT_BADGE = "text-[9px] font-bold px-2 py-0.5 rounded-full border bg-purple-500/10 border-purple-500/20 text-purple-400";

/**
 * The licence-image links in the list are signed for 10 minutes when the list
 * is read (GET /api/v1/admin/verifications). Past 9 minutes a click re-reads
 * the list instead of opening a link that may already have expired.
 */
const LICENCE_LINK_FRESH_MS = 9 * 60 * 1000;

const STATUS_CFG: Record<string,{label:string;cls:string}> = {
  pending:{ label:"قيد المراجعة", cls:"bg-amber-500/10 border-amber-500/20 text-amber-400" },
  approved:{ label:"معتمد", cls:"bg-emerald-500/10 border-emerald-500/20 text-emerald-400" },
  verified:{ label:"معتمد", cls:"bg-emerald-500/10 border-emerald-500/20 text-emerald-400" },
  rejected:{ label:"مرفوض", cls:"bg-red-500/10 border-red-500/20 text-red-400" },
  needs_docs:{ label:"يحتاج مستندات", cls:"bg-blue-500/10 border-blue-500/20 text-blue-400" },
};

/* ── Page ──────────────────────────────────────────────────────────────────── */

/**
 * The KYC queue. Whether a lawyer is verified is decided here, and every one of
 * the six lawyers on production is currently unverified — so an empty queue is
 * a state this office genuinely sees, several times a day.
 *
 * That is exactly what makes «لا توجد طلبات تحقق» over a FAILED read the
 * expensive sentence on this screen: it is indistinguishable from the normal
 * day, it reads as "nothing to do", and the queue it hides is the one thing
 * standing between the lawyer directory and having anybody in it. So the three
 * outcomes are kept apart here down to the last KPI digit.
 */
/* ── Licence expiry date (l19 review, pay S1) ────────────────────────────────── */

/**
 * The licence expiry date on a lawyer's or a firm's file, set or corrected by
 * the admin (a renewed licence, a wrong import). The expiry alerts take the
 * later of this date and the lawyers' registry's, so a correction here ends a
 * stale «انتهت». Saved through PATCH /api/v1/admin/verifications/[id], audited.
 */
function LicenceExpiryField({
  userId,
  holder,
  value,
  isDark,
  onSaved,
  onMessage,
}: {
  userId: string;
  holder: "lawyer" | "firm";
  value: string | null;
  isDark: boolean;
  onSaved: (date: string | null) => void;
  onMessage: (text: string) => void;
}) {
  const [date, setDate] = useState(value ?? "");
  const [saving, setSaving] = useState(false);
  const changed = date !== (value ?? "");
  const save = async () => {
    if (saving || !changed) return;
    setSaving(true);
    try {
      const next = date === "" ? null : date;
      const result = await setLicenceExpiry(userId, holder, next);
      onSaved(next);
      onMessage(result.message);
    } catch (err) {
      onMessage(err instanceof Error ? err.message : "تعذّر حفظ التاريخ الآن.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className={`mt-2 flex flex-wrap items-center gap-2 text-[10px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
      <label htmlFor={`licence-expiry-${holder}-${userId}`}>تاريخ انتهاء الرخصة في الملف:</label>
      <input
        id={`licence-expiry-${holder}-${userId}`}
        type="date"
        dir="ltr"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className={`rounded-lg border px-2 py-1 text-[10px] ${isDark ? "border-white/10 bg-zinc-900 text-zinc-200" : "border-slate-200 bg-white text-slate-700"}`}
      />
      <button
        type="button"
        disabled={saving || !changed}
        onClick={() => void save()}
        className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 font-bold text-emerald-500 transition-colors hover:bg-emerald-500/20 disabled:opacity-40"
      >
        {saving ? "جارٍ الحفظ…" : "حفظ التاريخ"}
      </button>
      {holder === "lawyer" && <span>تُعتمد في التنبيهات أحدثُ القيمتين: هذا التاريخ أو تاريخ سجل المحامين.</span>}
    </div>
  );
}

export default function ProviderVerificationPage() {
  const { isDark } = useTheme();
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [read, setRead] = useState<ListRead<VerificationRequest> | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  // When the current list (and so its signed licence links) was read.
  const readAt = useRef(0);
  // l19 review (pay S1): the bell of a renewed licence opens this page as ?user=<id> — that
  // account only, asked from the server (not filtered out of the newest 50). undefined = the
  // address is not read yet (the list waits for it).
  const [onlyUser, setOnlyUser] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let id: string | null = null;
    try {
      const raw = new URLSearchParams(window.location.search).get("user");
      if (raw && /^[0-9a-f-]{36}$/i.test(raw)) id = raw;
    } catch {
      // no filter
    }
    setOnlyUser(id);
  }, []);

  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";

  // ── Fetch data ─────────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    if (onlyUser === undefined) return;
    setLoading(true);
    // getVerificationRequests no longer rejects — it answers `ok: false`, so
    // the `catch { setError(…) }` that used to be the only failure branch here
    // could never fire again. The try/catch stays as a floor for an unexpected
    // throw, but the real failure signal is now the value itself.
    try {
      setRead(await getVerificationRequests(onlyUser ? { userId: onlyUser } : undefined));
      readAt.current = Date.now();
    } catch {
      setRead(listFailed<VerificationRequest>());
    } finally {
      setLoading(false);
    }
  }, [onlyUser]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  /**
   * Reflect a decision the server has already confirmed. Called only AFTER the
   * write resolved, so this never invents a status the database does not hold.
   *
   * `map` preserves length, so `total` and `truncated` carry through untouched —
   * rewriting a row must not change what the read claims about how much of the
   * queue it covers.
   */
  const applyStatus = useCallback((id: string, status: VerificationRequest["status"]) => {
    setRead((prev) =>
      prev && prev.ok
        ? listOk(prev.items.map((req) => (req.id === id ? { ...req, status } : req)), prev.total)
        : prev,
    );
  }, []);

  // ── Approve handler ────────────────────────────────────────────────────────
  const handleApprove = async (r: VerificationRequest) => {
    // l27 (q٦٧): no licence photo on file → no approval (the server refuses too)
    const blockedReason = approveBlockedReason(r);
    if (blockedReason) {
      setToast(blockedReason);
      return;
    }
    setActionLoading(r.id);
    try {
      const result = await approveVerification(r.user_id);
      setToast(result.message);
      applyStatus(r.id, "approved");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "فشل في اعتماد الطلب");
    } finally {
      setActionLoading(null);
    }
  };

  // ── Reject handler ─────────────────────────────────────────────────────────
  // Owner v10 (19 Dec 2026): a rejection carries the reason the reviewer writes.
  const [rejecting, setRejecting] = useState<VerificationRequest | null>(null);
  const handleReject = async (r: VerificationRequest, reason: string) => {
    const result = await rejectVerification(r.user_id, reason);
    setRejecting(null);
    setToast(result.message);
    applyStatus(r.id, "rejected");
  };

  // ── Derived state ──────────────────────────────────────────────────────────
  const state = listViewState(loading, read);
  const requests = itemsOf(read);

  const filtered = requests.filter(r =>
    (filter==="all" || r.status===filter) &&
    (r.name.includes(search) || r.id.includes(search)) &&
    (!onlyUser || r.user_id === onlyUser)
  );

  const stats = {
    pending: requests.filter(r=>r.status==="pending").length,
    approved: requests.filter(r=>r.status==="approved" || r.status==="verified").length,
    rejected: requests.filter(r=>r.status==="rejected").length,
    needsDocs: requests.filter(r=>r.status==="needs_docs").length,
  };

  /**
   * Whether these counts stand for anything. On an unreadable queue `requests`
   * is `[]`, so every stat above computes to 0 — and «٠ قيد المراجعة» on this
   * screen is not a missing number, it is the office being told there is no one
   * waiting to be verified. Withhold the digit instead.
   */
  const countsKnown = state === "empty" || state === "ready";

  // Chart data — weekly applications
  const weeklyData = [
    { week:"الأسبوع ١", val:8 },{ week:"الأسبوع ٢", val:12 },
    { week:"الأسبوع ٣", val:6 },{ week:"الأسبوع ٤", val:14 },
  ];
  const maxWeekly = Math.max(...weeklyData.map(d=>d.val));

  return (
    <div className="max-w-6xl mx-auto space-y-5" dir="rtl">

      {/* Header */}
      <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className={`text-xl font-bold mb-1 ${isDark?"text-white":"text-slate-800"}`}>
            تحقق المزودين (KYC)
          </h1>
          <p className={`text-[12px] ${isDark?"text-zinc-500":"text-slate-400"}`}>
            مراجعة طلبات انضمام المحامين ومقدمي الخدمات وشركات المحاماة — مدعوم بتقييم AI تلقائي
          </p>
        </div>
      </motion.div>

      {/* Toast / Info banner */}
      {toast && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className={`flex items-start gap-2 rounded-2xl border p-4 text-sm ${isDark ? "border-blue-500/20 bg-blue-500/10 text-blue-100" : "border-blue-100 bg-blue-50 text-blue-800"}`}
        >
          <Warning size={18} weight="fill" className="mt-0.5 shrink-0" />
          <span className="flex-1">{toast}</span>
          <button onClick={() => setToast("")} className="shrink-0 p-0.5 rounded hover:bg-white/10">
            <X size={14} />
          </button>
        </motion.div>
      )}

      {/* Unreadable banner. Deliberately worded as a warning about what is NOT
          on screen, not as a technical error: the risk here is an admin reading
          the rest of the page — the KPIs, the donut, the list — as facts. */}
      {state === "unreadable" && (
        <div className="flex items-start gap-2 rounded-2xl border p-4 text-sm border-amber-500/20 bg-amber-500/10 text-amber-400">
          <Warning size={18} weight="fill" className="mt-0.5 shrink-0" />
          <span className="flex-1">
            تعذّرت قراءة طلبات التحقق — الأرقام أدناه غير معروفة، ولا يمكن الاستنتاج
            من هذه الشاشة أنه لا توجد طلبات بانتظار المراجعة.
          </span>
          <button onClick={fetchData} className="shrink-0 text-[11px] font-bold underline">
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label:"قيد المراجعة", val:stats.pending, icon:Clock, c:"text-amber-400" },
          { label:"معتمد", val:stats.approved, icon:CheckCircle, c:"text-emerald-400" },
          { label:"مرفوض", val:stats.rejected, icon:X, c:"text-red-400" },
          { label:"يحتاج مستندات", val:stats.needsDocs, icon:FileText, c:"text-blue-400" },
        ].map((k,i)=>(
          <motion.div key={i} initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} transition={{delay:i*0.06}}
            className={`${card} p-4 flex items-center gap-3`}>
            <div className={`h-10 w-10 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark?"bg-white/[0.04]":"bg-slate-50"} ${k.c}`}>
              <k.icon size={18} weight="duotone"/>
            </div>
            <div>
              <p className={`text-[10px] ${isDark?"text-zinc-500":"text-slate-400"}`}>{k.label}</p>
              {/* Was `loading ? "—" : k.val`, which printed ٠ the moment a
                  failed read finished loading. */}
              <p className={`text-[20px] font-bold ${countsKnown ? k.c : isDark ? "text-zinc-600" : "text-slate-300"}`}>
                {countsKnown ? k.val : "—"}
              </p>
            </div>
          </motion.div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-3 gap-4">
        {/* Donut — Status Distribution */}
        <div className={`${card} p-5`}>
          <p className={`text-[12px] font-bold mb-4 ${isDark?"text-white":"text-slate-800"}`}>توزيع الحالات</p>
          <div className="flex items-center justify-center mb-4">
            <svg viewBox="0 0 120 120" className="w-24 h-24">
              {(() => {
                const total = requests.length || 1;
                const segments = [
                  { count:stats.pending, color:"#f59e0b" },
                  { count:stats.approved, color:"#10b981" },
                  { count:stats.rejected, color:"#ef4444" },
                  { count:stats.needsDocs, color:"#3b82f6" },
                ];
                let offset = 0;
                return segments.map((s,i) => {
                  const pct = (s.count/total)*100;
                  const circumference = 2*Math.PI*45;
                  const dash = (pct/100)*circumference;
                  const el = <circle key={i} cx="60" cy="60" r="45" fill="none" stroke={s.color} strokeWidth="12"
                    strokeDasharray={`${dash} ${circumference-dash}`}
                    strokeDashoffset={-(offset/100)*circumference} strokeLinecap="butt"
                    className="transition-all duration-700"/>;
                  offset += pct;
                  return el;
                });
              })()}
              <text x="60" y="60" textAnchor="middle" dominantBaseline="central"
                className={`text-[22px] font-bold ${isDark?"fill-white":"fill-slate-800"}`}>
                {countsKnown ? requests.length : "—"}
              </text>
            </svg>
          </div>
          <div className="space-y-1.5">
            {[
              { label:"قيد المراجعة", val:stats.pending, c:"bg-amber-500" },
              { label:"معتمد", val:stats.approved, c:"bg-emerald-500" },
              { label:"مرفوض", val:stats.rejected, c:"bg-red-500" },
              { label:"يحتاج مستندات", val:stats.needsDocs, c:"bg-blue-500" },
            ].map((s,i)=>(
              <div key={i} className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${s.c}`}/>
                <span className={`text-[10px] flex-1 ${isDark?"text-zinc-400":"text-slate-500"}`}>{s.label}</span>
                {/* This legend was ungated entirely and printed a bare 0 per row
                    on a failed read — four separate false statements. */}
                <span className={`text-[10px] font-bold ${isDark?"text-zinc-300":"text-slate-600"}`}>
                  {countsKnown ? s.val : "—"}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Bar — Weekly Applications */}
        <div className={`${card} p-5`}>
          <p className={`text-[12px] font-bold mb-4 ${isDark?"text-white":"text-slate-800"}`}>طلبات أسبوعية</p>
          <div className="flex items-end gap-3 h-28">
            {weeklyData.map((d,i)=>(
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <span className={`text-[9px] font-bold ${isDark?"text-zinc-400":"text-slate-500"}`}>{d.val}</span>
                <motion.div initial={{height:0}} animate={{height:`${(d.val/maxWeekly)*100}%`}}
                  transition={{delay:i*0.1,duration:0.6,type:"spring",stiffness:100,damping:20}}
                  className="w-full rounded-t-lg bg-gradient-to-t from-[#C8A762] to-amber-400" style={{minHeight:4}}/>
                <span className={`text-[8px] ${isDark?"text-zinc-600":"text-slate-400"}`}>{d.week.replace("الأسبوع ","س")}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Line — Approval Rate */}
        <div className={`${card} p-5`}>
          <p className={`text-[12px] font-bold mb-2 ${isDark?"text-white":"text-slate-800"}`}>معدل الموافقة الشهري</p>
          <p className={`text-[28px] font-bold text-emerald-400 mb-1`}>٧٨.٤%</p>
          <p className={`text-[10px] mb-3 ${isDark?"text-zinc-500":"text-slate-400"}`}>+٥.٢% عن الشهر الماضي</p>
          <svg viewBox="0 0 200 60" className="w-full h-14" preserveAspectRatio="none">
            <defs>
              <linearGradient id="approval-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.2"/>
                <stop offset="100%" stopColor="#10b981" stopOpacity="0"/>
              </linearGradient>
            </defs>
            <path d="M0,45 L33,38 L66,42 L100,30 L133,25 L166,20 L200,12 L200,60 L0,60 Z" fill="url(#approval-fill)"/>
            {/* N07-68: a non-scaling stroke keeps the line's thickness in this stretched SVG. */}
            <path d="M0,45 L33,38 L66,42 L100,30 L133,25 L166,20 L200,12" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke"/>
          </svg>
        </div>
      </div>

      {/* Filters */}
      <div className={`${card} p-4 flex items-center gap-3 flex-wrap`}>
        <div className={`flex items-center gap-2 flex-1 min-w-[180px] rounded-xl border px-3 py-2 ${isDark?"border-white/[0.08] bg-white/[0.03]":"border-slate-200 bg-white"}`}>
          <MagnifyingGlass size={13} className={isDark?"text-zinc-500":"text-slate-400"}/>
          <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="بحث بالاسم أو الرقم..."
            className={`bg-transparent text-[12px] w-full outline-none ${isDark?"text-zinc-200 placeholder:text-zinc-700":"text-slate-700 placeholder:text-slate-400"}`}/>
        </div>
        {[["all","الكل"],["pending","قيد المراجعة"],["approved","معتمد"],["rejected","مرفوض"],["needs_docs","يحتاج مستندات"]].map(([v,l])=>(
          <button key={v} onClick={()=>setFilter(v)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
              filter===v?"bg-[#C8A762] text-black":isDark?"bg-white/[0.04] text-zinc-500 hover:text-zinc-300":"bg-slate-100 text-slate-500 hover:text-slate-700"
            }`}>{l}</button>
        ))}
        {onlyUser && (
          <button
            type="button"
            onClick={() => setOnlyUser(null)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold ${isDark ? "bg-white/[0.04] text-zinc-300" : "bg-slate-100 text-slate-600"}`}
          >
            حساب واحد من تنبيه — عرض الكل
          </button>
        )}
      </div>

      {rejecting && (
        <ReasonDialog
          title="رفض طلب التحقق"
          userLabel={rejecting.name}
          note="يصل السبب إلى صاحب الطلب كما تكتبه، ويُحفظ في سجل الإدارة مع اسمك."
          confirmLabel="ارفض الطلب"
          danger
          onClose={() => setRejecting(null)}
          onSubmit={(reason) => handleReject(rejecting, reason)}
        />
      )}

      {/* Loading state */}
      {state === "loading" && (
        <div className="flex items-center justify-center py-16">
          <SpinnerGap size={32} className="animate-spin text-[#C8A762]" />
          <span className={`mr-3 text-sm ${isDark ? "text-zinc-400" : "text-slate-500"}`}>جاري تحميل الطلبات...</span>
        </div>
      )}

      {/* Unreadable state — occupies the same place the empty state would, which
          is the whole reason it has to exist separately: «لا توجد طلبات تحقق»
          here is the office being told its KYC queue is clear. */}
      {state === "unreadable" && (
        <div className={`${card} p-12 text-center`}>
          <Warning size={48} weight="duotone" className="mx-auto mb-3 text-amber-500" />
          <p className={`text-sm font-bold mb-1 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
            تعذّرت قراءة طلبات التحقق
          </p>
          <p className={`text-xs mb-4 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
            هذه ليست قائمة فارغة — لم نتمكّن من القراءة، فقد يكون هناك محامون بانتظار
            التوثيق لا تظهر طلباتهم هنا.
          </p>
          <button
            type="button"
            onClick={fetchData}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[11px] font-black text-[#C8A762] transition hover:bg-[#0a3328]"
          >
            <ArrowClockwise size={12} weight="bold" /> إعادة المحاولة
          </button>
        </div>
      )}

      {/* Empty state — reached only after a read that actually answered. */}
      {(state === "empty" || (state === "ready" && filtered.length === 0)) && (
        <div className={`${card} p-12 text-center`}>
          <IdentificationCard size={48} weight="duotone" className={`mx-auto mb-3 ${isDark ? "text-zinc-600" : "text-slate-300"}`} />
          <p className={`text-sm font-bold mb-1 ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
            لا توجد طلبات تحقق
          </p>
          <p className={`text-xs ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
            {search || filter !== "all" ? "جرّب تغيير معايير البحث أو الفلتر" : "لم يتم تقديم أي طلبات حتى الآن"}
          </p>
        </div>
      )}

      {/* Requests List */}
      {state === "ready" && (
        <div className="space-y-3">
          {filtered.map((r,i)=>{
            const tc = TYPE_CFG[r.type] ?? { label: r.type, color: "text-zinc-400" };
            const sc = STATUS_CFG[r.status] ?? STATUS_CFG.pending;
            const isActioning = actionLoading === r.id;
            // l27 (q٦٧): a lawyer with no licence photo on file is not approved
            const blocked = approveBlockedReason(r);
            const typedLicence = typedLicenceLineAr(r);
            const docsLine = uploadedDocsLineAr(r.docs);
            return (
              <motion.div key={r.id} initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:i*0.05}}
                className={`${card} p-5 flex items-start gap-4 group hover:border-[#C8A762]/20 transition-all`}>
                {/* Avatar */}
                <div className={`h-11 w-11 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark?"bg-white/[0.04]":"bg-slate-50"}`}>
                  <IdentificationCard size={20} weight="duotone" className={tc.color}/>
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <p className={`text-[13px] font-bold ${isDark?"text-zinc-100":"text-slate-800"}`}>{r.name}</p>
                    {r.type === "lawyer" && r.practiceKind === "consultant"
                      ? <span className={CONSULTANT_BADGE}>مستشار قانوني</span>
                      : <span className={`text-[9px] font-bold ${tc.color}`}>{tc.label}</span>}
                    <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${sc.cls}`}>{sc.label}</span>
                  </div>
                  <div className={`flex items-center gap-3 flex-wrap text-[10px] ${isDark?"text-zinc-600":"text-slate-400"}`}>
                    <span>{r.id}</span>
                    <span>{r.date}</span>
                    {docsLine && <span>{docsLine}</span>}
                    {typedLicence && <span>{typedLicence}</span>}
                  </div>
                  {/* Docs Pills */}
                  <div className="flex gap-1.5 mt-2 flex-wrap">
                    {r.docs.map((d,j)=>(
                      <span key={j} className={`text-[9px] px-2 py-0.5 rounded-lg ${isIncompleteLicenceDoc(d)
                        // l27 (q٦٨): a photo without its number, or one that could not be read
                        ? `font-bold border border-dashed ${isDark?"border-amber-500/30 bg-amber-500/10 text-amber-300":"border-amber-300 bg-amber-50 text-amber-800"}`
                        : isDark?"bg-white/[0.04] text-zinc-400":"bg-slate-50 text-slate-500"}`}>
                        {d}
                      </span>
                    ))}
                  </div>
                  {/* l27 (q٦٧): why «اعتماد» is disabled — in sight, not only on hover */}
                  {r.status === "pending" && blocked && (
                    <p role="note" className={`mt-2 text-[10px] font-bold ${isDark?"text-amber-300":"text-amber-800"}`}>
                      {blocked}
                    </p>
                  )}
                  {/* Launch batch R2/R3/R5: the lawyers' register on this
                      licence — a hint for the decision, not a proof. */}
                  {/* Owner v9, rule ح٥: the licence changed after the approval */}
                  {r.previousLicence && (
                    <p role="note" className={`mt-2 text-[10px] font-bold ${isDark?"text-amber-300":"text-amber-800"}`}>{r.previousLicence}</p>
                  )}
                  {r.type === "lawyer" && r.registryMatch && <RegistryLine match={r.registryMatch} isDark={isDark} />}
                  {(r.type === "lawyer" || r.type === "firm") && (
                    <LicenceExpiryField
                      key={`${r.id}:${r.license_expiry ?? ""}`}
                      userId={r.user_id}
                      holder={r.type}
                      value={r.license_expiry ?? null}
                      isDark={isDark}
                      onMessage={setToast}
                      onSaved={(date) =>
                        setRead((prev) =>
                          prev && prev.ok
                            ? listOk(prev.items.map((req) => (req.id === r.id ? { ...req, license_expiry: date } : req)), prev.total)
                            : prev,
                        )
                      }
                    />
                  )}
                  {r.type === "lawyer" && r.signupVerification && (
                    <SignupLine
                      view={r.signupVerification}
                      accountStatus={r.status}
                      profileLicenceOnFile={r.profileLicenceOnFile === true}
                      isDark={isDark}
                      readAt={readAt}
                      onStale={() => {
                        setToast("رابط صورة الترخيص قارب انتهاء صلاحيته، فأُعيد تحميل القائمة. اضغط الرابط مرة أخرى.");
                        fetchData();
                      }}
                    />
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-col items-end gap-2 flex-shrink-0">
                  {r.status==="pending" && (
                    <div className="flex gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        disabled={isActioning || blocked !== null}
                        title={blocked ?? undefined}
                        onClick={() => handleApprove(r)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isActioning ? <SpinnerGap size={11} className="animate-spin" /> : <Check size={11} weight="bold"/>} اعتماد
                      </button>
                      <button
                        disabled={isActioning}
                        onClick={() => setRejecting(r)}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors disabled:opacity-50"
                      >
                        {isActioning ? <SpinnerGap size={11} className="animate-spin" /> : <X size={11} weight="bold"/>} رفض
                      </button>
                      {/* Owner answer ٢١٩: the licence image the lawyer uploaded,
                          through a 10-minute signed link. No image → disabled. */}
                      {r.licenceImageUrl ? (
                        <a
                          href={r.licenceImageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="فتح صورة الترخيص في نافذة جديدة"
                          aria-label={`فتح صورة ترخيص ${r.name}`}
                          onClick={(e) => {
                            if (Date.now() - readAt.current > LICENCE_LINK_FRESH_MS) {
                              e.preventDefault();
                              setToast("رابط صورة الترخيص قارب انتهاء صلاحيته، فأُعيد تحميل القائمة. اضغط زر المعاينة مرة أخرى.");
                              fetchData();
                            }
                          }}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-bold ${isDark?"bg-white/[0.04] text-zinc-400":"bg-slate-50 text-slate-500"} hover:text-blue-400 transition-colors`}
                        >
                          <Eye size={12}/>
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          title={r.type === "lawyer" ? "لا توجد صورة ترخيص مرفوعة، أو تعذّر إنشاء رابطها" : "لا توجد صورة ترخيص لهذا النوع من الحسابات"}
                          aria-label="لا توجد صورة ترخيص"
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-bold ${isDark?"bg-white/[0.04] text-zinc-400":"bg-slate-50 text-slate-500"} opacity-40 cursor-not-allowed`}
                        >
                          <Eye size={12}/>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
