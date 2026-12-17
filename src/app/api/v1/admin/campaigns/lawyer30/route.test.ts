/**
 * route.test.ts — GET /api/v1/admin/campaigns/lawyer30: the LAWYER30 card's
 * numbers (owner 2026-12-07 §١ item 7). The route imports next/server, so this
 * reads its source; the counting is src/lib/campaigns/lawyer30Admin.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROUTE = readFileSync(join(import.meta.dirname, "route.ts"), "utf8").replace(/\r\n/g, "\n");

test("staff with read only, the offers page's own gate; GET only", () => {
  assert.match(ROUTE, /await requireStaff\("read"\)/);
  assert.match(ROUTE, /if \(!gate\.ok\) return gate\.response;/);
  assert.doesNotMatch(ROUTE, /export async function (POST|PATCH|PUT|DELETE)/);
});

test("reads the campaign by its slug constant, never a literal code, and writes nothing", () => {
  assert.match(ROUTE, /\.eq\("slug", LIBRARY_TRIAL_CAMPAIGN_SLUG\)/);
  assert.doesNotMatch(ROUTE, /"LAWYER30"|library_30d_launch_v3/);
  assert.doesNotMatch(ROUTE, /\.(insert|update|upsert|delete|rpc)\(/);
  for (const table of ["verified_library_trial_campaign", "library_trial_coupon_redemptions", "library_access_grants", "laws_offer_claims"]) {
    assert.match(ROUTE, new RegExp(`from\\("${table}"\\)`), table);
  }
  assert.match(ROUTE, /\.eq\("campaign_id", /);
  // review m1: every grant the redemptions name, with its CURRENT end and revocation
  assert.match(ROUTE, /from\("library_access_grants"\)\s*\.select\("id, ends_at, revoked_at"\)/);
  assert.match(ROUTE, /\.in\("id", grantIds\.slice\(i, i \+ GRANT_CHUNK\)\)/);
});

test("review I4: the stage dates are read here and a failed read is a 503, never «not set yet»", () => {
  // l30 (owner package v3 12-11): the three keys — stage-1 start, paid150 start, paid300 start — in one read
  assert.match(ROUTE, /from\("platform_settings"\)\s*\.select\("key, value"\)\s*\.in\("key", \[\.\.\.LAWS_OFFER_STAGE_SETTING_KEYS\]\)/);
  assert.match(ROUTE, /lawsOfferStageFromSetting\(lawsOfferStageSettingsFromRows\(setting\.data\), now\)/);
  assert.match(ROUTE, /if \(setting\.error\) return NextResponse\.json\(\{ error: UNAVAILABLE \}, \{ status: 503 \}\);/);
  assert.match(ROUTE, /lawsOfferStageFromSetting\(/);
  assert.doesNotMatch(ROUTE, /readLawsOfferStage\(/);
});

test("the card's links follow the viewer's role, so no link leads to a refusal", () => {
  assert.match(ROUTE, /memoUsage: staffCan\(gate\.access, "orders\.manage"\)/);
  assert.match(ROUTE, /libraryPasses: staffCan\(gate\.access, "entitlements\.grant"\) && staffCan\(gate\.access, "library\.admin"\)/);
});

test("test accounts are left out, and the card is told when that list could not be read", () => {
  assert.match(ROUTE, /readTestAccountIds\(admin\)/);
  assert.match(ROUTE, /testFilterComplete: tests\.complete/);
});

test("aggregates only: no user id, name, e-mail or phone leaves the route; a failed read is a 503", () => {
  assert.doesNotMatch(ROUTE, /email|phone|full_name/);
  assert.match(ROUTE, /lawyer30Stats\(/);
  assert.match(ROUTE, /lawyer30PhaseView\(/);
  assert.doesNotMatch(ROUTE, /redemptions: (redemptions|rows)\b/);
  assert.match(ROUTE, /status: 503/);
  assert.match(ROUTE, /"Cache-Control": "private, no-store"/);
});

test("review I2: redemptions and claims are read in pages past the server's 1,000-row cap, in a stable order", () => {
  assert.equal((ROUTE.match(/selectAllPages[<(]/g) ?? []).length, 2);
  assert.equal((ROUTE.match(/\.range\(from, to\)/g) ?? []).length, 2);
  assert.match(ROUTE, /pageSize: 1000/);
  // more rows than the ceiling is an error (selectAllPages), so a 503 — never a silently capped count
  assert.doesNotMatch(ROUTE, /truncated/);
  assert.doesNotMatch(ROUTE, /\.limit\(/);
});
