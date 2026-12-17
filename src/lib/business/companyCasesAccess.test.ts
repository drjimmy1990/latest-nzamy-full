/**
 * companyCasesAccess.test.ts — owner v9 (16 Dec 2026), rule ح١٥: the company's
 * cases open by the company's plan and the member's role; a member's own plan
 * opens nothing.
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/business/companyCasesAccess.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { companyCasesDecision, readCompanyCasesAccess, type CompanyCasesReads } from "./companyCasesAccess.ts";
import { BUSINESS_ROLE_VALUES, BUSINESS_CASE_READER_ROLES } from "../auth/businessMembershipAccess.ts";

const NOW = Date.parse("2026-12-17T00:00:00Z");
const pro = { tier: "pro", current_period_end: "2027-01-01T00:00:00Z" };
const base: CompanyCasesReads = { ownsCompany: false, role: "legal_manager", companyPlans: [pro] };

test("a case role opens the page under the company's running plan; the same role does not without it", () => {
  assert.equal(companyCasesDecision(base, NOW), "open");
  assert.equal(companyCasesDecision({ ...base, companyPlans: [] }, NOW), "company_plan");
  assert.equal(companyCasesDecision({ ...base, companyPlans: [{ tier: "ai", current_period_end: null }] }, NOW), "company_plan");
  assert.equal(companyCasesDecision({ ...base, companyPlans: [{ ...pro, current_period_end: "2026-12-01T00:00:00Z" }] }, NOW), "company_plan");
});

test("the plan never widens a role: only the case roles open the page", () => {
  for (const role of BUSINESS_ROLE_VALUES) {
    const want = (BUSINESS_CASE_READER_ROLES as readonly string[]).includes(role) ? "open" : "role";
    assert.equal(companyCasesDecision({ ...base, role }, NOW), want, role);
  }
  assert.equal(companyCasesDecision({ ...base, role: null }, NOW), "role");
  assert.equal(companyCasesDecision({ ownsCompany: true, role: null, companyPlans: [pro] }, NOW), "open");
});

/** A tiny service-client double: answers by table, records the filters it was asked for. */
function fakeAdmin(tables: Record<string, { data?: unknown; error?: unknown }>, seen: string[]) {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "limit", "order", "or"]) {
        q[m] = (...a: unknown[]) => { seen.push(`${table}.${m}(${a.map(String).join(",")})`); return q; };
      }
      q.maybeSingle = async () => ({ data: null, error: null, ...tables[table] });
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null, ...tables[table] }).then(ok);
      return q;
    },
  } as never;
}

test("the plan read is the company's (its owner's account or the company itself), never the caller's", async () => {
  const seen: string[] = [];
  const admin = fakeAdmin({
    business_members: { data: { business_id: "b1", role: "legal_staff" } },
    business_profiles: { data: { id: "b1", owner_user_id: "owner-1" } },
    subscriptions: { data: [pro] },
  }, seen);
  assert.deepEqual(await readCompanyCasesAccess(admin, "member-1", NOW), { access: "open" });
  const planReads = seen.filter((s) => s.startsWith("subscriptions."));
  assert.ok(planReads.some((s) => s.includes("owner-1")), planReads.join(" "));
  assert.ok(!planReads.some((s) => s.includes("member-1")), planReads.join(" "));
});

test("an unreadable membership, company or plan is never an open page", async () => {
  for (const table of ["business_members", "business_profiles", "subscriptions"]) {
    const ok = {
      business_members: { data: { business_id: "b1", role: "legal_staff" } },
      business_profiles: { data: { id: "b1", owner_user_id: "owner-1" } },
      subscriptions: { data: [pro] },
    } as Record<string, { data?: unknown; error?: unknown }>;
    ok[table] = { data: null, error: { code: "XX000" } };
    assert.deepEqual(await readCompanyCasesAccess(fakeAdmin(ok, []), "member-1", NOW), { access: "unreadable" }, table);
  }
});

test("no company: closed, except for a company account whose own row was never written", async () => {
  const none = { business_members: { data: null }, business_profiles: { data: null }, subscriptions: { data: [pro] } };
  assert.deepEqual(await readCompanyCasesAccess(fakeAdmin({ ...none, profiles: { data: { user_type: "individual" } } }, []), "u", NOW), { access: "none" });
  assert.deepEqual(await readCompanyCasesAccess(fakeAdmin({ ...none, profiles: { data: { user_type: "corporate" } } }, []), "u", NOW), { access: "open" });
});

test("the cases page asks the server, not the member's own plan", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const page = read("../../app/dashboard/business/cases/page.tsx");
  assert.ok(page.includes("<CompanyPlanGuard>"));
  assert.ok(!page.includes("SubscriptionGuard"));
  assert.ok(read("../../components/dashboard/CompanyPlanGuard.tsx").includes("/api/v1/business/case-access"));
});
