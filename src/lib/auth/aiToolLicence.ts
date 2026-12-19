/**
 * aiToolLicence.ts — release 32 (owner v10, 19 Dec 2026, answer ١ of release 29): the
 * lawyers of the platform's own team work under its supervision, so the AI tools that
 * wait for a verified licence are open to them.
 *
 * `internalTeam` is one separate fact: an ENABLED row in public.team_controls, read
 * with the service client for the id the caller's gate verified. It is not part of
 * VerifiedProviderFacts on purpose: contracts, fee statements, invoices, purchases,
 * the market, the community and the lawyers' directory keep asking verifiedProvider.ts,
 * which knows nothing of the team. aiToolLicence.test.ts lists the only files that may
 * import this one. Nothing is written: the account stays unverified, and switching the
 * member off in the card closes the tools at once.
 *
 * A licence the administration SUSPENDED stays refused, team or not. A failed read of
 * the team is the ordinary refusal. Relative imports, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifiedProviderDecision, type VerifiedProviderDecision } from "./verifiedProvider.ts";
import { readVerifiedProviderFacts } from "./verifiedProviderRead.ts";

/** Is this account an enabled member of the internal team? false when it cannot be read. */
export async function readInternalTeam(svc: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const { data, error } = await svc.from("team_controls").select("enabled").eq("user_id", userId).maybeSingle();
    if (error) {
      console.error("[aiToolLicence] reading the internal team failed:", error.code ?? "no-code");
      return false;
    }
    return (data as { enabled?: unknown } | null)?.enabled === true;
  } catch (err) {
    console.error("[aiToolLicence] reading the internal team threw:", err instanceof Error ? err.name : "error");
    return false;
  }
}

/** The licence decision of the AI tools: verifiedProvider.ts, then the internal team's lawyers. */
export async function aiToolLicence(svc: SupabaseClient, userId: string, userType: string): Promise<VerifiedProviderDecision> {
  const facts = await readVerifiedProviderFacts(svc, userId, userType);
  const decision = verifiedProviderDecision(facts);
  if (decision.ok || decision.status !== 403 || userType !== "lawyer" || facts?.lawyerStatus === "suspended") return decision;
  return (await readInternalTeam(svc, userId)) ? { ok: true } : decision;
}
