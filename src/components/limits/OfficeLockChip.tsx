/**
 * OfficeLockChip — 🔒 and the plan that opens a paid office tool, the same
 * chip the sidebar draws beside a locked row (navigation.officeLock.ts,
 * owner ق٢٦-١). Used where a link, button or menu item leads into a page
 * that OfficePlanGuard locks on the free side (profile audit 2026-12-10,
 * A-07 / A-11 / A-12). Render it only when useOfficeGateFor(...).locked.
 */

import { OFFICE_LOCK_BADGE_AR, type OfficeLockAudience } from "@/constants/navigation.officeLock";

/** Whose plan the chip names: a lawyer's own «إدارة المكتب», otherwise the firm plans. */
export function officeLockAudienceOf(userType: string | null | undefined, scope: "lawyer" | "firm" = "lawyer"): OfficeLockAudience {
  return scope === "lawyer" && userType === "lawyer" ? "lawyer" : "firm";
}

export function OfficeLockChip({ audience, className = "" }: { audience: OfficeLockAudience; className?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/20 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-500 ${className}`}>
      <span aria-hidden="true">🔒</span>
      {OFFICE_LOCK_BADGE_AR[audience]}
    </span>
  );
}

export default OfficeLockChip;
