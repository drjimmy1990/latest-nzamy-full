import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as readSource } from "node:fs";
import { join as joinPath } from "node:path";
import { teamWriteRefusal, FIRM_MANAGING_PARTNER_OWNER_ONLY_AR } from "../../../../../lib/auth/firmMembershipAccess.ts";
import {
  firmInviteErrorResponse, firmInvitePath, isFirmInviteRole, isInviteToken,
  normaliseInviteEmail, redeemErrorMessage,
} from "./_invitations.ts";
import { restrictionErrorResponse, restrictionFeatureMissing } from "../../cases/[id]/restriction/_restriction.ts";

test("firm invitations: e-mail is trimmed, lower-cased and must look like one", () => {
  assert.equal(normaliseInviteEmail("  New@Example.COM "), "new@example.com");
  assert.equal(normaliseInviteEmail("no-at-sign"), null);
  assert.equal(normaliseInviteEmail(42), null);
});

test("firm invitations: only the firm_members role CHECK values", () => {
  assert.ok(isFirmInviteRole("finance_manager"));
  assert.ok(!isFirmInviteRole("owner"));
});

test("firm invitations: the link is /invite/team/<hex token>, not the library /invite/<code>", () => {
  const token = "a".repeat(64);
  assert.equal(firmInvitePath(token), `/invite/team/${token}`);
  assert.ok(isInviteToken(token));
  assert.ok(!isInviteToken("../etc"));
  assert.ok(!isInviteToken("NZM-INV-1234"));
});

test("firm invitations: database refusals become honest statuses", () => {
  assert.equal(firmInviteErrorResponse("PGRST202").status, 503);
  assert.equal(firmInviteErrorResponse("42501").status, 403);
  assert.equal(firmInviteErrorResponse("P0002").status, 404);
  assert.equal(firmInviteErrorResponse("P0003").status, 410);
  assert.equal(firmInviteErrorResponse("XX000").status, 500);
  assert.match(redeemErrorMessage("42501").message, /بالبريد الذي وصلته الدعوة/);
});

test("restricted cases: errors of set_case_restricted map to statuses", () => {
  assert.ok(restrictionFeatureMissing("42703"));
  assert.equal(restrictionErrorResponse("42501").status, 403);
  assert.equal(restrictionErrorResponse("22023").status, 400);
  assert.equal(restrictionErrorResponse("P0002").status, 404);
  assert.equal(restrictionErrorResponse("42883").status, 503);
  assert.equal(restrictionErrorResponse(null).status, 500);
});

// ── audit 2026-12-10 B-01: a managing_partner invitation is the owner's alone ──

test("B-01: a managing partner who is not the owner may not invite a managing partner", () => {
  const mp = { isOwner: false, role: "managing_partner" };
  assert.equal(teamWriteRefusal({ caller: mp, callerUserId: "p", target: null, newRole: "managing_partner" }), FIRM_MANAGING_PARTNER_OWNER_ONLY_AR);
  assert.equal(teamWriteRefusal({ caller: mp, callerUserId: "p", target: null, newRole: "lawyer" }), null);
  assert.equal(teamWriteRefusal({ caller: { isOwner: true, role: "owner" }, callerUserId: "o", target: null, newRole: "managing_partner" }), null);
});

test("B-01: the invitation route asks teamWriteRefusal before it calls the SQL function", () => {
  const src = readSource(joinPath(import.meta.dirname, "route.ts"), "utf8");
  const gate = src.indexOf("teamWriteRefusal({ caller: r.firm, callerUserId: auth.user.id, target: null, newRole: role })");
  const rpc = src.indexOf('rpc("create_firm_team_invitation"');
  assert.ok(gate > 0, "the route must call teamWriteRefusal with the invited role");
  assert.ok(rpc > gate, "the refusal must come before the invitation is written");
});

test("B-01: the invite form offers «الشريك المدير» to the owner only", () => {
  const ui = readSource(joinPath(import.meta.dirname, "../../../../dashboard/firm/team/_components/FirmInviteLinks.tsx"), "utf8");
  assert.match(ui, /canInviteManagingPartner \? ROLE_OPTIONS : ROLE_OPTIONS\.filter\(\(r\) => r !== "managing_partner"\)/);
  assert.match(ui, /\{roleOptions\.map\(/);
  const page = readSource(joinPath(import.meta.dirname, "../../../../dashboard/firm/team/page.tsx"), "utf8");
  assert.match(page, /canInviteManagingPartner=\{user\.userType === "firm"\}/);
});
