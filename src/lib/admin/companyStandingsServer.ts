/** companyStandingsServer.ts — reads what companyStandings.ts describes (release 32). Relative imports, so `node --test` loads it. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { readSeatsHeld } from "../payments/librarySeatCheckout.ts";
import type { CompanyStanding } from "./companyStandings.ts";

interface CompanyRow { id: string; owner_user_id: string; full_answers_verified_at?: string | null }

/** The standing of each company, in the order given. Never throws for a failed read. */
export async function readCompanyStandings(admin: SupabaseClient, companies: CompanyRow[], may: { level: boolean; seats: boolean }): Promise<CompanyStanding[]> {
  const marked = may.level ? companies.filter((c) => c.full_answers_verified_at) : [];
  let companyAccounts: Set<string> | null = new Set();
  if (marked.length > 0) {
    const { data, error } = await admin.from("profiles").select("id").eq("user_type", "corporate").in("id", marked.map((c) => c.owner_user_id));
    if (error) console.error("[admin/corporates] reading the owners' account types failed:", error.code);
    companyAccounts = error ? null : new Set(((data ?? []) as Array<{ id: string }>).map((p) => p.id));
  }
  // ponytail: one call a company; a grouped function when there are hundreds of them
  return Promise.all(companies.map(async (c) => ({
    ...(may.level && {
      fullLevel: c.full_answers_verified_at === undefined ? null
        : c.full_answers_verified_at === null ? false
        : companyAccounts === null ? null : companyAccounts.has(c.owner_user_id),
    }),
    ...(may.seats && { librarySeats: await readSeatsHeld(admin, { kind: "business", id: c.id }) }),
  })));
}
