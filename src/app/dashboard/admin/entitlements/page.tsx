"use client";

import { useRef, useState } from "react";
import { latinAmountInput, latinDigitsOnly } from "@/lib/forms/latinDigits";
import {
  Crown, MagnifyingGlass, CreditCard, Wallet, Coins,
  CheckCircle, XCircle, UserCircle, BookOpen,
} from "@phosphor-icons/react";
import Link from "next/link";
import {
  ADMIN_GRANTABLE_PLANS, LIBRARY_PLAN_LABEL_AR,
} from "@/lib/libraryAccessAdmin";
import { GRANT_MAX_DAYS } from "@/lib/libraryAccess";
import { libraryGrantPointsLineAr, type AccountFacts } from "@/lib/admin/accountFacts";
import { AccountFactsPanel } from "@/components/admin/AccountFactsPanel";

/**
 * Admin → Entitlements editor.
 * Search a user, see their current tier + credit balance, then grant a plan
 * tier, AI credits, or wallet balance directly (no gateway) via
 * POST /api/v1/admin/entitlements/grant → grantEntitlement().
 * «منح اشتراك المكتبة» (owner note ١٨ C02): the library only — plan, days
 * (1–3660), a MANDATORY reason, optional notes → action "library" →
 * public.library_grant_access (20261030_65). Every grant is listed, revoked
 * or re-dated on /dashboard/admin/library-subscriptions.
 * LIVE-29-01/02 (batch l20): every result and the member card show the
 * confirmed-mobile badge, created / last sign-in, the library subscription,
 * a warning when the mobile is on other accounts, and ONE balance formula
 * (wallet + library-question credits × 5 = what the library gate counts);
 * the card is re-read after EVERY grant (the library one included), and the
 * banner names the real reason no points were added.
 */

interface AdminUserRow {
  id: string;
  display_name: string | null;
  email: string | null;
  /** profiles.phone (E.164) — owner answer ٢٣٥ §4: shown beside the name and e-mail. */
  phone: string | null;
  user_type: string | null;
  /** l24 (owner item ١٤): «مستشار قانوني» / «محامٍ مرخّص» / … from GET /api/v1/admin/users. */
  account_type_label?: string;
  subscription: { tier: string; status: string; current_period_end: string | null } | null;
  /** null when the balance read failed — shown as «—». */
  credit_balance: number | null;
  /** admin_account_facts (20261215_71); null when unknown — shown as «—». */
  facts?: AccountFacts | null;
}

const TIERS = ["free", "shield", "ai", "pro", "max", "corp", "enterprise"] as const;

export default function AdminEntitlementsPage() {
  const [search, setSearch] = useState("");
  /** The term of the last search run (refreshSelected re-reads the member by it). */
  const lastSearch = useRef("");
  const [results, setResults] = useState<AdminUserRow[]>([]);
  const [selected, setSelected] = useState<AdminUserRow | null>(null);
  const [loading, setLoading] = useState(false);
  // F-15 (audit 2026-12-10): a refused or failed search is said, never shown
  // as «ابحث عن مستخدم».
  const [searchFailed, setSearchFailed] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const [tier, setTier] = useState<string>("pro");
  const [durationDays, setDurationDays] = useState(30);
  const [creditsAmount, setCreditsAmount] = useState("100");
  const [walletAmount, setWalletAmount] = useState("100");
  // owner note ١٨ C02: the library only (no plan, no AI tools)
  const [libraryPlan, setLibraryPlan] = useState<string>("lib-admin");
  const [libraryDays, setLibraryDays] = useState(90);
  const [libraryReason, setLibraryReason] = useState("");
  const [libraryNotes, setLibraryNotes] = useState("");
  const [granting, setGranting] = useState(false);

  async function runSearch() {
    if (!search.trim()) return;
    setLoading(true);
    setSearchFailed(false);
    try {
      lastSearch.current = search;
      const res = await fetch(`/api/v1/admin/users?search=${encodeURIComponent(search)}&limit=10`);
      const json = (await res.json().catch(() => null)) as { data?: AdminUserRow[] } | null;
      if (!res.ok) {
        setResults([]);
        setSearchFailed(true);
        return;
      }
      setResults(Array.isArray(json?.data) ? json.data : []);
    } catch {
      setResults([]);
      setSearchFailed(true);
    } finally {
      setLoading(false);
    }
  }

  /**
   * Re-reads the chosen member after a grant. By the last search term (it
   * found him once), not by his e-mail: a member found by his mobile, or one
   * with no e-mail, was never re-found by an e-mail search.
   */
  async function refreshSelected(id: string): Promise<AdminUserRow | null> {
    const term = lastSearch.current.trim();
    if (!term) return null;
    try {
      const res = await fetch(`/api/v1/admin/users?search=${encodeURIComponent(term)}&limit=100`);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: AdminUserRow[] };
      const found = (json.data ?? []).find((u) => u.id === id) ?? null;
      if (found) {
        setSelected(found);
        // The result list shows the same row: keep it in step with the card.
        setResults((rows) => rows.map((r) => (r.id === found.id ? found : r)));
      }
      return found;
    } catch {
      return null;
    }
  }

  async function grant(action: "plan" | "credits" | "wallet" | "library") {
    if (!selected) return;
    if (action === "library" && libraryReason.trim().length < 3) {
      setToast({ ok: false, msg: "سبب منح المكتبة إلزامي (ثلاثة أحرف على الأقل)" });
      return;
    }
    // The amount fields are text now (Latin digits while typing): an empty
    // field or a lone "." must be refused here, not sent as 0 / null.
    if ((action === "credits" || action === "wallet") && !(Number(action === "credits" ? creditsAmount : walletAmount) > 0)) {
      setToast({ ok: false, msg: "أدخل كمية أكبر من صفر" });
      return;
    }
    setGranting(true);
    setToast(null);
    try {
      const body: Record<string, unknown> = { userId: selected.id, action };
      if (action === "library") {
        body.planRef = libraryPlan;
        body.durationDays = libraryDays;
        body.reason = libraryReason.trim();
        if (libraryNotes.trim()) body.notes = libraryNotes.trim();
      } else if (action === "plan") {
        body.tier = tier;
        body.durationDays = durationDays;
      } else if (action === "credits") {
        body.amount = Number(creditsAmount);
        body.description = "منحة إدارية للنقاط";
      } else {
        body.amount = Number(walletAmount);
        body.description = "إيداع إداري في المحفظة";
      }
      const res = await fetch("/api/v1/admin/entitlements/grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string; data?: { grant?: { endsAt?: string }; pointsTopup?: unknown } };
      if (!res.ok) {
        setToast({ ok: false, msg: json.error ?? "فشل تنفيذ المنحة" });
        return;
      }
      if (action === "library") {
        const ends = json.data?.grant?.endsAt;
        // LIVE-29-02 (batch l20): re-read the member first (the card shows
        // the new grant and balance at once), then say what the grant did to
        // the points with the real reason — the gate's own sum, or the gate off.
        const fresh = await refreshSelected(selected.id);
        const pointsLine = libraryGrantPointsLineAr(json.data?.pointsTopup, fresh?.facts?.libraryMinPoints ?? null);
        const grantedLine = ends
          ? `تم منح المكتبة حتى ${new Date(ends).toLocaleDateString("ar-SA", { calendar: "gregory", timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric" })}`
          : "تم منح المكتبة";
        setToast({
          ok: true,
          msg: pointsLine ? `${grantedLine}، ${pointsLine}.` : grantedLine,
        });
        setLibraryReason("");
        setLibraryNotes("");
        return;
      }
      setToast({ ok: true, msg: "تم تنفيذ المنحة بنجاح" });
      await refreshSelected(selected.id);
    } catch {
      setToast({ ok: false, msg: "تعذّر الاتصال بالخادم" });
    } finally {
      setGranting(false);
    }
  }

  return (
    <div className="min-h-full p-6 md:p-8" dir="rtl">
      {/* Header */}
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#C8A762]/10 border border-[#C8A762]/20">
          <Crown size={22} weight="duotone" className="text-[#C8A762]" />
        </div>
        <div>
          <h1 className="text-xl font-black text-white">منح الصلاحيات والاشتراكات</h1>
          <p className="text-[12px] text-zinc-500">امنح باقة أو نقاطًا أو رصيد محفظة لأي مستخدم مباشرةً (بدون بوابة دفع).</p>
        </div>
      </div>

      {toast && (
        <div className={`mb-4 flex items-center gap-2 rounded-xl px-4 py-3 text-[13px] font-semibold border ${
          toast.ok
            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
            : "bg-red-500/10 border-red-500/30 text-red-300"
        }`}>
          {toast.ok ? <CheckCircle size={16} weight="fill" /> : <XCircle size={16} weight="fill" />}
          {toast.msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Search + results */}
        <div className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-5">
          <div className="flex gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && runSearch()}
              placeholder="ابحث بالاسم أو البريد الإلكتروني أو رقم الجوال"
              className="flex-1 rounded-xl bg-white/[0.04] border border-white/[0.08] px-4 py-2.5 text-[13px] text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#C8A762]/40"
            />
            <button
              onClick={runSearch}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2.5 text-[13px] font-bold text-emerald-300 hover:bg-[#0B3D2E]/80 disabled:opacity-50"
            >
              <MagnifyingGlass size={15} /> بحث
            </button>
          </div>

          <div className="mt-4 space-y-1.5 max-h-[420px] overflow-y-auto">
            {results.map((u) => (
              <button
                key={u.id}
                onClick={() => setSelected(u)}
                className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-right transition-all border ${
                  selected?.id === u.id
                    ? "bg-[#0B3D2E]/40 border-[#0B3D2E]/60"
                    : "bg-white/[0.02] border-transparent hover:bg-white/[0.05]"
                }`}
              >
                <UserCircle size={26} className="text-zinc-600 flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-white truncate">{u.display_name ?? "—"}</p>
                  {u.account_type_label && <p className="text-[11px] font-bold text-zinc-400 truncate">{u.account_type_label}</p>}
                  <p className="text-[11px] text-zinc-500 truncate">{u.email ?? u.id}</p>
                  <p className="text-[11px] text-zinc-500 truncate">الجوال: <span dir="ltr" className="font-mono">{u.phone || "—"}</span></p>
                  <AccountFactsPanel phone={u.phone} facts={u.facts} />
                </div>
                <span className="text-[10px] font-bold text-[#C8A762] uppercase">
                  {u.subscription?.tier ?? "free"}
                </span>
              </button>
            ))}
            {!loading && searchFailed && (
              <div role="alert" className="flex flex-col items-center gap-2 py-8 text-center">
                <p className="text-[12px] font-bold text-red-400">تعذّر البحث عن المستخدمين؛ هذه ليست نتيجة فارغة.</p>
                <button type="button" onClick={runSearch} className="rounded-lg bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-zinc-300 hover:text-white">
                  إعادة المحاولة
                </button>
              </div>
            )}
            {!loading && !searchFailed && results.length === 0 && (
              <p className="text-center text-[12px] text-zinc-600 py-8">ابحث عن مستخدم لبدء المنح</p>
            )}
          </div>
        </div>

        {/* Grant panel */}
        <div className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-5">
          {!selected ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-12">
              <Crown size={40} weight="thin" className="text-zinc-700 mb-3" />
              <p className="text-[13px] text-zinc-600">اختر مستخدمًا من القائمة لمنحه صلاحية</p>
            </div>
          ) : (
            <>
              <div className="mb-5 rounded-xl bg-white/[0.03] border border-white/[0.06] p-4">
                <p className="text-[14px] font-black text-white">{selected.display_name ?? "—"}</p>
                {selected.account_type_label && <p className="text-[11px] font-bold text-zinc-400">{selected.account_type_label}</p>}
                <p className="text-[11px] text-zinc-500">{selected.email || "—"}</p>
                <p className="text-[11px] text-zinc-500">الجوال: <span dir="ltr" className="font-mono">{selected.phone || "—"}</span></p>
                <div className="mt-3 flex gap-4 text-[12px]">
                  <span className="text-zinc-400">الباقة: <b className="text-[#C8A762]">{selected.subscription?.tier ?? "free"}</b></span>
                  {/* LIVE-29-02: «نقاط المحفظة», never a bare «النقاط» — the
                      breakdown below adds the library credits and the gate. */}
                  <span className="text-zinc-400">نقاط المحفظة: <b className="text-emerald-300">{selected.credit_balance ?? "—"}</b></span>
                </div>
                <AccountFactsPanel phone={selected.phone} facts={selected.facts} variant="card" />
              </div>

              {/* Plan grant */}
              <div className="mb-4 rounded-xl border border-white/[0.06] p-4">
                <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-white"><CreditCard size={15} className="text-[#C8A762]" /> منح باقة</p>
                <div className="flex gap-2">
                  <select value={tier} onChange={(e) => setTier(e.target.value)}
                    className="flex-1 rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white focus:outline-none">
                    {TIERS.map((t) => <option key={t} value={t} className="bg-[#0d0d15]">{t}</option>)}
                  </select>
                  <input type="number" value={durationDays} onChange={(e) => setDurationDays(Number(e.target.value))}
                    className="w-24 rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white focus:outline-none" placeholder="أيام" />
                  <button onClick={() => grant("plan")} disabled={granting}
                    className="rounded-lg bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-emerald-300 hover:bg-[#0B3D2E]/80 disabled:opacity-50">منح</button>
                </div>
              </div>

              {/* Credits grant */}
              <div className="mb-4 rounded-xl border border-white/[0.06] p-4">
                <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-white"><Coins size={15} className="text-[#C8A762]" /> منح نقاط ذكاء اصطناعي</p>
                <div className="flex gap-2">
                  <input type="text" inputMode="numeric" dir="ltr" value={creditsAmount} onChange={(e) => setCreditsAmount(latinDigitsOnly(e.target.value))}
                    className="flex-1 rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white focus:outline-none" />
                  <button onClick={() => grant("credits")} disabled={granting}
                    className="rounded-lg bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-emerald-300 hover:bg-[#0B3D2E]/80 disabled:opacity-50">منح</button>
                </div>
              </div>

              {/* Library-only grant (owner note ١٨ C02) */}
              <div className="mb-4 rounded-xl border border-white/[0.06] p-4">
                <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-white"><BookOpen size={15} className="text-[#C8A762]" /> منح اشتراك المكتبة</p>
                <p className="mb-2 text-[11px] text-zinc-500">المكتبة القانونية فقط (بدون باقة ولا أدوات ذكاء اصطناعي). يُضاف بعد نهاية أي اشتراك مكتبة ساري.</p>
                <div className="flex gap-2">
                  <select value={libraryPlan} onChange={(e) => setLibraryPlan(e.target.value)} aria-label="نوع منحة المكتبة"
                    className="flex-1 rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white focus:outline-none">
                    {ADMIN_GRANTABLE_PLANS.map((p) => <option key={p} value={p} className="bg-[#0d0d15]">{LIBRARY_PLAN_LABEL_AR[p] ?? p}</option>)}
                  </select>
                  <input type="number" min={1} max={GRANT_MAX_DAYS} value={libraryDays} aria-label="عدد الأيام"
                    onChange={(e) => setLibraryDays(Number(e.target.value))}
                    className="w-24 rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white focus:outline-none" placeholder="أيام" />
                </div>
                <textarea value={libraryReason} onChange={(e) => setLibraryReason(e.target.value)} rows={2} maxLength={1000}
                  placeholder="سبب المنح (إلزامي) — يظهر في سجل الإدارة وفي قائمة اشتراكات المكتبة"
                  className="mt-2 w-full rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white placeholder:text-zinc-600 focus:outline-none" />
                <input value={libraryNotes} onChange={(e) => setLibraryNotes(e.target.value)} maxLength={4000}
                  placeholder="ملاحظات داخلية (اختياري)"
                  className="mt-2 w-full rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white placeholder:text-zinc-600 focus:outline-none" />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <Link href="/dashboard/admin/library-subscriptions" className="text-[11px] font-bold text-[#C8A762] hover:underline">كل اشتراكات المكتبة</Link>
                  <button onClick={() => grant("library")} disabled={granting || libraryReason.trim().length < 3}
                    className="rounded-lg bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-emerald-300 hover:bg-[#0B3D2E]/80 disabled:opacity-50">منح المكتبة</button>
                </div>
              </div>

              {/* Wallet grant */}
              <div className="rounded-xl border border-white/[0.06] p-4">
                <p className="mb-2 flex items-center gap-2 text-[13px] font-bold text-white"><Wallet size={15} className="text-[#C8A762]" /> إيداع في المحفظة (ر.س)</p>
                <div className="flex gap-2">
                  <input type="text" inputMode="decimal" dir="ltr" value={walletAmount} onChange={(e) => setWalletAmount(latinAmountInput(e.target.value))}
                    className="flex-1 rounded-lg bg-white/[0.04] border border-white/[0.08] px-3 py-2 text-[12px] text-white focus:outline-none" />
                  <button onClick={() => grant("wallet")} disabled={granting}
                    className="rounded-lg bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-emerald-300 hover:bg-[#0B3D2E]/80 disabled:opacity-50">إيداع</button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
