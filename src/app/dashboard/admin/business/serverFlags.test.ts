/**
 * Owner v9 (OWN16-06, 16 Dec 2026): «بروفيلات الشركات» shows only what the
 * server stores. The profile editor saved in the admin's own browser, with no
 * effect on any company, so it was removed; the four stored features are shown
 * read-only and are still changed in «إدارة الشركات» (N19, 2026-10-16, had put
 * the server's flags over the browser's copy; there is no browser copy now).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { SERVER_COMPANY_FLAGS, SERVER_COMPANY_FLAG_LABEL_AR } from "./serverFlags.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = (rel: string) =>
  read(rel).replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("the page lists exactly the features the server stores, each with an Arabic name", () => {
  const route = read("../../../api/v1/admin/corporates/route.ts");
  for (const key of SERVER_COMPANY_FLAGS) {
    assert.match(route, new RegExp(`${key}: features\\.${key} \\|\\| false`), key);
    assert.match(SERVER_COMPANY_FLAG_LABEL_AR[key], /^[^A-Za-z]+$/, key);
  }
  assert.equal((route.match(/has[A-Z]\w+: features\./g) ?? []).length, SERVER_COMPANY_FLAGS.length);
});

test("nothing on the page is saved in the browser or claims a change", () => {
  const page = code("./page.tsx");
  assert.match(page, /fetch\("\/api\/v1\/admin\/corporates"\)/);
  assert.doesNotMatch(page, /useAdminSettings|localStorage|updateCompanyFeatures|setToast|<select|method: "PATCH"/);
  assert.doesNotMatch(page, /businessProfileReadiness|هذا المتصفح|قريباً/);
});

test("a failed read never shows zero companies, and a company with no plan is not given one", () => {
  const page = code("./page.tsx");
  assert.match(page, /status === "ready" \? toArabicDigits\(companies\.length\) : "—"/);
  assert.match(page, /role="alert"/);
  assert.doesNotMatch(read("../../../api/v1/admin/corporates/route.ts"), /"Starter"/);
});
