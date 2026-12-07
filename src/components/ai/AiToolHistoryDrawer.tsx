"use client";

/**
 * AiToolHistoryDrawer — batch l28 Track H (owner item ٨): «سجل أعمالك السابقة
 * في هذه الأداة». Mounted once by the /ai layout (like TopUpModalHost), it
 * finds the page's tools from its path (aiToolHistory.toolsForPath, the tool
 * map reversed) and lists the signed-in user's own runs of those tools
 * (AiHistoryList → GET /api/v1/ai/history?tools=…). «افتح النتيجة» draws a run
 * again on the tool's own screen at no charge (?run=<id>), or on /ai/runs/<id>
 * for a tool whose screen cannot be drawn from one run.
 *
 * Nothing is drawn on the hub (/ai), for a visitor, while the session loads,
 * or on a page with no tool of its own (a calculator, a «قريباً» page, a page
 * still on mock data) — historyDrawerTools.
 *
 * Where the trigger sits (owner ٨, l28): a small tab on the LEFT edge, centred
 * vertically. In RTL the bottom-left corner holds the WhatsApp / report /
 * quick-add buttons (FloatingButtons, QuickAdd: left-6, z-40), the bottom-right
 * corner the floating «مساعد نظامي» (SiteAssistantWidget: start-4, z-40), the
 * top the fixed bars (Navbar z-50, the dashboard's mobile bar z-45) and the
 * right edge the dashboard sidebar; the middle of the left edge is free on
 * every /ai tool page. z-[44]: above the floating buttons, under the mobile
 * bar and the mobile sidebar's overlay (z-46). The panel (z-[60]) slides in
 * from the same edge, under the top-up and terms modals (z-80, z-200).
 */
import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { ClockCounterClockwise, X } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { useTheme } from "@/components/ThemeProvider";
import AiHistoryList from "@/components/ai/AiHistoryList";
import { historyDrawerTools } from "@/lib/ai/aiToolHistory";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";

export const AI_TOOL_HISTORY_TITLE = "سجل أعمالك السابقة في هذه الأداة";

export default function AiToolHistoryDrawer() {
  const user = useUser();
  const pathname = usePathname();
  const { isDark } = useTheme();
  const [open, setOpen] = useState(false);
  const tools = useMemo(
    () => historyDrawerTools({ pathname, loading: user.loading, isLoggedIn: user.isLoggedIn }),
    [pathname, user.loading, user.isLoggedIn],
  );

  // Another page: the panel closes.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (tools.length === 0) return null;

  // One label per tool name (the integrated drafter and the drafter share one).
  const names = [...new Set(tools.map(aiToolLabelAr))].join(" · ");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={AI_TOOL_HISTORY_TITLE}
        title={AI_TOOL_HISTORY_TITLE}
        className={`fixed left-0 top-1/2 z-[44] -translate-y-1/2 print:hidden flex items-center gap-1.5 rounded-r-xl border border-l-0 px-2 py-2.5 text-[12px] font-bold shadow-md transition hover:pl-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
          isDark ? "border-white/10 bg-zinc-900 text-[#C8A762]" : "border-zinc-200 bg-white text-[#0B3D2E]"
        }`}
      >
        <ClockCounterClockwise size={18} weight="duotone" aria-hidden="true" />
        <span className="hidden sm:inline">السجل</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-[60] print:hidden" dir="rtl">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-hidden="true" />
          <aside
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
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق السجل"
                className={`rounded-lg p-1.5 ${isDark ? "text-zinc-400 hover:bg-white/[0.06]" : "text-zinc-500 hover:bg-zinc-200"}`}
              >
                <X size={16} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <p className={`mb-3 text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                «افتح النتيجة» يعرضها كما كانت، دون أي خصم من نقاطك.
              </p>
              <AiHistoryList isDark={isDark} tools={tools} openInTool onNavigate={() => setOpen(false)} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
