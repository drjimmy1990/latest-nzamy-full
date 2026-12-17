import type { WorkflowRequest } from "@/lib/workflowStore";

export type ClientServiceCategoryId =
  | "consultation"
  | "contracts"
  | "case-study"
  | "legal-filing"
  | "arbitration"
  | "special";

export type ClientServicePriceMode =
  | "free"
  | "included"
  | "fixed"
  | "starting_from"
  | "custom"
  | "per_page"
  // Wave 1 task 6 (G): a service paid in points by the tool itself, not in
  // riyals and not covered by any plan. basePrice stays 0 (it is riyals
  // everywhere it is read); the number of points lives in priceNote.
  | "points";

export type ClientServiceVisibility = "public" | "beta_hidden" | "internal";

/**
 * Who a catalogue price is for (S6, q327). `corporate` is the value
 * profiles.user_type and subscription_plans.audience use for companies.
 * Re-exported by src/lib/pricing/clientPricingAudience.ts, which decides the
 * viewer's audience and resolves the price for it.
 */
export type ClientPricingAudience = "individual" | "corporate";

export type ClientServiceCatalogItem = {
  serviceId: string;
  categoryId: ClientServiceCategoryId;
  label: string;
  description: string;
  basePrice: number;
  priceMode: ClientServicePriceMode;
  priceNote?: string;
  route: string;
  icon: string;
  /**
   * DEAD DATA — READ BY NOBODY, AND NOT THE PLACE TO PROMISE A HUMAN.
   *
   * Twenty-three entries below say `receiverType: "lawyer"`, and not one of them
   * reaches a `service_requests` row. Every client intake path writes the
   * literal `receiver: "ai_workspace"` instead, unconditionally:
   * requests/new/page.tsx:135, consultation/new/page.tsx:347,
   * useConsultationForm.ts:282, whatsappWorkflow.ts:315 and :390. That is
   * deliberate — the admin fulfilment queue hard-filters
   * `.eq("receiver","ai_workspace")` (api/v1/admin/service-orders/route.ts:54),
   * so a row written with any other receiver is invisible to the office.
   *
   * The consequence for COPY in this file: a `label` or `description` here
   * cannot lean on `receiverType` to justify naming a lawyer. Whatever this
   * field says, the request lands on the نظامي desk. Routing it to an actual
   * licensed lawyer is a product change (a queue change plus a migration), not
   * a constant — reported upstream, not papered over in a description.
   *
   * `pricingRepository.ts:165` still carries the column through from the DB, so
   * the field stays rather than being deleted out from under that mapping.
   */
  receiverType: WorkflowRequest["receiver"];
  requestType: WorkflowRequest["type"];
  betaVisibility: ClientServiceVisibility;
  requiresPayment: boolean;
  enabled?: boolean;
  includedByPlan?: "free_daily" | "ai_individual" | "legal_protection" | "group";
  tag?: string;
  aiPowered?: boolean;
  humanService?: boolean;
  /**
   * Owner ٤٣٣ (3 Nov 2026): the band a lawyer will set their own price in for
   * this consultation, in riyals. DISPLAY ONLY for now — no lawyer can set a
   * price yet, so only the lawyer's own pricing screen shows it, as «قريباً»
   * (lawyer/profile/edit). Clients see the default `basePrice` only. A DB row
   * carries it as metadata.lawyerPriceRange (20261107_50).
   */
  lawyerPriceRange?: { min: number; max: number };
  /** Absent = "individual". */
  audience?: ClientPricingAudience;
  /**
   * Set on an audience VARIANT of another service (S6): the item only lends
   * its price to the base item `variantOf` through resolveClientService. It is
   * never a card and never a getClientServiceById result.
   */
  variantOf?: string;
};

export type ClientServiceCategory = {
  categoryId: ClientServiceCategoryId;
  label: string;
  description: string;
  icon: string;
  color: string;
  bgLight: string;
  borderColor: string;
  betaVisibility: ClientServiceVisibility;
};

export const CLIENT_SERVICE_CATEGORIES: ClientServiceCategory[] = [
  {
    categoryId: "consultation",
    icon: "ChatCircle",
    label: "استشارة قانونية",
    description: "اسأل محاميا مرخصا أو ذكاء نظامي في دقائق",
    color: "from-[#0B3D2E] to-[#125340]",
    bgLight: "bg-white",
    borderColor: "border-slate-200",
    betaVisibility: "public",
  },
  {
    categoryId: "contracts",
    icon: "FileText",
    label: "عقود ووثائق",
    description: "صياغة أو تحليل العقود بالذكاء الاصطناعي أو مراجعة من محام متخصص",
    color: "from-[#0B3D2E] to-[#125340]",
    bgLight: "bg-white",
    borderColor: "border-slate-200",
    betaVisibility: "public",
  },
  {
    categoryId: "case-study",
    icon: "MagnifyingGlass",
    label: "دراسة وتقييم القضية",
    description: "اعرف موقفك القانوني قبل أي تحرك",
    color: "from-[#1e3a5f] to-[#2563a8]",
    bgLight: "bg-white",
    borderColor: "border-slate-200",
    betaVisibility: "public",
  },
  {
    categoryId: "legal-filing",
    icon: "Gavel",
    label: "تحرير دعوى أو مذكرة",
    description: "صياغة لوائح ومذكرات قانونية مكتوبة لرفعها أمام الجهات القضائية",
    color: "from-[#0B3D2E] to-[#125340]",
    bgLight: "bg-white",
    borderColor: "border-slate-200",
    betaVisibility: "public",
  },
  {
    categoryId: "arbitration",
    icon: "Scales",
    label: "تحكيم ووساطة",
    description: "حل النزاعات بطريقة أسرع وأقل تكلفة من المحاكم",
    color: "from-[#7c2d12] to-[#c2410c]",
    bgLight: "bg-white",
    borderColor: "border-slate-200",
    betaVisibility: "public",
  },
  {
    categoryId: "special",
    icon: "ShieldStar",
    label: "خدمات خاصة",
    // WHO ACTUALLY HANDLES THESE — and why this line does not say «محامٍ».
    //
    // Every service under `categoryId: "special"` routes to
    // /dashboard/client/requests/new, and that wizard writes
    // `receiver: "ai_workspace"` as a literal (requests/new/page.tsx:135) — the
    // نظامي fulfilment desk. The `receiverType: "lawyer"` those seven services
    // each carry is read by nobody: no intake path in the app passes it to the
    // row (see the note on `receiverType` above). So no licensed lawyer
    // is in the loop for any of them, and a category description that says one
    // is would be a promise the routing cannot keep.
    //
    // This line previously read «تحتاج تنسيقا بشريا», which was TRUE, and was
    // replaced with «تُنسَّق بواسطة محامٍ مرخص ومتمرس», which is not. The point
    // of that change was to stop the bare word «بشرياً», not to name a
    // professional who is not on the path. «فريق نظامي» is who receives it.
    description: "خدمات إجرائية ومتخصصة تُنسَّق بواسطة فريق نظامي",
    color: "from-[#0B3D2E] to-[#125340]",
    bgLight: "bg-white",
    borderColor: "border-slate-200",
    betaVisibility: "public",
  },
];

export const CLIENT_SERVICE_CATALOG: ClientServiceCatalogItem[] = [
  {
    serviceId: "ai-consult",
    categoryId: "consultation",
    label: "سؤال AI فوري",
    description: "إجابة قانونية ذكية بدون حجز موعد",
    // Batch l14 (owner 23 Nov, §حادي عشر #8 «بالنقاط»): no riyal price and no
    // «سؤال مجاني يومياً» (owner ٣٠ / ١٨١ replaced it with free questions once
    // per account, whose count and tool are admin settings). A question's
    // points are shown by the tool before it runs (quick-answer's price is
    // open, #12), so the note names no number; /ai/consult itself is not live
    // for individuals yet — «قيد التفعيل». 20261204_20 writes the same row.
    basePrice: 0,
    priceMode: "points",
    priceNote: "بالنقاط، ويظهر سعر السؤال قبل إرساله (قيد التفعيل)",
    route: "/ai/consult",
    icon: "Robot",
    receiverType: "ai_workspace",
    requestType: "consultation",
    betaVisibility: "public",
    requiresPayment: false,
    tag: "الأسرع",
    aiPowered: true,
  },
  {
    serviceId: "video-short",
    categoryId: "consultation",
    // Owner ٤٣٣ (3 Nov 2026): the default prices replace the flat 500 / 700 /
    // 250 — written 79, voice 20 min 129, video 30 min 199, in person 45 min
    // 349. The DB rows (20260518 seed) win over these, so 20261107_50 writes
    // the same values there.
    label: "استشارة مرئية (30 دقيقة)",
    description: "سؤال واحد مركز مع محام متخصص عبر الفيديو",
    basePrice: 199,
    priceMode: "fixed",
    priceNote: "مرئية أونلاين - 30 دقيقة",
    route: "/dashboard/client/consultation/new?type=video-short",
    icon: "VideoCamera",
    receiverType: "lawyer",
    requestType: "consultation",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
    lawyerPriceRange: { min: 149, max: 399 },
  },
  {
    // Owner ٤٣٣: voice has its own entry (it used to borrow video-full's 500
    // and its «60 دقيقة» note). No DB row until 20261107_50 runs — the code
    // entry serves it meanwhile (mergeAdminPricingCatalogRows keeps a code
    // entry that has no row).
    serviceId: "voice-call",
    categoryId: "consultation",
    label: "استشارة صوتية (20 دقيقة)",
    description: "مكالمة صوتية مع محام متخصص عبر الإنترنت",
    basePrice: 129,
    priceMode: "fixed",
    priceNote: "صوتية أونلاين - 20 دقيقة",
    route: "/dashboard/client/consultation/new?type=voice-call",
    icon: "Phone",
    receiverType: "lawyer",
    requestType: "consultation",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
    lawyerPriceRange: { min: 89, max: 249 },
  },
  {
    // RETIRED (owner ٤٣٣): the 60-minute session is no longer offered. The id
    // stays so an old request recorded as video-full still resolves
    // (getClientServiceById ignores `enabled`); card lists drop it. The DB row
    // is hidden by 20261107_50 (enabled = false + metadata.adminHidden).
    serviceId: "video-full",
    categoryId: "consultation",
    label: "استشارة مرئية كاملة (60 دقيقة)",
    description: "جلسة تفصيلية عبر الفيديو مع ملخص PDF بعدها",
    basePrice: 500,
    priceMode: "fixed",
    priceNote: "مرئية أونلاين - 60 دقيقة",
    route: "/dashboard/client/consultation/new?type=video-full",
    icon: "VideoCamera",
    receiverType: "lawyer",
    requestType: "consultation",
    betaVisibility: "public",
    requiresPayment: true,
    enabled: false,
    humanService: true,
  },
  {
    serviceId: "in-person",
    categoryId: "consultation",
    label: "استشارة حضورية (45 دقيقة)",
    description: "في مكتب المحامي مع ملخص PDF رسمي بعد الجلسة",
    basePrice: 349,
    priceMode: "fixed",
    priceNote: "حضوري في مكتب المحامي - 45 دقيقة",
    route: "/dashboard/client/consultation/new?type=in-person",
    icon: "Users",
    receiverType: "lawyer",
    requestType: "consultation",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
    lawyerPriceRange: { min: 249, max: 750 },
  },
  {
    serviceId: "written-opinion",
    categoryId: "consultation",
    label: "رأي قانوني مكتوب",
    description: "تقرير قانوني مكتوب موقع من محام معتمد وصالح للاستشهاد به",
    basePrice: 79,
    priceMode: "fixed",
    priceNote: "يسلم خلال 2-3 أيام عمل",
    route: "/dashboard/client/consultation/new?type=written-opinion",
    icon: "FileText",
    receiverType: "lawyer",
    requestType: "consultation",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
    lawyerPriceRange: { min: 49, max: 199 },
  },
  {
    serviceId: "contract-draft",
    categoryId: "contracts",
    label: "صياغة عقد مخصص",
    description: "مسوّدة عقد مبسّطة استرشادية يكتبها الذكاء الاصطناعي من بياناتك، ولا تغني عن عقد يراجعه محامٍ",
    // q327 (owner package of 1 Nov 2026): no «ابتداءً من ٩٩ ر.س» — nothing
    // ever charged it (requiresPayment is false; the route is the AI tool).
    // The approved price is the tool's: ٥٠٠ نقطة for a contract (owner guide
    // §3.2, q326), what /ai/contract-drafter charges (CONTRACT_DRAFT_PRICE in
    // src/lib/ai/tools.ts; pricingApprovals.test.ts holds the two together —
    // the registry is not imported here, it would ride into every client
    // page). No riyal amount: 0. Migration 20261102_10 writes the same row.
    // Wave 1 task 6 (G): no plan grant includes contract drafting (founder
    // credits cover legal-drafter, contracts-pro, legal-opinion and wargaming;
    // the AI plan grants 0 points, owner ٢٩١), so the card no longer says
    // «مشمول في الباقة … أو ٥٠٠ نقطة»: mode "points" («بالنقاط») and the
    // note is the tool's price alone. No includedByPlan. Migration
    // 20261102_11 writes the same row (run it AFTER the deploy: older code
    // has no "points" label).
    // Owner ١٢٣ (batch l12 integration): the card opens «صائغ العقود المبسّط»
    // (/ai/simple-contract, individuals and businesses), not the lawyers'
    // /ai/contract-drafter. Its price is an admin setting (simple_contract_price,
    // 100 until set), so the note names no number. CODE ONLY: the DB row
    // (admin_pricing_catalog 'contract-draft', metadata.route / priceNote from
    // 20260518 / 20261102_11) still wins on /api/client-pricing until the
    // operator updates it (see the l12 integration report).
    basePrice: 0,
    priceMode: "points",
    priceNote: "بالنقاط، ويظهر سعره قبل كتابة العقد",
    route: "/ai/simple-contract",
    icon: "PencilSimple",
    receiverType: "ai_workspace",
    requestType: "ai_draft",
    betaVisibility: "public",
    requiresPayment: false,
    // No «الأكثر طلبا» tag (owner, Q164, 2026-10-03): no order data supports
    // a popularity claim. NOTE: migration 20260518 seeded the same tag into
    // admin_pricing_catalog.metadata, and /api/client-pricing lets that row
    // win (pricingRepository: metadata.tag ?? existing.tag) — the DB row must
    // be cleared too for the tag to disappear in production; migration
    // 20261102_10 clears it with the price.
    aiPowered: true,
  },
  {
    serviceId: "ai-letter",
    categoryId: "contracts",
    // Fix round 1b: was «صياغة خطاب رسمي بالذكاء الاصطناعي» / «والـ AI يصيغ
    // خطابك في دقيقة». No model runs there (ClientLetterWorkflow.tsx: a
    // guidance template, owner ruling س٣) — the card says what the page does.
    label: "خطاب رسمي من قالب استرشادي",
    description: "إنذار، إخطار، مطالبة، اعتراض - أدخل التفاصيل لتكوين مسودة من قالب، واطلب تدقيقها من المكتب",
    // Wave 1 task 6, fix round 1 (I3): no «مشمول في الباقة · أو 49 ر.س للخطاب».
    // No plan includes it and nothing charges 49: /dashboard/client/letters
    // fills a guidance template in the browser and debits nothing. So: free,
    // no riyal amount, no plan. (The DB row is a legacy enabled = false row
    // with no metadata.adminHidden, which the server loader never reads —
    // clientPricingServer.ts — so this code row is what the client services
    // page shows.)
    basePrice: 0,
    priceMode: "free",
    route: "/dashboard/client/letters",
    icon: "Envelope",
    receiverType: "ai_workspace",
    requestType: "ai_draft",
    betaVisibility: "public",
    requiresPayment: false,
    tag: "جديد",
  },
  {
    serviceId: "contract-analyze",
    categoryId: "contracts",
    label: "تحليل عقد وكشف المخاطر",
    description: "ارفع عقدك ونحلله ونحدد البنود الخطرة ومواطن الضعف",
    // Batch l14 (§حادي عشر #8): the approved doc's 250 points (§7ب.6), not
    // 79 riyals; no plan includes it. The detailed analysis is not running
    // for individuals yet, hence «قيد التفعيل».
    basePrice: 0,
    priceMode: "points",
    priceNote: "التحليل المفصّل ٢٥٠ نقطة (قيد التفعيل)",
    route: "/ai/analyze?mode=doc",
    icon: "Scan",
    receiverType: "ai_workspace",
    requestType: "ai_draft",
    betaVisibility: "public",
    requiresPayment: false,
    aiPowered: true,
  },
  {
    serviceId: "contract-review",
    categoryId: "contracts",
    label: "مراجعة من محام متخصص",
    description: "محام متخصص يراجع عقدك ويقدم تقريرا قانونيا مكتوبا",
    // q327 (owner package of 1 Nov 2026 §6.2.1): from 600 for individuals,
    // 800 for business. This is the individuals' price (migration 20261102_10
    // writes the same row). The business 800 lives in its own variant,
    // `contract-review-business` (audience "corporate", variantOf this id),
    // just below: service_id is admin_pricing_catalog's primary key, so one
    // service cannot hold two audience rows (migration 20261103_20).
    basePrice: 600,
    priceMode: "starting_from",
    priceNote: "سعر الأفراد؛ يُؤكَّد بعد الاطلاع على العقد",
    route: "/dashboard/client/requests/new?type=contract-review",
    icon: "MagnifyingGlass",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    // S6 (q327): the business price of `contract-review`. A VARIANT, never a
    // card: resolveClientService lends its price/mode/note to the base item
    // for a corporate viewer; the helpers in pricingRepository.ts skip it.
    // Migration 20261103_20 writes the same row; when that row exists it wins
    // here (an admin may edit its price).
    serviceId: "contract-review-business",
    audience: "corporate",
    variantOf: "contract-review",
    categoryId: "contracts",
    label: "مراجعة من محام متخصص",
    description: "محام متخصص يراجع عقدك ويقدم تقريرا قانونيا مكتوبا",
    basePrice: 800,
    priceMode: "starting_from",
    priceNote: "سعر الأعمال؛ يُؤكَّد بعد الاطلاع على العقد",
    route: "/dashboard/client/requests/new?type=contract-review",
    icon: "MagnifyingGlass",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "ai-case-eval",
    categoryId: "case-study",
    label: "تقييم أولي بالذكاء الاصطناعي",
    description: "أدخل تفاصيل قضيتك ونحلل نقاط القوة والضعف ومؤشرات قوة الأسانيد والمخاطر الإجرائية",
    // Batch l14 (§حادي عشر #8): the approved doc's 75 points (§7ب.5), not
    // 79 riyals. The detailed evaluation is not running yet: «قيد التفعيل».
    basePrice: 0,
    priceMode: "points",
    priceNote: "التقييم المفصّل ٧٥ نقطة (قيد التفعيل)",
    route: "/ai/analyze?mode=eval",
    icon: "Robot",
    receiverType: "ai_workspace",
    requestType: "ai_draft",
    betaVisibility: "public",
    requiresPayment: false,
    tag: "جديد",
    aiPowered: true,
  },
  {
    serviceId: "case-study",
    categoryId: "case-study",
    label: "دراسة قضية كاملة",
    description: "محام متخصص يدرس ملف قضيتك ويبيّن قوة الأسانيد والمخاطر الإجرائية",
    // Batch l14 (owner 23 Nov, §حادي عشر #7): the approved pricing doc of
    // 25 Oct (§7ب) — no later owner decision backs the higher number. The
    // «2x …» note meant nothing beside it. 20261204_20 writes the DB row.
    basePrice: 1500,
    priceMode: "starting_from",
    priceNote: "يُؤكَّد السعر بعد الاطلاع على الملف",
    route: "/dashboard/client/requests/new?type=case-study",
    icon: "Scales",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    tag: "موصى به",
    humanService: true,
  },
  {
    serviceId: "second-opinion",
    categoryId: "case-study",
    label: "رأي ثان في قضية قائمة",
    description: "لديك محام بالفعل؟ احصل على تقييم مستقل من محام آخر",
    basePrice: 600,
    priceMode: "starting_from",
    priceNote: "2x سعر الرأي القانوني المكتوب",
    route: "/dashboard/client/requests/new?type=second-opinion",
    icon: "Users",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "legal-research",
    categoryId: "case-study",
    label: "بحث قانوني متخصص",
    description: "بحث في الأنظمة واللوائح والأحكام القضائية ذات الصلة بقضيتك",
    basePrice: 800,
    priceMode: "starting_from",
    priceNote: "2x سعر البحث القانوني",
    route: "/dashboard/client/requests/new?type=legal-research",
    icon: "MagnifyingGlass",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "file-lawsuit",
    categoryId: "legal-filing",
    label: "لائحة دعوى ابتدائية",
    description: "تحرير لائحة دعوى جديدة أمام المحكمة المختصة",
    // Batch l14 (owner 23 Nov, §حادي عشر #7): the approved pricing doc of
    // 25 Oct (§7ب) — no later owner decision backs the higher number. The
    // «2x …» note meant nothing beside it. 20261204_20 writes the DB row.
    basePrice: 600,
    priceMode: "starting_from",
    priceNote: "يُؤكَّد السعر بعد الاطلاع على الملف",
    route: "/dashboard/client/requests/new?type=file-lawsuit",
    icon: "Gavel",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "appeal",
    categoryId: "legal-filing",
    label: "مذكرة استئناف",
    description: "تحرير مذكرة استئناف على حكم صادر من محكمة أدنى درجة",
    // Batch l14 (owner 23 Nov, §حادي عشر #7): the approved pricing doc of
    // 25 Oct (§7ب) — no later owner decision backs the higher number. The
    // «2x …» note meant nothing beside it. 20261204_20 writes the DB row.
    basePrice: 1800,
    priceMode: "starting_from",
    priceNote: "يُؤكَّد السعر بعد الاطلاع على الملف",
    route: "/dashboard/client/requests/new?type=appeal",
    icon: "Scales",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    // No «شائع» tag (owner, Q164): same unsupported popularity claim. The
    // 20260518 admin_pricing_catalog seed carries it too (see contract-draft).
    humanService: true,
  },
  {
    serviceId: "cassation",
    categoryId: "legal-filing",
    label: "مذكرة نقض / التماس",
    description: "تحرير مذكرة نقض أمام المحكمة العليا أو التماس إعادة النظر",
    // Batch l14 (owner 23 Nov, §حادي عشر #7): the approved pricing doc of
    // 25 Oct (§7ب) — no later owner decision backs the higher number. The
    // «2x …» note meant nothing beside it. 20261204_20 writes the DB row.
    basePrice: 2500,
    priceMode: "starting_from",
    priceNote: "يُؤكَّد السعر بعد الاطلاع على الملف",
    route: "/dashboard/client/requests/new?type=cassation",
    icon: "Scales",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "defense",
    categoryId: "legal-filing",
    label: "مذكرة رد أو دفاع",
    description: "تحرير مذكرة دفاع ردا على ادعاء أو مطالبة قائمة",
    basePrice: 1000,
    priceMode: "starting_from",
    priceNote: "2x سعر المحامي",
    route: "/dashboard/client/requests/new?type=defense",
    icon: "FileText",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "admin-objection",
    categoryId: "legal-filing",
    label: "اعتراض على قرار إداري",
    description: "صياغة مذكرة اعتراض رسمية على قرار جهة حكومية أو تنظيمية",
    basePrice: 800,
    priceMode: "starting_from",
    priceNote: "حسب تعقيد الاعتراض",
    route: "/dashboard/client/requests/new?type=admin-objection",
    icon: "Buildings",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "mediation",
    categoryId: "arbitration",
    label: "جلسة وساطة",
    description: "وسيط معتمد يجمع الطرفين للتوصل إلى تسوية ودية مرضية",
    basePrice: 800,
    priceMode: "starting_from",
    priceNote: "يشمل جلستين + وثيقة التسوية",
    route: "/dashboard/client/requests/new?type=mediation",
    icon: "Users",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    tag: "موصى به",
    humanService: true,
  },
  {
    serviceId: "full-arbitration",
    categoryId: "arbitration",
    label: "تحكيم تجاري كامل",
    description: "تمثيل كامل في إجراءات التحكيم التجاري أمام هيئة التحكيم",
    basePrice: 3000,
    priceMode: "custom",
    priceNote: "حسب تقييم المحكم",
    route: "/dashboard/client/requests/new?type=full-arbitration",
    icon: "Gavel",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "settlement",
    categoryId: "arbitration",
    label: "صياغة اتفاقية تسوية",
    description: "توثيق الاتفاق بين الأطراف في وثيقة قانونية ملزمة",
    basePrice: 399,
    priceMode: "starting_from",
    route: "/dashboard/client/requests/new?type=settlement",
    icon: "CheckCircle",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },

  {
    serviceId: "legal-notice",
    categoryId: "special",
    label: "إنذار قانوني رسمي",
    description: "صياغة وإرسال إنذار رسمي عبر البريد القضائي",
    basePrice: 400,
    priceMode: "starting_from",
    route: "/dashboard/client/requests/new?type=legal-notice",
    icon: "Receipt",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    tag: "الأسرع",
    humanService: true,
  },
  {
    serviceId: "power-of-attorney",
    categoryId: "special",
    label: "توثيق وكالة قانونية",
    description: "إعداد وصياغة الوكالة القانونية + توجيه لإتمام التوثيق",
    basePrice: 600,
    priceMode: "starting_from",
    route: "/dashboard/client/requests/new?type=power-of-attorney",
    icon: "Stamp",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "inheritance",
    categoryId: "special",
    label: "قسمة تركة وحصر الورثة",
    description: "تقييم الحصص القانونية + مساعدة في إجراءات التوثيق القضائي",
    basePrice: 1000,
    priceMode: "starting_from",
    route: "/dashboard/client/requests/new?type=inheritance",
    icon: "Users",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "enforce-judgment",
    categoryId: "special",
    label: "متابعة تنفيذ حكم",
    description: "رفع طلب تنفيذ حكم قضائي صادر + متابعة الإجراءات أمام قلم التنفيذ",
    // Batch l14 (owner 23 Nov, §حادي عشر #7): the approved pricing doc of
    // 25 Oct (§7ب) — no later owner decision backs the higher number. 20261204_20 writes the DB row.
    basePrice: 950,
    priceMode: "starting_from",
    priceNote: "إجراء تنفيذي - يختلف عن الصياغة",
    route: "/dashboard/client/requests/new?type=enforce-judgment",
    icon: "Gavel",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "translation",
    categoryId: "special",
    label: "ترجمة قانونية معتمدة",
    description: "ترجمة مستنداتك القانونية باعتماد رسمي",
    // Owner v9, 16 Dec 2026 (decision 11): «يبدأ من ١٥٠ ر.س / صفحة» everywhere. The
    // number is the price itself (formatClientServicePrice adds «/ صفحة»), so no
    // second figure is typed in a note. 20270117_51 writes the DB row.
    basePrice: 150,
    priceMode: "per_page",
    route: "/dashboard/client/requests/new?type=translation",
    icon: "Translate",
    receiverType: "lawyer",
    requestType: "service",
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
  {
    serviceId: "general",
    categoryId: "special",
    label: "طلب عام",
    description: "طلب قانوني غير مصنف يتم توجيهه حسب نوعه",
    basePrice: 500,
    priceMode: "starting_from",
    // Owner Q42: «طلب عام» is open to clients at an ESTIMATED minimum of
    // ٥٠٠ ر.س. formatClientServicePrice renders «يبدأ من ٥٠٠ ر.س»; this note
    // says the figure is an estimate, not a quote.
    priceNote: "سعر تقديري — يُحدَّد السعر النهائي بعد مراجعة الطلب",
    route: "/dashboard/client/requests/new?type=general",
    icon: "ShieldStar",
    receiverType: "lawyer",
    requestType: "service",
    // Was "internal" (hidden from clients) — Q42 makes it client-facing.
    // NOTE: the admin_pricing_catalog seed row (20260518) still says
    // beta_visibility 'internal' and enabled false. The server loader
    // (clientPricingServer.ts) reads a disabled row only when an admin hid it
    // on purpose (metadata.adminHidden), so this constant is what clients get
    // until an admin enables that row — and then the row's own visibility wins.
    betaVisibility: "public",
    requiresPayment: true,
    humanService: true,
  },
];
