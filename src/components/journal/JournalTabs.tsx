"use client";

/**
 * JournalTabs — «العدد الشهري» | «الراصد المباشر» (batch l21-journal;
 * delivery 30 Nov §1.5): the two tabs of the lawyer / law-firm menu row
 * «المجلة التشريعية». Drawn on /journal for a signed-in lawyer or law-firm
 * account (l23, owner 1-Dec س٢٩ — no longer for a business account), and on
 * /ai/monitor while the journal switch is on (the monitor pages stay, free,
 * as before; /ai/corp/monitor keeps the mount but draws nothing).
 */
import Link from "next/link";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { journalMenuAudience, liveMonitorHref, JOURNAL_HREF } from "@/constants/navigation.journal";
import { useJournalStatus } from "@/lib/journal/useJournalStatus";

export default function JournalTabs({ active }: { active: "issue" | "live" }) {
  const { isDark } = useTheme();
  const { userType, isLoggedIn, loading } = useUser();
  const status = useJournalStatus(active === "live");
  const audience = journalMenuAudience(userType);
  if (loading || !isLoggedIn || !audience) return null;
  if (active === "live" && !status.enabled) return null;
  const tabs = [
    { key: "issue", label: "العدد الشهري", href: JOURNAL_HREF },
    { key: "live", label: "الراصد المباشر", href: liveMonitorHref(userType) },
  ] as const;
  return (
    <nav
      aria-label="المجلة التشريعية"
      className={`inline-flex rounded-full border p-1 text-sm ${isDark ? "border-white/10 bg-[#161B22]" : "border-slate-200 bg-white"}`}
    >
      {tabs.map((t) =>
        t.key === active ? (
          <span key={t.key} aria-current="page" className="rounded-full bg-[#0B3D2E] px-4 py-1.5 font-bold text-white">
            {t.label}
          </span>
        ) : (
          <Link
            key={t.key}
            href={t.href}
            className={`rounded-full px-4 py-1.5 font-bold ${isDark ? "text-slate-300 hover:text-white" : "text-slate-600 hover:text-slate-900"}`}
          >
            {t.label}
          </Link>
        ),
      )}
    </nav>
  );
}
