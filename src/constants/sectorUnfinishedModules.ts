/**
 * LIVE-F07 (owner package 2026-10-30) — the plain list of what is NOT finished
 * on each sector dashboard (firm, government, NGO, micro business).
 *
 * The dashboards used to open with a "readiness" panel: «جاهزية …» titles,
 * "Backend-ready" / "Beta local" badges, metrics read from the browser's
 * admin-settings copy (seats, points, volunteers, board seats, a requirements
 * score), a points-spend bar, and chips coloured by labels that were not
 * reliable (real modules marked unfinished and the reverse). The owner's live
 * test read that as a readiness claim. This list replaces it.
 *
 * Every entry was checked against the page source on 2026-10-30: a module is
 * listed here only when its screen makes no API call (fixed figures, nothing
 * saved) or renders the honest «قريباً» gate. Real modules are NOT listed —
 * e.g. the micro business's requests, contracts and wallet (the wallet page
 * re-exports the client wallet, which reads wallet_transactions), the firm's
 * cases, clients, team and notes, and the legal library.
 *
 * The same list drives two surfaces: the panel at the top of each sector home
 * (UnfinishedModulesPanel) and the banner on each module's own page
 * (UnfinishedModuleNote, looked up by `hrefs`). When a module is built,
 * delete its line here and its banner in the same commit.
 *
 * Kept import-free so `node --test` can load it.
 */

export type UnfinishedSector = "firm" | "government" | "ngo" | "micro";

export interface UnfinishedModule {
  /** The module's name as the sidebar shows it. */
  name: string;
  /** What is missing, said plainly. */
  state: string;
  /**
   * The module's own dashboard routes. Each one either renders the honest
   * «قريباً» gate or carries <UnfinishedModuleNote href=…> (pinned by
   * ownerPackage20261030.wiring.test.ts). Empty when there is no page yet.
   */
  hrefs: string[];
}

export interface SectorUnfinishedCopy {
  title: string;
  intro: string;
  modules: UnfinishedModule[];
}

export const SECTOR_UNFINISHED: Record<UnfinishedSector, SectorUnfinishedCopy> = {
  firm: {
    title: "وحدات لم تكتمل بعد في لوحة المكتب",
    intro: "القضايا والعملاء والفريق والملاحظات والمكتبة القانونية تعمل على بيانات مكتبك الفعلية. الوحدات التالية لم تكتمل، فلا تعتمد عليها في عمل حقيقي:",
    modules: [
      { name: "محفظة نقاط المكتب", state: "غير مكتملة — لا رصيد ولا خصم فعلي.", hrefs: ["/dashboard/firm/wallet"] },
      // l26 (owner B6): «لوحة الإيرادات» left this list — /dashboard/firm/finance
      // shows the points card and the time / trust / expense ledger, all live.
      { name: "الحوكمة والأسوار الصينية والتحقق من العملاء (KYC)", state: "غير مكتملة — لا سجل تدقيق ولا حجب فعلي.", hrefs: ["/dashboard/firm/governance", "/dashboard/firm/compliance/walls", "/dashboard/firm/compliance/kyc"] },
      { name: "الأقسام والفروع", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/firm/departments", "/dashboard/firm/branches"] },
      { name: "التحليلات والتقارير", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/firm/analytics"] },
      { name: "بوابة العميل والغرف المشتركة", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/firm/client-portal", "/dashboard/firm/shared-rooms"] },
      // l24 (owner ١٧): /dashboard/firm/marketplace left this row — its open-requests
      // list is live (owner ٢٣٨); only the lawyer-to-lawyer market stays parked.
      { name: "سوق الإسناد بين المحامين والإعارات والإحالات والمستشارون", state: "غير متاحة بعد — لا نشر ولا استقبال ولا تعاقد.", hrefs: ["/dashboard/firm/secondment/new", "/dashboard/firm/referrals", "/dashboard/firm/of-counsel"] },
    ],
  },
  government: {
    title: "وحدات لم تكتمل بعد في لوحة الجهة الحكومية",
    intro: "الوحدات التالية لم تكتمل، فلا تعتمد عليها في عمل حقيقي:",
    modules: [
      { name: "القضايا", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/government/cases"] },
      { name: "الامتثال", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/government/compliance"] },
      { name: "العقود", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/government/contracts"] },
      { name: "المستشارون الخارجيون", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/government/external-counsel"] },
      { name: "التقارير المؤسسية", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/government/reports"] },
      { name: "الأدوار التفصيلية والدخول الموحّد (SSO)", state: "غير مكتملة.", hrefs: [] },
    ],
  },
  ngo: {
    title: "وحدات لم تكتمل بعد في لوحة الجمعية",
    intro: "الوحدات التالية لم تكتمل، فلا تعتمد عليها في عمل حقيقي:",
    modules: [
      { name: "التبرعات", state: "غير مربوطة — لا يُسجَّل تبرع ولا يُستقبل.", hrefs: [] },
      { name: "المتطوعون", state: "لا يُحفظ المتطوع بعد — النموذج يتحقق من صيغة البيانات فقط.", hrefs: ["/dashboard/ngo/volunteers"] },
      { name: "البرامج", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/ngo/programs"] },
      { name: "العقود", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/ngo/contracts"] },
      { name: "المالية", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/ngo/finance"] },
      // Profile review E-09: the governance checker is marked «قريباً» on that page.
      { name: "الامتثال والحوكمة", state: "لا يُحفظ أي تقييم، ولا تُقرأ حالة امتثال جمعيتك.", hrefs: ["/dashboard/ngo/compliance"] },
      { name: "التقارير الدورية", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/ngo/reports"] },
      { name: "الأوقاف ومجلس الإدارة", state: "قريباً.", hrefs: ["/dashboard/ngo/awqaf", "/dashboard/ngo/board"] },
    ],
  },
  micro: {
    title: "وحدات لم تكتمل بعد في لوحة المنشأة",
    intro: "طلباتك وعقودك ومحفظتك تعمل على بياناتك الفعلية. الوحدات التالية لم تكتمل، فلا تعتمد عليها في عمل حقيقي:",
    modules: [
      { name: "الاشتراطات والرخص", state: "لا تُقرأ حالة اشتراطاتك من أي جهة — لا تنبيه بانتهاء رخصة.", hrefs: ["/dashboard/micro/requirements"] },
      { name: "المستندات", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/micro/documents"] },
      { name: "القضايا", state: "قريباً — لا تُعرض بيانات حتى تُربط ببياناتك الفعلية.", hrefs: ["/dashboard/micro/cases"] },
      { name: "سوق المهنيين", state: "غير متاح بعد.", hrefs: [] },
    ],
  },
};

/** Shown only in demo mode, where the home pages still draw fixed figures. */
export const DEMO_SAMPLES_NOTE =
  "وضع العرض: الأرقام والقوائم في هذه الصفحة أمثلة ثابتة وليست بياناتك.";

/** The note a production home page shows where it used to draw fixed figures. */
export const NOT_FROM_YOUR_RECORDS_NOTE =
  "لا تُعرض هنا أرقام بعد — هذه الوحدة لا تقرأ من سجلاتك حتى الآن.";

/** The second sentence of the banner on an unfinished module's own page. */
export const MODULE_PAGE_NOTE =
  "لا تعتمد على هذه الصفحة في عمل حقيقي: ما يظهر فيها أمثلة ثابتة وليست بياناتك، ولا يُحفظ ما تدخله.";

/** Words a readiness claim is made of; the copy above must not use them. */
export const READINESS_CLAIM_WORDS = [
  "جاهزية",
  "جاهز",
  "Backend-ready",
  "Beta",
  "متوافق",
  "دائماً في أمان",
  "تحديث فوري",
  "موثّقة",
  "الموثقة",
] as const;

export function unfinishedModulesFor(sector: UnfinishedSector): SectorUnfinishedCopy {
  return SECTOR_UNFINISHED[sector];
}

/** The unfinished module whose page is `href`, or null when it is not listed. */
export function unfinishedModuleAt(href: string): UnfinishedModule | null {
  for (const copy of Object.values(SECTOR_UNFINISHED)) {
    const hit = copy.modules.find((m) => m.hrefs.includes(href));
    if (hit) return hit;
  }
  return null;
}
