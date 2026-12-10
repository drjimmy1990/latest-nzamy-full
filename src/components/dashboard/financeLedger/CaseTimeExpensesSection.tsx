"use client";

/**
 * CaseTimeExpensesSection — «الوقت والمصروفات» on a case page (owner TODO
 * F3/F4, l6-ledger): this case's time entries and expenses, their totals, a
 * quick add, and the case's fee statement. Self-contained: one import and one
 * line in each case page.
 *
 * A-11 / A-12 (profile audit 2026-12-10): on the free side (`officeLocked`,
 * from the page's useOfficeGateFor("office")) time and expense entries are
 * «إدارة المكتب» — POST and PATCH time-entries / expenses refuse them — so a
 * 🔒 line links to the plans and the panels turn read-only (reading the rows
 * stays free: a downgraded account keeps its history); «بيان أتعاب القضية»
 * (a locked page) carries the plan chip.
 */

import Link from "next/link";
import { FileText, Coins } from "@phosphor-icons/react";
import TimeEntriesPanel from "./TimeEntriesPanel";
import ExpensesPanel from "./ExpensesPanel";
import { themeCls } from "./financeLedgerUi";
import { OfficeLockChip } from "@/components/limits/OfficeLockChip";
import { OFFICE_PLAN_LINK_AR, OFFICE_PLAN_PRICING_HREF, officePlanPhraseAr } from "@/lib/auth/officePlan";
import type { OfficeLockAudience } from "@/constants/navigation.officeLock";

export default function CaseTimeExpensesSection({
  caseId, isDark, statementBase, officeLocked = false, lockAudience = "lawyer",
}: { caseId: string; isDark: boolean; statementBase: string; officeLocked?: boolean; lockAudience?: OfficeLockAudience }) {
  const t = themeCls(isDark);
  return (
    <section className="space-y-3" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`flex items-center gap-2 text-sm font-bold ${t.title}`}>
          <Coins size={15} className="text-[#C8A762]" /> الوقت والمصروفات
        </h2>
        <Link href={`${statementBase}?caseId=${encodeURIComponent(caseId)}`} className={t.ghost}>
          <FileText size={14} /> بيان أتعاب القضية
          {officeLocked && <OfficeLockChip plan={lockAudience} />}
        </Link>
      </div>
      {officeLocked ? (
        <p className={`flex flex-wrap items-center gap-1.5 text-[12px] ${t.muted}`}>
          <span aria-hidden="true">🔒</span>
          {`تسجيل الوقت والمصروفات على القضايا متاح في ${officePlanPhraseAr(lockAudience)}؛ قيودك السابقة تبقى ظاهرة هنا.`}
          <Link href={OFFICE_PLAN_PRICING_HREF} className="font-bold text-[#C8A762] hover:underline">{OFFICE_PLAN_LINK_AR}</Link>
        </p>
      ) : (
        <p className={`text-[11px] ${t.muted}`}>
          تظهر هنا قيودك أنت؛ ويرى مالك المكتب والشركاء والمدير المالي قيود المكتب كلها على هذه القضية.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <TimeEntriesPanel isDark={isDark} caseId={caseId} compact readOnly={officeLocked} />
        <ExpensesPanel isDark={isDark} caseId={caseId} compact readOnly={officeLocked} />
      </div>
    </section>
  );
}
