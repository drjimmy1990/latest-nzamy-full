/**
 * platformCatalog.w3.test.ts — the /dashboard/admin/platform lists say what
 * the code does today (profile audit 2026-12-10, F-21). Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/platform/platformCatalog.w3.test.ts
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "../../../..");
const readiness = readFileSync(join(SRC, "constants/adminBackendReadiness.ts"), "utf8");
const catalog = readFileSync(join(SRC, "constants/platformOwnerCatalog.ts"), "utf8");
const entry = (src: string, id: string) => {
  const at = src.indexOf(`id: "${id}",`);
  assert.ok(at > -1, `fixture: ${id}`);
  return src.slice(at, src.indexOf("\n  },", at));
};

test("pricing is listed once in the readiness list", () => {
  assert.equal((readiness.match(/id: "pricing",/g) ?? []).length, 1);
});

test("the team entry names all five staff roles", () => {
  const team = entry(readiness, "team");
  for (const role of ["مشرف رئيسي", "عمليات", "مراجع", "شريك تنفيذي", "تسويق"]) {
    assert.ok(team.includes(role), `«${role}»`);
  }
});

test("community: moderation is on the server in both lists", () => {
  const c = entry(catalog, "community");
  assert.doesNotMatch(c, /بلا moderation backend|تخزين محلي/);
  assert.match(c, /status: "live"/);
  assert.match(c, /ownerControl: "admin-live"/);
  assert.match(entry(readiness, "community-moderation"), /status: "working"/);
});

test("legal blog: articles come from the database and are managed in the admin", () => {
  const b = entry(catalog, "legal-blog");
  assert.doesNotMatch(b, /platformContent\.ts|النشر الحقيقي مؤجل/);
  assert.match(b, /status: "live"/);
  assert.match(b, /ownerControl: "admin-live"/);
});

test("marketplace: no link to the disputes page, which is not open yet", () => {
  assert.doesNotMatch(entry(catalog, "marketplace"), /\/dashboard\/admin\/disputes/);
});
