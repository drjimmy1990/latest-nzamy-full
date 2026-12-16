export type AdminReadinessStatus = "working" | "no_save" | "no_ui" | "risk";

export type AdminDiscountType = "percentage" | "fixed";
export type AdminCouponStatus = "active" | "scheduled" | "expired" | "disabled";
/** l20 (L20-09): + «أيام مكتبة إضافية» (library_days) and «حزمة مركّبة» (bundle_grant: days + points). */
export type AdminCouponType = "discount" | "points" | "free_plan" | "library_days" | "bundle";
export type AdminEligibleRole =
  | "client"
  | "business"
  | "micro"
  | "lawyer"
  | "firm"
  | "provider"
  | "government"
  | "ngo"
  // l20: a lawyer account limited by practice kind (metadata.lawyer_scope)
  | "advocate"
  | "consultant";

/** سجل استخدام واحد لكوبون — Backend-ready */
export interface CouponUsageRecord {
  usedBy: string;
  usedByRole: AdminEligibleRole;
  usedAt: string;
  usedFromDevice: string; // "Desktop Chrome" — no IP
  appliedTo: string;
  discountApplied: number;
}

export interface AdminCoupon {
  code: string;
  discountType: AdminDiscountType;
  value: number;
  usageLimit: number;
  usedCount: number;
  startsAt: string;
  expiresAt: string;
  status: AdminCouponStatus;
  eligibleRoles: AdminEligibleRole[];
  /** صافي الطلب الأدنى قبل الضريبة (ر.س) — مطلوب لكوبون الخصم (P7) */
  minOrderAmount?: number;
  /** سقف الخصم ٪ من صافي الطلب (max_discount_pct، الافتراضي ٢٥ وحتى ١٠٠ منذ l14) — S6-T12 */
  maxDiscountPct?: number;
  /** أنواع الطلبات المستثناة (excluded_kinds؛ الشحن دائماً) — S6-T12 */
  excludedKinds?: string[];
  /** للطلب المدفوع الأول فقط (metadata.first_paid_order_only) — S6-T12 */
  firstPaidOrderOnly?: boolean;
  /** منتجات دفتر الأسعار المستثناة (metadata.excluded_items) — S6-T12 */
  excludedItems?: string[];
  allowedItems?: string[];
  /** «الغرض» (coupons.purpose، إلزامي لكل كود جديد) — l14، 20261204_60 */
  purpose?: string;
  /** coupons.updated_at as loaded — sent back as expectedUpdatedAt (review M1) */
  updatedAt?: string;
  // 🆕 حقول التتبع — Backend-ready
  couponType?: AdminCouponType;
  pointsGranted?: number;
  planGranted?: string;
  /** l16 (A-07): the granted plan's billing (coupons.metadata.grant_billing) */
  planBilling?: string;
  /** l20 (20261215_30): the library days a library-days / bundle code adds (coupons.library_days_granted) */
  libraryDays?: number;
  /** l20: how long this code's points last, in days (coupons.gift_points_valid_days; 0 = the platform's gift_valid_days) */
  giftPointsValidDays?: number;
  createdAt?: string;
  createdByAdmin?: string;
  createdFromDevice?: string;
  usageLog?: CouponUsageRecord[];
}

// ─── روابط ترويجية لمقدمي الخدمات ───────────────────────────────────────────

export type PromoLinkStatus = "active" | "paused" | "expired" | "depleted";
export type PromoLinkType = "percentage_off" | "fixed_off" | "free";

/** سجل استخدام رابط ترويجي — Backend-ready */
export interface PromoLinkUsage {
  clientName: string;
  clientId: string;
  usedAt: string;
  serviceBooked: string;
  originalPrice: number;
  finalPrice: number;
  isNewClient: boolean;
}

/**
 * رابط ترويجي يُنشئه محامي/مزود ويروّج به لخدماته — Backend-ready.
 * المزود لا يدفع شيئاً؛ الخصم يطبّق على حصة المنصة أو يُتفق عليه.
 */
export interface ProviderPromoLink {
  id: string;
  slug: string;
  fullUrl: string;
  // المزود
  providerId: string;
  providerName: string;
  providerType: "lawyer" | "firm" | "provider";
  // العرض
  promoType: PromoLinkType;
  value: number;
  targetService: string;
  targetServiceLabel: string;
  // الحدود
  maxUses: number;
  usedCount: number;
  startsAt: string;
  expiresAt: string;
  status: PromoLinkStatus;
  // التتبع
  createdAt: string;
  createdFromDevice?: string;
  usageLog: PromoLinkUsage[];
  // إحصائيات
  totalClicks: number;
  conversionRate: number;
}

export type AdminTeamAccessLevel =
  | "Super Admin"
  | "Legal Reviewer"
  | "Content Editor"
  | "Community Moderator"
  | "Support Agent";

export type AdminTeamMemberStatus = "active" | "suspended" | "pending";

export interface AdminTeamMember {
  id: string;
  name: string;
  email: string;
  role: string;
  accessLevel: AdminTeamAccessLevel;
  permissions: string[];
  status: AdminTeamMemberStatus;
  lastActive: string;
}

export type PlatformContentType = "article" | "law" | "page";
export type PlatformContentStatus = "published" | "draft" | "review" | "archived";

export interface PlatformContentItem {
  id: string;
  slug?: string;
  type: PlatformContentType;
  title: string;
  status: PlatformContentStatus;
  seoScore?: number;
  author: string;
  revision: number;
  publishedAt?: string;
}

export interface LegalLibrarySystem {
  id: string;
  title: string;
  category: string;
  sourceUrl: string;
  articlesCount: number;
  amendmentsCount: number;
  status: Extract<PlatformContentStatus, "published" | "draft" | "archived">;
  lastUpdated: string;
}

export type CommunityModerationStatus = "pending" | "approved" | "rejected" | "escalated";

export interface CommunityModerationItem {
  id: string;
  postId: string;
  postTitle: string;
  reportReason: string;
  reporter: string;
  assignedModerator?: string;
  status: CommunityModerationStatus;
  createdAt: string;
}

export interface AdminAuditEvent {
  id: string;
  actor: string;
  action: string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  timestamp: string;
}

export type AdminPricingScope =
  | "individual"
  | "business"
  | "micro"
  | "lawyer"
  | "firm"
  | "provider"
  | "government"
  | "ngo"
  | "platform";

export type AdminPricingStatus = "live" | "beta" | "draft" | "disabled";
export type AdminPricingModel = "one_time" | "monthly" | "annual" | "annual_seats_points" | "points_topup" | "hybrid_annual_points" | "commission_tiered" | "platform_fee" | "custom_contract";

export interface AdminPricingItem {
  id: string;
  scope: AdminPricingScope;
  name: string;
  priceMonthly: number;
  priceYearly?: number;
  includedCredits?: number;
  pricingModel?: AdminPricingModel;
  baseSeats?: number;
  minMonthlyCommitment?: number;
  extraSeatPrice?: number;
  maxSeats?: number | null;
  billingMetric?: "seat" | "points" | "case" | "service" | "percentage" | "custom";
  platformFeePct?: number;
  status: AdminPricingStatus;
  betaLocked: boolean;
  notes: string;
}

export type AdminFeatureEnvironment = "production" | "staging" | "beta";
export type AdminFeatureCategory = "AI" | "Marketplace" | "Beta" | "Core" | "Billing" | "Content";

export interface AdminFeatureFlag {
  id: string;
  key: string;
  name: string;
  description: string;
  category: AdminFeatureCategory;
  environments: Record<AdminFeatureEnvironment, boolean>;
  teardownNote: string;
}
