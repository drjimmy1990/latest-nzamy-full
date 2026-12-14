/**
 * Owner package v6 (13 Dec 2026, QA13-17): the platform control center said the
 * library runs «Static/Mock» and pricing is «دون حفظ», while the library is read
 * live from the database (with the graph explorer, access, subscriptions,
 * issue reports and link coverage pages working) and the client services'
 * prices save from the admin. The lists now say what works — and keep what is
 * not built plain: no CMS edits the library's texts (the owner's loader does),
 * and plan / top-up prices change only with the code.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../../..");
const catalog = readFileSync(join(SRC, "constants/platformOwnerCatalog.ts"), "utf8").replace(/\r\n/g, "\n");
const readiness = readFileSync(join(SRC, "constants/adminBackendReadiness.ts"), "utf8").replace(/\r\n/g, "\n");
const entry = (src: string, id: string) => {
  const at = src.indexOf(`id: "${id}",`);
  assert.ok(at > -1, `fixture: ${id}`);
  return src.slice(at, src.indexOf("\n  },", at));
};

test("legal library: live from the database, its working admin pages listed, no CMS claimed", () => {
  const lib = entry(catalog, "legal-library");
  assert.doesNotMatch(lib, /Static\/Mock|demo-data\.ts|admin-mock/);
  assert.match(lib, /status: "live"/);
  assert.match(lib, /ownerControl: "admin-live"/);
  for (const r of ["/dashboard/admin/graph-explorer", "/dashboard/admin/library-access", "/dashboard/admin/library-subscriptions", "/dashboard/admin/library-issue-reports", "/dashboard/admin/library-links-coverage"]) {
    assert.ok(lib.includes(`"${r}"`), r);
  }
  assert.match(lib, /لا تُحرَّر نصوص الأنظمة والمواد من الإدارة/);
});

test("pricing: services save from the admin, plans are the price book's (read-only here) — in both lists", () => {
  const p = entry(catalog, "pricing");
  assert.doesNotMatch(p, /admin-mock|تحتاج مصدر خادمي/);
  assert.match(p, /status: "live"/);
  assert.match(p, /ownerControl: "admin-live"/);
  assert.match(p, /priceBook\.ts/);
  assert.match(p, /admin_pricing_catalog/);
  assert.match(p, /الباقات والشحن تتغير بتحديث الكود/);
  assert.match(entry(readiness, "pricing"), /status: "working"/);
});
