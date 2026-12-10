/**
 * B-08 — «الأدوار والصلاحيات» on the team page is drawn only for a role the
 * /dashboard/firm/team/roles guard admits.
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/firm/team/teamRolesLink.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getEntityGuardDecision } from "../../../../constants/entityRouteAccess.ts";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

const opens = (firmRole: string | null, isAdmin = false) =>
  getEntityGuardDecision({
    scope: "firm",
    pathname: "/dashboard/firm/team/roles",
    isAdmin,
    firmRole: firmRole as never,
  }).allowed;

test("the roles page guard: managing partner (and the owner's session) and office admin, not HR", () => {
  assert.equal(opens("managing_partner"), true);
  assert.equal(opens("office_admin"), true);
  assert.equal(opens("hr_manager"), false, "HR opens the team page but not the roles page");
  assert.equal(opens(null), false);
  assert.equal(opens(null, true), true, "an admin passes the guard");
});

test("the team page asks the guard's own function before drawing the link", () => {
  assert.match(page, /import \{ getEntityGuardDecision \} from "@\/constants\/entityRouteAccess";/);
  assert.match(
    page,
    /const canOpenRoles = getEntityGuardDecision\(\{\s*scope: "firm",\s*pathname: "\/dashboard\/firm\/team\/roles",\s*isAdmin: user\.userType === "admin",\s*firmRole: memberRole,\s*\}\)\.allowed;/,
  );
  const link = page.indexOf('<Link href="/dashboard/firm/team/roles"');
  assert.ok(link > 0, "the link is still there for the roles that open the page");
  assert.match(page.slice(link - 40, link), /\{canOpenRoles && \(\s*$/);
  assert.equal((page.match(/href="\/dashboard\/firm\/team\/roles"/g) ?? []).length, 1);
});
