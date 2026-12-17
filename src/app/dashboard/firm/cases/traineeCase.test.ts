/**
 * traineeCase.test.ts — owner v9 (16 Dec 2026), rule ح٩: the trainee opens the
 * case assigned to him, with no refused link and no money on the page.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/firm/cases/traineeCase.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getFirmRouteDecision } from "../../../../constants/entityRouteAccess.ts";
import { FIRM_CASE_ASSIGNEE_ROLES } from "../../../api/v1/firm/cases/_caseAssign.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = read("./[id]/page.tsx");

test("whoever a case can be assigned to opens the page the assignment notice links to", () => {
  const route = read("../../../api/v1/firm/cases/[id]/assign/route.ts");
  assert.ok(route.includes("href: `/dashboard/firm/cases/${encodeURIComponent(row.id)}`"));
  for (const role of FIRM_CASE_ASSIGNEE_ROLES) {
    assert.equal(getFirmRouteDecision("/dashboard/firm/cases/abc", role as never).allowed, true, role);
  }
});

test("the trainee's case page shows no time, fees or expenses, and never offers a page he is refused", () => {
  assert.match(page, /activeTab === "overview" && !isTrainee && \(\s*<div className="mt-4">\s*<CaseTimeExpensesSection/);
  assert.ok(page.includes("statementBase={statementBase}"));
  assert.match(page, /getFirmRouteDecision\("\/dashboard\/firm\/finance", firmRole\)\.allowed\s*\? "\/dashboard\/lawyer\/finance\/statement"/);
});

test("the trainee is not offered a new case", () => {
  const list = read("./page.tsx");
  assert.ok(list.includes("{!marketOnly && !isTrainee && ("));
  assert.ok(list.includes("action={marketOnly || isTrainee ? undefined :"));
});
