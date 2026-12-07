"use client";

/**
 * «الردود والمتابعة» — what the lawyers answered.
 *   GET   replies?open=1&kind=…        → { replies: (reply & { full_name, phone_e164, city })[] }
 *   PATCH replies/[id] { handled, note? }
 * Call requests first, then video/brochure requests the auto-reply did not
 * answer, then free text (sortReplies). A stop request is already handled by
 * the opt-out; it is listed last.
 */
import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, CheckCircle, Paperclip, Phone, Prohibit } from "@phosphor-icons/react";
import { adminToast } from "@/components/admin/adminToast";
import { call, jsonInit } from "./api";
import { AUTO_REPLY_STATUS_AR, REPLY_KIND_AR, fmtDateTime, fmtNum, mediaLabel, sortReplies } from "./outreachUi";
import type { Facets, ReplyKind, ReplyRow } from "./types";
import { Badge, Loading, Notice, PhoneCell, SectionTitle, btnGhost, card, inputCls } from "./ui";

const KIND_TONE: Record<ReplyKind, "gold" | "blue" | "zinc" | "red"> = {
  call_request: "gold",
  video_brochure: "blue",
  text: "zinc",
  stop: "red",
};

export default function RepliesTab({ facets, onShowOptedOut }: { facets: Facets | null; onShowOptedOut: () => void }) {
  const [rows, setRows] = useState<ReplyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ReplyKind | "">("");
  const [showHandled, setShowHandled] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (k: ReplyKind | "", all: boolean) => {
    const q = new URLSearchParams();
    if (!all) q.set("open", "1");
    if (k) q.set("kind", k);
    const qs = q.toString();
    const r = await call<{ replies: ReplyRow[] }>(`replies${qs ? `?${qs}` : ""}`);
    if (r.ok && Array.isArray(r.body?.replies)) {
      setRows(sortReplies(r.body.replies));
      setError(null);
    } else {
      setError(r.ok ? "وصلت الردود بصيغة غير متوقعة." : r.error);
      setRows((cur) => cur ?? []);
    }
  }, []);

  useEffect(() => {
    void load(kind, showHandled);
  }, [load, kind, showHandled]);

  async function setHandled(r: ReplyRow, handled: boolean) {
    setBusy(r.id);
    const note = (notes[r.id] ?? "").trim();
    const res = await call(`replies/${encodeURIComponent(r.id)}`, jsonInit("PATCH", { handled, ...(note ? { note } : {}) }));
    setBusy(null);
    if (!res.ok) {
      adminToast(res.error);
      return;
    }
    adminToast(handled ? "عُلّم الرد بأنه عولج." : "أُعيد الرد إلى المفتوحة.", "success");
    void load(kind, showHandled);
  }

  const counts = (rows ?? []).reduce<Record<string, number>>((acc, r) => {
    acc[r.kind] = (acc[r.kind] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-5">
      <section className={`${card} p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionTitle
            hint={
              <>
                ردود المحامين على الرسائل. طلبات المكالمة أولاً، ثم طلبات الفيديو والبروشور التي لم يصلها رد آلي (لأن الروابط لم تُضبط في الإعدادات أو
                فشل الإرسال)، ثم الردود النصية. لا تصل الردود إلا إن سُجّل عنوان الاستقبال في Zernio (انظر الإعدادات).
              </>
            }
          >
            الردود المفتوحة
          </SectionTitle>
          <button type="button" className={btnGhost} onClick={() => void load(kind, showHandled)}>
            <ArrowClockwise size={14} /> تحديث
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select aria-label="نوع الرد" className={`${inputCls} w-auto`} value={kind} onChange={(e) => setKind(e.target.value as ReplyKind | "")}>
            <option value="">كل الأنواع</option>
            {(Object.keys(REPLY_KIND_AR) as ReplyKind[]).map((k) => (
              <option key={k} value={k}>
                {REPLY_KIND_AR[k]}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-[12px] text-zinc-300">
            <input type="checkbox" checked={showHandled} onChange={(e) => setShowHandled(e.target.checked)} />
            إظهار ما عولج أيضاً
          </label>
          {rows ? (
            <span className="text-[12px] text-zinc-400">
              {(Object.keys(REPLY_KIND_AR) as ReplyKind[])
                .filter((k) => counts[k])
                .map((k) => `${REPLY_KIND_AR[k]}: ${fmtNum(counts[k])}`)
                .join(" · ") || "لا ردود"}
            </span>
          ) : null}
        </div>

        {rows === null ? <Loading /> : null}
        {error ? <Notice tone="error">تعذّر تحميل الردود: {error}</Notice> : null}
        {rows && rows.length === 0 && !error ? <p className="text-[12px] text-zinc-400">لا توجد ردود {showHandled ? "" : "مفتوحة "}الآن.</p> : null}

        <div className="space-y-3">
          {(rows ?? []).map((r) => (
            <article key={r.id} className={`rounded-xl border border-white/[0.06] bg-zinc-950/40 p-4 ${r.handled_at ? "opacity-70" : ""}`}>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <Badge tone={KIND_TONE[r.kind] ?? "zinc"}>
                  {r.kind === "call_request" ? <Phone size={11} className="me-1 inline" /> : null}
                  {REPLY_KIND_AR[r.kind] ?? r.kind}
                </Badge>
                <span className="font-bold text-zinc-200">{r.full_name ?? "—"}</span>
                <PhoneCell phone={r.phone_e164} />
                {r.city ? <span className="text-zinc-400">{r.city}</span> : null}
                <span className="text-zinc-500">{fmtDateTime(r.received_at)}</span>
                {r.auto_reply_status ? (
                  <Badge tone={r.auto_reply_status === "sent" ? "green" : r.auto_reply_status === "failed" ? "red" : "zinc"}>
                    {AUTO_REPLY_STATUS_AR[r.auto_reply_status] ?? r.auto_reply_status}
                  </Badge>
                ) : null}
                {r.handled_at ? <Badge tone="green">عولج {fmtDateTime(r.handled_at)}</Badge> : null}
              </div>
              {r.text ? <p className="mt-2 whitespace-pre-line text-[13px] leading-6 text-zinc-200">{r.text}</p> : null}
              {(() => {
                const media = mediaLabel(r.media_type, r.media_voice);
                return media ? (
                  <p className="mt-2 flex items-center gap-1 text-[12px] text-sky-300">
                    <Paperclip size={13} />
                    {media}
                    <span className="text-zinc-500">(لا يظهر محتواها هنا)</span>
                  </p>
                ) : null;
              })()}
              {r.auto_reply_error ? <p className="mt-1 text-[11px] text-rose-300">سبب فشل الرد الآلي: {r.auto_reply_error}</p> : null}
              {r.note ? <p className="mt-1 text-[11px] text-zinc-400">ملاحظة: {r.note}</p> : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!r.handled_at ? (
                  <>
                    <input
                      aria-label="ملاحظة"
                      className={`${inputCls} max-w-sm`}
                      placeholder="ملاحظة (اختياري): مثلاً اتُّصل به وحُدد موعد"
                      value={notes[r.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                    />
                    <button type="button" className={btnGhost} disabled={busy === r.id} onClick={() => void setHandled(r, true)}>
                      <CheckCircle size={14} /> تمت المعالجة
                    </button>
                  </>
                ) : (
                  <button type="button" className={btnGhost} disabled={busy === r.id} onClick={() => void setHandled(r, false)}>
                    إعادته إلى المفتوحة
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className={`${card} flex flex-wrap items-center justify-between gap-3 p-5`}>
        <p className="flex items-center gap-2 text-[13px] text-zinc-300">
          <Prohibit size={16} className="text-rose-300" />
          أوقفوا رسائل العرض: <span className="font-bold text-white">{facets ? fmtNum(facets.optedOut) : "—"}</span>
          <span className="text-[11px] text-zinc-500">(لا يُرسل إليهم أي حملة بعد ذلك)</span>
        </p>
        <button type="button" className={btnGhost} onClick={onShowOptedOut}>
          فتح جهات الاتصال مع إظهار الموقوفين
        </button>
      </section>
    </div>
  );
}
