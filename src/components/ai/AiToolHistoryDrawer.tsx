"use client";

/**
 * AiToolHistoryDrawer — batch l28 Track H (owner item ٨): «سجل أعمالك السابقة
 * في هذه الأداة». The /ai layout's AIShell draws it right above the page, and
 * only when the page itself is drawn (not ReservedLock, LawyerOnlyToolNotice,
 * LicenceRequiredNotice or the wait). It finds the page's tools from its path
 * (aiToolHistory.historyDrawerTools: the tool map reversed, plus the page's
 * extras) and lists the signed-in user's own runs of those tools
 * (AiHistoryList → GET /api/v1/ai/history?tools=…). «افتح النتيجة» draws a run
 * again on the tool's own screen at no charge (?run=<id>), or on /ai/runs/<id>.
 *
 * Nothing is drawn on the hub (/ai), for a visitor, while the session loads,
 * on a page with no tool of its own (a calculator), where the page draws a
 * mock instead of its tool (/ai/analyze's SmartAnalyzer), or when tool-status
 * calls every tool of the page «قريباً» (read as useToolUsable reads it: an
 * admin sees every tool open).
 *
 * Fix round 1 (review minors 1, 2, 11): the owner's rule for the AI tools'
 * pages is «nothing more floating over the text» (N02-3/4,
 * siteAssistant/visibility.ts), so the trigger is a slim row IN the page's
 * flow, not a tab fixed on the screen's edge. The panel is a modal overlay
 * (z-[60], under the top-up and terms modals, z-80 and z-200): focus moves to
 * its close button, Tab stays inside it, Escape or the backdrop closes it and
 * focus goes back to the row; the page under it does not scroll meanwhile.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ClockCounterClockwise, X } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { useTheme } from "@/components/ThemeProvider";
import AiHistoryList from "@/components/ai/AiHistoryList";
import { historyDrawerTools } from "@/lib/ai/aiToolHistory";
import { readToolUsable } from "@/lib/ai/toolStatusClient";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";

export const AI_TOOL_HISTORY_TITLE = "سجل أعمالك السابقة في هذه الأداة";

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function AiToolHistoryDrawer() {
  const user = useUser();
  const pathname = usePathname();
  const { isDark } = useTheme();
  const { showAll, simulatesConsultant } = useAdminToolsView();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(true);

  const tools = useMemo(
    () =>
      historyDrawerTools({
        pathname,
        loading: user.loading,
        isLoggedIn: user.isLoggedIn,
        userType: user.userType,
        practiceKind: user.practiceKind,
        isFirmMember: !!user.firmMembership,
        simulatesConsultant,
      }),
    [pathname, user.loading, user.isLoggedIn, user.userType, user.practiceKind, user.firmMembership, simulatesConsultant],
  );

  // «قريباً»: only the tools tool-status calls usable (the page's own answer); nothing while it does not know.
  const key = tools.join(",");
  const [usable, setUsable] = useState<{ key: string; tools: string[] } | null>(null);
  useEffect(() => {
    if (!key || showAll) return;
    let live = true;
    const list = key.split(",");
    void Promise.all(list.map((t) => readToolUsable(t))).then((answers) => {
      if (live) setUsable({ key, tools: list.filter((_, i) => answers[i]) });
    });
    return () => {
      live = false;
    };
  }, [key, showAll]);
  const shown = showAll ? tools : usable && usable.key === key ? usable.tools : [];

  const close = (restore: boolean) => {
    restoreFocus.current = restore;
    setOpen(false);
  };

  // Another page: the panel closes, and focus is not pulled back to the row.
  useEffect(() => {
    restoreFocus.current = false;
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        restoreFocus.current = true;
        setOpen(false);
        return;
      }
      const panel = panelRef.current;
      if (e.key !== "Tab" || !panel) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (!panel.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = before;
      if (restoreFocus.current) triggerRef.current?.focus();
      restoreFocus.current = true;
    };
  }, [open]);

  if (shown.length === 0) return null;

  // One label per tool name (the integrated drafter and the drafter share one).
  const names = [...new Set(shown.map(aiToolLabelAr))].join(" · ");

  return (
    <>
      <div data-ai-tool-history-row="" className="mx-auto mt-3 flex max-w-5xl px-4 print:hidden sm:px-5" dir="rtl">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
            isDark ? "border-white/10 bg-zinc-900 text-[#C8A762] hover:bg-white/[0.06]" : "border-zinc-200 bg-white text-[#0B3D2E] hover:bg-zinc-50"
          }`}
        >
          <ClockCounterClockwise size={15} weight="duotone" aria-hidden="true" />
          {AI_TOOL_HISTORY_TITLE}
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-[60] print:hidden" dir="rtl">
          <div className="absolute inset-0 bg-black/40" onClick={() => close(true)} aria-hidden="true" />
          <aside
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-tool-history-title"
            className={`absolute inset-y-0 left-0 flex w-full max-w-md flex-col shadow-2xl ${
              isDark ? "border-r border-white/[0.07] bg-zinc-950" : "border-r border-zinc-200 bg-zinc-50"
            }`}
          >
            <header className={`flex items-start justify-between gap-3 border-b px-4 py-3 ${isDark ? "border-white/[0.07]" : "border-zinc-200"}`}>
              <div className="min-w-0">
                <h2 id="ai-tool-history-title" className={`text-[15px] font-black ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
                  {AI_TOOL_HISTORY_TITLE}
                </h2>
                <p className={`mt-0.5 truncate text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{names}</p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={() => close(true)}
                aria-label="إغلاق السجل"
                className={`rounded-lg p-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "text-zinc-400 hover:bg-white/[0.06]" : "text-zinc-500 hover:bg-zinc-200"}`}
              >
                <X size={16} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <p className={`mb-3 text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                «افتح النتيجة» يعرضها كما كانت، دون أي خصم من نقاطك.
              </p>
              <AiHistoryList isDark={isDark} tools={shown} openInTool onNavigate={() => close(false)} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
