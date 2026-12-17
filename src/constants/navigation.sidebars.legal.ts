import type { SidebarGroup } from "./navigation.types";

// ── Lawyer Sidebar (محامي فرد) ───────────────────────────────────────────────
export const LAWYER_SIDEBAR: SidebarGroup[] = [
  // ── ① لوحة التحكم (owner v9, 16 Dec 2026, decision 7) — أول ما يفتح المحامي الداشبورد ──────────────────────────
  {
    items: [
      { label: "لوحة التحكم", labelEn: "Dashboard", href: "/dashboard/lawyer", icon: "SquaresFour" },
    ],
  },

  // ── ② الجلسات والقضايا — الأكثر تكراراً يومياً ────────────────────────────
  {
    title: "الجلسات والقضايا", titleEn: "Hearings & Cases",
    collapsible: false,
    items: [
      { label: "الجلسات والمهل القضائية", labelEn: "Hearings & Deadlines", href: "/dashboard/lawyer/hearings", icon: "CalendarCheck" },
      { label: "جميع القضايا",       labelEn: "All Cases",      href: "/dashboard/lawyer/cases",     icon: "Gavel" },
      { label: "خريطة القضايا",      labelEn: "Cases Map",      href: "/dashboard/lawyer/graph",     icon: "TreeStructure" },
      { label: "مهامي",              labelEn: "My Tasks",       href: "/dashboard/lawyer/tasks",     icon: "CheckSquare" },
      { label: "سجل النشاط",        labelEn: "Activity Log",   href: "/dashboard/lawyer/activity",  icon: "ClockCounterClockwise" },
    ],
  },

  // ── ③ نظامي AI — قلب العمل اليومي للمحامي ────────────────────────────────
  {
    title: "ذكاء نظامي", titleEn: "Nezamy AI",
    collapsible: true,
    defaultOpen: true,
    items: [
      // ١: فهم الملف أولاً
      // l28 item E (owner ٩): the case-brief tool's name.
      { label: "إحاطة القضية وطلبات الموكل", labelEn: "Case Brief & Client Requests", href: "/ai/analyze",     icon: "Scan" },
      // l28 item A (owner ٩): the quick question and the advanced assistant are one page, one row.
      // BUG-12: «قريباً» only until the admin's tool switch opens the quick question or the assistant for this user
      // (l28 fix round 1, M1: either one; the page runs whichever mode the account has).
      { label: "المستشار القانوني الذكي", labelEn: "Smart Legal Advisor",    href: "/ai/assistant",  icon: "ChatCircle", badge: "قريباً", liveToolId: ["quick-answer", "assistant"] },
      // ٢: الصياغة — العمل اليومي الأكثر تكراراً
      { label: "الصائغ القانوني",  labelEn: "Legal Drafter",            href: "/ai/draft",         icon: "PencilSimple", divider: true },
      { label: "المجمّع البحثي",   labelEn: "Research Collector",       href: "/ai/collector",    icon: "Tray",         badge: "جديد" },
      // l28 item D (owner ٩): «محترف العقود» is in «استوديو العقود» (the next group).
      // ٣: الاستراتيجية — للقضايا الكبيرة
      { label: "المحاكي الشامل",   labelEn: "Litigation Studio",        href: "/ai/wargaming",     icon: "Gavel",       divider: true, badge: "مُدمَج" },
      { label: "الرأي الفصل",       labelEn: "Al-Ra'y Al-Fasl",          href: "/ai/legal-opinion", icon: "Lightbulb" },
      // ٤: المساعدة والمتابعة
      { label: "السكرتير الذكي",    labelEn: "AI Secretary",             href: "/ai/secretary",     icon: "Robot",        divider: true, badge: "قريباً" },
      { label: "راصد التشريعات",    labelEn: "Law Monitor",              href: "/ai/monitor",       icon: "Bell" },
      // L11-log (owner file 03 ل11, 20 Nov): «سجلّي» under the AI group — his stated exception to «القائمة الجانبية كما هي».
      { label: "سجلّي",             labelEn: "My AI history",            href: "/dashboard/lawyer/ai/history", icon: "ClockCounterClockwise", divider: true },
    ],
  },
  // l28 item D (owner ٩): «استوديو العقود» — the contract rows this account already
  // had, under one heading (the hub draws the same group). The review opens from
  // «محترف العقود» (its «مراجعة عقد» mode) and from the hub's own card.
  {
    title: "استوديو العقود", titleEn: "Contract Studio",
    collapsible: true,
    defaultOpen: true,
    items: [
      { label: "محترف العقود",      labelEn: "Contract Pro",             href: "/ai/contracts",     icon: "FileText" },
    ],
  },

  // ── ④ العملاء — مرتبط بالقضايا مباشرة ──────────────────────────────────
  {
    title: "العملاء", titleEn: "Clients",
    collapsible: true,
    defaultOpen: true,
    items: [
      { label: "دليل العملاء", labelEn: "Clients",       href: "/dashboard/lawyer/clients",       icon: "AddressBook" },
      { label: "الاستشارات",  labelEn: "Consultations", href: "/dashboard/lawyer/consultations", icon: "ChatDots" },
    ],
  },

  // ── ⑤ المستندات والعقود ───────────────────────────────────────────────────
  {
    title: "العقود والمستندات", titleEn: "Contracts & Docs",
    collapsible: true,
    defaultOpen: true,
    items: [
      { label: "مدير العقود",    labelEn: "Contracts",       href: "/dashboard/lawyer/contracts", icon: "FileText" },
      { label: "المستندات",      labelEn: "Documents",        href: "/dashboard/lawyer/documents", icon: "FolderOpen" },
      // Owner note 09 §٤ (2026-10-30): the letterhead lives inside the vault (?tab=branding).
      { label: "الخزنة",         labelEn: "The Vault",        href: "/dashboard/lawyer/vault",      icon: "Vault" },
      // «الأرشيف الموحّد» stood here. An earlier round downgraded its badge
      // from «جديد» to «قريباً» — honest about the pill, but the entry still
      // spent a line of the sidebar on a 12-line DashboardComingSoon template.
      // Owner items ١١٨ + ١١٩: the page is deleted, and
      // /dashboard/lawyer/archive now redirects permanently to «المستندات»
      // above (next.config.ts) — the real store of the material the archive
      // was going to show. Re-add this link when an archive store exists.
    ],
  },

  // ── ⑥ الماليات — مهم لكن ليس يومياً ──────────────────────────────────────
  {
    title: "الماليات", titleEn: "Finance",
    collapsible: true,
    defaultOpen: false,
    items: [
      { label: "الإيرادات وبيانات الأتعاب", labelEn: "Revenue & Fee Statements", href: "/dashboard/lawyer/finance", icon: "Money" },
    ],
  },

  // ── ⑦ أدوات ثانوية (مطوية افتراضياً) ────────────────────────────────────
  {
    title: "أدوات إضافية", titleEn: "More Tools",
    collapsible: true,
    defaultOpen: true,
    items: [
      // ١: مهام يومية متكررة
      { label: "المرشد القضائي",    labelEn: "Court Guide",       href: "/ai/procedures",       icon: "MapTrifold" },
      { label: "الحاسبة القانونية",  labelEn: "Legal Calculator",  href: "/ai/fee-calculator",   icon: "Calculator" },
      { label: "منقح ناجز",          labelEn: "Najiz Optimizer",   href: "/ai/najiz-optimizer",  icon: "Broom" },
      // File 15 row 70 (l9): «داعم الاتجاه», «المترجم القانوني», «المفرّغ الذكي»
      // and «المقارن الذكي» left the menu. Each page renders DashboardComingSoon
      // (UAT-LIVE-AI-001, owner ١١٥), so four rows opened nothing; the pages
      // stay reachable by URL. Re-add a row when its tool works.
    ],
  },

  // ── ⑧ شبكة التعاون — حُذفت بالكامل (البنود ١٢٦ + ١٤٨) ────────────────────
  // The group held exactly one item, «مركز التعاون (Solo+)» ->
  // /dashboard/lawyer/network, and that page was a 12-line «قريباً» template
  // wearing a «جديد» badge. With the page deleted the group had no member
  // left, so the heading goes too rather than rendering an empty section.
  // The route redirects permanently to the professional profile
  // (next.config.ts).
  //
  // Deliberately NOT replaced with a «سوق الإسناد» group: that unified
  // destination does not exist, and inventing a sidebar item for it would
  // put back the promise this deletion removes.

  // ── ⑨ التطوير والسوق ─────────────────────────────────────────────────────
  {
    title: "السوق والتطوير", titleEn: "Market & Growth",
    collapsible: true,
    defaultOpen: false,
    items: [
      { label: "الملف المهني",       labelEn: "My Profile",   href: "/dashboard/lawyer/profile",     icon: "UserCircle" },
      // «عروضي الترويجية» is gone for good (owner items ١٣٤ + ١٣٥). Not a
      // deferral: القاعدة ٣٨ forbids a lawyer advertising discounts, so there
      // is nothing here to restore later — which is why no «قريباً» entry
      // replaces it. The page behind it was a «قريباً» template carrying a
      // false «جديد» badge; /dashboard/lawyer/promotions now redirects
      // permanently to «الملف المهني» above.
      // Profile review A-43: the page's own name (OpenRequestsList heading);
      // «طلباتي في السوق» is the section below it. labelEn stays (allow-list key).
      { label: "سوق الطلبات",       labelEn: "My Requests",  href: "/dashboard/lawyer/marketplace", icon: "Storefront",      badge: "جديد" },
      { label: "تصفح السوق",         labelEn: "Browse",       href: "/marketplace",                   icon: "MagnifyingGlass" },
      { label: "تعاون مباشر",        labelEn: "Collaborate",  href: "/marketplace/collaborate",       icon: "Handshake",       badge: "جديد" },
    ],
  },

  // ── ⑩ خدمات متقدمة — removed (file 15 row 70, l9) ───────────────────────
  // Its one row, «الخزنة القانونية» (/services/lawyers/vault, «قريباً»: a page
  // presenting the deferred vault service), was the menu's SECOND «الخزنة»;
  // the lawyer's real vault is «الخزنة» under «العقود والمستندات» above.

  // ── ⑪ الذيل الثابت ───────────────────────────────────────────────────────
  {
    items: [
      // /community/lawyers → /community (owner ١٤٦). The lawyers-only page
      // renders a hard-coded POSTS array (community/lawyers/page.tsx:78) — a
      // forum of invented threads. /community is the real one: it reads
      // communityService and keeps loading, empty and failed apart.
      //
      // The «للمحامين» badge goes with the link that earned it: /community is
      // open to every account. Selecting its lawyers TAB by role is the other
      // half of this item and lives in src/app/community/page.tsx, which this
      // file cannot reach.
      { label: "المجتمع القانوني",  labelEn: "Community",    href: "/community", icon: "ChatCircle", divider: true },
      { label: "المكتبة القانونية", labelEn: "Legal Library", href: "/laws",              icon: "BookOpen" },
      { label: "أكاديمية نظامي",   labelEn: "Academy",       href: "/academy",           icon: "GraduationCap", badge: "قريباً" },
      { label: "الإشعارات",         labelEn: "Notifications", href: "/notifications",     icon: "Bell" },
      { label: "الإعدادات",          labelEn: "Settings",      href: "/settings",          icon: "GearSix" },
    ],
  },
];

// ── Firm Sidebar (شركة محاماة) ────────────────────────────────────────────────
export const FIRM_SIDEBAR: SidebarGroup[] = [
  {
    items: [
      { label: "لوحة التحكم",    labelEn: "Dashboard", href: "/dashboard/firm",              icon: "SquaresFour" },
    ],
  },
  {
    title: "القضايا والملفات", titleEn: "Cases",
    items: [
      { label: "جميع القضايا",   labelEn: "All Cases",    href: "/dashboard/firm/cases",         icon: "Gavel" },
      { label: "خريطة قضايا المكتب", labelEn: "Cases Map", href: "/dashboard/firm/graph",        icon: "TreeStructure" },
      // l18 review: built (l12 N13, /api/v1/firm/hearings) — the «قريباً» badge was stale
      { label: "الجلسات",         labelEn: "Hearings",     href: "/dashboard/firm/hearings",      icon: "CalendarCheck" },
      { label: "توزيع القضايا",   labelEn: "Assignments",  href: "/dashboard/firm/cases/assign", badge: "قريباً",  icon: "ArrowsSplit" },
      { label: "مهام الفريق",     labelEn: "Team Tasks",   href: "/dashboard/firm/tasks", badge: "قريباً",         icon: "CheckSquare" },
      { label: "سجل النشاط",       labelEn: "Activity Log", href: "/dashboard/firm/activity",      icon: "ClockCounterClockwise" },
    ],
  },
  {
    title: "العقود", titleEn: "Contracts",
    items: [
      { label: "مدير العقود",     labelEn: "Contract Manager", href: "/dashboard/firm/contracts",  icon: "FileText" },
      { label: "الخزنة والترويسة", labelEn: "Vault & Letterhead", href: "/dashboard/firm/vault?tab=branding", icon: "Vault" },
      { label: "النماذج القياسية",labelEn: "Templates",         href: "/dashboard/firm/templates", badge: "قريباً",  icon: "CopySimple" },
      { label: "المستندات",        labelEn: "Documents",         href: "/dashboard/firm/documents", badge: "قريباً",  icon: "FolderOpen" },
      { label: "الأرشيف الموحّد",   labelEn: "Unified Archive",   href: "/dashboard/firm/archive", badge: "قريباً",    icon: "Archive" },
    ],
  },
  {
    title: "العملاء", titleEn: "Clients",
    items: [
      { label: "دليل العملاء",   labelEn: "Clients",       href: "/dashboard/firm/clients",       icon: "AddressBook" },
      { label: "الاستشارات",     labelEn: "Consultations", href: "/dashboard/firm/consultations", icon: "ChatDots" },
      { label: "بوابة العميل",   labelEn: "Client Portal", href: "/dashboard/firm/client-portal", icon: "Globe", gateKey: "firm-client-portal", badge: "قريباً" },
    ],
  },
  {
    title: "الفريق والموارد البشرية", titleEn: "Team & HR",
    items: [
      { label: "أعضاء الفريق",     labelEn: "Team",         href: "/dashboard/firm/team",             icon: "Users", gateKey: "firm-team" },
      { label: "الصلاحيات والأدوار",labelEn: "Roles",       href: "/dashboard/firm/team/roles",       icon: "Key", gateKey: "firm-team" },
      { label: "سجلات الساعات",     labelEn: "Timesheets",  href: "/dashboard/firm/team/timesheets",  icon: "Clock", badge: "قريباً" },
      { label: "المتدربون",          labelEn: "Trainees",    href: "/dashboard/firm/team/trainees",    icon: "Student", badge: "قريباً" },
      { label: "الحضور والإجازات",   labelEn: "Attendance",  href: "/dashboard/firm/team/attendance",  icon: "CalendarBlank", badge: "قريباً" },
      { label: "الإنجازات والمكافآت",labelEn: "Achievements", href: "/dashboard/firm/achievements",    icon: "Trophy", badge: "قريباً" },
    ],
  },
  {
    title: "الإدارات والأقسام", titleEn: "Departments",
    items: [
      { label: "إدارة الأقسام",     labelEn: "Manage Departments",   href: "/dashboard/firm/departments",  icon: "TreeStructure", gateKey: "firm-departments", badge: "قريباً" },
      { label: "فروع المكتب",       labelEn: "Firm Branches",        href: "/dashboard/firm/branches",     icon: "MapPin", gateKey: "firm-branches", badge: "قريباً" },
      { label: "إعدادات الصلاحيات", labelEn: "Dept Permissions",     href: "/dashboard/firm/departments/permissions", icon: "ShieldCheck", badge: "جديد", gateKey: "firm-departments" },
    ],
  },
  {
    title: "الحوكمة والامتثال", titleEn: "Governance & Compliance",
    collapsible: true,
    defaultOpen: false,
    items: [
      { label: "اعتماد العملاء (KYC)",labelEn: "Client KYC",     href: "/dashboard/firm/compliance/kyc", badge: "قريباً",        icon: "ShieldCheck" },
      { label: "الجدران الصينية",    labelEn: "Chinese Walls",  href: "/dashboard/firm/compliance/walls", badge: "قريباً",      icon: "Wall", gateKey: "firm-chinese-walls" },
      { label: "الفحص الشامل ٣٦٠°", labelEn: "Health Check 360°",  href: "/dashboard/firm/health-check",     icon: "MagnifyingGlass", badge: "قريباً", gateKey: "firm-health-check" },
      { label: "الحوكمة المؤسسية",   labelEn: "Governance",         href: "/dashboard/firm/governance",            icon: "ShieldCheck", badge: "قريباً", gateKey: "firm-governance" },
      { label: "مصفوفة الحوكمة",     labelEn: "Governance Matrix",  href: "/dashboard/firm/governance?tab=matrix",  icon: "ListChecks", gateKey: "firm-governance" },
    ],
  },
  {
    title: "الماليات والتقارير", titleEn: "Finance & Reports",
    items: [
      // l18 review: built (FirmFinancePageLive: members' points usage + the ledger) — the badge was stale
      { label: "الإيرادات",       labelEn: "Revenue",    href: "/dashboard/firm/finance",           icon: "Money", gateKey: "firm-finance" },
      { label: "الأتعاب",          labelEn: "Fees",       href: "/dashboard/firm/fees",              icon: "Receipt", gateKey: "firm-finance" },
      { label: "التقارير المالية", labelEn: "Reports",    href: "/dashboard/firm/finance/reports",   icon: "ChartBar", gateKey: "firm-finance", badge: "قريباً" },
      { label: "لوحة التحليلات",  labelEn: "Analytics",  href: "/dashboard/firm/analytics",         icon: "ChartLine", gateKey: "firm-analytics", badge: "قريباً" },
    ],
  },
  {
    title: "ذكاء نظامي", titleEn: "Nezamy AI",
    collapsible: true,
    defaultOpen: true,
    items: [
      // ① فهم الملف أولاً (مضاف S59)
      // l28 item E (owner ٩): the case-brief tool's name.
      { label: "إحاطة القضية وطلبات الموكل", labelEn: "Case Brief & Client Requests", href: "/ai/analyze",        icon: "Scan" },
      // l28 item A (owner ٩): «المستشار القانوني الذكي» — the quick question and the chat on one page.
      // l28 fix round 1 (M1): shown once EITHER tool is live for the account.
      { label: "المستشار القانوني الذكي", labelEn: "Smart Legal Advisor", href: "/ai/assistant",   icon: "ChatCircle",   badge: "قريباً", liveToolId: ["quick-answer", "assistant"] },
      // ② الصياغة والتحرير
      { label: "الصائغ القانوني",       labelEn: "Legal Drafter",    href: "/ai/draft",            icon: "PencilSimple", divider: true },
      { label: "المجمّع البحثي",        labelEn: "Research Collector", href: "/ai/collector",      icon: "Tray",         badge: "جديد" },
      // l28 item D (owner ٩): «محترف العقود» and «محترف العقود المختصر» are in «استوديو العقود» (the next group).
      // N06-32 (owner package 13 Nov): four lawyer-and-firm tools (LAWYER_ONLY_AI_PAGES) that had
      // no firm row. contract-drafter runs straight through useAiRun and brief-check's team order
      // does not depend on tool-status; communicate and analyze-strength are gated by tool-status
      // (ToolUsableGate / StrengthUsableGate), so they carry «قريباً» + liveToolId until the admin
      // opens the tool for this account (BUG-12). brief-check and analyze-strength are court tools
      // (Art. 18, CONSULTANT_BLOCKED_PREFIXES) — only the litigation roles list them.
      // l28 item B (owner ٩): «المتحدث الذكي» is the short message inside «الرأي الفصل» (below).
      // l28 item F (owner ٩): «مراجعة وتدقيق مذكرة» is the second tab of «الصائغ القانوني» (above).
      // l28 item C (owner ٩): «محلل قوة الموقف» is a path of «المحاكي الشامل للقضايا» (below).
      // BUG-12: the page reads tool-status itself (useToolUsable), so the badge follows the same answer.
      // N06-26: no firm «مراجع العقود» row — /ai/contract-reviewer is a 301 to /ai/contracts, the
      // «محترف العقود» row of «استوديو العقود» (its review mode). N06-30: the corporate-only /ai/corp/* tools
      // («أدوات المكتب المؤسسية») are not a law firm's tools and are gone from this sidebar.
      // l28 item D (owner ٩): «مفاوض العقود» is deleted; its stances are in that review.
      { label: "الرأي الفصل",           labelEn: "Al-Ra'y Al-Fasl", href: "/ai/legal-opinion",    icon: "Lightbulb" },
      // l28 fix round 1 (I1): the short message of «الرأي الفصل» (the old «المتحدث الذكي»), its own row
      // so the roles that had /ai/communicate but not /ai/legal-opinion keep a way to it. «قريباً» +
      // liveToolId as the old row: shown once tool-status confirms communicate for the account.
      { label: "رسالة قصيرة (بريد / واتساب)", labelEn: "Short Message (Email / WhatsApp)", href: "/ai/legal-opinion?type=letter&style=short", icon: "Envelope", badge: "قريباً", liveToolId: "communicate" },
      { label: "منقح ناجز",             labelEn: "Najiz Optimizer",  href: "/ai/najiz-optimizer",  icon: "Broom",        badge: "جديد" },
      // ③ التحليل والاستراتيجية
      { label: "المحاكي الشامل للقضايا",labelEn: "Litigation Studio", href: "/ai/wargaming",        icon: "Gavel",       divider: true, badge: "مُدمَج" },
      // ④ البحث والمراقبة
      { label: "المرشد القضائي",        labelEn: "Court Guide",      href: "/ai/procedures",       icon: "MapTrifold",   divider: true },
      { label: "راصد التشريعات",        labelEn: "Law Monitor",      href: "/ai/monitor",          icon: "Bell" },
      // ⑤ المساعدة الذكية
      { label: "السكرتير الذكي",        labelEn: "AI Secretary",     href: "/ai/secretary",        icon: "Robot",        divider: true, badge: "قريباً" },
      { label: "الحاسبة القانونية",     labelEn: "Legal Calculator", href: "/ai/fee-calculator",   icon: "Calculator" },
      { label: "مولّد التقارير",        labelEn: "Report Generator", href: "/ai/report-generator", icon: "FileArrowUp",  badge: "قريباً" },
    ],
  },
  // l28 item D (owner ٩): «استوديو العقود» — the firm's contract rows under one
  // heading, in the owner's order («عقد مبسّط» then «عقد محترف»; the review is the
  // «مراجعة عقد» mode of «محترف العقود» and the hub's own card). The role lists
  // (FIRM_ROLE_ALLOWED_HREFS) name rows by href, so each role keeps what it had.
  {
    title: "استوديو العقود", titleEn: "Contract Studio",
    collapsible: true,
    defaultOpen: true,
    items: [
      { label: "محترف العقود المختصر",   labelEn: "Contract Drafter Lite", href: "/ai/contract-drafter", icon: "PencilLine" },
      { label: "محترف العقود",           labelEn: "Contract Pro",     href: "/ai/contracts",        icon: "FileText" },
    ],
  },
  // ── أدوات قانونية إضافية (موروثة من المحامي الفرد) ───────────────────────
  {
    title: "أدوات قانونية إضافية", titleEn: "More Legal Tools",
    collapsible: true,
    defaultOpen: false,
    items: [
      // badge «جديد» → «قريباً» — same reason as the lawyer sidebar above.
      { label: "داعم الاتجاه",      labelEn: "Direction Support",  href: "/ai/direction-support", icon: "Compass",         badge: "قريباً" },
      { label: "المترجم القانوني",  labelEn: "Legal Translator",   href: "/ai/legal-translate",   icon: "Translate",       badge: "قريباً" },
      { label: "المفرّغ الذكي",      labelEn: "Transcriber",        href: "/ai/transcriber",       icon: "Microphone",      badge: "قريباً" },
      { label: "المقارن الذكي",      labelEn: "Smart Comparator",   href: "/ai/compare",           icon: "ArrowsLeftRight", badge: "قريباً" },
      { label: "الدوائر والإيميلات",  labelEn: "Circuits & Emails",  href: "/dashboard/firm/circuits-emails",  icon: "Envelope" },
    ],
  },
  // ── التعاون الخارجي (Of-Counsel & Secondment & Inter-Firm) — S59 ─────────
  {
    title: "التعاون الخارجي", titleEn: "External Collaboration",
    collapsible: true,
    defaultOpen: false,
    items: [
      { label: "مستشارون خارجيون",  labelEn: "Of-Counsel",        href: "/dashboard/firm/of-counsel",     icon: "UserCircle",      badge: "قريباً", gateKey: "firm-collaboration" },
      { label: "عرض إعارة محامٍ",    labelEn: "Post Secondment",   href: "/dashboard/firm/secondment/new", icon: "ArrowsLeftRight", badge: "جديد", gateKey: "firm-secondment" },
      { label: "الغرف المشتركة",     labelEn: "Shared Rooms",      href: "/dashboard/firm/shared-rooms",   icon: "UsersThree",      badge: "قريباً", gateKey: "firm-shared-rooms" },
    ],
  },
  {
    title: "سوق المهنيين", titleEn: "Marketplace",
    collapsible: true,
    defaultOpen: true,
    items: [
      // Profile review A-43: named as the page it opens (OpenRequestsList).
      { label: "سوق الطلبات",       labelEn: "My Requests",   href: "/dashboard/firm/marketplace",  icon: "Storefront",      badge: "جديد", gateKey: "firm-marketplace" },
      { label: "تصفح السوق",         labelEn: "Browse Market", href: "/marketplace",                  icon: "MagnifyingGlass", gateKey: "firm-marketplace" },
      { label: "انشر طلباً جديداً", labelEn: "Post Request",   href: "/marketplace/post",             icon: "PencilSimple", gateKey: "firm-marketplace" },
      { label: "تعاون مباشر",        labelEn: "Collaborate",   href: "/marketplace/collaborate",      icon: "Handshake",       badge: "جديد", gateKey: "firm-marketplace" },
    ],
  },
  {
    title: "خدمات متقدمة", titleEn: "Advanced Services",
    collapsible: true,
    defaultOpen: false,
    items: [
      // l9 row 70: «الخزنة القانونية» (/services/lawyers/vault, «قريباً») left
      // this menu — the firm's real vault is «الخزنة والترويسة» under «العقود».
      // l26 (owner B6): the «الملف المهني للمكتب» page only said «غير متاحة حالياً»
      // and is deleted (next.config sends its address to the same place). The
      // firm's data is edited for real in the settings entity tab — the firm
      // account's own tab, so no member role list names this row (fix round 1).
      { label: "بيانات المكتب",       labelEn: "Firm Data",      href: "/settings?tab=entity",     icon: "UserCircle" },
      // Owner decision ٢٠ — the firm's real reviews and the manager's opt-in to
      // show them publicly (20261017_31). No role list entry: the firm account
      // (managing_partner, full mode) gets this sidebar unfiltered, and it is
      // the only account that can switch the opt-in.
      { label: "تقييمات المكتب",     labelEn: "Firm Reviews",   href: "/dashboard/firm/reviews",  icon: "Star" },
    ],
  },
  {
    items: [
      // /community/lawyers → /community — same reason as the lawyer sidebar (owner ١٤٦).
      { label: "المجتمع القانوني",  labelEn: "Legal Community", href: "/community",   icon: "ChatCircle", divider: true },
      { label: "المدونة القانونية", labelEn: "Legal Blog",      href: "/blog",                icon: "Article" },
      { label: "المكتبة القانونية", labelEn: "Legal Library", href: "/laws",          icon: "BookOpen" },
      { label: "أكاديمية نظامي",   labelEn: "Nezamy Academy",  href: "/academy",       icon: "GraduationCap", badge: "قريباً" },
      { label: "الإشعارات",         labelEn: "Notifications", href: "/notifications", icon: "Bell" },
      { label: "الإعدادات",          labelEn: "Settings",      href: "/settings",      icon: "GearSix" },
    ],
  },
];
