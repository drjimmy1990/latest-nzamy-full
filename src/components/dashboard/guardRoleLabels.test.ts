/**
 * guardRoleLabels.test.ts — profile review 2026-12-10, items D-07 and D-09.
 *
 * D-09: a company role is named the way the company team page names it
 * (BUSINESS_ROLE_LABEL), on both refusal screens — not three ways.
 * D-07: the refusal screen carries no developer note.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/guardRoleLabels.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BUSINESS_ROLE_LABEL, BUSINESS_ROLE_VALUES } from "../../lib/auth/businessMembershipAccess.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** The keys of the local `const ROLE_LABELS: Record<string, string> = { … }` map of a guard. */
function localRoleKeys(src: string): string[] {
  const body = /const ROLE_LABELS: Record<string, string> = \{([\s\S]*?)\n\s*\};/.exec(src)?.[1] ?? "";
  return [...body.matchAll(/^\s*(\w+):\s*"/gm)].map((m) => m[1]);
}

test("D-09: both guards name every company role with BUSINESS_ROLE_LABEL, and keep no label of their own for one", () => {
  assert.equal(BUSINESS_ROLE_VALUES.length, 9);
  for (const file of ["./EntityRouteGuard.tsx", "./RoleGuard.tsx"]) {
    const src = read(file);
    assert.match(src, /import \{ BUSINESS_ROLE_LABEL \} from "@\/lib\/auth\/businessMembershipAccess";/, file);
    assert.match(src, /const ROLE_LABELS: Record<string, string> = \{\n\s*\.\.\.BUSINESS_ROLE_LABEL,/, `${file}: the company labels come first, from the shared map`);
    const own = localRoleKeys(src);
    assert.ok(own.length > 0, `${file}: the firm labels were read`);
    for (const role of BUSINESS_ROLE_VALUES) {
      // hr_manager / finance_manager are firm roles too; their firm label is the same words.
      if (role === "hr_manager" || role === "finance_manager") continue;
      assert.ok(!own.includes(role), `${file}: a second label for the company role ${role}`);
    }
  }
  // The three names the audit found for one role are now one.
  assert.equal(BUSINESS_ROLE_LABEL.legal_manager, "رئيس الشؤون القانونية");
  assert.equal(BUSINESS_ROLE_LABEL.compliance_officer, "مسؤول الامتثال");
});

test("D-07: the refusal screen lists the allowed roles without a developer note", () => {
  const src = read("./EntityRouteGuard.tsx");
  assert.match(src, /الأدوار المسموح لها: \{formatRoles\(decision\.allowedRoles\)\}\./);
  assert.doesNotMatch(src, /الباك إند|منع واجهة محلي/);
});
