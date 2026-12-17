import { isFounderPlan, isOnSale, PRICE_BOOK } from "../pricing/priceBook.ts";

// Rollout follows the remaining L-31 catalog work. Existing scopes are always enforced.
export const productPickerEnabled = process.env.NEXT_PUBLIC_COUPON_PRODUCT_PICKER === "1";
export const couponProducts = Object.values(PRICE_BOOK).filter(item =>
  (item.kind === "plan" || item.kind === "library") && isOnSale(item) && !item.stagePrices && !isFounderPlan(item));
export const SERVICES_SCOPE = "kind:service";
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

// Preview the intersection only. Never silently replace a legacy coupon on an unrelated edit.
export function previewProducts(kinds: readonly string[] = [], items: readonly string[] = []) {
  const blocked = new Set(items.map(id => id.trim().toLowerCase()));
  return [...(kinds.includes("service") ? [] : [SERVICES_SCOPE]),
    ...couponProducts.filter(p => !kinds.includes(p.kind) && !blocked.has(p.id)).map(p => p.id)];
}

type ScopeResult = { ok: false; error: string } | { ok: true; products?: string[]; fields?: {excludedKinds: string[]; excludedItems: string[]} };
export function productScopeWrite(type: unknown, body: Record<string, unknown>,
  prior: Record<string, unknown> | null, enabled = productPickerEnabled): ScopeResult {
  const discount = type === "fixed" || type === "percentage";
  const scoped = storedScope(prior?.metadata as Record<string, unknown> | null) !== undefined;
  if (body.allowedItems === undefined) {
    if (!prior && enabled && discount) return { ok: false, error: PICK_PRODUCTS_AR };
    if (scoped && (body.excludedKinds !== undefined || body.excludedItems !== undefined)) {
      return { ok: false, error: "حدّث قائمة المنتجات المسموح بها من محرّر الكوبون." };
    }
    return { ok: true };
  }
  if (!discount || (!enabled && !scoped)) return { ok: false, error: "تحديد المنتجات غير متاح لهذا الكود." };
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
