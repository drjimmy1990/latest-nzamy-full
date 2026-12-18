/**
 * accountControl.test.ts — owner v9 OWN15-02 (16 Dec 2026): the account page as
 * the one place for an account. Each control shows to whoever its route lets in.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (p: string) => readFileSync(join(import.meta.dirname, "..", "..", p), "utf8").replace(/\r\n/g, "\n");
const USERS = "app/dashboard/admin/users/[id]";
const before = (src: string, first: string, second: string, why: string) => {
  const [a, b] = [src.indexOf(first), src.indexOf(second)];
  assert.ok(a > -1 && b > -1 && a < b, why);
};

test("the page mounts the label, the grants, the history, the role and the deletion once", () => {
  assert.equal((read(`${USERS}/page.tsx`).match(/<AccountControlCards /g) ?? []).length, 1);
  const cards = read(`${USERS}/AccountControlCards.tsx`);
  for (const part of ["<ActivityLabelCard", "<TargetedGrants", "<AccountHistoryCard", "<StaffRoleCard", "<DeleteAndBanDialog"]) assert.ok(cards.includes(part), part);
  assert.match(cards, /superAdmin \? <StaffRoleCard/);
  assert.match(cards, /superAdmin && !isStaff \? \(/, "deletion: the super admin, never a staff account");
  assert.match(cards, /isStaff \? null : <TargetedGrants/);
});

test("an action on a card re-reads the account in place, so its answer stays on screen", () => {
  assert.ok(read(`${USERS}/page.tsx`).includes("onChanged={() => void fetchUser(true)}"));
});

test("a grant's choices follow the permission of the route each one uses", () => {
  const src = read("app/dashboard/admin/offers/_components/TargetedGrants.tsx");
  assert.ok(src.includes('staffMaySee(staffAccess, "settings.write")') && src.includes("staffMaySee(staffAccess, grantActionFor(k))"));
  assert.match(src, /k === "plan"\) return canOffer && superAdmin/);
  // no new engine: the direct paths are the two routes that existed
  assert.ok(src.includes('"/api/v1/admin/entitlements/grant"') && src.includes('"/api/v1/admin/credits"') && src.includes('"/api/v1/admin/offers/targeted"'));
});

test("the team role: super admin with the authenticator, a reason, and the team page's own rules, before any write", () => {
  const src = read("app/api/v1/admin/users/[id]/staff-role/route.ts");
  const patch = src.slice(src.indexOf("export async function PATCH"));
  for (const check of ['requireStaff("staff.manage")', 'gate.role !== "super_admin"', "ownerTotpRefusal(gate.userId)", "parseReason(", "isSameAccount(id, gate.userId)", "checkStaffRoleChange("]) {
    before(patch, check, ".upsert(", `${check} runs before the first write`);
  }
  assert.ok(patch.includes("metadata: { reason: why.reason }"), "the reason is in the audit row");
  before(patch, ".upsert(", 'user_type: "admin", metadata', "the role is written before the account becomes staff");
  assert.ok(patch.includes(".delete().eq("), "a half-done promotion leaves no role behind");
  before(patch, "readActiveRequest(db, id)", ".upsert(", "an account waiting for deletion is refused before any write");
  assert.ok(/!pending\.ok && !pending\.schemaMissing\) return noStore\(\{ error: UNAVAILABLE_AR \}, 503\)/.test(patch), "an unread deletion state refuses (fail closed)");
});

test("the grants form: one request id per opening, and an unknown outcome is checked before any retry", () => {
  const src = read("app/dashboard/admin/offers/_components/TargetedGrants.tsx");
  assert.ok(/useState\(\(\) => crypto\.randomUUID\(\)\)/.test(src), "made when the form opens");
  assert.ok(src.includes("requestId,") || src.includes("requestId: requestId"));
  assert.ok(src.includes("راجع القائمة أدناه قبل إعادة المحاولة"));
  assert.ok(/r\.status === 0 \|\| r\.status >= 500/.test(src));
  assert.ok(src.includes("disabled={busy || unsure}"), "the button waits");
  assert.doesNotMatch(src, /لم يُضف شيء/, "never says nothing was added when it cannot know");
});

test("refunds are not on this page: the history only links to the orders", () => {
  const src = read(`${USERS}/AccountHistoryCard.tsx`);
  assert.doesNotMatch(src, /method: "(POST|PATCH|DELETE|PUT)"|\/refund/);
});
