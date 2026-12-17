/**
 * page.test.ts — S6-T19 (slice A §1.6): the admin security page shows no
 * invented data. Owner v9 (OWN16-06, 16 Dec 2026): the four tabs that only
 * said «قريباً» are gone; every tab on the page reads the server.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/security/page.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("S6: no invented security data", () => {
  for (const banned of ["U-0005", "185.243", "٢.١%", "DUP_ACCOUNTS", "BLOCKED_IPS", "FAILED_LOGINS", "THREAT_TYPES", "trafficData", "بيانات توضيحية"]) {
    assert.ok(!src.includes(banned), `still contains ${banned}`);
  }
  assert.doesNotMatch(src, /قريباً|soon/);
  assert.ok(src.includes("LibraryActivityPanel"));
  assert.ok(src.includes("LibraryLocksPanel"));
  // Review M3: the subtitle promises only what the page has.
  assert.ok(src.includes("نشاط المكتبة وأقفالها، وحدّ الأجهزة، والتحقق بخطوتين، والقضايا المقيّدة"));
  assert.ok(!src.includes("كشف التهديدات"));
});

test("the real tabs stay, the library activity tab stays the default, and the four unbuilt tabs are gone", () => {
  assert.match(src, /useState<SecTab>\("library_activity"\)/);
  for (const label of ["نشاط المكتبة", "قفل المكتبة", "حد الأجهزة", "حماية المكتبة من السحب", "التحقق بخطوتين", "القضايا المقيّدة"]) {
    assert.ok(src.includes(`label:"${label}"`), label);
  }
  for (const gone of ["نظرة عامة", "حسابات مكررة", "حماية البوتات", "التهديدات", "overview", "duplicates", "scraping", "threats"]) {
    assert.ok(!src.includes(gone), gone);
  }
  assert.match(src, /<LibraryActivityPanel isDark=\{isDark\} card=\{card\} \/>/);
  assert.match(src, /<LibraryLocksPanel isDark=\{isDark\} card=\{card\} \/>/);
  assert.doesNotMatch(src, /text-gray-(?:100|200)\b/);
});
