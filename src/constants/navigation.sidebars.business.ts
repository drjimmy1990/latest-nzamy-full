import type { SidebarGroup } from "./navigation.types";

// ── Corporate Sidebar (شركة) ──────────────────────────────────────
//
// 2026-08-26 — the owner's consolidated ruling §3أ. Every entry removed below
// linked to a screen that renders invented data: hardcoded arrays of cases,
// departments, employees, invoices and "reports" that belong to no real company,
// or an "AI tool" whose only asynchronous work is a setTimeout followed by a
// canned answer. His reason, in his words: a paying company opening the
// dashboard and seeing cases that are not its own is worse than an empty screen.
//
// The pages themselves are NOT deleted — they stay in the tree for the wave that
// builds each one for real. Only the links are gone, plus a guard in
// src/app/dashboard/business/layout.tsx so a bookmarked URL does not walk past
// the hidden link straight back into the fabricated screen.
//
// Removed, with the evidence (file:line of the invented data):
//   إدارة القضايا          → (was constants/businessCasesData.ts MOCK_CASES — file deleted 2026-09-03; the page now reads the account's own service_requests, still hidden here pending the owner's build-or-delete call)
//   الدوائر والإيميلات    → business/circuits-emails/page.tsx:25   INITIAL_CIRCUITS
//   الأقسام               → business/departments/page.tsx:43       MOCK_DEPTS
//   إدارة الفريق           → business/team/page.tsx:72             MEMBERS (+ a fake invite link, :141)
//                              — RE-ADDED 2026-09-20, see the note below
//   لوحة المهام            → business/kanban/page.tsx:67           MOCK_CARDS
//   عقود الموظفين         → business/employee-contracts/page.tsx:34  CONTRACTS
//   التقارير               → business/reports/page.tsx:14          DEPT_REPORTS / MONTHLY_TREND
//   باقتنا                 → business/wallet/page.tsx:12,21,28     invented plan, usage log and two PAID invoices
//   الفحص القانوني ٣٦٠°    → constants/healthCheckData.ts:16,42   MOCK_FILES / MOCK_FINDINGS
//   الحوكمة + الموافقات     → business/governance/page.tsx:33      MOCK_RULES
//   مراجعات الإدارات       → business/reviews/page.tsx:48         MOCK_DOCS
//   إرسال للمراجعة         → business/reviews/new/page.tsx:14     writes to localStorage, never to service_requests
//   المستشار المنتدب        → business/seconded-counsel/page.tsx:16,41  COUNSEL / TASKS
//   طلباتي في السوق        → components/marketplace/MyMarketplaceDashboardData  MY_REQUESTS
//   تصفح السوق / انشر طلباً → the marketplace is not part of the manual-fulfilment model
//   the 11 «أدوات AI للشركات»  → ai/corp/advisor:70, ai/corp/hr:67,
//                                 ai/corp/deal-intel:88, ai/corp/corpmind:246 — setTimeout, then a canned answer
//
// Kept because each one resolves to something that is really there today:
// the overview shell, the blog, notifications and settings.
//
// RE-ADDED 2026-08-27 — «اطلب خدمة جديدة» / «طلباتي» / «استشاراتي».
// These three point at /dashboard/client/*, and that is not an oversight: the
// owner ruled (س٢, 26 August) that «الشركة تستخدم نفس النموذج ذي الثلاث خطوات»
// — a company files through the SAME three-step form, not a second one built
// beside it. The reason they were withheld was that ROUTE_ACCESS refused a
// corporate account that prefix; src/lib/auth/routeAccess.ts now lists the
// three intake subtrees for `individual` AND `corporate`, and nothing else
// under /dashboard/client moved.
//
// A corporate account keeps THIS sidebar on those pages — SharedSidebar picks
// by profiles.user_type, not by pathname (navigation.sidebars.ts:420) — so a
// company ordering a service never sees an individual's menu.
//
// labelEn "My Orders", deliberately NOT "My Requests": CORP_ROLE_ALLOWED_ITEMS
// (navigation.sidebars.ts) filters by labelEn, and "My Requests" is already
// spent on «طلباتي في السوق», the marketplace section. Reusing it would hand
// four roles a link the ruling withheld from them.
//
// NOT re-added, and still somebody else's file — see the cluster report:
//   «باقتنا والاشتراك»          — no destination that is not fabricated.
//
// «خزنة وثائق الشركة» came BACK on 26 August (owner item ٨): the reason it was
// withheld — «no route exists yet» — stopped being true when
// /dashboard/business/documents was built. Re-adding the link is all that is
// needed to re-open the route, because VISIBLE_BUSINESS_ROUTES below is
// derived from this array rather than maintained beside it.
//
// «إدارة الفريق» came BACK on 2026-09-20 (WP-6 B-5/B-6, owner decision Q7) for
// the same reason and only for it: the page no longer renders MEMBERS — four
// invented people and a fake `https://nezamy.sa/invite/x7k2m9p` link — it
// reads and writes `public.business_members` through /api/v1/business/members.
// The route re-opens simply by being listed here; nothing else is needed, and
// nothing else was re-added. labelEn "Team" is in CORP_ROLE_ALLOWED_ITEMS
// (navigation.sidebars.ts) for `owner`, `legal_manager` and `hr_manager` — the
// roles BUSINESS_ROUTE_RULES admits to the roster and RLS lets read it
// (public.business_roster_reader, 20261129_10; legal_manager added by profile
// review D-05). Only the owner changes it, and the page hides its write
// controls on the server's own `canManage`.
//
// OWNER DECISION ٥ (answers of 2026-10-06, built 2026-10-17): «تفعيل الأقسام
// الأساسية الخمسة أولاً (العقود، القضايا، المواعيد، التفويض، والفريق) وإبقاء
// البقية قيد التطوير». The five are the «إدارة المنشأة» group below, each on
// real data:
//   القضايا   — the company's service_requests (own + business_id rows, 20260914)
//   العقود    — public.contracts linked to this account (GET /api/v1/client/contracts)
//   المواعيد  — upcoming client-visible hearings on the company's cases + the
//               caller's scheduled consultations (GET /api/v1/client/appointments)
//   التفويض   — public.business_delegations (20261017_30)
//   إدارة الفريق — public.business_members
// «بيانات المنشأة» sits beside them (owner decision ٣٦). Every other
// /dashboard/business section stays unlinked and renders «قيد التطوير»
// (DashboardComingSoon) through the layout guard.
export const CORPORATE_SIDEBAR: SidebarGroup[] = [
  {
    items: [
      { label: "لوحة التحكم", labelEn: "Dashboard", href: "/dashboard/business", icon: "SquaresFour" },
      // Owner item ٨ — «ارفع وثائق المنشأة مرة واحدة وأرفقها بنقرة».
      { label: "خزنة وثائق الشركة", labelEn: "Company Documents", href: "/dashboard/business/documents", icon: "FolderOpen" },
    ],
  },
  {
    title: "إدارة الشركة", titleEn: "Company",
    items: [
      { label: "القضايا", labelEn: "All Cases", href: "/dashboard/business/cases", icon: "Gavel" },
      { label: "العقود", labelEn: "Company Contracts", href: "/dashboard/business/contracts", icon: "FileText" },
      { label: "المواعيد", labelEn: "Appointments", href: "/dashboard/business/hearings", icon: "CalendarCheck" },
      // Owner decisions ٣٦ + ٥ «التفويض»: public.business_delegations
      // (20261017_30) through /api/v1/business/delegations.
      { label: "التفويض", labelEn: "Delegations", href: "/dashboard/business/delegations", icon: "Key" },
      // WP-6 B-5/B-6 — a real roster over public.business_members.
      { label: "إدارة الفريق", labelEn: "Team", href: "/dashboard/business/team", icon: "UsersThree" },
      { label: "مقاعد المكتبة", labelEn: "Library Seats", href: "/dashboard/business/library-seats", icon: "BookOpen" }, // release 30 (track B)
      // Owner decision ٣٦ (2026-10-17): the company data, edited by the owner or
      // a delegate registered in «التفويض» — for ANY account type that belongs
      // to the company (/api/v1/business/profile).
      { label: "بيانات الشركة", labelEn: "Company Data", href: "/dashboard/business/company", icon: "Buildings" },
    ],
  },
  {
    title: "الخدمات القانونية", titleEn: "Legal Services",
    items: [
      { label: "اطلب خدمة جديدة", labelEn: "Request a Service", href: "/dashboard/client/services",     icon: "Plus", badge: "ابدأ هنا" },
      { label: "طلباتي",          labelEn: "My Orders",         href: "/dashboard/client/requests",     icon: "ListChecks" },
      { label: "استشاراتي",       labelEn: "Consultations",     href: "/dashboard/client/consultation", icon: "ChatDots" },
    ],
  },
  // l28 item D (owner ٩): «استوديو العقود» — the business's one contract row under
  // the heading the hub uses.
  {
    title: "استوديو العقود", titleEn: "Contract Studio",
    items: [
      // Owner ١٢٣ (batch l12): the business's «صائغ العقود المبسّط»; «قيد التفعيل» until the tool is live (liveToolId).
      { label: "صائغ العقود المبسّط", labelEn: "Simple Contract Drafter", href: "/ai/simple-contract", icon: "PencilSimple", badge: "قيد التفعيل", liveToolId: "simple-contract" },
    ],
  },
  // Owner v9 (16 Dec 2026), rule ح١٢: an administrative or commercial letter; hidden until the tool runs for the account.
  {
    title: "المراسلات", titleEn: "Correspondence",
    items: [
      { label: "خطاب رسمي", labelEn: "Official Letter", href: "/ai/business-letter", icon: "Envelope", badge: "قيد التفعيل", liveToolId: "business-letter" },
    ],
  },
  {
    items: [
      // The divider sits on الإشعارات, not on the blog: CORP_ROLE_ALLOWED_ITEMS
      // (navigation.sidebars.ts:281) withholds "Legal Blog" from five of the nine
      // business roles, and a separator attached to a filtered-out item vanishes
      // with it. الإشعارات is in all nine lists.
      { label: "الإشعارات", labelEn: "Notifications", href: "/notifications", icon: "Bell", divider: true },
      { label: "المدونة القانونية", labelEn: "Legal Blog", href: "/blog", icon: "Article" },
      { label: "الإعدادات",  labelEn: "Settings",      href: "/settings",      icon: "GearSix" },
    ],
  },
];

// ── Micro Sidebar (منشأة صغيرة) ───────────────────────────────────────────────
export const MICRO_SIDEBAR: SidebarGroup[] = [
  {
    items: [
      { label: "لوحة التحكم", labelEn: "Dashboard", href: "/dashboard/micro", icon: "SquaresFour" },
    ],
  },
  // Owner ٢٣٨ (l18 review): the market in every role's menu — a small business
  // orders through the shared intake (routeAccess CLIENT_INTAKE_PREFIXES,
  // E-108), which works while the beta switch redirects /marketplace.
  {
    title: "سوق الخدمات", titleEn: "Services Market",
    items: [
      { label: "اطلب خدمة", labelEn: "Request a Service", href: "/dashboard/client/services", icon: "Storefront" },
      { label: "طلباتي",    labelEn: "My Requests",       href: "/dashboard/client/requests", icon: "ListChecks" },
    ],
  },
  // l28 item D (owner ٩): «استوديو العقود» — the small business's one contract row
  // under the heading the hub uses.
  {
    title: "استوديو العقود", titleEn: "Contract Studio",
    items: [
      // l27 (owner q٦٤): the small business has «صائغ العقود المبسّط» like the individual; «قيد التفعيل» until the tool is live (liveToolId).
      { label: "صائغ العقود المبسّط", labelEn: "Simple Contract Drafter", href: "/ai/simple-contract", icon: "PencilSimple", badge: "قيد التفعيل", liveToolId: "simple-contract" },
    ],
  },
  // Owner v9 (16 Dec 2026), rule ح١٢: an administrative or commercial letter; hidden until the tool runs for the account.
  {
    title: "المراسلات", titleEn: "Correspondence",
    items: [
      { label: "خطاب رسمي", labelEn: "Official Letter", href: "/ai/business-letter", icon: "Envelope", badge: "قيد التفعيل", liveToolId: "business-letter" },
    ],
  },
  {
    title: "اشتراطات نشاطي", titleEn: "Business Requirements",
    items: [
      { label: "اشتراطات البلدية",   labelEn: "Municipality",  href: "/dashboard/micro/requirements/municipality", icon: "Buildings", gateKey: "micro-requirements", badge: "قريباً" },
      { label: "الزكاة والضريبة",   labelEn: "Zakat & Tax",   href: "/dashboard/micro/requirements/zakat",        icon: "Percent", gateKey: "micro-requirements", badge: "قريباً" },
      { label: "التأمينات الاجتماعية",labelEn: "GOSI",         href: "/dashboard/micro/requirements/gosi",         icon: "ShieldStar", gateKey: "micro-requirements", badge: "قريباً" },
      { label: "نظام العمل",          labelEn: "Labor Law",    href: "/dashboard/micro/requirements/labor",        icon: "Briefcase", gateKey: "micro-requirements", badge: "قريباً" },
      { label: "الرخص والتصاريح",    labelEn: "Licenses",     href: "/dashboard/micro/requirements/licenses",     icon: "Stamp", gateKey: "micro-requirements", badge: "قريباً" },
    ],
  },
  {
    title: "مستنداتي", titleEn: "My Documents",
    items: [
      { label: "عقودي",     labelEn: "My Contracts", href: "/dashboard/micro/contracts", icon: "FileText", gateKey: "micro-contracts" },
      { label: "مستنداتي",  labelEn: "Documents",    href: "/dashboard/micro/documents", icon: "FolderOpen", gateKey: "micro-documents", badge: "قريباً" },
    ],
  },
  {
    title: "المساعد الذكي", titleEn: "AI Assistant",
    collapsible: true,
    defaultOpen: true,
    items: [
      { label: "مساعد المنشآت",   labelEn: "Business Assistant", href: "/ai/micro",   icon: "Robot", gateKey: "micro-ai", badge: "قريباً" },
      { label: "المستشار القانوني",labelEn: "Legal Advisor",      href: "/ai/consult", icon: "ChatCircle", gateKey: "micro-ai", badge: "قريباً" },
      { label: "فاحص المستندات",  labelEn: "Doc Analyzer",       href: "/ai/analyze?source=labor", icon: "Scan", gateKey: "micro-ai", badge: "قريباً" },
    ],
  },
  {
    items: [
      { label: "الإشعارات", labelEn: "Notifications", href: "/notifications", icon: "Bell",    divider: true },
      { label: "الإعدادات",  labelEn: "Settings",      href: "/settings",      icon: "GearSix" },
    ],
  },
];

// ── Provider Sidebar (مقدم خدمة) ─────────────────────────────────────────────
export const PROVIDER_SIDEBAR: SidebarGroup[] = [
  {
    items: [
      { label: "لوحة التحكم",    labelEn: "Dashboard",  href: "/dashboard/provider",          icon: "SquaresFour" },
    ],
  },
  {
    title: "السوق والطلبات", titleEn: "Market & Requests",
    items: [
      // Owner v9 (16 Dec 2026), rule ح١٨: what customers gave him, apart from what he ordered himself.
      { label: "طلبات العملاء",  labelEn: "Customer Requests", href: "/dashboard/provider/requests",  icon: "Storefront" },
      { label: "طلباتي",         labelEn: "My Orders",         href: "/dashboard/provider/my-orders", icon: "ListChecks" },
      // «روابطي الترويجية» is gone for good (owner items ١٣٤ + ١٣٥ — the second
      // copy of the same screen). القاعدة ٣٨ forbids advertising a discount on
      // legal work, so this is a regulatory deletion with nothing to restore.
      // The page was worse than the lawyer’s «قريباً» template: it generated
      // live discount links off a mock promo row and reported invented click
      // and conversion figures for them. /dashboard/provider/promotions now
      // redirects permanently to «الملف المهني» above (next.config.ts).
      { label: "المواعيد",        labelEn: "Calendar",       href: "/dashboard/provider/calendar", icon: "CalendarCheck", badge: "قريباً" },
    ],
  },
  {
    title: "ملفي المهني", titleEn: "My Profile",
    items: [
      { label: "الملف المهني",    labelEn: "Profile",    href: "/dashboard/provider/profile",  icon: "UserCircle", badge: "قريباً" },
      { label: "الأرباح",         labelEn: "Earnings",   href: "/dashboard/provider/earnings", icon: "Money", badge: "قريباً" },
      { label: "التقييمات",       labelEn: "Reviews",    href: "/dashboard/provider/reviews",  icon: "Star", badge: "قريباً" },
    ],
  },
  {
    // Profile review E-03: each row is an order the Nezamy team drafts (a
    // specialist /ai/draft mode); «مذكرة رد» is the court memo type it opens.
    title: "طلبات الصياغة", titleEn: "Drafting Requests",
    collapsible: true,
    defaultOpen: false,
    items: [
      { label: "صياغة تقرير",  labelEn: "Draft Report",  href: "/ai/draft?mode=report",   icon: "FileArrowUp" },
      { label: "صياغة محضر",   labelEn: "Draft Minutes", href: "/ai/draft?mode=minutes",  icon: "Note" },
      { label: "مذكرة رد",      labelEn: "Reply Memo",    href: "/ai/draft?mode=reply",    icon: "ChatDots" },
    ],
  },
  {
    items: [
      { label: "الإشعارات", labelEn: "Notifications", href: "/notifications", icon: "Bell",    divider: true },
      { label: "الإعدادات",  labelEn: "Settings",      href: "/settings",      icon: "GearSix" },
    ],
  },
];

// ── Government Sidebar (جهة حكومية) — ديناميكي حسب الدور ───────────────────
export const GOVERNMENT_SIDEBAR: SidebarGroup[] = [
  {
    items: [
      { label: "لوحة التحكم",        labelEn: "Dashboard",     href: "/dashboard/government",                 icon: "SquaresFour" },
      // The owner's account has no professional role, and the section below is
      // drawn by that role: his team and his library seats are here.
      { label: "الفريق",             labelEn: "Team",          href: "/dashboard/government/team",            icon: "UsersThree" }, // B 5.7 (owner v10, 19 Dec 2026)
      { label: "مقاعد المكتبة",      labelEn: "Library Seats", href: "/dashboard/government/library-seats",   icon: "BookOpen" }, // release 30 (track B)
    ],
  },
  {
    title: "الإدارة القانونية", titleEn: "Legal Management",
    items: [
      { label: "القضايا والنزاعات", labelEn: "Cases",        href: "/dashboard/government/cases",           icon: "Gavel", gateKey: "gov-ai", badge: "قريباً" },
      { label: "العقود والاتفاقيات", labelEn: "Contracts",   href: "/dashboard/government/contracts",       icon: "FileText", gateKey: "gov-contracts", badge: "قريباً" },
      { label: "الامتثال القانوني", labelEn: "Compliance",   href: "/dashboard/government/compliance",      icon: "ShieldCheck", gateKey: "gov-compliance", badge: "قريباً" },
      { label: "المستشارون الخارجيون", labelEn: "Counsel",   href: "/dashboard/government/external-counsel", icon: "UserCircle", gateKey: "gov-counsel", badge: "قريباً" },
      { label: "التقارير",          labelEn: "Reports",      href: "/dashboard/government/reports",         icon: "ChartBar", gateKey: "gov-reports", badge: "قريباً" },
    ],
  },
  {
    title: "أدوات القاضي", titleEn: "Judge Tools",
    items: [
      { label: "مُرجّح الأحكام",    labelEn: "Judgment Weigher",      href: "/ai/gov/judgment-weigher",      icon: "Gavel", badge: "قريباً", gateKey: "gov-judiciary" },
      { label: "باحث المبادئ",      labelEn: "Judicial Search",        href: "/ai/gov/judicial-search",       icon: "MagnifyingGlass", badge: "قريباً", gateKey: "gov-judiciary" },
      { label: "صائغ الأحكام",      labelEn: "Judgment Drafter",       href: "/ai/gov/judgment-drafter",      icon: "PencilSimple", badge: "قريباً", gateKey: "gov-judiciary" },
      { label: "صائغ المنطوق",      labelEn: "Verdict Drafter",        href: "/ai/gov/verdict-drafter",       icon: "Gavel", badge: "قريباً", gateKey: "gov-judiciary" },
      { label: "محلل الاختصاص",     labelEn: "Jurisdiction Analyzer",  href: "/ai/gov/jurisdiction-analyzer", icon: "TreeStructure", badge: "قريباً", gateKey: "gov-judiciary" },
    ],
  },
  {
    title: "أدوات النيابة", titleEn: "Prosecutor Tools",
    items: [
      { label: "صائغ لائحة الاتهام", labelEn: "Indictment Drafter",   href: "/ai/gov/indictment-drafter",    icon: "FileWarning", badge: "قريباً", gateKey: "gov-prosecution" },
      { label: "محلل الأدلة",         labelEn: "Evidence Analyzer",    href: "/ai/gov/evidence-analyzer",     icon: "Fingerprint", badge: "قريباً", gateKey: "gov-prosecution" },
      { label: "نماذج التحقيق",       labelEn: "Investigation Forms",  href: "/ai/gov/investigation-forms",   icon: "ClipboardText", badge: "قريباً", gateKey: "gov-investigation" },
      { label: "مراجع الضمانات",      labelEn: "Guarantees Checker",   href: "/ai/gov/guarantees-checker",    icon: "ShieldCheck", badge: "قريباً", gateKey: "gov-investigation" },
      { label: "حاسبة المواعيد",      labelEn: "Deadline Calculator",  href: "/ai/gov/deadline-calculator",   icon: "Timer", badge: "قريباً", gateKey: "gov-prosecution" },
    ],
  },
  {
    title: "أدوات الضابط", titleEn: "Officer Tools",
    items: [
      { label: "محاضر الضبط",         labelEn: "Detention Records",    href: "/ai/gov/detention-records",     icon: "ClipboardText", badge: "قريباً", gateKey: "gov-police" },
      { label: "تقارير الحوادث",       labelEn: "Incident Reports",     href: "/ai/gov/incident-report",       icon: "Warning", badge: "قريباً", gateKey: "gov-police" },
      { label: "نماذج القبض والتفتيش", labelEn: "Arrest Forms",         href: "/ai/gov/arrest-forms",          icon: "HandCuffs", badge: "قريباً", gateKey: "gov-police" },
      { label: "دليل الإجراءات",       labelEn: "Procedure Guide",      href: "/ai/gov/procedure-guide",       icon: "ListBullets", badge: "قريباً", gateKey: "gov-police" },
      { label: "مُذكّر الضمانات",      labelEn: "Rights Reminder",      href: "/ai/gov/rights-reminder",       icon: "Bell", badge: "قريباً", gateKey: "gov-police" },
      { label: "حاسبة المواعيد",       labelEn: "Deadline Calculator",  href: "/ai/gov/deadline-calculator",   icon: "Timer", badge: "قريباً", gateKey: "gov-police" },
    ],
  },
  {
    title: "أدوات المستشار", titleEn: "Counsel Tools",
    items: [
      { label: "مراجع المناقصات",      labelEn: "Procurement Reviewer", href: "/ai/gov/procurement-reviewer",  icon: "Buildings", badge: "قريباً", gateKey: "gov-counsel" },
      { label: "صائغ الرأي القانوني",  labelEn: "Legal Opinion",        href: "/ai/gov/legal-opinion-drafter", icon: "Lightbulb", badge: "قريباً", gateKey: "gov-counsel" },
      { label: "مدقق الامتثال",        labelEn: "Compliance Checker",   href: "/ai/gov/compliance-checker",    icon: "ShieldCheck", gateKey: "gov-compliance", badge: "قريباً" },
      { label: "مراجع العقود",          labelEn: "Contract Reviewer",    href: "/ai/gov/contract-reviewer",     icon: "FileText", gateKey: "gov-contracts", badge: "قريباً" },
    ],
  },
  {
    items: [
      { label: "الإعدادات",  labelEn: "Settings",      href: "/settings",       icon: "GearSix",   divider: true },
      { label: "الإشعارات",  labelEn: "Notifications", href: "/notifications",  icon: "Bell" },
    ],
  },
];

// ── NGO Sidebar (جمعية خيرية) ────────────────────────────────────────────────
export const NGO_SIDEBAR: SidebarGroup[] = [
  {
    items: [
      { label: "لوحة التحكم",          labelEn: "Dashboard",    href: "/dashboard/ngo",              icon: "SquaresFour" },
    ],
  },
  {
    title: "إدارة الجمعية", titleEn: "NGO Management",
    items: [
      { label: "الفريق",              labelEn: "Team",        href: "/dashboard/ngo/team",         icon: "UsersThree" }, // B 5.7 (owner v10, 19 Dec 2026)
      { label: "المتطوعون",           labelEn: "Volunteers",  href: "/dashboard/ngo/volunteers",   icon: "Users", gateKey: "ngo-volunteers" },
      { label: "مقاعد المكتبة",       labelEn: "Library Seats", href: "/dashboard/ngo/library-seats", icon: "BookOpen" }, // release 30 (track B)
      { label: "العقود والاتفاقيات",  labelEn: "Contracts",   href: "/dashboard/ngo/contracts",    icon: "FileText", badge: "قريباً" },
      { label: "الماليات والتبرعات",  labelEn: "Finance",     href: "/dashboard/ngo/finance",      icon: "Money", gateKey: "ngo-donations", badge: "قريباً" },
      { label: "الأوقاف والأصول",      labelEn: "Awqaf & Assets", href: "/dashboard/ngo/awqaf",     icon: "Buildings", gateKey: "ngo-awqaf", badge: "قريباً" },
      { label: "البرامج والحملات",     labelEn: "Programs",    href: "/dashboard/ngo/programs",    icon: "Target", gateKey: "ngo-programs", badge: "قريباً" },
      { label: "مجلس الإدارة",         labelEn: "Board",       href: "/dashboard/ngo/board",       icon: "UsersThree", gateKey: "ngo-board", badge: "قريباً" },
      { label: "الامتثال والحوكمة",   labelEn: "Compliance",  href: "/dashboard/ngo/compliance",   icon: "ShieldCheck", gateKey: "ngo-compliance" },
      { label: "التقارير الدورية",    labelEn: "Reports",     href: "/dashboard/ngo/reports",      icon: "ChartBar", gateKey: "ngo-reports", badge: "قريباً" },
    ],
  },
  {
    title: "أدوات الذكاء الاصطناعي", titleEn: "AI Tools",
    items: [
      // Owner ٤١٧ / ٤٤٣ (8 Nov 2026): «محترف العقود» (/ai/contracts) is a lawyer and firm tool — no row here.
      { label: "مدقق الحوكمة",        labelEn: "Governance Checker",  href: "/ai/ngo/governance-checker",  icon: "ShieldCheck", gateKey: "ngo-ai", badge: "قريباً" },
      { label: "محلل التبرعات",       labelEn: "Donation Analyzer",   href: "/ai/ngo/donation-analyzer",   icon: "ChartBar", gateKey: "ngo-ai", badge: "قريباً" },
      { label: "مُعد التقارير",       labelEn: "Report Generator",    href: "/ai/ngo/report-generator",    icon: "FileText", gateKey: "ngo-ai", badge: "قريباً" },
      { label: "المستشار الذكي",      labelEn: "AI Consult",          href: "/ai/consult",                 icon: "Robot", gateKey: "ngo-ai", badge: "قريباً" },
    ],
  },
  {
    title: "سوق الخدمات", titleEn: "Marketplace",
    items: [
      { label: "تصفح المهنيين",       labelEn: "Browse Lawyers",      href: "/marketplace",                icon: "UsersFour" },
      { label: "طلباتي",              labelEn: "My Requests",         href: "/marketplace?tab=my-requests", icon: "ClipboardList" },
    ],
  },
  {
    items: [
      { label: "الإعدادات",  labelEn: "Settings",      href: "/settings",       icon: "GearSix",   divider: true },
      { label: "الإشعارات",  labelEn: "Notifications", href: "/notifications",  icon: "Bell" },
    ],
  },
];

// ── Which /dashboard/business/* routes are still reachable ────────────────
//
// Removing a sidebar link hides a section from anyone browsing. It does nothing
// for the company that bookmarked /dashboard/business/kanban last week — that
// URL still renders the invented kanban. So the visible set is derived from
// CORPORATE_SIDEBAR itself (it cannot drift from the links above) and the
// business layout renders a plain notice for anything outside it.
//
// This is a UX guard, not a security boundary: it runs in the browser, and the
// pages it covers hold no real data to protect — that is precisely the problem
// it exists to hide. The server-side rules for these routes are unchanged and
// still live in src/constants/entityRouteAccess.ts and src/proxy.ts.

const BUSINESS_ROOT = "/dashboard/business";

/** Strip the query, the hash and any trailing slashes. "" normalises to "/". */
function normalisePath(value: string): string {
  const withoutQuery = value.split("?")[0].split("#")[0];
  const trimmed = withoutQuery.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/**
 * Every /dashboard/business route the corporate sidebar still links to.
 * Derived from CORPORATE_SIDEBAR so that re-adding a link automatically
 * re-opens its route, and hiding one closes it.
 */
export const VISIBLE_BUSINESS_ROUTES: readonly string[] = CORPORATE_SIDEBAR
  .flatMap((group) => group.items)
  .map((item) => normalisePath(item.href))
  .filter((href) => href === BUSINESS_ROOT || href.startsWith(`${BUSINESS_ROOT}/`));

/**
 * True when `pathname` is one of the corporate sections that survived the
 * 26 August ruling — or a sub-page of one.
 *
 * The dashboard root is matched exactly and never as a prefix: it is the parent
 * of every hidden section, so prefix-matching it would let all of them through.
 */
export function isVisibleBusinessRoute(
  pathname: string,
  visibleRoutes: readonly string[] = VISIBLE_BUSINESS_ROUTES,
): boolean {
  const path = normalisePath(pathname);
  return visibleRoutes.some((route) => {
    const allowed = normalisePath(route);
    if (allowed === BUSINESS_ROOT) return path === BUSINESS_ROOT;
    return path === allowed || path.startsWith(`${allowed}/`);
  });
}

/**
 * True when `pathname` is a /dashboard/business section the 26 August ruling
 * hid — and ONLY then.
 *
 * This is the predicate BusinessDashboardLayout must ask, and asking the one
 * above instead was a real, shipped defect. That layout is not mounted only
 * over the /dashboard/business subtree: src/app/ai/layout.tsx wraps EVERY
 * /ai/* page in it for any account whose user_type is `corporate`, so it is
 * the chrome for /ai/orders/[id] too. `isVisibleBusinessRoute("/ai/orders/x")`
 * is false — correctly, because that is not a visible business route; it is
 * not a business route at all — and the layout read that `false` as "this is a
 * hidden section" and painted «هذا القسم قيد الإعداد … ما كان يظهر فيه لم يكن
 * يخصّك» over it.
 *
 * The cost of that, once a corporate account could order (2026-08-27): a
 * company filed a request, saw it listed, clicked it, and was told the section
 * was not ready and the data was not its own — about its own order. The whole
 * ordering path terminated in that notice.
 *
 * "Outside /dashboard/business" and "inside it but hidden" are two different
 * answers and only the second is this guard's business. Anything else is
 * somebody else's route with its own rules — src/lib/auth/routeAccess.ts at
 * the edge, and each page's own guard in the browser.
 */
export function isHiddenBusinessSection(
  pathname: string,
  visibleRoutes: readonly string[] = VISIBLE_BUSINESS_ROUTES,
): boolean {
  const path = normalisePath(pathname);
  const insideBusiness = path === BUSINESS_ROOT || path.startsWith(`${BUSINESS_ROOT}/`);
  if (!insideBusiness) return false;
  return !isVisibleBusinessRoute(path, visibleRoutes);
}
