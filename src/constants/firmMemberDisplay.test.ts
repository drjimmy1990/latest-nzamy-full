/**
 * B-15 — the team screens name every firm role with the platform's Arabic
 * label (FIRM_ROLE_LABEL), never a local English string.
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/firmMemberDisplay.test.ts
 *
 * Source assertions: both files import React icon components and `@/` paths,
 * which node cannot load.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const display = read("./firmMemberDisplay.ts");
const teamPage = read("../app/dashboard/firm/team/page.tsx");
const labels = read("./firmProfileReadiness.ts");

const ROLES = [
  "managing_partner", "partner", "senior_lawyer", "lawyer", "trainee",
  "legal_secretary", "office_admin", "finance_manager", "hr_manager",
  "compliance_manager", "external_of_counsel", "legal_consultant", "in_house_counsel",
];

function roleTable(src: string, start: string): string {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `«${start}» not found`);
  const to = src.indexOf("};", from);
  return src.slice(from, to);
}

for (const [name, src, start] of [
  ["firmMemberDisplay.ts", display, "export const FIRM_ROLE_CONFIG"],
  ["team/page.tsx", teamPage, "const ROLE_CONFIG"],
] as const) {
  test(`${name}: every role label is FIRM_ROLE_LABEL's`, () => {
    const table = roleTable(src, start);
    assert.match(src, /import \{ FIRM_ROLE_LABEL \} from "@\/constants\/firmProfileReadiness";/);
    for (const role of ROLES) {
      assert.match(table, new RegExp(`\\b${role}: \\{ label: FIRM_ROLE_LABEL\\.${role},`), `${role} label`);
    }
    assert.doesNotMatch(table, /label: "/, "no local label string is left");
    assert.doesNotMatch(src, /"HR"|"Of Counsel"/);
  });
}

test("FIRM_ROLE_LABEL itself is Arabic for all 13 roles", () => {
  const table = roleTable(labels, "export const FIRM_ROLE_LABEL");
  for (const role of ROLES) {
    assert.match(table, new RegExp(`\\b${role}: "[؀-ۿ][^"]*",`), `${role} starts with an Arabic word`);
  }
});
