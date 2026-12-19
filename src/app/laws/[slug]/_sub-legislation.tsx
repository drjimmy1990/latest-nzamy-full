"use client";

/**
 * «التشريعات الفرعية» — the options of the tab (owner spec 06, 23 Nov, batch
 * l14). The permanent «التشريعات الفرعية (N)» box that stood in the middle
 * column and in the sidebar is gone: the sub-legislation is counted on the
 * law's card in the library («+N»), and inside the law page it lives in the
 * «التشريعات الفرعية» tab. When that tab is chosen this row sits directly
 * under the tabs: «الكل», then each sub-legislation by name (merged ones
 * first, then the linked files — see _regulation-options.ts), the first three
 * then «عرض المزيد». A merged one filters the view; a linked one opens its own
 * page; one whose every article is withheld opens the upgrade.
 *
 * Titles, kinds and status are public like the catalogue. No text of any
 * child is sent.
 *
 * Owner 1–2 Dec, item ١٠ put the linked files in a strip «تشريعات مرتبطة:»
 * under the tabs as well; l26 (owner 4 Dec) moved that list to the header's
 * «تشريعات مرتبطة (N)» popup (_related-laws-modal.tsx).
 *
 * l27 (owner 6 Dec §٦, screenshots 06–07): the row shows under the
 * «التشريعات الفرعية» tab only (subLegislationBarOptions), and the linked files
 * are no longer dashed cards in it — every separate file linked to the law
 * opens from «تشريعات مرتبطة (N)» beside the title (the law API puts each
 * child there, relation «child»). The row lists the merged and the locked ones.
 *
 * Owner v10 (R29 Q5, 19 Dec 2026): and the names in the law's own list that are
 * files of their own (separateDocuments.ts), each a link to its page.
 */

import { useState } from "react";
import Link from "next/link";
import { ArrowSquareOut, Lock } from "@phosphor-icons/react";
import { apiSlug } from "@/utils/apiSlug";
import {
  REG_OPTIONS_SHOWN,
  hasAllOption,
  visibleRegulationOptions,
  type RegulationOption,
} from "./_regulation-options";

export function SubLegislationOptions({
  options,
  selectedKey,
  onSelect,
  onLocked,
  dotClassFor,
  isDark,
  isRTL = true,
}: {
  options: readonly RegulationOption[];
  /** The merged instrument the view is filtered on; null = «الكل». */
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  /** A sub-legislation whose every article is behind the paywall. */
  onLocked: () => void;
  /** l26 (task 10): a merged regulation's colour dot (its boxes' stripe); null = none. */
  dotClassFor?: (key: string) => string | null;
  isDark: boolean;
  isRTL?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  // l27: a linked file is never a chip here, even if one is handed in («تشريعات مرتبطة (N)» lists it).
  const entries = options.filter((o) => o.kind !== "linked");
  const shown = visibleRegulationOptions(entries, showAll, selectedKey);
  const more = entries.length - REG_OPTIONS_SHOWN;

  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
      active
        ? isDark ? "bg-[#C8A762] text-[#0B3D2E]" : "bg-amber-100 text-amber-800 border border-amber-300"
        : isDark ? "text-zinc-400 hover:text-zinc-200" : "text-slate-500 hover:text-slate-700"
    }`;

  return (
    <nav
      data-testid="law-sub-legislation-options"
      aria-label={isRTL ? "اختيار التشريع الفرعي" : "Choose a sub-legislation"}
      className={`flex flex-wrap gap-1.5 p-2 rounded-xl border print:hidden ${isDark ? "bg-zinc-900 border-white/[0.07]" : "bg-white border-slate-200 shadow-sm"}`}
    >
      {hasAllOption(entries) && (
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-pressed={selectedKey === null}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
            selectedKey === null
              ? isDark ? "bg-[#0B3D2E] text-[#C8A762]" : "bg-[#0B3D2E] text-white shadow-sm"
              : isDark ? "text-zinc-400 hover:text-zinc-200" : "text-slate-500 hover:text-slate-700"
          }`}
        >
          {isRTL ? "الكل" : "All"}
        </button>
      )}
      {shown.map((o) => {
        if (o.kind === "merged") {
          const dot = dotClassFor?.(o.key);
          return (
            <button
              key={o.key}
              type="button"
              onClick={() => onSelect(o.key)}
              aria-pressed={selectedKey === o.key}
              className={`${dot ? "inline-flex items-center gap-1.5 " : ""}${chip(selectedKey === o.key)}`}
            >
              {dot && <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${dot}`} />}
              {o.label}
            </button>
          );
        }
        if (o.kind === "separate") {
          return (
            <Link
              key={o.key}
              href={`/laws/${apiSlug(o.slug)}`}
              title={isRTL ? "وثيقة مستقلة في المكتبة" : "A separate document in the library"}
              className={`inline-flex items-center gap-1 ${chip(false)}`}
            >
              {o.label}
              <ArrowSquareOut size={11} weight="bold" aria-hidden className="shrink-0" />
            </Link>
          );
        }
        return (
          <button
            key={o.key}
            type="button"
            onClick={onLocked}
            title={isRTL ? "نصّه للمشتركين" : "Subscribers only"}
            className={`inline-flex items-center gap-1 ${chip(false)}`}
          >
            <Lock size={11} weight="bold" aria-hidden />
            {o.label}
          </button>
        );
      })}
      {!showAll && more > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold underline-offset-2 hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}
        >
          {isRTL ? `عرض المزيد (${more})` : `Show more (${more})`}
        </button>
      )}
    </nav>
  );
}
