"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, CheckCircle, Warning } from "@phosphor-icons/react";
import { PROMPT_BODY_MAX } from "@/lib/ai/sayeghV2Platform";
import type { PromptsOverview, PromptStageView } from "@/lib/ai/aiPromptsAdmin";

/**
 * «الصائغ القانوني v2: نصوص المراحل» (owner س١٢, 1 Dec 2026, batch l23): the
 * owner's own console for the integrated drafter's stage texts — before it opens
 * to anyone. Each stage's versions; add a version (optionally active at once),
 * activate one (the previous active is retired in the same SQL transaction),
 * retire one; which stages are ready.
 *   GET/POST /api/v1/admin/ai-prompts, PATCH /api/v1/admin/ai-prompts/<id>
 *   — the super_admin alone (settings.write AND role super_admin), audited.
 *
 * l26 (owner, 4 Dec 2026): prompts only. The test memo moved to the normal
 * drafting screen: the super_admin tries a memo from /ai/draft
 * (SayeghV2Studio), and its result opens on /ai/runs/<id>.
 *
 * The console is always dark. The texts never leave this screen and the server.
 */

const STATUS_AR: Record<string, string> = { active: "معتمد", draft: "مسودة", retired: "موقوف" };

function dateAr(v: string | null): string {
  if (!v) return "—";
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toLocaleString("ar-SA-u-ca-gregory", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export default function SayeghAdminPage() {
  const [data, setData] = useState<(PromptsOverview & { migrationMissing?: boolean }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/ai-prompts?tool=sayegh-v2", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (PromptsOverview & { error?: string; migrationMissing?: boolean }) | null;
      if (!res.ok || !json || !Array.isArray(json.stages)) {
        setError(json?.error ?? "تعذّر تحميل نصوص المراحل.");
        return;
      }
      setData(json);
    } catch {
      setError("تعذّر تحميل نصوص المراحل.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const required = data?.stages.filter((s) => s.required) ?? [];
  const readyCount = required.filter((s) => s.active).length;

  return (
    <div className="space-y-6 p-5 md:p-7" dir="rtl">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-bold text-white">الصائغ القانوني v2: نصوص المراحل</h1>
          <p className="mt-1 text-[12px] leading-6 text-zinc-400">
            للمشرف الرئيسي وحده. أضف نصوص المراحل واعتمدها هنا؛ ولتجربتها على مذكرة افتح الصائغ القانوني من شاشة الصياغة المعتادة.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-2 text-[12px] font-bold text-zinc-300">
          <ArrowClockwise size={14} /> تحديث
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[13px] text-red-300">{error}</p>}
      {data?.migrationMissing && (
        <p className="rounded-xl bg-amber-500/10 p-3 text-[13px] text-amber-300">
          جداول نصوص المراحل غير موجودة بعد في قاعدة البيانات — شغّل ملفي 20261220_50 و20261223_50 أولاً.
        </p>
      )}

      {data && (
        <div className="grid gap-3 md:grid-cols-3">
          <Fact label="جاهزية المراحل" value={`${readyCount.toLocaleString("ar-SA")} من ${required.length.toLocaleString("ar-SA")}`} ok={data.ready} />
          <Fact
            label="من يشغّل الصائغ الآن"
            value={data.toolMode === "live" ? "مفتوح للمحامين (بالنقاط)" : data.toolMode === "off" ? "متوقف — المشرف الرئيسي وحده للتجربة" : "المشرف الرئيسي وحده"}
            ok={data.toolMode !== "live"}
          />
          <Fact
            label="المذكرة المجانية ورصيد المؤسس"
            value={data.lawyerSwitchOn ? "مفتاح المحامين مفتوح — أغلقه: مسار المحامين غير مبني بعد" : "على المسار المعتاد (فريق نظامي / الصائغ الحالي)"}
            ok={!data.lawyerSwitchOn}
          />
        </div>
      )}

      {data && !data.ready && (
        <p className="rounded-xl bg-amber-500/10 p-3 text-[12px] leading-6 text-amber-300">
          المراحل التي لا نص معتمد لها ({data.missing.map((s) => data.stages.find((x) => x.stage === s)?.label ?? s).join("، ")}) تعمل بنصوص الاختبار المدمجة في مسار الصياغة، لا بنصك.
        </p>
      )}

      {data && (
        <section className="space-y-4">
          <h2 className="text-[15px] font-bold text-white">نصوص المراحل</h2>
          {data.stages.map((s) => (
            <StageCard key={s.stage} stage={s} onChanged={load} />
          ))}
        </section>
      )}
    </div>
  );
}

function Fact({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-4">
      <p className="text-[11px] text-zinc-500">{label}</p>
      <p className={`mt-1 flex items-center gap-1.5 text-[13px] font-bold ${ok ? "text-emerald-300" : "text-amber-300"}`}>
        {ok ? <CheckCircle size={15} /> : <Warning size={15} />}
        {value}
      </p>
    </div>
  );
}

function StageCard({ stage, onChanged }: { stage: PromptStageView; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");
  const [model, setModel] = useState("");
  const [activate, setActivate] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function add() {
    if (busy || !body.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/v1/admin/ai-prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool: "sayegh-v2", stage: stage.stage, body, note: note.trim() || null, model: model.trim() || null, activate }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; version?: number };
      if (!res.ok) {
        setMsg({ ok: false, text: json.error ?? "تعذّر الحفظ." });
        return;
      }
      setMsg({ ok: true, text: `حُفظ الإصدار ${(json.version ?? 0).toLocaleString("ar-SA")}${activate ? " واعتُمد" : " مسودةً"}.` });
      setBody("");
      setNote("");
      setModel("");
      await onChanged();
    } catch {
      setMsg({ ok: false, text: "تعذّر الحفظ." });
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: "active" | "retired") {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/v1/admin/ai-prompts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMsg({ ok: false, text: json.error ?? "تعذّر التنفيذ." });
        return;
      }
      setMsg({ ok: true, text: status === "active" ? "اعتُمد هذا الإصدار وأوقف السابق." : "أُوقف هذا الإصدار." });
      await onChanged();
    } catch {
      setMsg({ ok: false, text: "تعذّر التنفيذ." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-3 rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-4">
      <header className="flex flex-wrap items-center gap-2">
        <h3 className="text-[14px] font-bold text-white">{stage.label}</h3>
        {stage.active ? (
          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
            معتمد: الإصدار {stage.active.version.toLocaleString("ar-SA")} · {stage.active.chars.toLocaleString("ar-SA")} حرف
          </span>
        ) : (
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${stage.required ? "bg-amber-500/15 text-amber-300" : "bg-white/[0.06] text-zinc-400"}`}>
            {stage.required ? "لا نص معتمد" : "اختيارية — لا نص معتمد"}
          </span>
        )}
      </header>

      {stage.versions.length > 0 && (
        <ul className="space-y-2">
          {stage.versions.map((v) => (
            <li key={v.id} className="rounded-xl bg-black/20 p-3">
              <div className="flex flex-wrap items-center gap-2 text-[12px] text-zinc-300">
                <span className="font-bold">الإصدار {v.version.toLocaleString("ar-SA")}</span>
                <span className={v.status === "active" ? "text-emerald-300" : v.status === "retired" ? "text-zinc-500" : "text-sky-300"}>{STATUS_AR[v.status]}</span>
                <span className="text-zinc-500">{v.chars.toLocaleString("ar-SA")} حرف</span>
                {v.model && <span className="text-zinc-500" dir="ltr">{v.model}</span>}
                <span className="text-zinc-500">{dateAr(v.updatedAt ?? v.createdAt)}</span>
                <span className="flex-1" />
                <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)} className="rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] font-bold text-zinc-300">
                  {open === v.id ? "إخفاء النص" : "عرض النص"}
                </button>
                <button type="button" onClick={() => { setBody(v.body); setModel(v.model ?? ""); setNote(""); }} className="rounded-lg bg-white/[0.06] px-2 py-1 text-[11px] font-bold text-zinc-300">
                  نسخه إلى إصدار جديد
                </button>
                {v.status !== "active" && (
                  <button type="button" disabled={busy} onClick={() => void setStatus(v.id, "active")} className="rounded-lg bg-emerald-600/20 px-2 py-1 text-[11px] font-bold text-emerald-300 disabled:opacity-50">
                    اعتماد
                  </button>
                )}
                {v.status !== "retired" && (
                  <button type="button" disabled={busy} onClick={() => void setStatus(v.id, "retired")} className="rounded-lg bg-red-600/15 px-2 py-1 text-[11px] font-bold text-red-300 disabled:opacity-50">
                    إيقاف
                  </button>
                )}
              </div>
              {v.note && <p className="mt-1 text-[12px] text-zinc-400">{v.note}</p>}
              {open === v.id && <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-[12px] leading-6 text-zinc-300">{v.body}</pre>}
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2">
        <label className="block text-[12px] font-bold text-zinc-400" htmlFor={`body-${stage.stage}`}>إصدار جديد</label>
        <textarea
          id={`body-${stage.stage}`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={PROMPT_BODY_MAX}
          rows={8}
          dir="auto"
          className="w-full rounded-xl border border-white/10 bg-zinc-950 p-3 text-[13px] leading-6 text-zinc-200"
          placeholder="نص المرحلة كما تريده أن يُرسل لمسار الصياغة"
        />
        <div className="grid gap-2 md:grid-cols-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-[12px] text-zinc-200" placeholder="ملاحظة (اختيارية): ما الذي تغيّر" />
          <input value={model} onChange={(e) => setModel(e.target.value)} maxLength={70} dir="ltr" className="rounded-xl border border-white/10 bg-zinc-950 px-3 py-2 text-[12px] text-zinc-200" placeholder="النموذج (اختياري)" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[12px] text-zinc-300">
            <input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)} />
            اعتمده فوراً (يُوقف الإصدار المعتمد الحالي)
          </label>
          <span className="text-[11px] text-zinc-500">{body.length.toLocaleString("ar-SA")} حرف</span>
          <span className="flex-1" />
          <button type="button" disabled={busy || !body.trim()} onClick={() => void add()} className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-[#C8A762] disabled:opacity-50">
            {busy ? "جارٍ الحفظ…" : "حفظ الإصدار"}
          </button>
        </div>
        {msg && <p role={msg.ok ? undefined : "alert"} className={`text-[12px] ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</p>}
      </div>
    </article>
  );
}
