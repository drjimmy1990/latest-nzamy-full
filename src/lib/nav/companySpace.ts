/**
 * companySpace.ts — owner v9 (16 Dec 2026), rule ح١٧: «لوحة عضو الشركة: يبدأ
 * بلوحة الشركة مع فصل واضح للانتقال للمساحة الشخصية إن وُجدت».
 *
 * The two links an ACTIVE company member sees at the top of the menu: the
 * company's dashboard and his own space. Links only: each page keeps its own
 * guard and the server keeps reading the real role and membership. Pure
 * (relative imports only), so `node --test` loads it.
 */
import { BUSINESS_DASHBOARD_PATH, FIRM_DASHBOARD_PATH } from "../auth/firmLanding.ts";

export interface SpaceOption {
  href: string;
  label: string;
  current: boolean;
}

/** Empty when there is nothing to switch to: no company membership, or an account that has no space of its own. */
export function companySpaceOptions(i: {
  sessionUserType: string | null | undefined;
  isCompanyMember: boolean;
  isFirmMember: boolean;
  /** The type whose menu is drawn (resolveNavUserType). */
  menuUserType: string | null | undefined;
}): SpaceOption[] {
  if (!i.isCompanyMember) return [];
  // A lawyer who also works in a firm lands on the firm's dashboard (firmLanding.ts).
  const own =
    i.isFirmMember && (i.sessionUserType === "lawyer" || i.sessionUserType === "individual")
      ? { href: FIRM_DASHBOARD_PATH, label: "لوحة المكتب" }
      : i.sessionUserType === "lawyer"
        ? { href: "/dashboard/lawyer", label: "مساحتي الشخصية" }
        : i.sessionUserType === "individual"
          ? { href: "/dashboard/client", label: "مساحتي الشخصية" }
          : null;
  if (!own) return [];
  const inCompany = i.menuUserType === "corporate";
  return [
    { href: BUSINESS_DASHBOARD_PATH, label: "لوحة الشركة", current: inCompany },
    { ...own, current: !inCompany },
  ];
}
