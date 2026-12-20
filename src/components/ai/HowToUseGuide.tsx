"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Lightbulb } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import AiPointsBar from "@/components/ai/AiPointsBar";
import ModalShell from "@/components/ui/ModalShell";
import { useUser } from "@/hooks/useUser";
import { answerPresentationFor } from "@/lib/ai/answerPresentation";
import { GUIDE_EXAMPLE_LABEL_AR, GUIDE_TABS, HOW_TO_USE_AR, nextGuideTab, toolGuide, type GuideId } from "@/lib/ai/toolGuide";

/**
 * «كيف أستخدمها؟» (owner v10, 19 Dec 2026: OWN18-08, CHAT-01, CHAT-02): one
 * button and one dialog for every chat tool; the words are toolGuide.ts.
 *
 * It lies over the page and changes nothing on it: closing it finds the
 * question, the attachments and the draft as they were. The example is marked
 * as an example; a suggestion goes to the page's box through `onFill` and is
 * never sent from here, and typed text is replaced only after the user says so
 * (`value` is what the box holds now). Opening it costs nothing.
 *
 * `onFill` missing = the page has no box for this account: the suggestions are
 * shown to read only.
 */
export default function HowToUseGuide({
  guide: id,
  value = "",
  onFill,
  priced = true,
  boxInView = false,
  className = "",
}: {
  guide: GuideId;
  value?: string;
  onFill?: (text: string) => void;
  /** False while the tool is not open to this account: the cost tab names no price. */
  priced?: boolean;
  /** The box is on this very screen and takes the focus: the line saying where the example went is for screen readers only. */
  boxInView?: boolean;
  className?: string;
}) {
  const { isDark } = useTheme();
  const user = useUser();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [filled, setFilled] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const firstTabRef = useRef<HTMLButtonElement | null>(null);
  const uid = useId();
  const guide = toolGuide(id, { professional: answerPresentationFor(user.userType) === "full", priced });

  function show() {
    setTab(0);
    setPending(null);
    setFilled(false);
    setOpen(true);
  }

  function put(text: string) {
    setPending(null);
    setOpen(false);
    setFilled(true);
    // After the dialog has given the focus back to this button, so the page may move it to its box.
    setTimeout(() => onFill?.(text), 30);
  }

  function choose(text: string) {
    if (value.trim() && value.trim() !== text) setPending(text);
    else put(text);
  }

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>) {
    const next = nextGuideTab(tab, e.key);
    if (next === null) return;
    e.preventDefault();
    setTab(next);
    tabRefs.current[next]?.focus();
  }

  const strong = isDark ? "text-white" : "text-zinc-900";
  const body = isDark ? "text-zinc-300" : "text-zinc-700";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const line = isDark ? "border-white/[0.08]" : "border-zinc-200";
  const list = (items: readonly string[]) => (
    <ul className={`list-disc space-y-2 ps-5 text-[13px] leading-relaxed ${body}`}>
      {items.map((item) => <li key={item}>{item}</li>)}
    </ul>
  );
  const current = GUIDE_TABS[tab].id;

  return (
    <span className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`} dir="rtl">
      <button
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-bold transition-colors ${
          isDark ? "border-white/10 text-zinc-300 hover:border-[#C8A762]/50 hover:text-white" : "border-zinc-200 bg-white text-zinc-700 hover:border-[#0B3D2E]/50 hover:text-[#0B3D2E]"
        }`}
      >
        <Lightbulb size={14} weight="duotone" className="text-[#C8A762]" aria-hidden="true" /> {HOW_TO_USE_AR}
      </button>
      {/* Always mounted, so a screen reader hears the line when it arrives. */}
      <span role="status" className={boxInView ? "sr-only" : `text-[11.5px] leading-relaxed ${muted}`}>
        {filled ? `وُضع المثال في ${guide.example.box}؛ عدّله على واقعتك قبل الإرسال.` : ""}
      </span>

      {open && createPortal(
        <ModalShell
          title={`${HOW_TO_USE_AR} — ${guide.name}`}
          subtitle={guide.intro}
          onClose={() => setOpen(false)}
          isDark={isDark}
          maxWidthClass="max-w-2xl"
          zIndexClass="z-[90]"
          initialFocusRef={firstTabRef}
        >
          <div role="tablist" aria-label={HOW_TO_USE_AR} className="flex flex-wrap gap-1.5">
            {GUIDE_TABS.map((t, i) => (
              <button
                key={t.id}
                ref={(el) => { tabRefs.current[i] = el; if (i === 0) firstTabRef.current = el; }}
                type="button"
                role="tab"
                id={`${uid}-tab-${t.id}`}
                aria-controls={`${uid}-panel`}
                aria-selected={i === tab}
                tabIndex={i === tab ? 0 : -1}
                onClick={() => setTab(i)}
                onKeyDown={onTabKey}
                className={`rounded-xl border px-3 py-1.5 text-[12px] font-bold transition-colors ${
                  i === tab
                    ? isDark ? "border-[#C8A762]/50 bg-[#C8A762]/15 text-[#C8A762]" : "border-[#0B3D2E] bg-[#0B3D2E] text-white"
                    : isDark ? "border-white/[0.08] text-zinc-400 hover:text-white" : "border-zinc-200 text-zinc-600 hover:text-[#0B3D2E]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${current}`} className="mt-4 min-h-[200px]">
            {current === "start" && list(guide.start)}
            {current === "follow" && list(guide.follow)}
            {current === "sources" && (
              <dl className="space-y-2.5">
                {guide.sources.map((s) => (
                  <div key={s.term}>
                    <dt className={`text-[12.5px] font-bold ${strong}`}>{s.term}</dt>
                    <dd className={`text-[13px] leading-relaxed ${body}`}>{s.text}</dd>
                  </div>
                ))}
              </dl>
            )}
            {current === "cost" && (
              <div className="space-y-3">
                {/* The server's numbers; no cost here, the page's own bar knows the free questions and the credit. */}
                <AiPointsBar tool={guide.tool} showCost={false} individual={user.userType === "individual"} />
                {list(guide.cost)}
              </div>
            )}
            {current === "example" && (
              <div className="space-y-4">
                <p role="note" className={`rounded-xl border px-3 py-2 text-[12px] font-bold ${isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
                  {GUIDE_EXAMPLE_LABEL_AR}
                </p>
                <div className={`space-y-2 rounded-2xl border p-4 ${line}`}>
                  <p className={`text-[12px] font-bold ${strong}`}>لو كتبت:</p>
                  <p className={`break-words text-[13px] leading-relaxed ${body}`}>«{guide.example.sample}»</p>
                  <p className={`pt-1 text-[12px] font-bold ${strong}`}>فهذا ما يظهر لك بعد التشغيل:</p>
                  {list(guide.example.shows)}
                </div>

                {pending !== null ? (
                  <div role="alert" className={`space-y-2 rounded-2xl border p-4 ${line}`}>
                    <p className={`text-[13px] font-semibold ${strong}`}>في {guide.example.box} نص كتبته. هل تستبدله بالمثال؟</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" autoFocus onClick={() => setPending(null)}
                        className={`rounded-xl border px-4 py-2 text-[12px] font-bold ${isDark ? "border-white/10 text-zinc-200" : "border-zinc-300 text-zinc-700"}`}>
                        إبقاء ما كتبته
                      </button>
                      <button type="button" onClick={() => put(pending)} className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white hover:bg-[#0B3D2E]/90">
                        استبدال
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className={`text-[12px] ${muted}`}>
                      {onFill ? `اختر مقترحاً ليوضع في ${guide.example.box}؛ لا يُرسَل شيء حتى تضغط الإرسال بنفسك.` : "مقترحات تبدأ بها عند إتاحة الأداة لحسابك:"}
                    </p>
                    {guide.example.suggestions.map((text) =>
                      onFill ? (
                        <button key={text} type="button" onClick={() => choose(text)}
                          className={`block w-full break-words rounded-xl border px-3.5 py-2.5 text-start text-[12.5px] leading-relaxed transition-colors ${body} ${isDark ? "border-white/[0.08] hover:border-[#C8A762]/50" : "border-zinc-200 hover:border-[#0B3D2E]/50"}`}>
                          {text}
                        </button>
                      ) : (
                        <p key={text} className={`break-words rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-relaxed ${line} ${body}`}>{text}</p>
                      ),
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </ModalShell>,
        document.body,
      )}
    </span>
  );
}
