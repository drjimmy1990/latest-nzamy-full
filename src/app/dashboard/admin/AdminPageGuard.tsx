"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CheckCircle, LockSimple, ShieldCheck } from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { adminHomeFor, adminPageAllowed } from "@/lib/auth/adminNavAccess";
import {
  MARKETING_CHECK_UNAVAILABLE_AR,
  MARKETING_CHECKLIST_INTRO_AR,
  MARKETING_CHECKLIST_TITLE_AR,
  marketingRequirementItem,
  type MarketingRequirement,
} from "@/lib/auth/marketingAccess";

/**
 * l16 (C33): the console's per-page staff-role guard. The nav already hides a
 * page from a role that may not use it (ADMIN_PAGE_ACTION); this stops the
 * same page from opening by its address. A role the browser could not read
 * (null) is let through, as in the nav: the server's requireStaff on every
 * admin API is the real rule, this guard only spares the screen.
 *
 * Outreach (2026-12-07): a role without `read` that has a page of its own
 * (marketing → /dashboard/admin/outreach, adminHomeFor) is sent there from
 * the console root instead of being refused, and the refusal's way back
 * points at that page too.
 *
 * Owner 2026-12-08 decision 4: a «تسويق» account's page opens only once its
 * sign-in rules are met (two-step sign-in, a mobile confirmed by WhatsApp, a
 * device within the limit — src/lib/auth/marketingAccess.ts). Until
 * /api/v1/auth/marketing-access says "clear" the page itself is not mounted
 * (its API calls would only collect 403 marketing_requirements); the
 * checklist says what is missing and links to the page that completes it.
 */

type MarketingState =
  | { kind: "loading" }
  | { kind: "clear" }
  | { kind: "missing"; missing: MarketingRequirement[] }
  | { kind: "unavailable" };

const KNOWN: ReadonlySet<string> = new Set(["two_factor", "two_factor_code", "phone", "device"]);

function useMarketingAccess(enabled: boolean): { marketing: MarketingState; retry: () => void } {
  const [marketing, setMarketing] = useState<MarketingState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setMarketing({ kind: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/v1/auth/marketing-access", { cache: "no-store" });
        const body = (await res.json().catch(() => null)) as
          | { applies?: unknown; ok?: unknown; missing?: unknown }
          | null;
        if (!live) return;
        if (!res.ok || !body) return setMarketing({ kind: "unavailable" });
        if (body.applies !== true || body.ok === true) return setMarketing({ kind: "clear" });
        const missing = Array.isArray(body.missing)
          ? body.missing.filter((m): m is MarketingRequirement => typeof m === "string" && KNOWN.has(m))
          : [];
        setMarketing(missing.length > 0 ? { kind: "missing", missing } : { kind: "unavailable" });
      } catch {
        if (live) setMarketing({ kind: "unavailable" });
      }
    })();
    return () => {
      live = false;
    };
  }, [enabled, attempt]);

  return { marketing, retry };
}

export default function AdminPageGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const { staffRole, staffAccess } = useUser();

  const allowed = adminPageAllowed(pathname, staffAccess);
  const home = adminHomeFor(staffAccess);
  const atRoot = (pathname.replace(/\/+$/, "") || "/") === "/dashboard/admin";
  const redirectTo = !allowed && atRoot && home !== null && home !== "/dashboard/admin" ? home : null;
  const isMarketing = staffRole === "marketing";
  const { marketing, retry } = useMarketingAccess(allowed && isMarketing);

  useEffect(() => {
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  if (allowed && isMarketing && marketing.kind !== "clear") {
    return <MarketingChecklist state={marketing} onRetry={retry} />;
  }

  if (allowed) return <>{children}</>;

  if (redirectTo) {
    return (
      <div className="mx-auto mt-16 max-w-md text-center text-[12px] text-zinc-400" dir="rtl">
        جارٍ فتح صفحتك في لوحة الإدارة…
      </div>
    );
  }

  return (
    <div className="mx-auto mt-16 max-w-md rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-6 text-center" dir="rtl">
      <LockSimple size={28} className="mx-auto mb-3 text-amber-400" />
      <h1 className="mb-2 text-[15px] font-bold text-white">هذه الصفحة ليست ضمن صلاحيات دورك</h1>
      <p className="mb-4 text-[12px] leading-6 text-zinc-400">
        يحدّد المشرف الرئيسي ما يراه كل عضو في فريق الإدارة. إن احتجت إليها فاطلب ذلك منه.
      </p>
      <Link href={home ?? "/dashboard/admin"} className="inline-block rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-[#C8A762]">
        العودة إلى لوحة الإدارة
      </Link>
    </div>
  );
}

function MarketingChecklist({ state, onRetry }: { state: MarketingState; onRetry: () => void }) {
  if (state.kind === "loading" || state.kind === "clear") {
    return (
      <div className="mx-auto mt-16 max-w-md text-center text-[12px] text-zinc-400" dir="rtl">
        جارٍ التحقق من متطلبات حسابك…
      </div>
    );
  }

  if (state.kind === "unavailable") {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-6 text-center" dir="rtl">
        <p className="mb-4 text-[12px] leading-6 text-zinc-300">{MARKETING_CHECK_UNAVAILABLE_AR}</p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-block rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-[#C8A762]"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-16 max-w-lg rounded-2xl border border-white/[0.06] bg-zinc-900/60 p-6" dir="rtl">
      <ShieldCheck size={28} className="mx-auto mb-3 text-amber-400" />
      <h1 className="mb-2 text-center text-[15px] font-bold text-white">{MARKETING_CHECKLIST_TITLE_AR}</h1>
      <p className="mb-4 text-center text-[12px] leading-6 text-zinc-400">{MARKETING_CHECKLIST_INTRO_AR}</p>
      <ol className="space-y-3">
        {state.missing.map((req) => {
          const item = marketingRequirementItem(req);
          return (
            <li key={req} className="rounded-xl border border-white/[0.06] bg-zinc-950/40 p-4">
              <div className="mb-1 flex items-center gap-2 text-[13px] font-bold text-white">
                <CheckCircle size={16} className="shrink-0 text-zinc-500" />
                {item.label}
              </div>
              <p className="mb-3 text-[12px] leading-6 text-zinc-400">{item.hint}</p>
              <a
                href={item.href}
                className="inline-block rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-[#C8A762]"
              >
                {item.action}
              </a>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
