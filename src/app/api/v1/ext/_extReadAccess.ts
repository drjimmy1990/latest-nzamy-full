import { NextResponse } from "next/server";
import { getLibraryAccessForUser } from "@/lib/access-control";
import type { ExtAccess } from "@/lib/ext/extLibrary";
import { extError, extJson } from "./_extAuth";
import { extLibraryClosed } from "./_extLibraryAccess";
import { readLibraryAccountAccess } from "@/lib/library/accountAccessServer";
import { LIBRARY_ACCOUNT_LOCKED_CODE, libraryAccountLockedMessage } from "@/lib/library/accountAccess";

/**
 * The checks every library read through a token starts with: the library's closed switch,
 * the account type's library switch (owner item 9 — the website's own lock, so a token never
 * reads what the account's own session may not; v3: never an individual), then the reader's own entitlement (full access, whitelist, free principles). A failed
 * entitlement read answers 503, never "entitled".
 */
export async function extReadGate(userId: string, rid: string): Promise<{ access: ExtAccess } | NextResponse> {
  const closed = await extLibraryClosed(userId);
  if (closed) {
    return extError(closed.status, "library_locked", String(closed.body.error ?? "المكتبة مغلقة مؤقتًا."), rid, {}, { "Retry-After": "3600" });
  }
  // Never throws; a failed read is closed.
  const account = await readLibraryAccountAccess(userId);
  if (!account.allowed) return extError(403, LIBRARY_ACCOUNT_LOCKED_CODE, libraryAccountLockedMessage(account.accountKey), rid);
  try {
    const a = await getLibraryAccessForUser(userId);
    return { access: { hasFullAccess: a.hasFullAccess === true, whitelistedSlugs: a.whitelistedSlugs ?? [], freeItemsByType: a.freeItemsByType ?? {} } };
  } catch (err) {
    console.error("[ext] entitlement read failed:", (err as { name?: string } | null)?.name ?? "error");
    return extError(503, "unavailable", "تعذّر التحقق من اشتراكك الآن — حاول بعد قليل.", rid);
  }
}

export { extJson };
