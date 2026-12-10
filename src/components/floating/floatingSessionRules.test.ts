/**
 * floatingSessionRules.test.ts — profile review 2026-12-10, items B-12 and B-16.
 *
 * The floating services menu (floatingServices.tsx) is drawn for the session's
 * own account type (FloatingButtons.tsx useAutoCategory), so its firm branch is
 * drawn for firm-type sessions. Every shortcut it draws must open for the
 * session: the edge table, the lawyer-only tools and the firm page guard for
 * the member's real role (no role known = no firm page), never the managing
 * partner's by default. B-16: the secretary's live «جلسات اليوم» shortcut is
 * drawn (it carried a wrong «قريباً» badge, which hides a shortcut).
 *
 * The menu lives in a .tsx file (icons are JSX), so it is built under tsx in a
 * child process, as navigation.deadLinks.roles.test.ts does.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/floating/floatingSessionRules.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { getFirmRouteDecision } from "../../constants/entityRouteAccess.ts";
import type { AffiliationRole } from "../../hooks/useUser.ts";

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, "src/components/floating/constants/floatingServices.tsx");

const FIRM_ROLES: (AffiliationRole | null)[] = [
  "managing_partner", "partner", "senior_lawyer", "lawyer", "legal_consultant", "in_house_counsel", "trainee",
  "legal_secretary", "office_admin", "finance_manager", "hr_manager", "compliance_manager", "external_of_counsel", null,
];

/** The firm-type session's floating menu for each role, built under tsx. */
function buildFirmMenus(): Record<string, (string | null)[]> {
  const code = `
    const fl = await import(${JSON.stringify(pathToFileURL(SOURCE).href)});
    const out = {};
    for (const role of JSON.parse(process.env.FIRM_ROLES)) {
      const session = {
        isLoggedIn: true, userType: "firm", subRole: null, active_roles: [], businessRole: null,
        tier: "pro", dashboardMode: "full",
        affiliation: role ? { entityName: "x", entityType: "firm", role } : undefined,
      };
      out[String(role)] = fl.getServicesForSession("firm", session).map((s) => s.href ?? null);
    }
    process.stdout.write(JSON.stringify(out));
  `;
  const run = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", code], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, FIRM_ROLES: JSON.stringify(FIRM_ROLES) },
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(run.status, 0, `building the floating menus under tsx failed:\n${run.stderr}`);
  return JSON.parse(run.stdout) as Record<string, (string | null)[]>;
}

const menus = buildFirmMenus();

test("B-12: no firm shortcut leads to a firm page the role is refused", () => {
  for (const role of FIRM_ROLES) {
    for (const href of menus[String(role)] ?? []) {
      if (!href || !href.startsWith("/dashboard/firm")) continue;
      assert.equal(getFirmRouteDecision(href, role).allowed, true, `${role}: ${href}`);
    }
  }
  assert.equal(menus.partner.includes("/dashboard/firm/team/workload"), false, "the partner is refused the team pages");
  assert.ok(menus.managing_partner.includes("/dashboard/firm/team/workload"), "the managing partner keeps it");
  assert.ok(menus.partner.includes("/ai/contracts"), "the firm's contract reviewer stays");
});

test("B-12 / G-11: a firm session whose role could not be read is offered no firm page", () => {
  assert.equal(menus.null.some((href) => !!href && href.startsWith("/dashboard/firm")), false, JSON.stringify(menus.null));
});

test("B-16: the secretary's «جلسات اليوم» shortcut is drawn, and carries no «قريباً» badge", () => {
  assert.ok(menus.legal_secretary.includes("/dashboard/firm/hearings"), JSON.stringify(menus.legal_secretary));
  assert.equal(menus.office_admin.includes("/dashboard/firm/hearings"), false, "office_admin is still not offered it");
  const src = readFileSync(SOURCE, "utf8");
  const line = src.split(/\r?\n/).find((l) => l.includes('key: "firm-admin-hearings"')) ?? "";
  assert.ok(line, "the shortcut is still written");
  assert.doesNotMatch(line, /badge:/);
});

test("the session rule is applied where the floating menu is drawn", () => {
  const src = readFileSync(SOURCE, "utf8");
  assert.match(src, /return withSessionShortcuts\(\s*withoutDeadShortcuts\(services, shortcutUserType\(cat, true\), BETA_MONOPOLY_MODE\),\s*sessionAccessOf\(user\),?\s*\);/);
});
