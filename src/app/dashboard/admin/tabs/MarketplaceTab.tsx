"use client";
import { motion } from "framer-motion";
import { useState, useEffect } from "react";
import { Storefront, MagnifyingGlass, Money, Warning, User, Buildings, Scales } from "@phosphor-icons/react";
import { baseAccountTypeLabelAr } from "@/lib/admin/accountTypeConvert";
import { monthCommission } from "./_marketplaceMonth";

const card = "bg-[#0f0f16] border border-white/[0.07] rounded-2xl";
const STATUS_CFG: Record<string, { cls: string; label: string }> = {
  pending:   { cls: "bg-amber-500/15 border-amber-500/30 text-amber-400",   label: "انتظار" },
  active:    { cls: "bg-blue-500/15 border-blue-500/30 text-blue-400",      label: "جارٍ" },
  completed: { cls: "bg-emerald-500/15 border-emerald-500/30 text-emerald-400", label: "مكتمل" },
  dispute:   { cls: "bg-red-500/15 border-red-500/30 text-red-400",         label: "نزاع" },
  disputed:  { cls: "bg-red-500/15 border-red-500/30 text-red-400",         label: "نزاع" },
};

const ROLE_ICON: Record<string, React.ElementType> = {
  individual: User,
  lawyer: Scales,
  firm: Buildings,
  company: Buildings,
  corporate: Buildings,
};

/**
 * l24 (owner item ١٤): the owner's account type comes from the server
 * (clientTypeLabel — accountTypeConvert.ts: «مستشار قانوني» / «محامٍ مرخّص» /
 * «مكتب محاماة» / «شركة»); this is only the fallback for an older response.
 */
function clientTypeLabel(r: { clientType?: string; clientTypeLabel?: string }): string {
  return r.clientTypeLabel || baseAccountTypeLabelAr(r.clientType);
}

// F-13 (audit 2026-12-10): one Arabic sentence for a failed read.
const LOAD_FAILED_AR = "تعذّر تحميل طلبات السوق؛ هذه ليست قائمة فارغة.";

export default function MarketplaceTab() {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [requests, setRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // F-16: "this month" is taken when the list is read, in the browser — never
  // at render, which the server would bake into cached HTML.
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/marketplace");
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (!res.ok || !Array.isArray(data?.requests)) {
        setRequests([]);
        setError(LOAD_FAILED_AR);
        return;
      }
      setRequests(data.requests);
      setLoadedAt(new Date());
      setError(null);
    } catch {
      setRequests([]);
      setError(LOAD_FAILED_AR);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filtered = requests.filter((r) => {
    const matchesFilter = filter === "all" || r.status === filter || (filter === "dispute" && r.status === "disputed");
    const matchesSearch =
      r.client.includes(search) ||
      r.service.includes(search) ||
      r.id.includes(search) ||
      (r.provider && r.provider.includes(search));
    return matchesFilter && matchesSearch;
  });

  // F-16 (audit 2026-12-10): the commission of deals completed this month
  // (Riyadh time), «—» when there is none — not every active or completed
  // deal of any month.
  const totalCommission = loadedAt ? monthCommission(requests, loadedAt) : null;
  const pending = requests.filter((r) => r.status === "pending").length;
  const disputes = requests.filter((r) => r.status === "dispute" || r.status === "disputed").length;
  // F-13: a KPI reads «—» while loading or after a failed read, never 0.
  const shown = (v: number | string | null) => (loading || error || v === null ? "—" : v);

  return (
    <motion.div key="mkt" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-4 gap-3">
        {[
          {
            label: "عمولات الشهر",
            val: shown(totalCommission === null ? null : `${totalCommission.toLocaleString("ar-SA")} ر.س`),
            hint: "صفقات مكتملة هذا الشهر؛ تقدير من نسبة العمولة، ليس مبلغاً محصَّلاً",
            c: "text-emerald-400",
            icon: Money,
          },
          { label: "طلبات معلّقة", val: shown(pending), c: "text-amber-400", icon: Warning },
          { label: "إجمالي الطلبات", val: shown(requests.length), c: "text-blue-400", icon: Storefront },
          { label: "نزاعات مفتوحة", val: shown(disputes), c: "text-red-400", icon: Warning },
        ].map((s, i) => (
          <div key={i} className={`${card} p-4 flex items-center gap-3`}>
            <s.icon size={18} className={s.c} weight="duotone" />
            <div>
              <p className="text-[10px] text-zinc-500">{s.label}</p>
              <p className={`text-[18px] font-black ${s.c}`}>{s.val}</p>
              {"hint" in s && s.hint && <p className="text-[9px] text-zinc-600">{s.hint}</p>}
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
            placeholder="بحث برقم الطلب، العميل، الخدمة..."
            className="bg-transparent text-[12px] text-zinc-200 w-full outline-none placeholder:text-zinc-700"
          />
        </div>
        {[
          ["all", "الكل"],
          ["pending", "انتظار"],
          ["active", "جارٍ"],
          ["completed", "مكتمل"],
          ["dispute", "نزاع"],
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

      {/* Table */}
      <div className={`${card} overflow-hidden`}>
        {/* overflow-hidden on the card keeps its rounded corners; the table
            needs its own x-scroller or 8-9 columns are simply cut off on a
            phone with no way to reach them. */}
        <div className="overflow-x-auto">
          <table className="w-full text-right">
          <thead>
            <tr className="border-b border-white/[0.06]">
              {["الطلب", "العميل", "الخدمة", "المزود", "القيمة", "العمولة", "الحالة", "تاريخ"].map((h) => (
                <th key={h} className="px-3 py-3 text-[10px] font-bold text-zinc-600 uppercase">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => {
              const sc = STATUS_CFG[r.status] || {
                cls: "bg-zinc-500/15 border-zinc-500/30 text-zinc-400",
                label: r.status || "نشط",
              };
              const Icon = ROLE_ICON[r.clientType] || User;
              return (
                <motion.tr
                  key={r.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: i * 0.04 }}
                  className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors group"
                >
                  <td className="px-3 py-3">
                    <p className="text-[10px] font-mono text-zinc-500">{r.id}</p>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <Icon size={14} className="text-zinc-500" />
                      <div>
                        <p className="text-[11px] text-zinc-200">{r.client}</p>
                        <p className="text-[9px] text-zinc-600">{clientTypeLabel(r)}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <p className="text-[11px] text-zinc-300 max-w-[160px] truncate">{r.service}</p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="text-[11px] text-zinc-400">{r.provider || "—"}</p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="text-[12px] font-bold text-white">
                      {r.amount !== null && r.amount !== undefined ? (
                        <>
                          {r.amount.toLocaleString("ar-SA")} <span className="text-[9px] text-zinc-600">ر.س</span>
                        </>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="text-[12px] font-bold text-emerald-400">
                      {r.commission !== null && r.commission !== undefined ? (
                        <>
                          {r.commission.toLocaleString("ar-SA")} <span className="text-[9px] text-zinc-600">ر.س</span>
                        </>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${sc.cls}`}>
                      {sc.label}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="text-[10px] text-zinc-600">{r.date}</span>
                  </td>
                  {/* F-07 (audit 2026-12-10): no approve / reject / view
                      buttons — no admin route changes or opens a listing. */}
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
        {!loading && !error && filtered.length === 0 && (
          <div className="py-12 text-center">
            <p className="text-zinc-600">لا توجد نتائج</p>
          </div>
        )}
      </div>
    </motion.div>
  );
}

