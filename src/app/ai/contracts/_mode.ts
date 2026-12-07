/**
 * l28 Track M item D (owner ٩): the review of «محترف العقود» has its own address.
 * /ai/contract-negotiator is a 308 here (next.config.ts), and the hub's «مراجعة
 * وتفاوض عقد» card and AI_TOOL_PAGES (contract-review, contract-negotiator) link it.
 *
 * Only `review` is read. `?mode=draft` (the templates' links) changes nothing: the
 * draft is reserved for some consultants (owner ١٤٦), and its own button decides.
 *
 * Pure: no imports, so node --test runs it.
 */
export const CONTRACT_REVIEW_HREF = "/ai/contracts?mode=review";

export type ContractsUrlMode = "review";

export function contractsModeFor(param: string | null | undefined): ContractsUrlMode | null {
  return param === "review" ? "review" : null;
}
