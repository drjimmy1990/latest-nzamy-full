"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowClockwise } from "@phosphor-icons/react";
import type { PreviewRow } from "@/lib/ai/adminToolPreview";
import { PREVIEW_BADGE_AR, PREVIEW_OPEN_AR, PREVIEW_TITLE_AR, prepareToolSample } from "@/lib/ai/adminToolSamples";

/**
 * «معاينة الورك فلوز والأدوات» (owner v10, 19 Dec 2026, OWN19-01): the super
 * admin's list of every AI tool with what is stored about it — mode, daily
 * limit, who may run it, price, last run — and a button that opens the tool's
 * own page with a labelled sample in its boxes. Nothing runs from here.
 *   GET /api/v1/admin/ai-preview — the super_admin alone.
 *
 * The list comes from the tools registry, so a new tool appears by itself.
 * The console is always dark.
 */

interface PreviewReply {
  tools: PreviewRow[];
  charging: boolean;
  runsUnknown: boolean;
}

const LOAD_ERROR = "تعذّر تحميل قائمة الأدوات.";
const STATUS_TONE: Record<string, string> = { running: "text-amber-300", review: "text-sky-300", succeeded: "text-emerald-300", failed: "text-red-300" };
const MODE_TONE: Record<string, string> = { live: "bg-emerald-500/15 text-emerald-300", staff: "bg-amber-500/15 text-amber-300", off: "bg-white/[0.06] text-zinc-300" };

function dateAr(v: string): string {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toLocaleString("ar-SA-u-ca-gregory", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

export default function AdminToolsPreviewPage() {
  const router = useRouter();
  const [data, setData] = useState<PreviewReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/ai-preview", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as (PreviewReply & { error?: string }) | null;
      if (!res.ok || !json || !Array.isArray(json.tools)) {
        setError(json?.error ?? LOAD_ERROR);
        return;
      }
      setData(json);
    } catch {
      setError(LOAD_ERROR);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openWithSample(tool: string) {
    setOpenError(null);
    let storage: Storage | null = null;
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
    const href = prepareToolSample(storage, tool, Date.now());
    if (!href) {
      setOpenError("تعذّر وضع البيانات التجريبية: المتصفح يمنع الحفظ المؤقت في هذه النافذة.");
      return;
    }
    router.push(href);
  }

  const groups = data
    ? [
        { title: "أدوات المستخدمين", rows: data.tools.filter((t) => !t.test) },
        { title: "اختبارات الاتصال", rows: data.tools.filter((t) => t.test) },
      ].filter((g) => g.rows.length > 0)
    : [];

  return (
    <div className="space-y-6 p-5 md:p-7" dir="rtl">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-white">{PREVIEW_TITLE_AR}</h1>
            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">{PREVIEW_BADGE_AR}</span>
          </div>
          <p className="mt-1 text-[12px] leading-6 text-zinc-400">
            للمشرف الرئيسي وحده. كل أداة كما هي مضبوطة الآن. «{PREVIEW_OPEN_AR}» يفتح شاشة الأداة وخاناتها معبأة، ولا يبدأ أي تشغيل؛ إن شغّلتها بنفسك
            فلن تُخصم منك نقاط، لكن للتشغيل تكلفة حقيقية.
          </p>
        </div>
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.06] px-3 py-2 text-[12px] font-bold text-zinc-300">
          <ArrowClockwise size={14} aria-hidden="true" /> تحديث
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[13px] text-red-300">{error}</p>}
      {openError && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-[13px] text-red-300">{openError}</p>}
      {!data && !error && <p role="status" className="rounded-xl bg-white/[0.03] p-6 text-center text-[13px] text-zinc-400">جارٍ التحميل…</p>}
      {data && !data.charging && (
        <p className="rounded-xl bg-amber-500/10 p-3 text-[12px] leading-6 text-amber-300">خصم النقاط متوقف الآن على مستوى المنصة، فالأسعار أدناه لا تُخصم من أحد.</p>
      )}
      {data?.runsUnknown && (
        <p role="alert" className="rounded-xl bg-amber-500/10 p-3 text-[12px] leading-6 text-amber-300">تعذّرت قراءة آخر تشغيل لبعض الأدوات، فما يظهر بلا تشغيل قد يكون له تشغيل سابق.</p>
      )}

      {groups.map((g) => (
        <section key={g.title} className="space-y-3">
          <h2 className="text-[15px] font-bold text-white">{g.title}</h2>
          <ul className="grid gap-3 lg:grid-cols-2">
            {g.rows.map((t) => (
              <ToolCard key={t.id} tool={t} runsUnknown={data?.runsUnknown === true} onOpen={openWithSample} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ToolCard({ tool, runsUnknown, onOpen }: { tool: PreviewRow; runsUnknown: boolean; onOpen: (id: string) => void }) {
  const facts: Array<[string, string]> = [
    ["الحد اليومي", tool.daily_limit],
    ["من يشغّلها", tool.who],
    ["السعر", tool.price],
  ];
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 flex-1 text-[14px] font-bold text-white">{tool.label}</h3>
        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${MODE_TONE[tool.mode] ?? MODE_TONE.off}`}>{tool.mode_label}</span>
      </div>
      <dl className="space-y-1.5 text-[12px] leading-6">
        {facts.map(([label, value]) => (
          <div key={label} className="flex flex-wrap gap-x-2">
            <dt className="text-zinc-500">{label}:</dt>
            <dd className="min-w-0 text-zinc-200">{value}</dd>
          </div>
        ))}
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-zinc-500">آخر تشغيل:</dt>
          <dd className="min-w-0 text-zinc-200">
            {tool.last_run ? (
              <>
                {dateAr(tool.last_run.at)} — <span className={`font-bold ${STATUS_TONE[tool.last_run.status] ?? "text-zinc-200"}`}>{tool.last_run.status_label}</span>
                {tool.last_run.error_label && <span className="text-zinc-400"> ({tool.last_run.error_label})</span>}
              </>
            ) : runsUnknown ? (
              "غير معروف الآن"
            ) : (
              "لم تُشغَّل بعد"
            )}
          </dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {tool.sample && (
          <button
            type="button"
            onClick={() => onOpen(tool.id)}
            aria-label={`${PREVIEW_OPEN_AR}: ${tool.label}`}
            className="rounded-xl bg-[#C8A762] px-3 py-2 text-[12px] font-bold text-[#0B3D2E]"
          >
            {PREVIEW_OPEN_AR}
          </button>
        )}
        {!tool.sample && tool.href && (
          <Link href={tool.href} aria-label={`افتح صفحتها: ${tool.label}`} className="rounded-xl bg-white/[0.06] px-3 py-2 text-[12px] font-bold text-zinc-300">
            افتح صفحتها
          </Link>
        )}
        {tool.note && <p className="min-w-0 flex-1 text-[11.5px] leading-5 text-zinc-400">{tool.note}</p>}
      </div>
    </li>
  );
}
