export type PlatformSurfaceStatus = "live" | "beta" | "mock" | "backend-ready";
export type PlatformSurfaceArea =
  | "marketing"
  | "legal-library"
  | "content"
  | "learning"
  | "media"
  | "community"
  | "marketplace"
  | "pricing"
  | "trust"
  | "seo";

export interface PlatformOwnerSurface {
  id: string;
  area: PlatformSurfaceArea;
  title: string;
  titleEn: string;
  publicRoutes: string[];
  adminRoutes: string[];
  sourceOfTruth: string;
  status: PlatformSurfaceStatus;
  ownerControl: "admin-live" | "admin-mock" | "static-only" | "backend-ready";
  betaNotes: string;
  backendBoundary: string;
}

export const PLATFORM_OWNER_SURFACES: PlatformOwnerSurface[] = [
  {
    id: "public-site",
    area: "marketing",
    title: "الموقع العام والهوية",
    titleEn: "Public Site and Brand",
    publicRoutes: ["/", "/about", "/services", "/services/individuals", "/services/business", "/services/lawyers"],
    adminRoutes: ["/dashboard/admin/platform", "/dashboard/admin/features"],
    sourceOfTruth: "src/app public pages + navigation.navbar.ts",
    status: "live",
    ownerControl: "static-only",
    betaNotes: "مفتوح للزائر، ولا يدخل في بروفايلات المستخدمين.",
    backendBoundary: "يحتاج CMS لاحقاً للنسخ التسويقية والـ hero/CTA.",
  },
  {
    id: "legal-library",
    area: "legal-library",
    title: "المكتبة القانونية",
    titleEn: "Legal Library",
    publicRoutes: ["/laws", "/laws/companies-law", "/laws/civil-procedure", "/precedents"],
    // Owner v6 (QA13-17): the library is read live from the database (loaded by
    // the owner's loader), with the graph and its admin pages working.
    adminRoutes: [
      "/dashboard/admin/content/laws",
      "/dashboard/admin/graph-explorer",
      "/dashboard/admin/library-access",
      "/dashboard/admin/library-subscriptions",
      "/dashboard/admin/library-issue-reports",
      "/dashboard/admin/library-links-coverage",
      "/dashboard/admin/platform",
    ],
    sourceOfTruth: "library tables in the database (the owner's loader) + /api/library/* + the legal graph",
    status: "live",
    ownerControl: "admin-live",
    betaNotes: "الأنظمة والمواد والمبادئ تُقرأ حيّةً من قاعدة البيانات، ومعها مستكشف الجراف وصلاحيات الوصول والاشتراكات وبلاغات الأخطاء وتغطية الروابط في الإدارة. لا تُحرَّر نصوص الأنظمة والمواد من الإدارة: تُحمَّل ببرنامج التحميل.",
    backendBoundary: "تحرير النصوص ونشرها من الإدارة (CMS مع publish workflow) غير مبني بعد.",
  },
  {
    id: "legal-blog",
    area: "content",
    title: "المدونة القانونية",
    titleEn: "Legal Blog",
    publicRoutes: ["/blog", "/blog/wrongful-termination-rights"],
    adminRoutes: ["/dashboard/admin/content/articles", "/dashboard/admin/platform"],
    // F-21 (audit 2026-12-10): the blog reads public.articles; the admin
    // articles page creates, edits, archives and deletes them.
    sourceOfTruth: "public.articles + src/app/blog/*",
    status: "live",
    ownerControl: "admin-live",
    betaNotes: "المقالات تُقرأ من قاعدة البيانات، وتُنشأ وتُعدَّل وتُؤرشف وتُحذف من صفحة المقالات في الإدارة.",
    backendBoundary: "اسم الكاتب لا يُعدَّل من صفحة المقالات بعد.",
  },
  {
    id: "academy",
    area: "learning",
    title: "أكاديمية نظامي",
    titleEn: "Nezamy Academy",
    publicRoutes: ["/academy", "/academy/my-courses", "/academy/certificates", "/academy/quiz"],
    adminRoutes: ["/dashboard/admin/platform", "/dashboard/admin/features"],
    sourceOfTruth: "src/app/academy/*",
    status: "mock",
    ownerControl: "static-only",
    betaNotes: "واجهة تعليمية ببيانات توضيحية. إدارة الدورات والتقدم والشهادات قيد التفعيل.",
    backendBoundary: "courses/lessons/enrollments/certificates تحتاج مخطط Backend.",
  },
  {
    id: "media",
    area: "media",
    title: "ميديا نظامي",
    titleEn: "Nezamy Media",
    publicRoutes: ["/media"],
    adminRoutes: ["/dashboard/admin/platform", "/dashboard/admin/features"],
    sourceOfTruth: "src/app/media/data.ts",
    status: "mock",
    ownerControl: "static-only",
    betaNotes: "المحتوى مجاني ومدفوع. تحصيل قيمة الاشتراك الإعلامي غير مفعّل.",
    backendBoundary: "media catalog/subscription entitlement/watch progress لاحقاً.",
  },
  {
    id: "community",
    area: "community",
    title: "المجتمع القانوني",
    titleEn: "Legal Community",
    publicRoutes: ["/community", "/community/ask", "/community/public", "/community/lawyers"],
    adminRoutes: ["/dashboard/admin/community/moderation", "/dashboard/admin/platform", "/dashboard/admin"],
    // F-21 (audit 2026-12-10): posts and answers are on the server
    // (/api/v1/community/*), moderated through /api/v1/admin/community/*.
    sourceOfTruth: "src/app/api/v1/community/* + src/app/api/v1/admin/community/*",
    status: "live",
    ownerControl: "admin-live",
    betaNotes: "الأسئلة والإجابات محفوظة على الخادم، وطابور الإشراف يعتمد ويرفض ويصعّد ويحذف، والمراجعة قبل النشر تُفعَّل من صفحة الإشراف.",
    backendBoundary: "قرارات الإشراف لمن يملك صلاحية الإشراف على المجتمع، وإعداداته لمن يملك صلاحية تعديل الإعدادات.",
  },
  {
    id: "marketplace",
    area: "marketplace",
    title: "سوق المهنيين والتعاون",
    titleEn: "Marketplace and Collaboration",
    publicRoutes: ["/marketplace", "/marketplace/post", "/marketplace/collaborate"],
    // F-21: no disputes link — that admin page is not open yet.
    adminRoutes: ["/dashboard/admin/marketplace/orders", "/dashboard/admin/platform"],
    sourceOfTruth: "src/app/marketplace/* + src/types/lawyerWorkflow.ts",
    status: "backend-ready",
    ownerControl: "admin-mock",
    betaNotes: "نسب العمولة المعروضة ٥٪ و٧٪ و١٥٪ بحسب نوع الحساب. تحصيل العمولة والضمان المالي غير مفعّلين.",
    backendBoundary: "orders/offers/escrow/commission/disputes تحتاج باك اند ومعالج دفع.",
  },
  {
    id: "pricing",
    area: "pricing",
    title: "التسعير والاشتراكات",
    titleEn: "Pricing and Subscriptions",
    publicRoutes: ["/pricing"],
    adminRoutes: ["/dashboard/admin/pricing", "/dashboard/admin/subscriptions", "/dashboard/admin/platform"],
    // Owner v6 (QA13-17): checkout charges the price book; the services' prices save from the admin.
    sourceOfTruth: "src/lib/pricing/priceBook.ts (what checkout charges) + public.admin_pricing_catalog (client services)",
    status: "live",
    ownerControl: "admin-live",
    betaNotes: "يمكن تعديل أسعار خدمات العملاء من صفحة التسعير، وتُسجّل التعديلات في سجل الإدارة. أسعار الباقات وشحن النقاط للعرض من جدول الأسعار المعتمد.",
    backendBoundary: "الباقات والشحن تتغير بتحديث الكود؛ لا تُعدَّل من الإدارة.",
  },
  {
    id: "trust-legal",
    area: "trust",
    title: "الثقة والامتثال",
    titleEn: "Trust and Compliance",
    publicRoutes: ["/terms", "/privacy", "/security", "/contact", "/faq"],
    adminRoutes: ["/dashboard/admin/security", "/dashboard/admin/audit-log", "/dashboard/admin/platform"],
    sourceOfTruth: "static trust pages + admin security/audit screens",
    status: "live",
    ownerControl: "static-only",
    betaNotes: "صفحات الثقة متاحة للقراءة. إدارة إصدارات الوثائق القانونية من لوحة الإدارة قيد التفعيل.",
    backendBoundary: "policy versions, consent log, and audit export need backend tables.",
  },
  {
    id: "seo-discovery",
    area: "seo",
    title: "الاكتشاف والفهرسة",
    titleEn: "SEO and Discovery",
    publicRoutes: ["/robots.txt", "/sitemap.xml"],
    adminRoutes: ["/dashboard/admin/platform"],
    sourceOfTruth: "src/app/sitemap.ts + src/lib/publicSeo/robotsTxt.ts + metadata",
    status: "live",
    ownerControl: "backend-ready",
    betaNotes: "تشمل الفهرسة الصفحات العامة الرئيسية وتستثني لوحة التحكم ومسارات الخدمات الداخلية.",
    backendBoundary: "dynamic sitemap for CMS content when backend lands.",
  },
];

export const PLATFORM_OWNER_SURFACE_BY_ID = Object.fromEntries(
  PLATFORM_OWNER_SURFACES.map((surface) => [surface.id, surface]),
) as Record<string, PlatformOwnerSurface>;
