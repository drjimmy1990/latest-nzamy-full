import { readStaffRole } from "@/lib/access-control";
import { MARKETING_CHECK_UNAVAILABLE_AR } from "@/lib/auth/marketingAccess";
import { marketingAccessGate } from "@/lib/auth/marketingAccessServer";
import { noStore, readStaffMfaCaller } from "@/lib/auth/staffMfaRoute";

/**
 * GET /api/v1/auth/marketing-access — owner 2026-12-08 decision 4: what a
 * «تسويق» account still has to complete before its console page opens
 * (src/lib/auth/marketingAccess.ts). The console guard
 * (src/app/dashboard/admin/AdminPageGuard.tsx) shows the checklist from it.
 *
 * Outside /api/v1/admin on purpose: the admin APIs answer 403
 * marketing_requirements until the rules are met, so the page that explains
 * them must not stand behind them (as /api/v1/auth/mfa/*).
 *
 *   200 { applies: false }                       not a marketing account
 *   200 { applies: true, ok: true, missing: [] }
 *   200 { applies: true, ok: false, missing: ["two_factor" | "two_factor_code" | "phone" | "device", …] }
 *   401 / 503 as every gate; 503 when the role or the phone gate could not be read.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const caller = await readStaffMfaCaller();
  if (!caller.ok) return caller.response;
  if (!caller.isStaff) return noStore({ applies: false });

  const { role, readFailed } = await readStaffRole(caller.user.id);
  if (readFailed) return noStore({ error: MARKETING_CHECK_UNAVAILABLE_AR }, 503);
  if (role !== "marketing") return noStore({ applies: false });

  const gate = await marketingAccessGate(caller.user.id, { enrolled: caller.enrolled, aal: caller.aal });
  if (gate.ok) return noStore({ applies: true, ok: true, missing: [] });
  if ("unavailable" in gate) return noStore({ error: MARKETING_CHECK_UNAVAILABLE_AR }, 503);
  return noStore({ applies: true, ok: false, missing: gate.missing });
}
