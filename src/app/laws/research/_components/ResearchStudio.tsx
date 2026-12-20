"use client";

/**
 * ResearchStudio — «باحث المكتبة الذكي» as its own page, /laws/research, in the
 * owner's binding V3 layout (file 11, `saudi_library_agent_studio_v2.html`;
 * phase A6): a header with «جولة في الواجهة», a history sidebar beside an
 * editorial reading column, the live stage card, answers with their sources
 * and action strip, a side panel for each cited text, a selection toolbar, and
 * the question box at the bottom.
 *
 * Built from what exists, nothing invented:
 *  - every question is the library assistant call (useLibraryResearch →
 *    askLibrary), with the same guest / «قريباً» / open states, price,
 *    free-question counter and disclaimer as the /laws tab;
 *  - the sidebar lists THIS visit's questions, and (l28 Track H, owner ٨) under
 *    them «محادثاتك السابقة»: the account's earlier studio conversations, read
 *    from the server (useLibraryResearch history), each brought back whole. Pin,
 *    rename and archive need a table and an API — phase B, deferred;
 *    l27 (owner 6 Dec §٥.٢): the «… — قريباً» line under the list is gone, no
 *    promise is shown instead of the prototype's cloud-sync pill;
 *  - l27 (owner 6 Dec §٥.٢, screenshot 02): the workspace fills the screen —
 *    a wider history column and reading column (READING_COLUMN) instead of a
 *    74ch strip between wide empty margins; the answer's text alone keeps a
 *    comfortable line (ANSWER_MEASURE). The faint «المكتبة» link became a
 *    clear switch in the header: «📖 التصفح التقليدي للمكتبة | ✨ الباحث الذكي»;
 *  - not shown until built: the stance switch and the structured answer
 *    (phase E), listening (C), attachments and web search (F). The question
 *    box keeps the scope chips and the existing voice dictation button, which
 *    hides itself where the browser cannot take dictation.
 */
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, ClockCounterClockwise, MagnifyingGlass, NotePencil, PaperPlaneTilt, Question, WarningDiamond, X } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { useToolAccess } from "@/hooks/useToolAccess";
import type { ToolAccess } from "@/lib/ai/toolStatusClient";
import { useDraftCart } from "@/hooks/useDraftCart";
import { aiToolPointRange, aiToolPriceText } from "@/lib/ai/toolPointsDisplay";
import { FREE_QUESTION_COPY } from "@/lib/ai/freeQuestion";
import LibraryScopeChips, { type LibraryScopeChoice } from "@/components/ai/LibraryScopeChips";
import { VoiceInput } from "@/components/ui/VoiceInput";
import type { Citation } from "@/components/ai/CitedAnswer";
import LibraryAiRefusal from "../../components/LibraryAiRefusal";
import { LiteMarkdown } from "../../components/AiTabContent";
import { QUESTION_MAX, useLibraryResearch } from "./useLibraryResearch";
import { ResearchTurnView } from "./ResearchTurn";
import { ResearchRefDrawer } from "./ResearchRefDrawer";
import { readTourHidden, ResearchTour } from "./ResearchTour";
import { conversationLabelAr } from "./researchHistory";
import { ResearchSelectionBar } from "./ResearchSelectionBar";
import { arabicDigits } from "./researchStages";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import AiPointsBar from "@/components/ai/AiPointsBar";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftText } from "@/lib/payments/topUpDraft";
import AdminPreviewNotice from "@/components/ai/AdminPreviewNotice";

const ROYAL = "#0B3D2E";
const GOLD = "#C8A762";
const TOOL = "library-assistant";

/**
 * l27 (owner 6 Dec §٥.٢): the thread and the question box share one column —
 * the whole width of the main area on a laptop (1366: about 1000px), at most
 * 76rem on a wide screen (1920: about 150px of margin each side, not 450).
 */
const READING_COLUMN = "mx-auto w-full max-w-[64rem] 2xl:max-w-[76rem]";
/**
 * The answer's own text keeps a comfortable line (about 110 Arabic letters at
 * 14px) inside the wide column; its sources and actions use the full width.
 * Set here on the answer's existing hook (data-research="answer"), not inside
 * the turn's markup.
 */
const ANSWER_MEASURE = "[&_[data-research=answer]]:max-w-[88ch]";

type Access = "checking" | "guest" | "refused" | "open";

const EXAMPLES = [
  { label: "نص نظامي وتعديلاته", prompt: "ما نص المادة المتعلقة بـ… في نظام…؟ وهل عُدّلت؟" },
  { label: "المبادئ والسوابق القضائية", prompt: "ما المبادئ القضائية في مسألة…؟" },
  { label: "المادة ولائحتها التنفيذية", prompt: "ما الذي تضيفه اللائحة التنفيذية إلى المادة… من نظام…؟" },
  { label: "شرح مادة بعينها", prompt: "اشرح لي المادة… من نظام… وشروط تطبيقها." },
] as const;

export default function ResearchStudio() {
  const user = useUser();
  if (user.loading) return <Studio access="checking" />;
  if (!user.isLoggedIn) return <Studio access="guest" />;
  return <SignedIn />;
}

function SignedIn() {
  // Owner reply of 8 Dec 2026, note 1: a refusal says why (LibraryAiRefusal), not «قيد التفعيل» for all.
  const { access, retry } = useToolAccess(TOOL);
  return <Studio access={access === null ? "checking" : access.usable ? "open" : "refused"} refusal={access} onRetry={retry} />;
}

function Studio({ access, refusal = null, onRetry }: { access: Access; refusal?: ToolAccess | null; onRetry?: () => void }) {
  const { isDark } = useTheme();
  const { turns, running, send, reset, saved, restore } = useLibraryResearch({ history: access === "open" });
  const { cart } = useDraftCart();
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<LibraryScopeChoice>("all");
  const [openCite, setOpenCite] = useState<{ cite: Citation; n: number } | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [free, setFree] = useState<{ left: number; total: number } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // OWN19-01 (owner v10, 19 Dec 2026): the super admin's sample question, put in the box and never sent.
  useToolDraft(TOOL, (d) => {
    const q = draftText(d, "question");
    if (q) setInput((cur) => cur || q.slice(0, QUESTION_MAX));
  });

  // The tour opens by itself once: any close of it is remembered (l26).
  useEffect(() => {
    if (access === "open" && !readTourHidden()) setTourOpen(true);
  }, [access]);

  // Owner ٣٠ (l7): the free questions left, as the server counts them.
  useEffect(() => {
    if (access !== "open" || running) return;
    let live = true;
    fetch("/api/v1/ai/free-question", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: unknown) => {
        const s = j as { available?: unknown; left?: unknown; total?: unknown } | null;
        if (!live) return;
        setFree(s && s.available === true && typeof s.left === "number" && typeof s.total === "number" ? { left: s.left, total: s.total } : null);
      })
      .catch(() => { if (live) setFree(null); });
    return () => { live = false; };
  }, [access, running, turns.length]);

  useEffect(() => {
    if (turns.length > 0) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns]);

  async function submit() {
    if (access !== "open" || running) return;
    const q = input.trim();
    if (!q) return;
    setInput("");
    await send(q, scope);
  }

  function prefill(text: string) {
    setInput(text.slice(0, QUESTION_MAX));
    setOpenCite(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(text.length, text.length);
    });
  }

  const shown = useMemo(() => {
    const f = filter.trim();
    return turns.filter((t) => !f || t.question.includes(f));
  }, [turns, filter]);

  const muted = isDark ? "text-zinc-400" : "text-slate-500";
  const strong = isDark ? "text-white" : "text-[#0B3D2E]";
  const line = isDark ? "border-white/[0.07]" : "border-slate-200";
  const press = "transition-transform motion-safe:active:scale-[0.97]";
  const ghost = `${press} inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] font-medium ${
    isDark ? "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-[#C8A762]/50" : "border-slate-200 bg-slate-50 text-slate-600 hover:border-[#C8A762]"
  }`;

  const sidebar = (
    <div className="flex h-full flex-col justify-between gap-3">
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex items-center justify-between">
          <p className={`flex items-center gap-1.5 text-[12.5px] font-bold ${strong}`}>
            <ClockCounterClockwise size={15} style={{ color: GOLD }} aria-hidden="true" /> أبحاث هذه الجلسة
          </p>
          <button type="button" onClick={() => setHistoryOpen(false)} aria-label="إغلاق السجل" className={`lg:hidden rounded-lg border p-1 ${line}`}>
            <X size={12} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => { reset(); setHistoryOpen(false); requestAnimationFrame(() => inputRef.current?.focus()); }}
          disabled={running}
          className={`${press} flex items-center justify-between rounded-xl px-3 py-2 text-[12.5px] font-bold text-white disabled:opacity-50`}
          style={{ background: ROYAL }}
        >
          <span>بحث جديد</span>
          <NotePencil size={15} style={{ color: GOLD }} aria-hidden="true" />
        </button>
        <label className="relative block">
          <span className="sr-only">ابحث في أسئلة هذه الجلسة</span>
          <MagnifyingGlass size={13} className={`absolute right-2.5 top-2.5 ${muted}`} aria-hidden="true" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value.slice(0, 80))}
            placeholder="ابحث في أسئلة هذه الجلسة…"
            className={`w-full rounded-xl border bg-transparent py-1.5 pr-8 pl-2 text-[12px] outline-none ${line} ${isDark ? "text-zinc-100 placeholder:text-zinc-500" : "text-slate-800 placeholder:text-slate-400"}`}
          />
        </label>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {shown.length === 0 ? (
            <p className={`px-1 text-[12px] leading-relaxed ${muted}`}>{turns.length === 0 ? "لا أسئلة في هذه الجلسة بعد." : "لا سؤال يطابق بحثك."}</p>
          ) : (
            shown.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { document.getElementById(t.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); setHistoryOpen(false); }}
                className={`${press} block w-full truncate rounded-lg px-2.5 py-2 text-start text-[12px] ${isDark ? "text-zinc-300 hover:bg-white/[0.05]" : "text-slate-700 hover:bg-white"}`}
                title={t.question}
              >
                {t.question}
              </button>
            ))
          )}
        </div>
        {/* l28 Track H (owner ٨): the earlier conversations, from the account (nothing is kept in the browser). */}
        {saved && saved.length > 0 && (
          <div className={`shrink-0 border-t pt-3 ${line}`}>
            <p className={`mb-1.5 text-[12px] font-bold ${strong}`}>محادثاتك السابقة</p>
            <ul className="max-h-64 space-y-1 overflow-y-auto">
              {saved.map((c, i) => {
                const { title, meta } = conversationLabelAr(c);
                return (
                  <li key={c.conversationId ?? `single-${i}`}>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => { if (restore(c)) { setFilter(""); setOpenCite(null); setHistoryOpen(false); } }}
                      title={title}
                      className={`${press} block w-full rounded-lg px-2.5 py-2 text-start text-[12px] disabled:opacity-50 ${isDark ? "text-zinc-300 hover:bg-white/[0.05]" : "text-slate-700 hover:bg-white"}`}
                    >
                      <span className="block truncate">{title}</span>
                      {meta && <span className={`mt-0.5 block text-[11px] ${muted}`}>{meta}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <div className={`border-t pt-3 text-[11.5px] ${line} ${muted}`}>
        <div className="flex items-center justify-between">
          <span>مسودة التجميع</span>
          <span className="rounded px-1.5 py-0.5 font-mono font-bold" style={{ background: "rgba(200,167,98,0.14)", color: GOLD }}>{arabicDigits(cart.length)}</span>
        </div>
      </div>
    </div>
  );

  return (
    // B-01 (batch l16): pt-32 clears the site's fixed bar (as on /laws); l24 (owner ١٩.١):
    // on a phone too, so «مكتبتي» (LibraryDashboardBar) fits under the bar.
    <div dir="rtl" className={`min-h-dvh pt-32 ${isDark ? "bg-[#0b0f11] text-zinc-100" : "bg-[#f7f8f7] text-slate-800"}`}>
      {/* Header */}
      {/* l27 (owner 6 Dec §٥.٢): title · the library/researcher switch · the tools.
          On a phone the switch takes its own row under the title. */}
      <header className={`flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-2 lg:px-6 ${line} ${isDark ? "bg-[#0f1417]" : "bg-white"}`}>
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ background: ROYAL }}>
            <BookOpenText size={16} weight="duotone" style={{ color: GOLD }} aria-hidden="true" />
          </span>
          <h1 className={`text-sm font-bold ${strong}`} style={{ fontFamily: "var(--font-brand)" }}>باحث المكتبة الذكي</h1>
        </div>
        <nav
          aria-label="التبديل بين تصفح المكتبة والباحث الذكي"
          className={`order-last flex w-full items-center gap-1 rounded-2xl border p-1 sm:order-none sm:w-auto ${
            isDark ? "border-white/10 bg-white/[0.03]" : "border-slate-200 bg-slate-50"
          }`}
        >
          <Link
            href="/laws"
            className={`${press} flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[12.5px] font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] sm:flex-none sm:px-4 ${
              isDark ? "text-zinc-300 hover:bg-white/[0.06] hover:text-white" : "text-slate-600 hover:bg-white hover:text-[#0B3D2E]"
            }`}
          >
            <span aria-hidden="true">📖</span> التصفح التقليدي للمكتبة
          </Link>
          <span
            aria-current="page"
            className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[12.5px] font-bold text-white shadow-md sm:flex-none sm:px-4"
            style={{ background: `linear-gradient(135deg, ${ROYAL}, #1a6b50)` }}
          >
            <span aria-hidden="true">✨</span> الباحث الذكي
          </span>
        </nav>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setHistoryOpen(true)} className={`${ghost} lg:hidden`}>
            <ClockCounterClockwise size={14} style={{ color: GOLD }} aria-hidden="true" /> السجل
          </button>
          {/* On a phone the icon alone, so the title and the tools keep one row above the switch. */}
          <button type="button" onClick={() => setTourOpen(true)} aria-label="جولة في الواجهة" title="جولة في الواجهة" className={ghost}>
            <Question size={14} style={{ color: GOLD }} aria-hidden="true" /> <span className="hidden sm:inline">جولة في الواجهة</span>
          </button>
        </div>
      </header>

      <div className="flex min-h-[calc(100dvh-10.5rem)] md:min-h-[calc(100dvh-11.5rem)]">
        {/* History sidebar: open by default on wide screens, a panel on small ones. */}
        <aside className={`hidden w-72 shrink-0 border-l p-3.5 lg:block 2xl:w-80 ${line} ${isDark ? "bg-[#0d1214]" : "bg-[#f1f3f2]"}`}>{sidebar}</aside>
        {historyOpen && (
          <div className="fixed inset-0 z-[65] lg:hidden">
            <div className="absolute inset-0 bg-black/30" onClick={() => setHistoryOpen(false)} aria-hidden="true" />
            <aside className={`absolute inset-y-0 right-0 w-[85vw] max-w-xs border-l p-3.5 ${line} ${isDark ? "bg-[#0d1214]" : "bg-[#f1f3f2]"}`}>{sidebar}</aside>
          </div>
        )}

        {/* Reading column */}
        <main className="flex min-w-0 flex-1 flex-col">
          <AdminPreviewNotice />
          <div ref={threadRef} className="flex-1 px-4 py-6 sm:px-6 xl:px-10">
            <div className={`${READING_COLUMN} ${ANSWER_MEASURE} space-y-6`}>
              {/* OWN18-08: how to use the tool; «جولة في الواجهة» above explains the screen. */}
              <HowToUseGuide guide="library-research" value={input} onFill={access === "open" ? prefill : undefined} boxInView />
              {/* OWN18-04 (owner v10, 19 Dec 2026): quota, points, this question's cost; asked again after every answer or refusal. */}
              {access === "open" && <AiPointsBar tool={TOOL} free={free} recheck={turns.length * 2 + (running ? 1 : 0)} />}
              {turns.length === 0 && (
                <div className="space-y-5">
                  <p className={`text-[13.5px] leading-relaxed ${muted}`}>
                    يبحث في نصوص الأنظمة واللوائح والمبادئ القضائية بمكتبة نظامي، ويجيب موثّقاً بالمواد ومصادرها.
                  </p>
                  {access !== "refused" && (
                    <div>
                      <p className={`mb-2 text-[11.5px] font-bold ${muted}`}>أمثلة لأسئلة بحثية</p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        {EXAMPLES.map((ex) => {
                          const body = (
                            <>
                              <span className={`flex items-center gap-1.5 text-[12.5px] font-bold ${strong}`}>
                                <BookOpenText size={14} style={{ color: GOLD }} aria-hidden="true" /> {ex.label}
                              </span>
                              <span className={`mt-1 block text-[12px] leading-snug ${muted}`}>{ex.prompt}</span>
                            </>
                          );
                          const card = `rounded-xl border px-3.5 py-3 text-start ${isDark ? "border-white/[0.08] bg-white/[0.02]" : "border-slate-200 bg-white"}`;
                          return access === "open" ? (
                            <button key={ex.label} type="button" onClick={() => prefill(ex.prompt)} className={`${card} ${press} ${isDark ? "hover:border-[#C8A762]/40" : "hover:border-[#0B3D2E]/50"}`}>
                              {body}
                            </button>
                          ) : (
                            <div key={ex.label} className={card}>{body}</div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {turns.map((t) => (
                <div key={t.id} id={t.id} className="scroll-mt-4">
                  <ResearchTurnView
                    turn={t}
                    isDark={isDark}
                    onOpenCite={(cite, n) => setOpenCite({ cite, n })}
                    renderPlain={(text) => <LiteMarkdown text={text} />}
                    onFollowup={prefill}
                  />
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          </div>

          {/* Question box */}
          <div className={`sticky bottom-0 border-t px-4 pb-4 pt-3 sm:px-6 xl:px-10 ${line} ${isDark ? "bg-[#0b0f11]/95" : "bg-[#f7f8f7]/95"} backdrop-blur`}>
            <div className={READING_COLUMN}>
              {access === "checking" && <p role="status" className={`py-4 text-center text-[12.5px] ${muted}`}>جارٍ التحقق…</p>}
              {access === "refused" && refusal && (
                <LibraryAiRefusal access={refusal} isDark={isDark} loginNext="/laws/research" onRetry={onRetry ?? (() => {})} />
              )}
              {access === "guest" && (
                <div className={`flex flex-col justify-between gap-3 rounded-xl border px-4 py-4 sm:flex-row sm:items-center ${isDark ? "border-white/10 bg-white/[0.03]" : "border-slate-200 bg-white"}`}>
                  <p className={`text-[13px] leading-relaxed ${isDark ? "text-zinc-200" : "text-slate-700"}`}>سجّل الدخول لتستخدم باحث المكتبة الذكي. يفتحه اشتراك المكتبة، وكل سؤال بنقاط.</p>
                  <Link href="/login?next=%2Flaws%2Fresearch" className={`${press} inline-flex flex-shrink-0 items-center justify-center rounded-xl px-4 py-2 text-[12.5px] font-bold text-white hover:opacity-90`} style={{ background: ROYAL }}>
                    تسجيل الدخول
                  </Link>
                </div>
              )}
              {access === "open" && (
                <div data-research="composer" className="space-y-2">
                  <LibraryScopeChips value={scope} onChange={setScope} isDark={isDark} disabled={running} />
                  <div className={`flex items-end gap-2 rounded-2xl border px-3.5 py-2.5 transition-colors ${
                    isDark ? "border-white/10 bg-[#0f1417] focus-within:border-[#C8A762]/50" : "border-slate-300 bg-white focus-within:border-[#0B3D2E]"
                  }`}>
                    <textarea
                      ref={inputRef}
                      value={input}
                      onChange={(e) => setInput(e.target.value.slice(0, QUESTION_MAX))}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
                      placeholder="اكتب سؤالك عن نص نظامي أو مبدأ قضائي…"
                      aria-label="سؤالك لباحث المكتبة"
                      rows={2}
                      dir="rtl"
                      className={`flex-1 resize-none bg-transparent text-[14px] leading-relaxed outline-none ${isDark ? "text-zinc-100 placeholder:text-zinc-500" : "text-slate-900 placeholder:text-slate-400"}`}
                      style={{ maxHeight: 160 }}
                    />
                    <VoiceInput onTranscript={(text) => setInput((prev) => `${prev}${prev ? " " : ""}${text}`.slice(0, QUESTION_MAX))} />
                    <button
                      type="button"
                      onClick={() => void submit()}
                      disabled={!input.trim() || running}
                      aria-label="إرسال السؤال"
                      className={`${press} flex h-10 flex-shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-[12.5px] font-bold text-white disabled:opacity-35`}
                      style={{ background: ROYAL, border: "1px solid rgba(200,167,98,0.5)" }}
                    >
                      {running ? "يبحث…" : "إرسال"} <PaperPlaneTilt size={14} weight="fill" style={{ color: GOLD }} aria-hidden="true" />
                    </button>
                  </div>
                  <div className={`flex flex-wrap items-center justify-between gap-2 text-[11.5px] ${muted}`}>
                    <span>
                      {aiToolPriceText(TOOL, "ar")} للسؤال
                      <ToolPointsAvailable tool={TOOL} price={aiToolPointRange(TOOL)[0]} leading=" · " recheck={turns.length * 2 + (running ? 1 : 0)} />
                      {free && <> · <span className={`font-bold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>{FREE_QUESTION_COPY.left(free.left, free.total)}</span></>}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <WarningDiamond size={11} aria-hidden="true" /> الإجابات استرشادية ولا تُعدّ استشارة قانونية رسمية
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      {openCite && (
        <ResearchRefDrawer cite={openCite.cite} n={openCite.n} isDark={isDark} onClose={() => setOpenCite(null)} onAsk={prefill} />
      )}
      <ResearchSelectionBar containerRef={threadRef} onPrefill={prefill} />
      <ResearchTour open={tourOpen} onClose={() => setTourOpen(false)} isDark={isDark} />
    </div>
  );
}
