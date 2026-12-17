/**
 * pointsAudience.ts — owner v9 (16 Dec 2026), rule ح١٣: «ربط شحن النقاط بأهلية
 * الأدوات الفعلية لكل فئة وتوضيحها في جدول الجمهور». Which point-priced tools an
 * account type can really run today: the registry's own roles (toolRoleRefusal)
 * and the live answer of GET /api/v1/public/ai-tools-live. Nothing is typed by
 * hand, so a tool that opens or closes changes the table by itself.
 *
 * It decides what a screen OFFERS. What a run costs and who may run it stay
 * with the server (runCore), and what is sold with the price book.
 *
 * Pure (relative imports only), so `node --test` runs it.
 */
import { toolRoleRefusal } from "./aiToolsConfig.ts";
import { LIBRARY_AI_TIERS, proPlanOnSaleFor } from "./libraryToolRefusal.ts";
import { quickAnswerOpensFor } from "./planAllowance.ts";
import { aiToolLabelAr } from "./toolLabels.ts";
import { aiToolPriceText, PRICED_AI_TOOL_IDS, type PricedAiToolId } from "./toolPointsDisplay.ts";
import { AI_TOOLS } from "./tools.ts";

export type LiveTools = Readonly<Record<string, boolean>> | null;

export interface PointsAudienceRow { key: string; label: string; userType: string; practiceKind?: "consultant" }

/** The rows of the table, in the order the account types are named elsewhere. */
export const POINTS_AUDIENCE: readonly PointsAudienceRow[] = Object.freeze([
  { key: "individual", label: "فرد", userType: "individual" },
  { key: "lawyer", label: "محامٍ", userType: "lawyer" },
  { key: "consultant", label: "مستشار مستقل", userType: "lawyer", practiceKind: "consultant" as const },
  { key: "firm", label: "مكتب محاماة", userType: "firm" },
  { key: "corporate", label: "شركة", userType: "corporate" },
  { key: "micro", label: "منشأة صغيرة", userType: "micro" },
  { key: "ngo", label: "جمعية خيرية", userType: "ngo" },
  { key: "government", label: "جهة حكومية", userType: "government" },
  { key: "provider", label: "مقدم خدمة", userType: "provider" },
]);

/** The point-priced tools whose role list admits this account. */
function roleTools(userType: string | null | undefined, practiceKind?: string | null): PricedAiToolId[] {
  return PRICED_AI_TOOL_IDS.filter((id) =>
    // The staff's own studio, and the tool no screen starts any more (toolPointsDisplay.ts).
    id !== "sayegh-v2" && id !== "contract-negotiator" &&
    toolRoleRefusal(AI_TOOLS[id], { userType: userType ?? "", practiceKind: practiceKind ?? null }) === null);
}

/**
 * A tool that answers from the library's texts also needs a plan of the library
 * AI's tier (runs/route.ts libraryAccess); the individual's quick answer does
 * not (quickAnswerOpensFor), nor a tool the library only helps (`optional`).
 */
export function needsLibraryPlan(id: PricedAiToolId, userType: string | null | undefined): boolean {
  const { retrieval } = AI_TOOLS[id];
  return !!retrieval && retrieval.optional !== true && !quickAnswerOpensFor(userType, id);
}

/** What this account type can run with points: its role's tools, less those whose plan is not sold to it. */
export function pointToolsFor(userType: string | null | undefined, practiceKind?: string | null): PricedAiToolId[] {
  return roleTools(userType, practiceKind).filter((id) => !needsLibraryPlan(id, userType) || proPlanOnSaleFor(userType));
}

/**
 * May a screen offer this account a top-up? Yes when at least one tool it may
 * run on its own plan takes points today. A lawyer, a firm and the staff always
 * have tools, so a failed read does not hide their button; for any other type an
 * unknown answer offers nothing.
 */
export function offersTopup(userType: string | null | undefined, live: LiveTools, tier?: string | null): boolean {
  if (userType === "lawyer" || userType === "firm" || userType === "admin") return true;
  if (live === null) return false;
  return roleTools(userType).some((id) => live[id] === true && (!needsLibraryPlan(id, userType) || LIBRARY_AI_TIERS.has(tier ?? "")));
}

export const NO_POINT_TOOL_AR = "لا توجد الآن أداة تعمل بالنقاط لنوع حسابك، فلا حاجة إلى شحن رصيد.";
export const PRICE_LIST_ROW_AR = "أدوات المحامي في قائمة الأسعار أعلاه";

export interface PointsTableRow { key: string; label: string; tools: { id: string; name: string; price: string }[] }

/** The table's rows; null while the live answer is not known (nothing is drawn). */
export function pointsAudienceTable(live: LiveTools): PointsTableRow[] | null {
  if (live === null) return null;
  return POINTS_AUDIENCE.map((row) => ({
    key: row.key,
    label: row.label,
    tools: pointToolsFor(row.userType, row.practiceKind).filter((id) => live[id] === true).map((id) => ({
      id,
      name: needsLibraryPlan(id, row.userType) ? `${aiToolLabelAr(id)} (مع الباقة الاحترافية أو أعلى)` : aiToolLabelAr(id),
      price: aiToolPriceText(id, "ar"),
    })),
  }));
}
