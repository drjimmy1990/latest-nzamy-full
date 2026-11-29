"use client";

/**
 * HomeRedirectGuard — S79
 * إذا المستخدم لديه جلسة نشطة → يُحوَّل لداشبورده تلقائياً.
 * إذا لا → تُعرض الـ Landing Page الاعتيادية.
 *
 * A click on the navbar's logo or «الرئيسية» asks for the home page itself:
 * it marks the tab and the page stays (homeRedirect.ts). The old
 * `?noredirect=true` / `?public=true` addresses still do the same.
 */

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/hooks/useUser";
import { searchAsksPublicHome, shouldRedirectHome, takePublicHomeMark } from "./homeRedirect";

const DASHBOARD_MAP: Record<string, string> = {
  lawyer:     "/dashboard/lawyer",
  firm:       "/dashboard/firm",
  individual: "/dashboard/client",
  client:     "/dashboard/client",
  corporate:  "/dashboard/business",
  micro:      "/dashboard/micro",
  provider:   "/dashboard/provider",
  government: "/dashboard/government",
  ngo:        "/dashboard/ngo",
  admin:      "/dashboard/admin",
};

export default function HomeRedirectGuard() {
  const router = useRouter();
  const user   = useUser();
  // Read once per page view: the effect runs again when the session resolves,
  // and the click mark is removed on the first read.
  const askedPublic = useRef<boolean | null>(null);

  useEffect(() => {
    if (askedPublic.current === null) {
      let storage: Storage | null = null;
      try { storage = window.sessionStorage; } catch { storage = null; }
      const marked = takePublicHomeMark(storage);
      askedPublic.current = marked || searchAsksPublicHome(window.location.search);
    }
    if (shouldRedirectHome({ isLoggedIn: user.isLoggedIn, userType: user.userType, askedPublic: askedPublic.current })) {
      const dest = DASHBOARD_MAP[user.userType as string] ?? "/dashboard/lawyer";
      router.replace(dest);
    }
  }, [user.isLoggedIn, user.userType, router]);

  // renders nothing — purely side-effect
  return null;
}
