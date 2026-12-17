/**
 * couponForAccount.ts — a code bound to chosen accounts (owner v9 OWN16-04,
 * 16 Dec 2026: a personal discount or a free plan given by the management).
 * `metadata.only_accounts` lists the accounts; for anybody else the code does
 * not exist, so a shared or guessed code gives nothing and tells nothing.
 *
 * Every place that reads a coupon by its code for a buyer passes the row
 * through here: checkout and its preview (payments/couponServer.ts), the
 * account's code box (payments/couponRedeemCore.ts) and /redeem.
 *
 * Pure: no imports, so `node --test` loads it (couponForAccount.test.ts).
 */

export const ONLY_ACCOUNTS_KEY = "only_accounts";

/** The row for this account, or null when the code is bound to others. A malformed list binds it to nobody. */
export function couponForAccount<T extends object>(row: T | null, userId: string): T | null {
  const metadata = (row as { metadata?: unknown } | null)?.metadata;
  if (!row || !metadata || typeof metadata !== "object" || !Object.hasOwn(metadata, ONLY_ACCOUNTS_KEY)) return row;
  const bound = (metadata as Record<string, unknown>)[ONLY_ACCOUNTS_KEY];
  return Array.isArray(bound) && bound.some((id) => typeof id === "string" && id.toLowerCase() === userId.toLowerCase()) ? row : null;
}
