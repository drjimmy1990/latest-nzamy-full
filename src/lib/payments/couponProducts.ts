import { isFounderPlan, isOnSale, PRICE_BOOK } from "../pricing/priceBook.ts";

/**
 * couponProducts.ts — the products a discount code is for (L-28 / L-30).
 *
 * Release 30 (owner v9, 16 Dec 2026): the allow list replaces the exclusion
 * rule for good — no environment switch is left. A NEW discount code is not
 * saved without its products (productScopeWrite); checkout refuses a product
 * that is not listed, and a code with neither a list nor an exclusion rule
 * discounts nothing (couponRules.evaluateCoupon + couponScopeState). Codes
 * saved with the older exclusion rule keep working by it until the admin
 * chooses their products, one code at a time: nothing is converted on its own.
 * Gift codes (free plan, points, library days) have no lists and are untouched.
 */
export const couponProducts = Object.values(PRICE_BOOK).filter(item =>
  (item.kind === "plan" || item.kind === "library") && isOnSale(item) && !item.stagePrices && !isFounderPlan(item));
export const SERVICES_SCOPE = "kind:service";
export const SERVICES_LABEL_AR = "الخدمات الفردية";
export const SERVICE_CAP_AR = "لا يمكن اختيار الخدمات مع سقف خصم ١٠٠٪. عدّل النطاق أو قيمة الخصم.";
const ids = new Set([SERVICES_SCOPE, ...couponProducts.map(p => p.id)]);
export function invalidServiceCap(products: readonly string[] | undefined, cap: unknown) {
  return products?.includes(SERVICES_SCOPE) && Number(cap) >= 100;
}
export const PICK_PRODUCTS_AR = "اختر منتجًا متاحًا واحدًا على الأقل من قائمة «يصلح له».";

export function storedScope(meta?: Record<string, unknown> | null): string[] | undefined {
  if (!meta || !Object.hasOwn(meta, "allowed_items")) return undefined;
  const list = meta.allowed_items;
  return Array.isArray(list) && list.every(id => typeof id === "string") ? [...new Set<string>(list)] : [];
}

/** A discount code's scope: its own product list, the older exclusion rule, or neither. */
export type CouponScopeState = "listed" | "exclusions" | "none";

/** Every row excludes «topup» (the column's own check), so that alone is no rule. */
function hasExclusionRule(kinds: unknown, items: unknown): boolean {
  return (Array.isArray(kinds) && kinds.some(k => typeof k === "string" && k !== "topup")) ||
    (Array.isArray(items) && items.some(id => typeof id === "string" && id.trim() !== ""));
}

export function couponScopeState(row: { excluded_kinds?: unknown; metadata?: Record<string, unknown> | null }): CouponScopeState {
  if (storedScope(row.metadata) !== undefined) return "listed";
  return hasExclusionRule(row.excluded_kinds, row.metadata?.excluded_items) ? "exclusions" : "none";
}

/** The covered products in words: each by its name, or «كل …» when every product of a kind on sale is there. */
export function scopeLabelAr(items: readonly { id: string; kind: string; labelAr: string }[], services: boolean): string {
  const names: string[] = [];
  for (const [kind, allAr] of [["plan", "كل الباقات"], ["library", "كل مدد المكتبة القانونية"]] as const) {
    const mine = items.filter(p => p.kind === kind);
    const all = couponProducts.filter(p => p.kind === kind).length;
    if (mine.length > 1 && mine.length === all) names.push(allAr);
    else names.push(...new Set(mine.map(p => p.labelAr)));
  }
  if (services) names.push(SERVICES_LABEL_AR);
  return names.join("، ");
}

// Preview the intersection only. Never silently replace a legacy coupon on an unrelated edit.
export function previewProducts(kinds: readonly string[] = [], items: readonly string[] = []) {
  const blocked = new Set(items.map(id => id.trim().toLowerCase()));
  return [...(kinds.includes("service") ? [] : [SERVICES_SCOPE]),
    ...couponProducts.filter(p => !kinds.includes(p.kind) && !blocked.has(p.id)).map(p => p.id)];
}

type ScopeResult = { ok: false; error: string } | { ok: true; products?: string[]; fields?: {excludedKinds: string[]; excludedItems: string[]} };
export function productScopeWrite(type: unknown, body: Record<string, unknown>,
  prior: Record<string, unknown> | null): ScopeResult {
  const discount = type === "fixed" || type === "percentage";
  const meta = (prior?.metadata ?? null) as Record<string, unknown> | null;
  if (body.allowedItems === undefined) {
    if (!discount) return { ok: true };
    if (!prior) return { ok: false, error: PICK_PRODUCTS_AR };
    if (body.excludedKinds === undefined && body.excludedItems === undefined) return { ok: true };
    if (storedScope(meta) !== undefined) {
      return { ok: false, error: "حدّث قائمة المنتجات المسموح بها من محرّر الكوبون." };
    }
    // an older code keeps its rule; emptying it would leave a code that covers nothing
    return hasExclusionRule(body.excludedKinds ?? prior.excluded_kinds, body.excludedItems ?? meta?.excluded_items)
      ? { ok: true } : { ok: false, error: PICK_PRODUCTS_AR };
  }
  if (!discount) return { ok: false, error: "تحديد المنتجات غير متاح لهذا الكود." };
  const list = body.allowedItems;
  if (!Array.isArray(list) || !list.length || !list.every(id => typeof id === "string" && ids.has(id))) {
    return { ok: false, error: PICK_PRODUCTS_AR };
  }
  if (body.excludedItems !== undefined || body.excludedKinds !== undefined) {
    return { ok: false, error: "لا تجمع بين قائمة المنتجات المسموح بها والاستثناءات." };
  }
  const products = [...new Set<string>(list)];
  const selected = new Set(products);
  // Mirror into the old fields for older readers. A new product still needs explicit approval.
  const excludedKinds = ["topup", ...(selected.has(SERVICES_SCOPE) ? [] : ["service"]), ...["plan","library"].filter(kind =>
    !couponProducts.some(p => p.kind === kind && selected.has(p.id)))];
  const excludedItems = couponProducts.filter(p => !selected.has(p.id)).map(p => p.id);
  return { ok: true, products, fields: { excludedKinds, excludedItems } };
}
