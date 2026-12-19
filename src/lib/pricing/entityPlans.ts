/**
 * entityPlans.ts — which view /plans shows an account that has no plans step
 * of its own (owner v10, 19 Dec 2026, live note 8). The plans step
 * (plansStep.ts) also runs inside sign-up, where a company and a small
 * establishment are deferred, so they are not added there: /plans draws them
 * through EntityPlans instead of one link to /pricing.
 *
 * Pure: a type-only import, so `node --test` loads it.
 */
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";

export type EntityPlansKind = "companies" | "micro" | "admin";

const KIND: ReadonlyMap<unknown, EntityPlansKind> = new Map([
  ["corporate", "companies"],
  ["micro", "micro"],
  ["admin", "admin"],
]);

export function entityPlansKind(userType: string | null | undefined): EntityPlansKind | null {
  return KIND.get(userType) ?? null;
}

/** One account type's prices on /pricing (pricingAudienceFromParams reads the tab's own name). */
export function audiencePricesHref(audience: AudienceTab): string {
  return `/pricing?audience=${audience}`;
}
