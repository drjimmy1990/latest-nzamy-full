/**
 * accountFactsServer.ts — reads public.admin_account_facts (20261215_71) for
 * the admin user routes (batch l20, LIVE-29-01/02). The caller has already
 * passed requireStaff and holds the service client.
 *
 * null when the facts cannot be read — the function not installed yet
 * (PGRST202 / 42883) or a failed read: the screens then show «—», the page
 * never fails. Logged once per cause.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { accountFactsMissing, parseAccountFactsRows, type AccountFacts } from "./accountFacts";

const logged = new Set<string>();
function logOnce(code: string | undefined) {
  const key = code ?? "?";
  if (logged.has(key)) return;
  logged.add(key);
  console.error(
    accountFactsMissing(code)
      ? "[admin] account facts: 20261215_71 has not run yet"
      : `[admin] account facts unavailable: ${key}`,
  );
}

export async function readAccountFacts(admin: SupabaseClient, userIds: string[]): Promise<Map<string, AccountFacts> | null> {
  if (userIds.length === 0) return new Map();
  try {
    const result = await admin.rpc("admin_account_facts", { p_users: userIds });
    if (result.error) {
      logOnce(result.error.code);
      return null;
    }
    return parseAccountFactsRows(result.data);
  } catch {
    logOnce("exception");
    return null;
  }
}
