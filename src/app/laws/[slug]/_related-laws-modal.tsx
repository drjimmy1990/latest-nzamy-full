"use client";

/**
 * «تشريعات مرتبطة (N)» — the popup behind the law header's button (l26, owner
 * 4 Dec, task 10 part A). It replaces the strip «تشريعات مرتبطة:» that stood
 * under the tabs (owner 1–2 Dec, item ١٠).
 *
 * Groups in a fixed order (_related-laws.ts): the law's own sub-legislation
 * (parent_law_id), then the owner's links from this law — related, affected,
 * repealed. Each file opens its own page; a status other than «ساري» is
 * called out, as on the catalogue card. Titles, types and status are public
 * like the catalogue; nothing else is sent.
 *
 * l27 (owner 6 Dec §٦.٢, screenshot 06): one name for one list — the popup is
 * titled with the button's own label, and a group is named only when there are
 * two kinds or more (relatedGroupsHeaded); it is now the only place the law's
 * separate sub-legislation files are listed (no dashed cards in the page body).
 */

import { useEffect } from "react";
import Link from "next/link";
import { ArrowSquareOut, X } from "@phosphor-icons/react";
import { lawStatusPresentation } from "../law-status";
import type { RelatedLegislationItem } from "../data";
import { relatedGroupsHeaded, relatedLawGroups, relatedLawsButtonLabel } from "./_related-laws";

export function RelatedLawsModal({
  items,
  open,
  onClose,
  isDark,
  isRTL = true,
}: {
  items: readonly RelatedLegislationItem[];
  open: boolean;
  onClose: () => void;
  isDark: boolean;
  isRTL?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || items.length === 0) return null;
  const title = relatedLawsButtonLabel(items.length, isRTL);
  const groups = relatedLawGroups(items);
  const headed = relatedGroupsHeaded(groups);

  return (
    <div className="fixed inset-0 z-[10002] flex items-end sm:items-center justify-center print:hidden" dir={isRTL ? "rtl" : "ltr"}>
      <div className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="law-related-laws-modal"
        className={`relative w-full sm:max-w-xl max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border shadow-2xl ${
          isDark ? "bg-zinc-950 border-white/10" : "bg-white border-slate-200"
        }`}
      >
        <div className={`flex items-center justify-between gap-2 px-4 py-3 border-b ${isDark ? "border-white/10" : "border-slate-200"}`}>
          <h2 className={`text-sm font-black ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={isRTL ? "إغلاق" : "Close"}
            className={`flex h-11 w-11 items-center justify-center rounded-xl ${isDark ? "text-zinc-400 hover:bg-white/10" : "text-slate-500 hover:bg-slate-100"}`}
          >
            <X size={18} weight="bold" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
          {groups.map((group) => (
            <section key={group.relation} aria-label={headed ? (isRTL ? group.labelAr : group.labelEn) : undefined}>
              {headed && (
                <h3 className={`mb-2 text-xs font-black ${isDark ? "text-zinc-300" : "text-slate-700"}`}>
                  {isRTL ? group.labelAr : group.labelEn}{" "}
                  <span className={`font-bold ${isDark ? "text-zinc-500" : "text-slate-400"}`}>({group.items.length})</span>
                </h3>
              )}
              <ul className="space-y-1.5">
                {group.items.map((item) => {
                  const status = lawStatusPresentation(item.status);
                  return (
                    <li key={item.slug}>
                      <Link
                        href={`/laws/${encodeURIComponent(item.slug)}`}
                        onClick={onClose}
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[13px] font-bold transition ${
                          isDark
                            ? "border-white/[0.08] text-zinc-200 hover:bg-white/[0.05] hover:border-[#C8A762]/40"
                            : "border-slate-200 text-slate-800 hover:bg-slate-50 hover:border-[#0B3D2E]/30"
                        }`}
                      >
                        <span className="flex-1 min-w-0">
                          <span className="block leading-relaxed">{item.title}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            {item.type && (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-bold ${
                                  isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-100 text-slate-600"
                                }`}
                              >
                                {item.type}
                              </span>
                            )}
                            {status && status.tone !== "effective" && (
                              <span
                                data-related-status={item.status}
                                className={`text-[10.5px] font-bold ${status.tone === "repealed" ? "text-red-500" : "text-amber-500"}`}
                              >
                                ({isRTL ? status.labelAr : status.labelEn})
                              </span>
                            )}
                          </span>
                        </span>
                        <ArrowSquareOut size={13} weight="bold" aria-hidden className={`mt-1 shrink-0 ${isDark ? "text-zinc-500" : "text-slate-400"}`} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
