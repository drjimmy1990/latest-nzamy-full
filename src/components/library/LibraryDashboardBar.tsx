"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Books } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { dashboardPathFor } from "@/lib/auth/userTypes";
import { DASHBOARD_BAR_TOP_CSS, dashboardBarPlacement } from "./libraryDashboardBarPlacement";

/**
 * N02-8 (owner package 13 Nov): a lawyer or a firm member who opens the
 * library from his dashboard had no way back except the browser's button.
 * A slim bar above the library pages links back to his own dashboard.
 *
 * N02-9 / P1-11: the same bar carries «مكتبتي» (/laws/my — folders, notes,
 * reading history, subscription, devices) for EVERY signed-in account; the
 * dashboard link stays lawyer/firm only. Guests see nothing.
 *
 * Owner 1–2 Dec, item ١٩.١: the bar sat at the top of the page, under the
 * fixed navbar, so «مكتبتي» could not be clicked. It is now laid right under
 * the navbar, inside the room every navbar page already keeps at its top
 * (libraryDashboardBarPlacement.ts), so no page gets a second gap; a page
 * with no navbar (/laws/subscribe) keeps it in the flow at the top.
 */
export default function LibraryDashboardBar() {
  const user = useUser();
  const pathname = usePathname();
  if (user.loading || !user.isLoggedIn) return null;
  const dashboardHref =
    user.userType === "lawyer" || user.userType === "firm" ? dashboardPathFor(user.userType) : null;
  const onMyLibrary = pathname === "/laws/my";
  const links = (
    <>
      {dashboardHref ? (
        <Link
          href={dashboardHref}
          className="inline-flex items-center gap-1.5 text-[12px] font-bold text-white/90 hover:text-white"
        >
          <ArrowRight size={13} weight="bold" aria-hidden />
          العودة إلى لوحة التحكم
        </Link>
      ) : <span />}
      <Link
        href="/laws/my"
        aria-current={onMyLibrary ? "page" : undefined}
        className={`inline-flex items-center gap-1.5 text-[12px] font-bold hover:text-white ${onMyLibrary ? "text-[#C8A762]" : "text-white/90"}`}
      >
        <Books size={13} weight="fill" aria-hidden />
        مكتبتي
      </Link>
    </>
  );
  if (dashboardBarPlacement(pathname) === "inline") {
    return (
      <div dir="rtl" data-testid="library-dashboard-bar" className="border-b border-[#C8A762]/20 bg-[#0B3D2E] text-white">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-1.5">{links}</div>
      </div>
    );
  }
  // No height in the flow: the page's own top room (pt-32) holds it, under the
  // navbar (z-50, so its menus still open over the bar).
  return (
    <div dir="rtl" data-testid="library-dashboard-bar" className="relative z-40 h-0">
      <div className="absolute inset-x-0" style={{ top: DASHBOARD_BAR_TOP_CSS }}>
        <div className="mx-auto max-w-[1400px] px-4">
          <div className="flex h-7 items-center justify-between gap-3 rounded-xl border border-[#C8A762]/20 bg-[#0B3D2E] px-4 text-white shadow-sm">
            {links}
          </div>
        </div>
      </div>
    </div>
  );
}
