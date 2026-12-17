/**
 * companyCasesAccess.ts — who opens «القضايا والنزاعات» of a company.
 * ─────────────────────────────────────────────────────────
 * Owner v9 (16 Dec 2026), rule ح١٥: «باقة الجهة تحكمها صلاحية الدور والإسناد؛
 * وباقة عضو شخصية لا تفتح قضايا الشركة». Two questions, both answered on the
 * server with the service client (a member cannot read the company's
 * subscription, and his own must not count):
 *
 *   role  — the company owner, or an ACTIVE member in a case role
 *           (BUSINESS_CASE_READER_ROLES = public.business_case_reader, which is
 *           also what RLS applies to the rows themselves);
 *   plan  — a running plan of the COMPANY: its owner's account, or the company
 *           entity itself. The step is unchanged («business-litigation» = pro).
 *
 * Any failed read is "unreadable": the page stays shut and offers a retry.
 * The rows are not widened or narrowed here: RLS decides them by role and
 * assignment, and an order the caller filed himself stays in «طلباتي».
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUSINESS_CASE_READER_ROLES } from "../auth/businessMembershipAccess.ts";
import { effectiveTier, type ActivePlanRow } from "../entitlementGrantRules.ts";
import { FEATURE_GATES, TIER_RANK } from "../../hooks/featureAccess.ts";

export type CompanyCasesAccess = "open" | "company_plan" | "role" | "none" | "unreadable";

export interface CompanyCasesReads {
  ownsCompany: boolean;
  /** the caller's ACTIVE membership role in the company, or null */
  role: string | null;
  /** active subscriptions of the company (owner's account or the entity) */
  companyPlans: readonly ActivePlanRow[];
}

export function companyCasesDecision(reads: CompanyCasesReads, nowMs: number): Exclude<CompanyCasesAccess, "none" | "unreadable"> {
  const roleOk = reads.ownsCompany || (BUSINESS_CASE_READER_ROLES as readonly string[]).includes(reads.role ?? "");
  if (!roleOk) return "role";
  const tier = effectiveTier(reads.companyPlans, nowMs, TIER_RANK) as keyof typeof TIER_RANK;
  return TIER_RANK[tier] >= TIER_RANK[FEATURE_GATES["business-litigation"]] ? "open" : "company_plan";
}

/** `admin` is the service client; the caller's id comes from his verified session. */
export async function readCompanyCasesAccess(
  admin: SupabaseClient,
  userId: string,
  nowMs: number = Date.now(),
): Promise<{ access: CompanyCasesAccess }> {
  const failed = (what: string, code?: string | null) => {
    console.error(`[companyCasesAccess] ${what} read failed:`, code ?? "no-code");
    return { access: "unreadable" as const };
  };
  // The owner's own company first, as everywhere (businessProfileScope: owner wins over member).
  const owned = await admin.from("business_profiles").select("id, owner_user_id").eq("owner_user_id", userId).limit(1).maybeSingle();
  if (owned.error) return failed("owned company", owned.error.code);
  let company = owned.data as { id: string; owner_user_id: string | null } | null;
  const ownsCompany = company !== null && company.owner_user_id === userId;
  let role: string | null = null;
  if (!ownsCompany) {
    const member = await admin.from("business_members").select("business_id, role").eq("user_id", userId).eq("status", "active").limit(1).maybeSingle();
    if (member.error) return failed("membership", member.error.code);
    if (!member.data) {
      // A company account whose company row was never written: the account IS the company.
      const self = await admin.from("profiles").select("user_type").eq("id", userId).maybeSingle();
      if (self.error) return failed("account type", self.error.code);
      if (self.data?.user_type !== "corporate") return { access: "none" };
      const own = await admin.from("subscriptions").select("tier, current_period_end").eq("user_id", userId).eq("status", "active");
      if (own.error) return failed("account plan", own.error.code);
      return { access: companyCasesDecision({ ownsCompany: true, role: null, companyPlans: (own.data ?? []) as ActivePlanRow[] }, nowMs) };
    }
    role = (member.data.role as string | null) ?? null;
    const row = await admin.from("business_profiles").select("id, owner_user_id").eq("id", member.data.business_id).maybeSingle();
    if (row.error || !row.data) return failed("company", row.error?.code);
    company = row.data as { id: string; owner_user_id: string | null };
  }
  if (!company) return { access: "none" };
  const columns = "tier, current_period_end";
  const [byOwner, byEntity] = await Promise.all([
    company.owner_user_id
      ? admin.from("subscriptions").select(columns).eq("user_id", company.owner_user_id).eq("status", "active")
      : Promise.resolve({ data: [], error: null }),
    admin.from("subscriptions").select(columns).eq("entity_type", "business").eq("entity_id", company.id).eq("status", "active"),
  ]);
  if (byOwner.error) return failed("owner plan", byOwner.error.code);
  if (byEntity.error) return failed("company plan", byEntity.error.code);
  const companyPlans = [...(byOwner.data ?? []), ...(byEntity.data ?? [])] as ActivePlanRow[];
  return { access: companyCasesDecision({ ownsCompany, role, companyPlans }, nowMs) };
}
