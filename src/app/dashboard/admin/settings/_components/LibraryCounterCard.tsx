"use client";

/**
 * LibraryCounterCard — the settings of the two public counters (owner package
 * v4.5, file 04 §1 ب; batch l21): the library counter of /laws-offer and
 * /laws, and the founder counter of /founder. Super admin only: the route
 * /api/v1/admin/library-counter needs settings.write for reading too.
 *
 * Shows, per counter, the real count and the number visitors see, and edits
 * the six settings (start number, cycle length, smallest / largest step, the
 * crossover threshold, the start time). The number shown never goes down,
 * whatever is saved.
 */

import { useEffect, useState } from "react";
import { FloppyDisk, SpinnerGap, UsersThree } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { counterNumberAr, type LibraryCounterName, type LibraryCounterSettings } from "@/lib/marketing/libraryCounter";

interface CounterView {
  real: number;
  displayed: number | null;
  crossedAt: string | null;
  cycle: number;
  stepsSum: number;
  settings: LibraryCounterSettings;
}

const FIELDS: Array<[keyof LibraryCounterSettings, string]> = [
  ["base_offset", "رقم البداية"],
  ["step_days", "طول الدورة (أيام)"],
  ["step_min", "أقل زيادة"],
  ["step_max", "أعلى زيادة"],
  ["crossover_threshold", "عتبة الانتقال للعدد الحقيقي"],
  ["launch_at", "وقت البداية"],
];

const TITLES: Record<LibraryCounterName, string> = {
  library: "عدّاد المكتبة (/laws-offer و /laws)",
  founder: "عدّاد المؤسسين (/founder)",
};

function CounterForm({ name, view, isDark, onSaved }: { name: LibraryCounterName; view: CounterView; isDark: boolean; onSaved: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS.map(([k]) => [k, String(view.settings[k] ?? "")])),
  );
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setSaving(true);
    setStatus(null);
    const settings: Record<string, unknown> = {};
    for (const [k] of FIELDS) {
      const raw = draft[k].trim();
      settings[k] = k === "launch_at" ? raw : /^\d+$/.test(raw) ? Number(raw) : raw;
    }
    try {
      const res = await fetch("/api/v1/admin/library-counter", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ counter: name, settings }),
      });
      const j = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.ok) {
        setStatus({ ok: true, text: "حُفظ. يظهر أثره عند التحديث التالي للعدّاد (خلال دقيقتين)." });
        onSaved();
      } else {
        setStatus({ ok: false, text: j?.error ?? "تعذّر الحفظ." });
      }
    } catch {
      setStatus({ ok: false, text: "تعذّر الحفظ." });
    }
    setSaving(false);
  }

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const input = `w-full rounded-xl border px-3 py-2 font-mono text-sm outline-none ${isDark ? "border-white/10 bg-[#0d1117] text-white" : "border-slate-200 bg-white text-slate-900"}`;
  return (
    <div className={`rounded-xl border p-4 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
      <p className={`text-sm font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{TITLES[name]}</p>
      <p className={`mt-1 text-xs ${muted}`}>
        العدد الحقيقي الآن: {counterNumberAr(view.real)} · الظاهر للزوار: {view.displayed === null ? "—" : counterNumberAr(view.displayed)} ·
        مجموع الزيادات حتى الدورة {counterNumberAr(view.cycle)}: {counterNumberAr(view.stepsSum)}
        {view.crossedAt ? " · تجاوز العتبة: يُعرض العدد الحقيقي ولا تُضاف زيادات" : ""}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {FIELDS.map(([k, label]) => (
          <label key={k} className={`text-xs ${muted}`}>
            {label}
            <input
              className={`${input} mt-1`}
              dir="ltr"
              value={draft[k]}
              onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          disabled={saving}
          onClick={save}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-[#C8A762] disabled:opacity-60"
        >
          {saving ? <SpinnerGap size={14} className="animate-spin" /> : <FloppyDisk size={14} />}
          حفظ
        </button>
        {status && (
          <p className={`text-xs font-bold ${status.ok ? (isDark ? "text-emerald-400" : "text-emerald-700") : isDark ? "text-rose-400" : "text-rose-700"}`}>
            {status.text}
          </p>
        )}
      </div>
    </div>
  );
}

export function LibraryCounterCard() {
  const { isDark } = useTheme();
  const [data, setData] = useState<Partial<Record<LibraryCounterName, CounterView>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch("/api/v1/admin/library-counter", { cache: "no-store" })
      .then(async (res) => {
        const j = (await res.json().catch(() => null)) as { data?: Record<LibraryCounterName, CounterView>; error?: string } | null;
        if (!alive) return;
        if (!res.ok) setError(j?.error ?? "تعذّر قراءة العدّاد.");
        else setData(j?.data ?? null);
      })
      .catch(() => alive && setError("تعذّر قراءة العدّاد."));
    return () => {
      alive = false;
    };
  }, [version]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  return (
    <div className={`rounded-2xl border p-6 ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-100 bg-white shadow-sm"}`} id="library-counter">
      <div className="mb-4 flex items-start gap-3">
        <UsersThree size={22} weight="duotone" className={isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"} />
        <div>
          <p className={`text-sm font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>عدّاد المنضمّين (المكتبة والمؤسسين)</p>
          <p className={`mt-1 text-[11px] leading-relaxed ${muted}`}>
            الظاهر = رقم البداية + زيادة عشوائية محفوظة (من أقل زيادة إلى أعلاها) كل دورة + العدد الحقيقي، حتى يبلغ العدد الحقيقي عتبة الانتقال فيُعرض الحقيقي
            وحده. لا ينزل الرقم الظاهر أبداً. المشترك يُحتسب فوراً، والمحامي المسجّل بعد ساعة، ولا تُحتسب حسابات الإدارة والاختبار والمحذوفة والموقوفة.
          </p>
        </div>
      </div>
      {error && <p className={`text-xs font-bold ${isDark ? "text-rose-400" : "text-rose-700"}`}>{error}</p>}
      {!error && !data && <SpinnerGap size={18} className="animate-spin text-[#C8A762]" />}
      {data && (
        <div className="space-y-4">
          {(["library", "founder"] as const).map((n) =>
            data[n] ? <CounterForm key={`${n}-${version}`} name={n} view={data[n]!} isDark={isDark} onSaved={() => setVersion((v) => v + 1)} /> : null,
          )}
        </div>
      )}
    </div>
  );
}
