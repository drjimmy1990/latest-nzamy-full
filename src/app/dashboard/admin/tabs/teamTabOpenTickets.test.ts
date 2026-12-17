/**
 * teamTabOpenTickets.test.ts — the «فريق نظامي» tab of the admin console
 * shows no fixed figures (profile audit 2026-12-10, F-04).
 *
 *   - «تذاكر مفتوحة» is the count of open support tickets read from
 *     GET /api/v1/admin/tickets?status=open (requireStaff("read"), so every
 *     role that sees this tab may read it, except a member the super admin took
 *     tickets.manage from — v9 OWN16-02), and «—» while loading or when the
 *     read fails — never a number nobody counted.
 *   - No SLA figure: nothing measures one.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/tabs/teamTabOpenTickets.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const tab = strip(readFileSync(join(import.meta.dirname, "TeamTab.tsx"), "utf8"));
const route = readFileSync(join(import.meta.dirname, "..", "..", "..", "api", "v1", "admin", "tickets", "route.ts"), "utf8");

test("no fixed open-ticket or SLA figure is left", () => {
  assert.doesNotMatch(tab, /"١٢"|"٩٤%"/);
  assert.doesNotMatch(tab, /SLA/);
});

test("the open-ticket count is read from the tickets API, and «—» when it is not known", () => {
  assert.match(tab, /fetch\("\/api\/v1\/admin\/tickets\?status=open"/);
  assert.match(tab, /setOpenTickets\(Array\.isArray\(json\?\.data\) \? json\.data\.length : null\)/);
  assert.match(tab, /\{ label: "تذاكر مفتوحة", val: openTickets === null \? "—" : openTickets\.toLocaleString\("ar-SA"\)/);
  // a failed read leaves the count unknown, not 0
  assert.match(tab, /if \(!res\.ok\) \{\s*setOpenTickets\(null\);/);
});

test("the tickets list may be read by every staff role that sees the tab", () => {
  const get = route.slice(route.indexOf("export async function GET"), route.indexOf("export async function POST"));
  assert.match(get, /requireStaff\("read", \{ view: "tickets\.manage" \}\)/);
  assert.match(get, /query\.eq\("status", parsed\.status\)/);
});
