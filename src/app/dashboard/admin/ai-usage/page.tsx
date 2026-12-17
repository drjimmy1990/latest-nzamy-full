"use client";

import { useCallback, useEffect, useState } from "react";
import { Robot, ArrowClockwise, CheckCircle, XCircle, Play, Graph, Lightning } from "@phosphor-icons/react";
import { useAiRun } from "@/hooks/useAiRun";
import { useUser } from "@/hooks/useUser";
import { staffMaySee } from "@/lib/auth/adminNavAccess";
import type { AdminGraphRagStatusPayload } from "@/lib/ai/adminGraphRagCore";
import { sarText, type CostWindow } from "@/lib/ai/aiCost";
import { adminToolLabelAr, aiRunErrorLabelAr, isTestTool, runPointsLabelAr } from "@/lib/ai/aiAdminLabels";
import { aiModelLabel } from "@/lib/ai/aiModel";
import { aiToolsSaveBlocked } from "@/lib/ai/aiToolsSave";

/**
 * /dashboard/admin/ai-usage — «تشغيلات الذكاء الاصطناعي» (AI wave 0, plan §5).
 *
 * Real rows only, from public.ai_runs (20261027_10) through
 * GET /api/v1/admin/ai-runs:
 *   * every tool's switch (off / review / live) and daily limit, saved to
 *     platform_settings.ai_tools through PATCH /api/v1/admin/settings;
 *   * a round-trip test (echo-fast / echo-job) run from this session — an
 *     admin is never charged, so a charge test needs a test account;
 *   * the last 100 runs: who, status, points charged / refunded, error, tokens, time;
 *   * owner س٢١٩ (batch l16): the model every run sends to n8n, chosen from
 *     the priced models and saved to platform_settings.ai_model.
 */

interface ToolRow {
  id: string;
  class: "fast" | "job";
  tier: string;
  /** "250", "500–1,500": every price one run can be charged (toolPointsDisplay.ts). */
  priceLabel: string;
  mode: "off" | "staff" | "live";
  /** The stored mode was the retired "review"; it runs as "staff" now. */
  legacyMode?: "review";
  dailyLimit: number;
  defaultMode: string;
  defaultDailyLimit: number;
}

interface ModelChoices {
  current: string;
  /** Owner note 6 (8 Dec): label = the name, maker and price per million tokens. */
  choices: Array<{ name: string; label?: string; note: string | null }>;
  /** Owner ٢٢٦: the saved value names a retired model; the tools already run on the default. */
  retiredNote?: string | null;
}

interface RunRow {
  id: string;
  tool: string;
  status: string;
  user_name: string;
  model: string | null;
  price_points: number;
  conversation_id?: string | null;
  charged_points: number;
  charged: boolean;
  error_code: string | null;
  usage: { input_tokens?: number; output_tokens?: number } | null;
  created_at: string;
  refunded_at: string | null;
  duration_ms: number | null;
}

// "review" (charge, then hide until released) is not offered: nothing releases
// or refunds such a run yet (Wave 3). A tool still stored as review runs as
// staff, and its row says so until the next save writes "staff".
const MODE_LABEL: Record<string, string> = { off: "متوقفة", staff: "للمشرفين فقط", live: "مفعّلة" };
const LEGACY_REVIEW_LABEL = "للمشرفين فقط (كان: بمراجعة)";
const STATUS_LABEL: Record<string, string> = { running: "قيد التنفيذ", review: "بانتظار المراجعة", succeeded: "نجح", failed: "فشل" };
const STATUS_TONE: Record<string, string> = {
  running: "text-amber-300",
  review: "text-sky-300",
  succeeded: "text-emerald-300",
  failed: "text-red-300",
};

export default function AdminAIUsagePage() {
  const [tools, setTools] = useState<ToolRow[]>([]);
  // R7-1: true only once the stored `ai_tools` was read — «حفظ» writes the
  // whole setting from this table, so it waits for a real read.
  const [toolsLoaded, setToolsLoaded] = useState(false);
  const [runs, setRuns] = useState<RunRow[]>([]);
  // Owner note 6 (8 Dec): unknown until read — no «متوقف» flashing before «مفعّل».
  const [charging, setCharging] = useState<boolean | null>(null);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testText, setTestText] = useState("اختبار الاتصال");
  const [useModel, setUseModel] = useState(false);
  const [graphStatus, setGraphStatus] = useState<AdminGraphRagStatusPayload | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>("gemini-embedding-2-768");
  const [graphBusy, setGraphBusy] = useState(false);
  // Owner ١٥٦ (batch l13): the real cost per tool, 7 / 30 days (GET /api/v1/admin/ai-cost).
  const [cost, setCost] = useState<{ windows: CostWindow[]; truncated: boolean } | null>(null);
  const [costError, setCostError] = useState(false);
  const [costDays, setCostDays] = useState<7 | 30>(7);
  const [aiModel, setAiModel] = useState<ModelChoices | null>(null);
  const [modelChoice, setModelChoice] = useState("");
  const run = useAiRun();
  const toolsSaveBlocked = aiToolsSaveBlocked({ toolsLoaded, saving, loading, rows: tools.length });
  // l21 (owner file 01 §1): the legal graph controls are the library administration —
  // asked for only once the role is known and holds library.admin (never for partner_ops).
  const { staffAccess, loading: userLoading } = useUser();
  const libraryArea = !userLoading && staffMaySee(staffAccess, "library.admin");
  // F-09 (audit 2026-12-10): the tool, model and graph settings save through
  // routes that need settings.write; other roles read this page only.
  const canWrite = staffMaySee(staffAccess, "settings.write");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, graphRes, costRes] = await Promise.all([
        fetch("/api/v1/admin/ai-runs", { cache: "no-store" }),
        libraryArea ? fetch("/api/v1/admin/graph-rag", { cache: "no-store" }).catch(() => null) : Promise.resolve(null),
        fetch("/api/v1/admin/ai-cost", { cache: "no-store" }).catch(() => null),
      ]);
      if (costRes && costRes.ok) {
        const c = await costRes.json().catch(() => null);
        setCost(c && Array.isArray(c.windows) ? { windows: c.windows, truncated: c.truncated === true } : null);
        setCostError(!c || !Array.isArray(c.windows));
      } else {
        setCostError(true);
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "تعذّر تحميل التشغيلات");
      setTools(json.tools ?? []);
      setToolsLoaded(Array.isArray(json.tools) && json.tools.length > 0);
      setRuns(json.runs ?? []);
      setCharging(json.charging === true);
      setSchemaMissing(json.schemaMissing === true);
      if (json.model && typeof json.model.current === "string" && Array.isArray(json.model.choices)) {
        setAiModel(json.model as ModelChoices);
        setModelChoice(json.model.current);
      }
      if (graphRes && graphRes.ok) {
        const gJson = (await graphRes.json()) as AdminGraphRagStatusPayload;
        setGraphStatus(gJson);
        if (gJson.default_model_id) setSelectedModelId(gJson.default_model_id);
      }
    } catch (err) {
      setToast({ ok: false, msg: (err as Error).message });
    } finally {
      setLoading(false);
    }
  }, [libraryArea]);

  async function runGraphAction(
    payload:
      | { action: "switch_model"; modelId: string }
      | { action: "trigger_sync" }
      | { action: "set_feqh_vectors"; enabled: boolean },
    successMsg: string,
  ) {
    setGraphBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/v1/admin/graph-rag", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ إجراء الجراف");
      setToast({ ok: true, msg: successMsg });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: (err as Error).message });
    } finally {
      setGraphBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (run.phase === "done" || run.phase === "error") load();
  }, [run.phase, load]);

  async function save(next: ToolRow[]) {
    if (aiToolsSaveBlocked({ toolsLoaded, saving, loading, rows: next.length })) return;
    setSaving(true);
    setToast(null);
    const value = Object.fromEntries(next.map((t) => [t.id, { mode: t.mode, daily_limit: t.dailyLimit }]));
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "ai_tools", value }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
      setToast({ ok: true, msg: "حُفظت إعدادات الأدوات" });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function saveModel() {
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "ai_model", value: { model: modelChoice } }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
      setToast({ ok: true, msg: "حُفظ النموذج، ويُستعمل من التشغيل التالي" });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const update = (id: string, patch: Partial<ToolRow>) =>
    setTools((rows) => rows.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  return (
    <div className="min-h-full p-6 md:p-8" dir="rtl">
      <div className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#C8A762]/10 border border-[#C8A762]/20">
            <Robot size={22} weight="duotone" className="text-[#C8A762]" />
          </div>
          <div>
            <h1 className="text-xl font-black text-white">تشغيلات الذكاء الاصطناعي</h1>
            <p className="text-[12px] text-zinc-500">
              تشغيل الأدوات وإيقافها، وسجل كل تشغيل بما خُصم وما أُعيد. {charging === null ? "" : `الخصم ${charging ? "مفعّل" : "متوقف (فترة تجربة)"}.`}
            </p>
          </div>
        </div>
        <button onClick={load} className="flex items-center gap-2 rounded-xl border border-zinc-800 px-3 py-2 text-[12px] font-bold text-zinc-300">
          <ArrowClockwise size={14} /> تحديث
        </button>
      </div>

      {toast && (
        <div className={`mb-4 flex items-center gap-2 rounded-xl px-4 py-3 text-[13px] font-semibold border ${
          toast.ok ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300" : "bg-red-500/10 border-red-500/30 text-red-300"
        }`}>
          {toast.ok ? <CheckCircle size={16} weight="fill" /> : <XCircle size={16} weight="fill" />}
          {toast.msg}
        </div>
      )}

      {schemaMissing && (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[13px] text-amber-200">
          جدول التشغيلات غير موجود بعد — نفّذ ملف 20261027_10_ai_runs.sql أولاً.
        </div>
      )}

      <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
        <h2 className="mb-1 text-[14px] font-black text-white">الأدوات</h2>
        {/* Owner ١٥٦ (أ), batch l13: the switch decides for users only. */}
        <p className="mb-3 text-[12px] text-zinc-500">
          الحالة تحدد من يشغّل الأداة من المستخدمين. حساب الإدارة يشغّل كل الأدوات في كل الحالات، حتى «متوقفة»، دون خصم نقاط منه، ويظهر كل تشغيل له مع تكلفته أدناه.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="text-zinc-500">
              <tr className="text-right">
                <th className="py-2">الأداة</th>
                <th>النوع</th>
                <th>السعر</th>
                <th>الحالة</th>
                <th>الحد اليومي</th>
              </tr>
            </thead>
            <tbody className="text-zinc-200">
              {tools.filter((t) => !isTestTool(t.id)).map((t) => (
                <tr key={t.id} className="border-t border-zinc-800/70">
                  <td className="py-2">
                    <div className="font-bold">{adminToolLabelAr(t.id)}</div>
                    <div className="font-mono text-[10px] text-zinc-500" dir="ltr">{t.id}</div>
                  </td>
                  <td>{t.class === "fast" ? "فوري" : "مهمة"}</td>
                  <td>{t.priceLabel} نقطة</td>
                  <td>
                    <select value={t.mode} disabled={!canWrite} onChange={(e) => update(t.id, { mode: e.target.value as ToolRow["mode"] })}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100 disabled:opacity-60">
                      {(["off", "staff", "live"] as const).map((m) => (
                        <option key={m} value={m}>{m === "staff" && t.legacyMode === "review" ? LEGACY_REVIEW_LABEL : MODE_LABEL[m]}</option>
                      ))}
                    </select>
                    {t.legacyMode === "review" && (
                      <p className="mt-1 text-[11px] text-amber-300">
                        وضع «بمراجعة» موقوف، فتعمل الأداة الآن للمشرفين فقط. الحفظ يثبّت ذلك.
                      </p>
                    )}
                  </td>
                  <td>
                    <input type="number" min={0} max={1000} value={t.dailyLimit} disabled={!canWrite}
                      onChange={(e) => update(t.id, { dailyLimit: Math.max(0, Math.min(1000, Math.trunc(Number(e.target.value) || 0))) })}
                      className="w-20 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {canWrite ? (
          <button disabled={toolsSaveBlocked} onClick={() => save(tools)}
            className="mt-3 rounded-xl bg-[#C8A762] px-4 py-2 text-[12px] font-black text-black disabled:opacity-50">
            {saving ? "جارٍ الحفظ…" : "حفظ"}
          </button>
        ) : (
          <p className="mt-3 text-[11px] text-zinc-500">تعديل إعدادات الأدوات والنموذج والجراف لقيادة المنصة؛ تُعرض هنا للاطلاع.</p>
        )}
      </section>

      {aiModel && (
        <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
          <h2 className="mb-1 text-[14px] font-black text-white">نموذج الذكاء الاصطناعي</h2>
          <p className="mb-3 text-[12px] text-zinc-500">
            النموذج الذي تعمل به كل الأدوات. القائمة تضم النماذج التي لها سعر مضبوط فقط، فتُحسب تكلفة كل تشغيل بسعر النموذج الذي عمل به.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <select value={modelChoice} disabled={!canWrite} onChange={(e) => setModelChoice(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[12px] text-zinc-100 disabled:opacity-60">
              {aiModel.choices.map((c) => (
                <option key={c.name} value={c.name}>{c.label ?? aiModelLabel(c.name)}</option>
              ))}
            </select>
            {canWrite && (
              <button disabled={saving || loading || (modelChoice === aiModel.current && !aiModel.retiredNote)} onClick={saveModel}
                className="rounded-xl bg-[#C8A762] px-4 py-2 text-[12px] font-black text-black disabled:opacity-50">
                {saving ? "جارٍ الحفظ…" : "حفظ النموذج"}
              </button>
            )}
          </div>
          {aiModel.retiredNote && (
            <p className="mt-2 text-[11px] text-amber-300">{aiModel.retiredNote}</p>
          )}
          {aiModel.choices.find((c) => c.name === modelChoice)?.note && (
            <p className="mt-2 text-[11px] text-amber-300">{aiModel.choices.find((c) => c.name === modelChoice)?.note}</p>
          )}
        </section>
      )}

      <AiCostSection cost={cost} error={costError} loading={loading} days={costDays} setDays={setCostDays} />

      {graphStatus && (
        <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Graph size={18} weight="duotone" className="text-[#C8A762]" />
              <h2 className="text-[14px] font-black text-white">الجراف القانوني والبحث الدلالي (GraphRAG)</h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  graphStatus.active_provider_ready
                    ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/30"
                    : "bg-amber-500/10 text-amber-300 border border-amber-500/30"
                }`}
              >
                {graphStatus.active_provider_ready ? "مفتاح المزوّد جاهز" : "مفتاح المزوّد غير مضبوط في .env.local"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/dashboard/admin/graph-explorer"
                className="flex items-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-1.5 text-[12px] font-bold text-zinc-200 hover:border-[#C8A762]/60"
              >
                <Graph size={14} /> فتح المستكشف
              </a>
              {canWrite && (
                <button
                  disabled={graphBusy || graphStatus.schemaMissing}
                  onClick={() => runGraphAction({ action: "trigger_sync" }, "طُلبت مزامنة الجراف القانوني فوراً")}
                  className="flex items-center gap-1.5 rounded-xl border border-[#C8A762]/40 px-3 py-1.5 text-[12px] font-bold text-[#C8A762] disabled:opacity-50"
                >
                  <Lightning size={14} weight="fill" /> طلب مزامنة فورية
                </button>
              )}
            </div>
          </div>

          {graphStatus.schemaMissing ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-200">
              مخطط الجراف القانوني غير مطبّق بعد — خُذ نسخة احتياطية عبر{" "}
              <code className="font-mono text-amber-100">npm run db:backup-schema</code> ثم نفّذ ملف{" "}
              <code className="font-mono text-amber-100">20261110_10_library_graph_rag.sql</code>. (تعمل الأدوات حالياً بالبحث النصي الاحتياطي دون توقف).
            </div>
          ) : (
            <>
              <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-xl border border-zinc-800/80 bg-black/30 p-3">
                  <div className="text-[11px] text-zinc-500">العقد القانونية</div>
                  <div className="mt-1 text-base font-black text-white">
                    {Object.values(graphStatus.node_counts)
                      .reduce((s, n) => s + (Number(n) || 0), 0)
                      .toLocaleString("en-US")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    مواد: {(graphStatus.node_counts.article ?? 0).toLocaleString("en-US")} · مبادئ:{" "}
                    {(graphStatus.node_counts.principle ?? 0).toLocaleString("en-US")} · مراسيم:{" "}
                    {(graphStatus.node_counts.decree ?? 0).toLocaleString("en-US")}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-black/30 p-3">
                  <div className="text-[11px] text-zinc-500">الروابط القانونية</div>
                  <div className="mt-1 text-base font-black text-white">
                    {Object.values(graphStatus.edge_counts)
                      .reduce((s, n) => s + (Number(n) || 0), 0)
                      .toLocaleString("en-US")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    استثناءات: {(graphStatus.edge_counts.EXEMPTS_FROM ?? 0).toLocaleString("en-US")} · إحالات:{" "}
                    {(graphStatus.edge_counts.CITES_ARTICLE ?? 0).toLocaleString("en-US")}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-black/30 p-3">
                  <div className="text-[11px] text-zinc-500">خزنة المتجهات الدائمة</div>
                  <div className="mt-1 text-base font-black text-white">
                    {graphStatus.vault_total_vectors.toLocaleString("en-US")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    عقد قابلة للتضمين: {graphStatus.embeddable_nodes.toLocaleString("en-US")}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-800/80 bg-black/30 p-3">
                  <div className="text-[11px] text-zinc-500">حالة المزامنة التلقائية</div>
                  <div className="mt-1 text-base font-black text-white">
                    {graphStatus.sync_state?.dirty
                      ? "بانتظار المزامنة"
                      : graphStatus.sync_state?.last_sync_status === "running"
                        ? "قيد المزامنة…"
                        : graphStatus.sync_state?.last_sync_status === "succeeded"
                          ? "متزامن"
                          : graphStatus.sync_state?.last_sync_status ?? "جاهز"}
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    {graphStatus.sync_state?.last_synced_at
                      ? `آخر مزامنة: ${new Date(graphStatus.sync_state.last_synced_at).toLocaleString("ar-SA-u-nu-latn")}`
                      : "لم تُنفَّذ مزامنة كاملة بعد"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/70 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-zinc-400">نموذج التضمين النشط:</span>
                  <select
                    value={selectedModelId}
                    disabled={!canWrite}
                    onChange={(e) => setSelectedModelId(e.target.value)}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[12px] text-zinc-100 font-mono disabled:opacity-60"
                  >
                    {graphStatus.models.map((m) => (
                      <option key={m.model_id} value={m.model_id}>
                        {m.model_id} ({m.dimensions}d · نشط {m.active_vectors.toLocaleString("en-US")} ·{" "}
                        {m.credentialsConfigured ? "مفتاح متوفر" : "بدون مفتاح"})
                      </option>
                    ))}
                  </select>
                  {canWrite && (
                    <button
                      disabled={graphBusy || selectedModelId === graphStatus.default_model_id}
                      onClick={() =>
                        runGraphAction(
                          { action: "switch_model", modelId: selectedModelId },
                          `فُعِّل النموذج ${selectedModelId} ورُبطت الخزنة تلقائياً`,
                        )
                      }
                      className="rounded-xl bg-[#C8A762] px-3 py-1.5 text-[12px] font-black text-black disabled:opacity-40"
                    >
                      تفعيل النموذج
                    </button>
                  )}
                </div>

                <label className="flex items-center gap-2 text-[12px] text-zinc-300">
                  <input
                    type="checkbox"
                    disabled={graphBusy || !canWrite}
                    checked={graphStatus.sync_state?.include_feqh_vectors === true}
                    onChange={(e) =>
                      runGraphAction(
                        { action: "set_feqh_vectors", enabled: e.target.checked },
                        e.target.checked
                          ? "فُعِّل تضمين متجهات كتب الفقه"
                          : "أُوقف تضمين متجهات كتب الفقه (تبقى مفهرسة نصياً في الجراف)",
                      )
                    }
                  />
                  تضمين متجهات كتب الفقه (~42 ألف فقرة)
                </label>
              </div>

              {graphStatus.sync_state?.last_error && (
                <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                  آخر خطأ في المزامنة: {graphStatus.sync_state.last_error}
                </div>
              )}
            </>
          )}
        </section>
      )}

      <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
        <h2 className="mb-1 text-[14px] font-black text-white">اختبار الاتصال مع n8n</h2>
        <p className="mb-3 text-[12px] text-zinc-500">
          أداتا فحص فقط، لا تظهران للعملاء. فعّلهما هنا ثم شغّل إحداهما. الحساب الإداري لا يُخصم منه، فاختبار الخصم يكون بحساب تجريبي.
        </p>
        <div className="mb-3 flex flex-wrap gap-4">
          {tools.filter((t) => isTestTool(t.id)).map((t) => (
            <label key={t.id} className="flex items-center gap-2 text-[12px] text-zinc-300">
              {adminToolLabelAr(t.id)}
              <select value={t.mode} disabled={!canWrite} onChange={(e) => update(t.id, { mode: e.target.value as ToolRow["mode"] })}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100 disabled:opacity-60">
                {(["off", "staff", "live"] as const).map((m) => (
                  <option key={m} value={m}>{MODE_LABEL[m]}</option>
                ))}
              </select>
            </label>
          ))}
          {canWrite && (
            <button disabled={toolsSaveBlocked} onClick={() => save(tools)}
              className="rounded-xl border border-zinc-700 px-3 py-1 text-[12px] font-bold text-zinc-200 disabled:opacity-50">
              {saving ? "جارٍ الحفظ…" : "حفظ"}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <input value={testText} onChange={(e) => setTestText(e.target.value)} maxLength={500}
            className="min-w-[220px] flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-[13px] text-zinc-100" />
          <label className="flex items-center gap-2 text-[12px] text-zinc-300">
            <input type="checkbox" checked={useModel} onChange={(e) => setUseModel(e.target.checked)} />
            عبر النموذج المختار{aiModel ? ` (${aiModelLabel(aiModel.current)})` : ""}
          </label>
          {(["echo-fast", "echo-job"] as const).map((tool) => (
            <button key={tool} disabled={run.busy} onClick={() => run.start(tool, { text: testText, use_model: useModel })}
              className="flex items-center gap-2 rounded-xl border border-[#C8A762]/40 px-3 py-2 text-[12px] font-bold text-[#C8A762] disabled:opacity-50">
              <Play size={14} /> {tool === "echo-fast" ? "اختبار سريع" : "اختبار مؤجَّل"}
            </button>
          ))}
        </div>
        {run.phase !== "idle" && (
          <div className="mt-3 rounded-xl border border-zinc-800 bg-black/40 p-3 text-[12px] text-zinc-300">
            <div>الحالة: {run.phase}{run.step ? ` · ${run.step}` : ""}{run.runId ? ` · ${run.runId.slice(0, 8)}` : ""}</div>
            {run.output && <pre className="mt-2 whitespace-pre-wrap text-zinc-100">{JSON.stringify(run.output, null, 2)}</pre>}
            {run.error && <div className="mt-2 text-red-300">{run.error}{run.code ? ` (${run.code})` : ""}</div>}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
        <h2 className="mb-3 text-[14px] font-black text-white">آخر التشغيلات</h2>
        {loading ? (
          <p className="text-[12px] text-zinc-500">جارٍ التحميل…</p>
        ) : runs.length === 0 ? (
          <p className="text-[12px] text-zinc-500">لا توجد تشغيلات بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-zinc-500">
                <tr className="text-right">
                  <th className="py-2">الوقت</th>
                  <th>المستخدم</th>
                  <th>الأداة</th>
                  <th>الحالة</th>
                  <th>النقاط</th>
                  <th>الخطأ</th>
                  <th>الرموز</th>
                  <th>المدة</th>
                </tr>
              </thead>
              <tbody className="text-zinc-200">
                {runs.map((r) => (
                  <tr key={r.id} className="border-t border-zinc-800/70">
                    <td className="py-2 whitespace-nowrap">{new Date(r.created_at).toLocaleString("ar-SA-u-nu-latn")}</td>
                    <td>{r.user_name}</td>
                    <td title={r.tool}>
                      {adminToolLabelAr(r.tool)}
                      {isTestTool(r.tool) && <span className="ms-1 rounded bg-zinc-800 px-1.5 text-[10px] text-zinc-400">اختبار</span>}
                    </td>
                    <td className={STATUS_TONE[r.status] ?? ""}>
                      {STATUS_LABEL[r.status] ?? r.status}
                      {/* A row left from the retired review mode: its details for a manual
                          refund (super admin only; the route answers 403 to any other role).
                          Owner file 03 ل11 (l12): the answer text itself is shown only for a
                          test account's run, never a real user's. */}
                      {/* F-22 (audit 2026-12-10): shown only to a role that may open it. */}
                      {r.status === "review" && canWrite && (
                        <a href={`/api/v1/admin/ai-runs/${r.id}`} target="_blank" rel="noopener noreferrer"
                          className="ms-2 text-[11px] text-[#C8A762] underline">التفاصيل</a>
                      )}
                    </td>
                    <td title={!r.charged && r.price_points > 0 ? "تشغيل بحساب الإدارة، أو في فترة إيقاف الخصم" : undefined}>
                      {runPointsLabelAr(r)}
                    </td>
                    <td className="text-red-300" title={r.error_code ?? undefined}>{aiRunErrorLabelAr(r.error_code)}</td>
                    {/* Before batch l13 the workflows sent 0 / 0 (n8n's AI Agent node does not
                        report Gemini's token counts): show that as unknown, not as a free run.
                        The l13 workflows report Gemini's usageMetadata. */}
                    <td title={r.usage && !r.usage.input_tokens && !r.usage.output_tokens ? "لم يُرسل مسار هذه الأداة عدد الرموز" : undefined}>
                      {!r.usage ? "" : !r.usage.input_tokens && !r.usage.output_tokens ? "غير متاح" : `${r.usage.input_tokens ?? 0} / ${r.usage.output_tokens ?? 0}`}
                    </td>
                    <td>{r.duration_ms !== null ? `${(r.duration_ms / 1000).toFixed(1)} ث` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * Owner ١٥٦ (batch l13): «التكلفة الحقيقية لكل أداة». Tokens × the one price
 * table (src/lib/ai/modelPrices.ts); a run with no token count or no model
 * price is counted apart, never as free.
 */
function AiCostSection({
  cost,
  error,
  loading,
  days,
  setDays,
}: {
  cost: { windows: CostWindow[]; truncated: boolean } | null;
  error: boolean;
  loading: boolean;
  days: 7 | 30;
  setDays: (d: 7 | 30) => void;
}) {
  const w = cost?.windows.find((x) => x.days === days) ?? null;
  const n = (x: number) => x.toLocaleString("ar-SA");
  return (
    <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-black text-white">التكلفة الحقيقية لكل أداة</h2>
        <div className="flex gap-1">
          {([7, 30] as const).map((d) => (
            <button key={d} onClick={() => setDays(d)}
              className={`rounded-lg border px-3 py-1 text-[12px] font-bold ${d === days ? "border-[#C8A762] text-[#C8A762]" : "border-zinc-700 text-zinc-400"}`}>
              آخر {n(d)} {d === 7 ? "أيام" : "يوماً"}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-3 text-[12px] text-zinc-500">
        ما دفعته المنصة لمزوّد الذكاء: عدد الرموز المُرسلة والمُستلمة في كل تشغيل مضروباً في سعر النموذج، بالريال. تُحسب التشغيلات الفاشلة أيضاً لأن المزوّد يحتسبها. والتشغيل الذي لم يُرسل عدد رموزه لا يُحسب مجانياً، بل يظهر في عمود «بلا عدد رموز».
      </p>
      {loading && !cost ? (
        <p className="text-[12px] text-zinc-500">جارٍ التحميل…</p>
      ) : error || !w ? (
        <p className="text-[12px] text-red-300">تعذّر تحميل التكلفة.</p>
      ) : w.tools.length === 0 ? (
        <p className="text-[12px] text-zinc-500">لا توجد تشغيلات في هذه المدة.</p>
      ) : (
        <>
          {cost?.truncated && (
            <p className="mb-2 text-[12px] text-amber-300">التشغيلات أكثر من حد القراءة، فالمجاميع جزئية.</p>
          )}
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <CostTile label="التكلفة المعروفة" value={sarText(w.total.costSar)} />
            <CostTile label="منها تشغيلات الإدارة" value={sarText(w.total.adminCostSar)} />
            <CostTile label="التشغيلات" value={n(w.total.runs)} />
            <CostTile label="بلا عدد رموز (تكلفة غير معروفة)" value={n(w.total.noUsageRuns + w.total.unpricedRuns)} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead className="text-zinc-500">
                <tr className="text-right">
                  <th className="py-2">الأداة</th>
                  <th>التشغيلات</th>
                  <th>الإدارة / المستخدمون</th>
                  <th>الرموز (مُرسلة / مُستلمة)</th>
                  <th>التكلفة</th>
                  <th>تكلفة الإدارة</th>
                  <th>بلا عدد رموز</th>
                  <th>بلا سعر نموذج</th>
                </tr>
              </thead>
              <tbody className="text-zinc-200">
                {w.tools.map((t) => (
                  <tr key={t.tool} className="border-t border-zinc-800/70">
                    <td className="py-2" title={t.tool}>{adminToolLabelAr(t.tool)}</td>
                    <td>{n(t.runs)}{t.failedRuns > 0 ? ` (فشل ${n(t.failedRuns)})` : ""}</td>
                    <td>{n(t.adminRuns)} / {n(t.userRuns)}</td>
                    <td>{t.pricedRuns + t.unpricedRuns > 0 ? `${n(t.inputTokens)} / ${n(t.outputTokens)}` : "غير متاح"}</td>
                    <td>{t.pricedRuns > 0 ? sarText(t.costSar) : "غير معروفة"}</td>
                    <td>{t.adminRuns > 0 && t.pricedRuns > 0 ? sarText(t.adminCostSar) : "—"}</td>
                    <td className={t.noUsageRuns > 0 ? "text-amber-300" : ""}>{n(t.noUsageRuns)}</td>
                    <td className={t.unpricedRuns > 0 ? "text-amber-300" : ""} title={t.unpricedRuns > 0 ? `النموذج: ${t.models.map(aiModelLabel).join("، ")} — أضف سعره في جدول الأسعار` : undefined}>
                      {t.unpricedRuns > 0 ? `${n(t.unpricedRuns)} — سعر النموذج غير مضبوط` : "٠"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function CostTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-black/30 p-3">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className="mt-1 text-base font-black text-white">{value}</div>
    </div>
  );
}
