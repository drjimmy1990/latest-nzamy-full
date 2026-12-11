/**
 * Owner package v3 (11 Dec 2026), §8 row 5: the drafter asked for the verified
 * licence only after its three steps (the run's 403 raised LicenceRequiredBanner),
 * while /ai/contracts and /ai/legal-opinion ask when they open. The drafter tab
 * now asks tool-status for this tool when it opens (DrafterLicenceGate in
 * page.tsx, through useToolLicenceGate), for a lawyer or a firm only.
 *
 * The team-order modes have no AI kind (draftKindFromMemo answers null), so the
 * wizard ends in an order the Nezamy team drafts and legal-drafter never runs:
 * the licence rule is not theirs, and they are not gated.
 *
 * Pure: no imports, so node --test runs it.
 */

/** The drafter's AI tool: `licenceRequired` in src/lib/ai/tools.ts. */
export const DRAFTER_LICENCE_TOOL = "legal-drafter";

/** ?mode= values that are team orders (the same four useDraftState seeds and DraftPreStep names). */
export const TEAM_ORDER_MODES = ["arbitration", "notary", "report", "minutes"] as const;

/** The tool whose licence the drafter tab checks when it opens, or null for a team-order mode. */
export function drafterLicenceTool(mode: string | null | undefined): string | null {
  return (TEAM_ORDER_MODES as readonly string[]).includes(mode ?? "") ? null : DRAFTER_LICENCE_TOOL;
}
