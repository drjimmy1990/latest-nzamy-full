"use client";

import Link from "next/link";
import { Info } from "@phosphor-icons/react";
import { BASIS_ALERT_TEXT, type BasisAlertLink } from "@/lib/library/basisAlertsImport";

/**
 * Batch l21 (library delivery 30-Nov-2026 §2.2): the owner's alert on a
 * principle whose statutory basis changed after the ruling. His wording only,
 * then the changing instrument and its link. It never says the ruling is void
 * or the article repealed, and it shows no time stamp of the instrument (it
 * is not the date the change took effect). The API sends it for unlocked
 * principles only.
 */
export function BasisAlertNote({ alerts }: { alerts: readonly BasisAlertLink[] | undefined }) {
  if (!alerts || alerts.length === 0) return null;
  return (
    <div
      role="note"
      className="mt-4 rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-[#C8A762]/40 dark:bg-[#C8A762]/10 dark:text-amber-200 print:border-slate-400"
    >
      <p className="flex items-center gap-1.5 font-bold">
        <Info size={14} weight="bold" aria-hidden="true" />
        <span>{BASIS_ALERT_TEXT}</span>
      </p>
      <ul className="mt-1 space-y-0.5">
        {alerts.map((a) => (
          <li key={a.href}>
            <span className="text-amber-800/80 dark:text-amber-200/80">الأداة: </span>
            <Link href={a.href} className="font-semibold underline underline-offset-2 hover:text-amber-700 dark:hover:text-amber-100">
              {a.instrumentTitle}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
