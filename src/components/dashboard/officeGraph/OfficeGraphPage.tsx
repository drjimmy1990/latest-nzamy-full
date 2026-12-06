"use client";

/**
 * The page shell shared by /dashboard/lawyer/graph and /dashboard/firm/graph
 * (N3.11). The firm route is also gated by FIRM_ROUTE_RULES
 * (src/constants/entityRouteAccess.ts: the roles that may open «قضايا المكتب»).
 *
 * ENH-15: two views behind one switch, «خريطة المكتب» (the automatic map) and
 * «مساحة التفكير الحر» (the lawyer's own space, `?view=space`). ONE view is
 * mounted at a time. The view lives in the URL so a link opens it; switching
 * uses router.replace, so it adds no history entry. useSearchParams needs the
 * Suspense boundary below on these static routes.
 */
import { Suspense, useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { TreeStructure } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import OfficeGraphView from "./OfficeGraphView";
import ThinkingSpace from "./ThinkingSpace";
import OfficeViewSwitch from "./OfficeViewSwitch";
import { OFFICE_VIEW_PARAM, officeViewFromParam, officeViewQuery, type OfficeView } from "./officeView";

export default function OfficeGraphPage({ base }: { base: "lawyer" | "firm" }) {
  const { isDark } = useTheme();
  return (
    <div className="mx-auto max-w-7xl space-y-5" dir="rtl">
      <h1 className={`flex items-center gap-2 text-2xl font-bold ${isDark ? "text-white" : "text-slate-800"}`}>
        <TreeStructure size={22} weight="duotone" className="text-[#C8A762]" />
        {base === "firm" ? "خريطة قضايا المكتب" : "خريطة القضايا"}
      </h1>
      <Suspense fallback={null}>
        <OfficeViews base={base} isDark={isDark} />
      </Suspense>
    </div>
  );
}

function OfficeViews({ base, isDark }: { base: "lawyer" | "firm"; isDark: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const view = officeViewFromParam(searchParams.get(OFFICE_VIEW_PARAM));
  const setView = useCallback(
    (v: OfficeView) => router.replace(`${pathname}${officeViewQuery(v)}`, { scroll: false }),
    [router, pathname],
  );
  return (
    <>
      <div className="-mt-3 space-y-3">
        <p className={`text-[13px] ${isDark ? "text-zinc-400" : "text-slate-500"}`}>
          {view === "map"
            ? "قضاياك وموكّلوك والأطراف الأخرى، مع العقود والاستشارات والجلسات القادمة والمهام والأتعاب المرتبطة بها، على خريطة واحدة. اضغط أي عنصر لإبراز ما يرتبط به وعرض تفاصيله، وانقر قضية مرتين لفتح خريطتها."
            : "لوحتك الخاصة للتفكير الحر: بطاقات تكتب فيها ما تشاء، وقضايا تضعها وتربط بينها كما تريد."}
        </p>
        <OfficeViewSwitch value={view} onChange={setView} isDark={isDark} />
      </div>
      {view === "map" ? <OfficeGraphView base={base} isDark={isDark} /> : <ThinkingSpace base={base} isDark={isDark} />}
    </>
  );
}
