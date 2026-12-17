"use client";

import { BookOpen, Coins, SquaresFour } from "@phosphor-icons/react";
import { LAWYER_SECTIONS, type LawyerSection } from "./pricingSections";

const ICON: Record<LawyerSection, React.ElementType> = { all: SquaresFour, library: BookOpen, points: Coins };

/**
 * The lawyers' tab sections under the one duration switch (release 30,
 * track F; owner v9, 16 Dec 2026, OWN15-06): «كل الخدمات / الباقات»,
 * «المكتبة القانونية», «الشحن بالنقاط» — the subscriptions apart from the
 * top-ups. `sections` drops the library when the account's library is locked.
 */
export function LawyerSectionTabs({
  isAr,
  section,
  setSection,
  sections = LAWYER_SECTIONS.map((s) => s.id),
}: {
  isAr: boolean;
  section: LawyerSection;
  setSection: (s: LawyerSection) => void;
  sections?: readonly LawyerSection[];
}) {
  return (
    <div className="mt-5 flex flex-col items-center gap-2">
      <span className="text-xs font-medium text-ink-muted dark:text-gray-400">{isAr ? "عرض:" : "Show:"}</span>
      <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-slate-200/60 bg-white p-1.5 dark:border-white/10 dark:bg-dark-card">
        {LAWYER_SECTIONS.filter((s) => sections.includes(s.id)).map((s) => {
          const on = section === s.id;
          const Icon = ICON[s.id];
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => setSection(s.id)}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-medium transition-all sm:px-5 sm:text-sm ${
                on ? "bg-royal text-white shadow-sm" : "text-ink-muted hover:text-ink dark:text-gray-400 dark:hover:text-white"
              }`}
            >
              <Icon size={15} weight={on ? "fill" : "regular"} aria-hidden />
              {isAr ? s.ar : s.en}
            </button>
          );
        })}
      </div>
    </div>
  );
}
