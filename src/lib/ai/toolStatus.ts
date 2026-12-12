/**
 * toolStatus.ts — may this signed-in caller run this tool now? One boolean, for a
 * page to decide whether to show a tool's form and price (S3-07, q296), and on a
 * refusal one reason word (owner reply of 8 Dec 2026, note 1: ToolRefusalReason)
 * so a screen can say why instead of «قيد التفعيل» for everything.
 *
 * It reads the caller the way POST /api/v1/ai/runs does and decides with the same
 * two helpers startRunWith uses (R5), so a screen never offers a run the server
 * refuses. It says nothing else: not the mode, the limits or the price, and a caller
 * whose role cannot use the tool gets its answer before the setting is even read.
 *
 * It does not cover what comes after these checks in the run path: the library's
 * own gate for a library tool, the daily limit, or the points balance.
 *
 * Any failed read answers "not usable". Pure apart from the two clients it is
 * handed, so `node --test` runs it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { practiceKindFromRead } from "../auth/courtPracticeDecision.ts";
import { readConsultantStanding } from "../auth/consultantScopeServer.ts";
import { resolveToolRuntime, toolAvailability, toolNeedsLicence, toolRoleRefusal } from "./aiToolsConfig.ts";
import { licenceRefusalBody, type VerifiedProviderDecision } from "../auth/verifiedProvider.ts";
import { officePlanRefusalBody, type OfficeGateDecision } from "../auth/officePlan.ts";
import { toolNeedsOfficePlan } from "./officeAiGate.ts";
import { staffAwareUserTypeWith } from "../auth/platformStaff.ts";
import { readAiToolsSetting } from "./runCore.ts";
import type { AiToolSpec } from "./tools.ts";
import { sayeghV2StaffRefusedWith } from "./sayeghV2Platform.ts";

/**
 * Why a tool is not usable (owner 2026-12-08 note 1 — a screen says the real
 * reason instead of «قيد التفعيل» for every refusal):
 *   role                — this kind of account is not one the tool is for
 *                         (the same word in every mode: the mode stays unread);
 *   consultant_blocked  — a consultant the tool is closed to;
 *   licence             — owner س٢١٤ (batch l16): the account's licence is not
 *                         verified yet (`verifyHref`: the lawyer's own step,
 *                         null for a firm);
 *   office_plan         — 2026-12-13 (user decision, reversing ق٢٦-٥ for AI):
 *                         an office with no paid office plan, on a tool
 *                         outside its free plan (`linkHref`: the prices);
 *   tool_off            — switched off / staff-only / in review (the only
 *                         case that is really «قيد التفعيل»);
 *   unavailable         — a read failed: try again, never a verdict.
 */
export type ToolRefusalReason = "role" | "consultant_blocked" | "licence" | "office_plan" | "tool_off" | "unavailable";

export interface ToolStatus {
  usable: boolean;
  /** Set on every refusal (ToolRefusalReason); absent when usable. */
  reason?: ToolRefusalReason;
  verifyHref?: string | null;
  /** With `office_plan` only: where the plans are. */
  linkHref?: string;
}

export interface ToolStatusOptions {
  /** The run path's licence check (StartRunDeps.verifiedProvider). Absent → not asked. */
  licence?: (userId: string, userType: string) => Promise<VerifiedProviderDecision>;
  /** The run path's office check (StartRunDeps.officeLocked). Absent → not asked. */
  officeLocked?: (userId: string) => Promise<OfficeGateDecision>;
}

export async function toolStatusWith(
  rls: SupabaseClient,
  admin: SupabaseClient,
  userId: string,
  spec: AiToolSpec,
  opts: ToolStatusOptions = {},
): Promise<ToolStatus> {
  try {
    const { data: profile, error } = await rls.from("profiles").select("user_type").eq("id", userId).maybeSingle();
    if (error) return { usable: false, reason: "unavailable" };
    const rawUserType = typeof profile?.user_type === "string" ? profile.user_type : "";
    // Marketing role unlock (2026-12-07): the run path's staff-aware type — a marketing
    // admin is an account with no type here, never the staff or switched-off tool.
    const userType = await staffAwareUserTypeWith(admin, userId, rawUserType);
    // Art. 18: the same read and the same fail-open-to-advocate rule as the run path.
    const practiceKind =
      userType === "lawyer" || userType === "firm"
        ? practiceKindFromRead(await rls.from("lawyer_profiles").select("practice_kind").eq("user_id", userId).maybeSingle()).practiceKind
        : "advocate";
    // Owner decision (22-23 Nov 2026): the run path's own membership read, for a consultant only.
    const firmMember = practiceKind === "consultant" ? (await readConsultantStanding(rls, userId)).firmMember : false;
    const refused = toolRoleRefusal(spec, { userType, practiceKind, firmMember });
    if (refused) return { usable: false, reason: refused };
    // Owner س٢١٤ (batch l16): the run path's order — the licence after the role, before the mode.
    if (userType !== "admin" && toolNeedsLicence(spec) && opts.licence) {
      const decision = await opts.licence(userId, userType);
      if (!decision.ok) {
        return decision.status === 403
          ? { usable: false, reason: "licence", verifyHref: licenceRefusalBody(userType).verifyHref }
          : { usable: false, reason: "unavailable" };
      }
    }
    // 2026-12-13: the run path's order — the office plan after the licence, before the mode.
    if (userType !== "admin" && opts.officeLocked && toolNeedsOfficePlan(spec.id, userType)) {
      const gate = await opts.officeLocked(userId);
      if (gate === "locked") return { usable: false, reason: "office_plan", linkHref: officePlanRefusalBody("ai", "firm").linkHref };
      if (gate === "unavailable") return { usable: false, reason: "unavailable" };
    }

    const runtime = resolveToolRuntime(spec, await readAiToolsSetting(admin));
    // l23 (owner س١٢): the run path's super_admin rule for sayegh-v2, so the screen agrees.
    if (await sayeghV2StaffRefusedWith(admin, spec.id, runtime.mode, userType === "admin", userId)) return { usable: false, reason: "tool_off" };
    return toolAvailability(runtime.mode, userType === "admin") === "ok" ? { usable: true } : { usable: false, reason: "tool_off" };
  } catch (err) {
    console.error("[ai/tool-status] read failed:", err instanceof Error ? err.name : "unknown");
    return { usable: false, reason: "unavailable" };
  }
}
