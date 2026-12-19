"use client";
import { motion } from "framer-motion";
import { useState, useEffect } from "react";
import { ChatTeardrop, Check, X, MagnifyingGlass, Flag, UsersThree } from "@phosphor-icons/react";
import { adminToast } from "@/components/admin/adminToast";
import ReasonDialog from "@/components/admin/ReasonDialog";
import { accountTypeLabelAr, baseAccountTypeLabelAr } from "@/lib/admin/accountTypeConvert";
import { uploadedDocsLineAr } from "@/lib/lawyerSignup/licencePhoto";
import { useUser } from "@/hooks/useUser";
import { staffMaySee } from "@/lib/auth/adminNavAccess";
import { verificationCountsFrom, type VerificationCounts } from "@/app/api/v1/admin/verifications/verificationCounts";

/**
 * l24 (owner item ١٤): a verification row's type in the console's one
 * vocabulary (accountTypeConvert.ts). A lawyer row carries practiceKind
 * (GET /api/v1/admin/verifications) — «مستشار قانوني» or «محامٍ مرخّص»,
 * never «محامي» for both; a provider row's type IS its sub_role
 * (bailiff = «مراجع حكومي», as on provider-verification).
 */
const PROVIDER_SUB_ROLES = new Set(["notary", "arbitrator", "bailiff"]);
function verificationTypeLabel(e: { type?: string; practiceKind?: string }): string {
  if (e.type === "lawyer") return accountTypeLabelAr("lawyer", e.practiceKind);
  if (e.type === "firm") return baseAccountTypeLabelAr("firm");
  if (e.type && PROVIDER_SUB_ROLES.has(e.type)) return accountTypeLabelAr("provider", e.type);
  return e.type ?? "—";
}

const card = "bg-[#0f0f16] border border-white/[0.07] rounded-2xl";
const STATUS_CFG: Record<string, { cls: string; label: string }> = {
  pending:  { cls: "bg-amber-500/15 border-amber-500/30 text-amber-400",       label: "قيد الانتظار" },
  verified: { cls: "bg-emerald-500/15 border-emerald-500/30 text-emerald-400", label: "مقبول" },
  rejected: { cls: "bg-red-500/15 border-red-500/30 text-red-400",             label: "مرفوض" },
};

// F-13 (audit 2026-12-10): one Arabic sentence for a failed read; the raw
// error text is never shown.
const LOAD_FAILED_AR = "تعذّر تحميل طلبات التحقق؛ هذه ليست قائمة فارغة.";

export default function CommunityTab() {
  const { staffAccess } = useUser();
  // F-09 (audit 2026-12-10): approve / reject go through
  // PATCH /api/v1/admin/verifications/[id], which needs verifications.decide.
  const canDecide = staffMaySee(staffAccess, "verifications.decide");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [verifications, setVerifications] = useState<any[]>([]);
  // F-19: the queue's real totals from the route (head counts), not the
  // rows on this page; null → «—».
  const [counts, setCounts] = useState<VerificationCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      const queryParams = new URLSearchParams();
      if (search) queryParams.set("search", search);
      if (filter !== "all") queryParams.set("status", filter);

      const res = await fetch(`/api/v1/admin/verifications?${queryParams.toString()}`);
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (!res.ok || !Array.isArray(data?.verifications)) {
        setVerifications([]);
        setCounts(null);
        setError(LOAD_FAILED_AR);
        return;
      }
      setVerifications(data.verifications);
      setCounts(verificationCountsFrom(data));
      setError(null);
    } catch {
      setVerifications([]);
      setCounts(null);
      setError(LOAD_FAILED_AR);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [search, filter]);

  // Owner v10 (19 Dec 2026): a rejection carries a written reason (ReasonDialog below).
  const [rejecting, setRejecting] = useState<{ userId: string; name: string } | null>(null);
  const handleAction = async (userId: string, action: "approve" | "reject", reason?: string): Promise<boolean> => {
    if (action === "approve" && !confirm("هل أنت متأكد من قبول هذا الطلب؟")) return false;
    try {
      const res = await fetch(`/api/v1/admin/verifications/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      if (res.ok) {
        // release 30 (M7): the decision left money waiting for the super admin — say so
        const done = (await res.json().catch(() => null)) as { refundWaits?: boolean; message?: string } | null;
        if (done?.refundWaits && done.message) adminToast(done.message);
        fetchData();
        return true;
      } else {
        const err = await res.json();
        adminToast(`خطأ: ${err.error || "فشل الإجراء"}`);
      }
    } catch (err) {
      console.error("Action error:", err);
      adminToast("حدث خطأ أثناء تنفيذ الإجراء");
    }
    return false;
  };

  // F-13 / F-19: a KPI reads «—» while loading, after a failed read, or when
  // the totals could not be counted — never 0, never this page's rows.
  const shown = (v: number | undefined) => (loading || error || v === undefined ? "—" : v);
  const stats = [
    { label: "إجمالي طلبات التحقق", val: shown(counts?.total), c: "text-blue-400" },
    { label: "قيد الانتظار", val: shown(counts?.pending), c: "text-amber-400" },
    { label: "مقبولة", val: shown(counts?.verified), c: "text-emerald-400" },
    { label: "مرفوضة", val: shown(counts?.rejected), c: "text-red-400" },
  ];

  return (
    <motion.div key="comm" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-4 gap-3">
        {stats.map((s, i) => (
          <div key={i} className={`${card} p-4 flex items-center gap-3`}>
            <ChatTeardrop size={18} className={s.c} weight="duotone" />
            <div>
              <p className="text-[10px] text-zinc-500">{s.label}</p>
              <p className={`text-[20px] font-black ${s.c}`}>{s.val}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className={`${card} p-4 flex items-center gap-3 flex-wrap`}>
        <div className="flex items-center gap-2 flex-1 min-w-[180px] rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2">
          <MagnifyingGlass size={13} className="text-zinc-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو المعرف..."
            className="bg-transparent text-[12px] text-zinc-200 w-full outline-none placeholder:text-zinc-700"
          />
        </div>
        {[
          ["all", "الكل"],
          ["pending", "قيد الانتظار"],
          ["verified", "مقبول"],
          ["rejected", "مرفوض"],
        ].map(([v, l]) => (
          <button
            key={v}
            onClick={() => setFilter(v)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all ${
              filter === v ? "bg-[#C8A762] text-black" : "bg-white/[0.04] text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {rejecting && (
        <ReasonDialog
          title="رفض طلب التحقق"
          userLabel={rejecting.name}
          note="يصل السبب إلى صاحب الطلب كما تكتبه، ويُحفظ في سجل الإدارة مع اسمك."
          confirmLabel="ارفض الطلب"
          danger
          onClose={() => setRejecting(null)}
          onSubmit={async (reason) => {
            // a refusal is in the toast; the dialog stays open with what was written
            if (!(await handleAction(rejecting.userId, "reject", reason))) throw new Error("لم يُرفض الطلب. راجع الرسالة ثم أعد المحاولة.");
            setRejecting(null);
          }}
        />
      )}

      {/* Table */}
      <div className={`${card} overflow-hidden`}>
        {/* overflow-hidden on the card keeps its rounded corners; the table
            needs its own x-scroller or 8-9 columns are simply cut off on a
            phone with no way to reach them. */}
        <div className="overflow-x-auto">
          <table className="w-full text-right">
          <thead>
            <tr className="border-b border-white/[0.06]">
              {[
                "معرف التحقق",
                "الاسم",
                "نوع المستخدم",
                "الترخيص",
                "التاريخ",
                "المستندات",
                "الحالة",
                "إجراءات",
              ].map((h) => (
                <th key={h} className="px-4 py-3 text-[10px] font-bold text-zinc-600 uppercase tracking-wider">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {verifications.map((e, i) => {
              const sc = STATUS_CFG[e.status] || {
                cls: "bg-zinc-500/15 border-zinc-500/30 text-zinc-400",
                label: e.status || "غير معروف",
              };
              return (
                <motion.tr
                  key={e.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.04 }}
                  className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors group"
                >
                  <td className="px-4 py-3">
                    <div>
                      <p className="text-[12px] font-bold text-zinc-200">{e.id}</p>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div>
                      <p className="text-[11px] text-zinc-300">{e.name}</p>
                      {e.email && <p className="text-[9px] text-zinc-600">{e.email}</p>}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-[11px] text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full">
                      {verificationTypeLabel(e)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-[11px] text-zinc-500">{e.license_number || "—"}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-[10px] text-zinc-600">{e.date}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {Array.isArray(e.docs) && e.docs.length > 0 ? (
                        e.docs.map((doc: string, idx: number) => (
                          <span key={idx} className="text-[9px] bg-zinc-800 text-zinc-400 px-1.5 py-0.5 rounded">
                            {doc}
                          </span>
                        ))
                      ) : (
                        <span className="text-[10px] text-zinc-600">{Array.isArray(e.docs) ? uploadedDocsLineAr(e.docs) : "—"}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${sc.cls}`}>
                      {sc.label}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      {canDecide && e.status === "pending" && (
                        <>
                          <button
                            title="اعتماد"
                            onClick={() => handleAction(e.user_id, "approve")}
                            className="h-7 w-7 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-400 hover:bg-emerald-500/20 transition-colors"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            title="رفض"
                            onClick={() => setRejecting({ userId: e.user_id, name: e.name ?? "" })}
                            className="h-7 w-7 rounded-lg bg-red-500/10 flex items-center justify-center text-red-400 hover:bg-red-500/20 transition-colors"
                          >
                            <X size={12} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
        </div>
        {loading && <div className="py-12 text-center text-zinc-500">جاري التحميل...</div>}
        {!loading && error && (
          <div role="alert" className="py-12 flex flex-col items-center gap-3 text-center">
            <p className="text-red-400">{error}</p>
            <button type="button" onClick={() => void fetchData()} className="rounded-lg bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-zinc-300 hover:text-white">
              إعادة المحاولة
            </button>
          </div>
        )}
        {!loading && !error && verifications.length === 0 && (
          <div className="py-12 text-center">
            <p className="text-zinc-600">لا توجد سجلات تحقق</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

