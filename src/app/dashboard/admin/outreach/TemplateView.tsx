"use client";

/**
 * A WhatsApp template as the lawyer will see it: header (image / video /
 * document / text), body with its {{n}} variables highlighted (or filled for a
 * preview), footer and buttons. Text is rendered as React text, never as HTML.
 */
import { FileText, Image as ImageIcon, Link as LinkIcon, Phone, VideoCamera } from "@phosphor-icons/react";
import { HEADER_FORMAT_AR, bodyOffset, segmentTemplate } from "./outreachUi";
import type { OutreachTemplate } from "./types";

function Segments({ text, params, offset }: { text: string; params: readonly string[] | null; offset: number }) {
  return (
    <>
      {segmentTemplate(text, params, offset).map((s, i) =>
        s.kind === "text" ? (
          <span key={i}>{s.text}</span>
        ) : s.value !== null ? (
          <mark key={i} className="rounded bg-[#C8A762]/20 px-0.5 text-[#F1DFB4]">
            {s.value}
          </mark>
        ) : (
          <mark key={i} dir="ltr" className="rounded bg-sky-500/20 px-1 font-mono text-[11px] text-sky-200">
            {`{{${s.n}}}`}
          </mark>
        ),
      )}
    </>
  );
}

export default function TemplateView({
  template: t,
  params = null,
  headerImageUrl = null,
  compact = false,
}: {
  template: OutreachTemplate;
  /** Flat params of one contact; null shows the variables themselves. */
  params?: readonly string[] | null;
  /** The campaign's own header image (uploaded); else the template's sample. */
  headerImageUrl?: string | null;
  compact?: boolean;
}) {
  const h = t.header;
  const img = h?.format === "IMAGE" ? headerImageUrl ?? h.sampleUrl ?? null : null;
  const HeaderIcon = h?.format === "VIDEO" ? VideoCamera : h?.format === "DOCUMENT" ? FileText : ImageIcon;
  return (
    <div className={`max-w-sm rounded-2xl rounded-tr-sm border border-emerald-500/20 bg-[#0f2a22] text-[13px] leading-6 text-zinc-100 shadow-lg ${compact ? "p-2.5" : "p-3"}`}>
      {h ? (
        h.format === "TEXT" ? (
          <p className="mb-1 font-bold text-white">
            <Segments text={h.text ?? ""} params={params} offset={0} />
          </p>
        ) : img ? (
          // eslint-disable-next-line @next/next/no-img-element -- a WhatsApp CDN sample or our own outreach-media upload; next/image has no loader for either
          <img src={img} alt="صورة رأس الرسالة" className={`mb-2 w-full rounded-xl object-cover ${compact ? "max-h-28" : "max-h-48"}`} />
        ) : (
          <div className="mb-2 flex h-20 items-center justify-center gap-2 rounded-xl bg-black/30 text-[12px] text-zinc-400">
            <HeaderIcon size={20} /> {HEADER_FORMAT_AR[h.format] ?? h.format} من القالب المعتمد
          </div>
        )
      ) : null}
      <p className="whitespace-pre-line">
        <Segments text={t.body.text} params={params} offset={bodyOffset(t)} />
      </p>
      {t.footer ? <p className="mt-1 text-[11px] text-zinc-400">{t.footer}</p> : null}
      {t.buttons.length > 0 ? (
        <div className="mt-2 divide-y divide-white/10 border-t border-white/10">
          {t.buttons.map((b, i) => (
            <p key={i} className="flex items-center justify-center gap-1.5 py-1.5 text-[12px] font-bold text-sky-300">
              {b.type === "URL" ? <LinkIcon size={12} /> : b.type === "PHONE_NUMBER" ? <Phone size={12} /> : null}
              {b.text}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
