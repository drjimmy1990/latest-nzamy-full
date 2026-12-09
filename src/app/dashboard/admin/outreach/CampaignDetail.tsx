"use client";

/**
 * One campaign: progress, the send controls and the per-message log.
 *   GET  campaigns/[id]                 → { campaign, counts, messages }
 *   POST campaigns/[id]/send-next       (the loop, useCampaignSender)
 *   POST campaigns/[id]/pause | resume | cancel → { campaign }
 *   POST campaigns/[id]/refresh-status  → { checked, updated }
 * The detail is re-read every 5 results of the loop, every 15 s while it
 * runs, and when it stops; not after every message.
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, ArrowRight, Pause, PaperPlaneTilt, Play, Prohibit, Warning } from "@phosphor-icons/react";
import { adminToast } from "@/components/admin/adminToast";
import { call, callIdempotent } from "./api";
import {
  CAMPAIGN_STATUS_AR,
  MESSAGE_STATUS_AR,
  MESSAGE_STATUS_ORDER,
  campaignProgress,
  fmtDateTime,
  fmtElapsed,
  fmtNum,
} from "./outreachUi";
import type { CampaignSender } from "./useCampaignSender";
import type { CampaignDetailData, MessageStatus } from "./types";
import { Badge, CAMPAIGN_TONE, Loading, MESSAGE_TONE, Notice, PhoneCell, ProgressBar, Stat, btnDanger, btnGhost, btnPrimary, card, td, th } from "./ui";

type Props = { id: string; sender: CampaignSender; onBack: () => void; onChanged: () => void };

export default function CampaignDetail({ id, sender, onBack, onChanged }: Props) {
  const [data, setData] = useState<CampaignDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<MessageStatus | "all">("all");
  const [now, setNow] = useState(() => Date.now());
  const run = sender.runs[id];
  const running = !!run?.running;

  const load = useCallback(async () => {
    // note 3: a read — asked again if the gateway fails (the app restarting)
    const r = await callIdempotent<CampaignDetailData>(`campaigns/${encodeURIComponent(id)}`);
    if (r.ok && r.body?.campaign) {
      setData({ campaign: r.body.campaign, counts: r.body.counts ?? {}, messages: Array.isArray(r.body.messages) ? r.body.messages : [] });
      setError(null);
    } else setError(r.ok ? "وصلت الحملة بصيغة غير متوقعة." : r.error);
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // re-read every 5 results, and once when the loop stops
  const resultsBucket = run ? Math.floor((run.sentOk + run.failed) / 5) : 0;
  useEffect(() => {
    if (resultsBucket > 0) void load();
  }, [resultsBucket, load]);
  useEffect(() => {
    if (run && !run.running) {
      void load();
      onChanged();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the running → stopped edge matters
  }, [run?.running, run?.endedAt]);

  // while sending: a 1 s clock for the elapsed time, a 15 s re-read for statuses
  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const reread = window.setInterval(() => void load(), 15_000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(reread);
    };
  }, [running, load]);

  const c = data?.campaign ?? null;

  async function action(kind: "cancel" | "refresh") {
    if (!c) return;
    if (kind === "cancel") {
      if (!window.confirm(`إلغاء الحملة «${c.name}»؟ لن يُرسل ما بقي منها في الانتظار، ولا يمكن التراجع عن الإلغاء.`)) return;
      sender.abortLocal(c.id);
    }
    setBusy(kind);
    // note 3: the refresh only mirrors statuses (safe to repeat) — asked again
    // if the gateway fails; a cancel is sent once.
    const r =
      kind === "refresh"
        ? await callIdempotent<{ checked?: number; updated?: number; readByReply?: number }>(
            `campaigns/${encodeURIComponent(c.id)}/refresh-status`,
            { method: "POST" },
          )
        : await call<{ checked?: number; updated?: number; readByReply?: number }>(
            `campaigns/${encodeURIComponent(c.id)}/cancel`,
            { method: "POST" },
          );
    setBusy(null);
    if (!r.ok) adminToast(r.error);
    else if (kind === "refresh") {
      const byReply = r.body?.readByReply ?? 0;
      adminToast(
        `أفاد Zernio عن رسائل عددها ${fmtNum(r.body?.checked ?? 0)}، تغيّرت حالة ${fmtNum(r.body?.updated ?? 0)} منها. (يُسأل عن خمس محادثات في كل ضغطة.)` +
          (byReply > 0 ? ` وعُدّت ${fmtNum(byReply)} رسالة «قُرئت» لأن صاحبها ردّ بعد وصولها.` : ""),
        "success",
      );
    } else adminToast("أُلغيت الحملة.", "success");
    await load();
    onChanged();
  }

  async function pauseNow() {
    if (!c) return;
    setBusy("pause");
    await sender.pause(c.id);
    setBusy(null);
    await load();
    onChanged();
  }

  if (!data && !error) return <Loading />;

  const counts = data?.counts ?? {};
  const p = campaignProgress(counts, c?.total ?? 0);
  const shown = (data?.messages ?? []).filter((m) => filter === "all" || m.status === filter);
  const stopTone =
    run?.stop?.reason === "done"
      ? "ok"
      : run?.stop?.reason === "dailyLimit" || run?.stop?.reason === "paused" || run?.stop?.reason === "user"
        ? "warn"
        : "error";

  return (
    <div className="space-y-5">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-[12px] text-zinc-400 hover:text-zinc-200">
        <ArrowRight size={12} /> كل الحملات
      </button>

      {error ? <Notice tone="error">تعذّر تحميل الحملة: {error}</Notice> : null}

      {c ? (
        <section className={`${card} space-y-4 p-5`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-bold text-white">
                {c.name} <Badge tone={CAMPAIGN_TONE[c.status] ?? "zinc"}>{CAMPAIGN_STATUS_AR[c.status] ?? c.status}</Badge>
                {c.status === "sending" && !running ? <Badge tone="amber">لا يُرسل من هذه الصفحة الآن</Badge> : null}
              </h2>
              <p className="mt-1 text-[12px] text-zinc-400">
                القالب <span dir="ltr" className="font-mono text-zinc-300">{c.template_name}</span> ({c.template_language}) · أُنشئت{" "}
                {fmtDateTime(c.created_at)}
                {c.started_at ? ` · بدأت ${fmtDateTime(c.started_at)}` : ""}
                {c.finished_at ? ` · انتهت ${fmtDateTime(c.finished_at)}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {c.status === "ready" ? (
                <button type="button" className={btnPrimary} disabled={running || !!busy} onClick={() => void sender.start(c)}>
                  <PaperPlaneTilt size={14} weight="fill" /> بدء الإرسال
                </button>
              ) : null}
              {c.status === "sending" && !running ? (
                <button type="button" className={btnPrimary} disabled={!!busy} onClick={() => void sender.start(c)}>
                  <Play size={14} weight="fill" /> متابعة الإرسال من هذه الصفحة
                </button>
              ) : null}
              {c.status === "paused" ? (
                <button type="button" className={btnPrimary} disabled={running || !!busy} onClick={() => void sender.start(c, { resumeFirst: true })}>
                  <Play size={14} weight="fill" /> استئناف الإرسال
                </button>
              ) : null}
              {running || c.status === "sending" ? (
                <button type="button" className={btnGhost} disabled={busy === "pause"} onClick={() => void pauseNow()}>
                  <Pause size={14} weight="fill" /> {busy === "pause" ? "جارٍ الإيقاف…" : "إيقاف مؤقت"}
                </button>
              ) : null}
              {c.status === "ready" || c.status === "sending" || c.status === "paused" ? (
                <button type="button" className={btnDanger} disabled={!!busy} onClick={() => void action("cancel")}>
                  <Prohibit size={14} /> إلغاء الحملة
                </button>
              ) : null}
              <button type="button" className={btnGhost} disabled={!!busy} onClick={() => void action("refresh")} title="يسأل Zernio عن حالة آخر الرسائل (وصلت / قُرئت)">
                <ArrowClockwise size={14} /> {busy === "refresh" ? "جارٍ التحديث…" : "تحديث الحالات"}
              </button>
              <button type="button" className={btnGhost} onClick={() => void load()}>
                تحديث الصفحة
              </button>
            </div>
          </div>

          {running ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-[12px] leading-6 text-amber-200">
              <p className="flex items-center gap-1.5 font-bold">
                <Warning size={14} weight="fill" /> جارٍ الإرسال — لا تغلق هذه الصفحة ولا تنتقل منها، وأبقِ التبويب ظاهراً.
              </p>
              <p>
                المدة: {fmtElapsed(now - run.startedAt)} · أُرسلت في هذه الجلسة {fmtNum(run.sentOk)} · فشلت {fmtNum(run.failed)}
                {run.remaining !== null ? ` · بقي ${fmtNum(run.remaining)}` : ""}
                {run.nextAt && run.nextAt > now ? ` · الرسالة التالية بعد ${Math.ceil((run.nextAt - now) / 1000)} ث` : ""}
              </p>
              {run.retry ? (
                <p className="text-amber-300">
                  تعذّر الاتصال بالخادم، وتُعاد المحاولة ({run.retry.attempt} من {run.retry.max}) تلقائياً.
                </p>
              ) : null}
            </div>
          ) : null}

          {run?.stop && !running ? (
            <Notice tone={stopTone}>
              {run.stop.message}
              {run.endedAt ? <span className="block text-[11px] opacity-80">مدة الجلسة: {fmtElapsed(run.endedAt - run.startedAt)}</span> : null}
            </Notice>
          ) : null}
          {run?.lastError ? <p className="text-[11px] text-rose-300">آخر سبب فشل: {run.lastError}</p> : null}

          <div className="space-y-2">
            <div className="flex justify-between text-[12px] text-zinc-400">
              <span>
                انتهى {fmtNum(p.finished)} من {fmtNum(c.total)}
              </span>
              <span>{p.pct}٪</span>
            </div>
            <ProgressBar pct={p.pct} tone={c.status === "done" ? "green" : "gold"} />
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <Stat label="الإجمالي" value={fmtNum(c.total)} />
            <Stat label="في الانتظار" value={fmtNum(p.waiting)} />
            <Stat label="أُرسلت (كلها)" value={fmtNum(p.sentOk)} tone="gold" />
            <Stat label="وصلت" value={fmtNum(p.delivered)} tone="green" />
            <Stat label="قُرئت" value={fmtNum(p.read)} tone="green" />
            <Stat label="فشلت" value={fmtNum(p.failed)} tone={p.failed ? "red" : undefined} />
            <Stat label="تُخطّيت" value={fmtNum(p.skipped)} />
          </div>
          <p className="text-[11px] leading-5 text-zinc-500">
            «وصلت» و«قُرئت» تصلان من واتساب عبر Zernio بعد الإرسال (وبزر «تحديث الحالات»)، وقد لا يُبلَّغ عن القراءة لمن أطفأ إشعار القراءة.
            «تُخطّيت»: أوقف العرض قبل دوره أو أُلغيت الحملة.
          </p>
          {c.body_preview ? (
            <details className="text-[12px] text-zinc-300">
              <summary className="cursor-pointer text-zinc-400">نص القالب</summary>
              <p className="mt-2 whitespace-pre-line rounded-xl bg-zinc-950/40 p-3 leading-6">{c.body_preview}</p>
            </details>
          ) : null}
        </section>
      ) : null}

      {data ? (
        <section className={`${card} p-5`}>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <h3 className="me-2 text-[14px] font-bold text-white">سجل الرسائل</h3>
            {(["all", ...MESSAGE_STATUS_ORDER] as const).map((s) => {
              const n = s === "all" ? data.messages.length : data.messages.filter((m) => m.status === s).length;
              if (s !== "all" && n === 0) return null;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilter(s)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${filter === s ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-white/[0.04] text-zinc-400 hover:text-zinc-200"}`}
                >
                  {s === "all" ? "الكل" : MESSAGE_STATUS_AR[s]} ({fmtNum(n)})
                </button>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <p className="text-[12px] text-zinc-400">لا رسائل في هذا التصنيف.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px]">
                <thead>
                  <tr className="border-b border-white/[0.06]">
                    {["الاسم", "الجوال", "المدينة", "الحالة", "أُرسلت", "وصلت", "قُرئت", "فشلت", "السبب"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {shown.map((m) => (
                    <tr key={m.id}>
                      <td className={td}>{m.full_name ?? "—"}</td>
                      <td className={td}>
                        <PhoneCell phone={m.phone_e164} />
                      </td>
                      <td className={td}>{m.city ?? "—"}</td>
                      <td className={td}>
                        <Badge tone={MESSAGE_TONE[m.status] ?? "zinc"}>{MESSAGE_STATUS_AR[m.status] ?? m.status}</Badge>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{fmtDateTime(m.sent_at)}</td>
                      <td className={`${td} whitespace-nowrap`}>{fmtDateTime(m.delivered_at)}</td>
                      <td className={`${td} whitespace-nowrap`}>{fmtDateTime(m.read_at)}</td>
                      <td className={`${td} whitespace-nowrap`}>{fmtDateTime(m.failed_at)}</td>
                      <td className={`${td} max-w-[260px] break-words text-[11px] text-rose-300`}>{m.error ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
