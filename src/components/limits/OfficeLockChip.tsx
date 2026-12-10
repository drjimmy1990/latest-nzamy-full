/**
 * OfficeLockChip — 🔒 and the plan that opens a paid office tool, the same
 * chip the sidebar draws beside a locked row (navigation.officeLock.ts,
 * owner ق٢٦-١). Used where a link, button or menu item leads into a page
 * that OfficePlanGuard locks on the free side (profile audit 2026-12-10,
 * A-07 / A-11 / A-12). Render it only when useOfficeGateFor(...).locked.
 */

import Link from "next/link";
import { OFFICE_LOCK_BADGE_AR, type OfficeLockAudience } from "@/constants/navigation.officeLock";
import { OFFICE_PLAN_LINK_AR, OFFICE_PLAN_PRICING_HREF } from "@/lib/auth/officePlan";

/** Whose plan the chip names: a lawyer's own «إدارة المكتب», otherwise the firm plans. */
export function officeLockAudienceOf(userType: string | null | undefined, scope: "lawyer" | "firm" = "lawyer"): OfficeLockAudience {
  return scope === "lawyer" && userType === "lawyer" ? "lawyer" : "firm";
}

export function OfficeLockChip({ plan, className = "" }: { plan: OfficeLockAudience; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/20 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-500 ${className}`}>
      <span aria-hidden="true">🔒</span>
      {OFFICE_LOCK_BADGE_AR[plan]}
    </span>
  );
}

export default OfficeLockChip;

/**
 * A write control the free side may not use, drawn as a link to the plans:
 * its own label, then the chip (A-11). Keeps the look of the button it stands in for.
 */
export function OfficeLockedAction({ label, plan, className }: { label: string; plan: OfficeLockAudience; className?: string }) {
  return (
    <Link
      href={OFFICE_PLAN_PRICING_HREF}
      title={OFFICE_PLAN_LINK_AR}
      className={className ?? "flex items-center gap-1.5 rounded-xl border border-amber-400/30 px-3 py-2 text-xs font-semibold text-amber-600 transition-colors hover:bg-amber-400/10 dark:text-amber-400"}
    >
      {label}
      <OfficeLockChip plan={plan} />
    </Link>
  );
}
