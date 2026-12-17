/**
 * adminRoleLinks.w2.test.ts — admin links follow the staff role (profile
 * audit 2026-12-10, F-11 and F-12).
 *
 *   - F-11: the console home's shortcuts and the «إدارة الأسعار» /
 *     «التسعير والباقات» links are shown only to a role that may open the page
 *     (adminHrefVisible — the same rule as the admin nav and page guard).
 *   - F-12: the two-step banner's link goes to «الأمان والحماية» only for a
 *     role that may open it; every other role (and an unreadable one) goes to
 *     /auth/mfa, the page every staff account may open.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/auth/adminRoleLinks.w2.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_MFA_PAGE_HREF, adminMfaHrefFor } from "./adminMfaBanner.ts";
import { adminHrefVisible, adminPageAllowed } from "./adminNavAccess.ts";
import { STAFF_MFA_PATH } from "./staffMfa.ts";

const ROOT = join(import.meta.dirname, "..", "..", "..");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (...p: string[]) => strip(readFileSync(join(ROOT, ...p), "utf8"));

const home = read("src", "app", "dashboard", "admin", "page.tsx");
const shortcutsBlock = home.slice(home.indexOf("const ADMIN_SHORTCUTS"), home.indexOf("];", home.indexOf("const ADMIN_SHORTCUTS")));
const SHORTCUTS = [...shortcutsBlock.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);

test("F-11: the shortcuts each role is shown", () => {
  assert.ok(SHORTCUTS.length >= 6, "the shortcut list was found");
  const shown = (role: Parameters<typeof adminHrefVisible>[1]) => SHORTCUTS.filter((href) => adminHrefVisible(href, role));
  assert.deepEqual(shown("super_admin"), SHORTCUTS);
  assert.deepEqual(shown("auditor"), [
    "/dashboard/admin/revenue",
    "/dashboard/admin/users",
    "/dashboard/admin/subscriptions",
  ]);
  const ops = shown("operations");
  assert.ok(ops.includes("/dashboard/admin/tickets") && ops.includes("/dashboard/admin/entitlements/requests"));
  assert.ok(!ops.includes("/dashboard/admin/settings") && !ops.includes("/dashboard/admin/subscriptions/coupons") && !ops.includes("/dashboard/admin/entitlements"));
  const partner = shown("partner_ops");
  assert.ok(partner.includes("/dashboard/admin/tickets"));
  assert.ok(!partner.includes("/dashboard/admin/settings") && !partner.includes("/dashboard/admin/entitlements/requests"));
  // every shortcut shown is a page the same role may open (no bounce)
  for (const role of ["super_admin", "operations", "auditor", "partner_ops", "marketing"] as const) {
    for (const href of shown(role)) assert.equal(adminPageAllowed(href, role), true, `${role}: ${href}`);
  }
});

test("F-11: the console home filters its shortcuts by the viewer's staff role", () => {
  assert.match(home, /ADMIN_SHORTCUTS\.filter\(\(a\) => adminHrefVisible\(a\.href, staffAccess\)\)\.map\(/);
  assert.match(home, /import \{ adminHrefVisible, staffMaySee \} from "@\/lib\/auth\/adminNavAccess"/);
});

test("F-11: the pricing links are shown only to a role that may open /dashboard/admin/pricing", () => {
  for (const role of ["operations", "auditor", "partner_ops"] as const) {
    assert.equal(adminHrefVisible("/dashboard/admin/pricing", role), false, role);
  }
  assert.equal(adminHrefVisible("/dashboard/admin/pricing", "super_admin"), true);
  const subs = read("src", "app", "dashboard", "admin", "subscriptions", "page.tsx");
  assert.match(subs, /\{canEditPrices && \(\s*<Link href="\/dashboard\/admin\/pricing"/);
  assert.match(subs, /const canEditPrices = adminHrefVisible\("\/dashboard\/admin\/pricing", staffAccess\)/);
  const business = read("src", "app", "dashboard", "admin", "business", "page.tsx");
  assert.match(business, /\{canEditPrices && \(\s*<Link href="\/dashboard\/admin\/pricing"/);
  assert.match(business, /const canEditPrices = adminHrefVisible\("\/dashboard\/admin\/pricing", staffAccess\)/);
});

test("F-12: the two-step link goes where the role may go", () => {
  assert.equal(adminMfaHrefFor("super_admin"), ADMIN_MFA_PAGE_HREF);
  assert.equal(adminMfaHrefFor("operations"), ADMIN_MFA_PAGE_HREF);
  for (const role of ["auditor", "partner_ops", "marketing", null, undefined] as const) {
    assert.equal(adminMfaHrefFor(role), STAFF_MFA_PATH, String(role));
  }
  // consistent with the page guard: the security page is the one it opens
  assert.equal(adminPageAllowed("/dashboard/admin/security", "auditor"), false);
  assert.equal(adminPageAllowed("/dashboard/admin/security", "partner_ops"), false);
  assert.equal(adminPageAllowed("/dashboard/admin/security", "operations"), true);
});

test("F-12: the banner reads the viewer's role and links through adminMfaHrefFor", () => {
  const banner = read("src", "components", "admin", "AdminMfaOffBanner.tsx");
  assert.match(banner, /const \{ staffRole \} = useUser\(\);/);
  assert.match(banner, /<Link href=\{adminMfaHrefFor\(staffRole\)\}/);
  assert.doesNotMatch(banner, /href=\{ADMIN_MFA_PAGE_HREF\}/);
  // the two call sites are unchanged
  assert.match(home, /<AdminMfaOffBanner \/>/);
});
