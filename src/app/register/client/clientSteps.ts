/**
 * clientSteps.ts — the client form's steps (L-31 phase 2, the individual's
 * plans step; plan reports/l31-plans-screen-PLAN.md «Phase 2 — Individual»).
 *
 * An individual chooses a plan between «بياناتك» and «كلمة المرور»; the other
 * client types keep their three steps. The plans step is the value "plans",
 * not a number, so «كلمة المرور» stays step 3 and «مكتمل» step 4 for every
 * type — every `step === 3` on the page (terms, Turnstile, signUp, the auth
 * error) stays as it was.
 *
 * Pure: no imports, so `node --test` loads it (clientSteps.test.ts).
 */

export type ClientStep = 1 | 2 | "plans" | 3 | 4;

const WITH_PLANS: readonly ClientStep[] = Object.freeze([1, 2, "plans", 3, 4] as const);
const WITHOUT_PLANS: readonly ClientStep[] = Object.freeze([1, 2, 3, 4] as const);

/** The steps in order: with the plans step for an individual. */
export function clientStepOrder(withPlans: boolean): readonly ClientStep[] {
  return withPlans ? WITH_PLANS : WITHOUT_PLANS;
}

/** Where a step sits in an order that lacks it: "plans" sits after step 2. */
function indexIn(step: ClientStep, order: readonly ClientStep[]): number {
  const i = order.indexOf(step);
  return i >= 0 ? i : order.indexOf(2);
}

/** The step after this one (the last stays put). A type changed back to one with no plans step goes on from step 2's place. */
export function nextClientStep(step: ClientStep, order: readonly ClientStep[]): ClientStep {
  if (!order.includes(step)) return order[Math.min(indexIn(step, order) + 1, order.length - 1)];
  return order[Math.min(order.indexOf(step) + 1, order.length - 1)];
}

/** The step before this one (the first stays put). */
export function prevClientStep(step: ClientStep, order: readonly ClientStep[]): ClientStep {
  if (!order.includes(step)) return order[indexIn(step, order)];
  return order[Math.max(order.indexOf(step) - 1, 0)];
}

/** 1-based place in the order, for «خطوة ٣ من ٤» and the step tracker. */
export function stepPosition(step: ClientStep, order: readonly ClientStep[]): number {
  return indexIn(step, order) + 1;
}

/** The side tracker's labels, in order. */
export function clientStepLabels(withPlans: boolean, isAr: boolean): string[] {
  const labels = isAr
    ? ["نوع الحساب", "بياناتك", "الباقة", "كلمة المرور", "مكتمل"]
    : ["Account Type", "Your Info", "Plan", "Password", "Done"];
  return withPlans ? labels : labels.filter((_, i) => i !== 2);
}
