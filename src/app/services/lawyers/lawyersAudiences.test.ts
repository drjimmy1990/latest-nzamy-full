/**
 * lawyersAudiences.test.ts — profile review 2026-12-10, items G-02 and G-03.
 *
 * The public /services/lawyers page sells tools to four audiences. Each tool
 * card's «جرّب الأداة الآن» opens its href, so every card must be a page the
 * audience's own account type may open (routeAccess.ts) and one that works
 * (navigation.deadRoutes.ts):
 *   - G-02: the firm's client portal is a «قريباً» page — no card, no stat;
 *   - G-03: the notary and the court reviewer sign up as providers (/join), and
 *     the lawyer-only tools (/ai/contracts, /ai/legal-opinion) refuse them.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/services/lawyers/lawyersAudiences.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { isRouteAllowedFor } from "../../../lib/auth/routeAccess.ts";
import { isDeadHref } from "../../../constants/navigation.deadRoutes.ts";

const src = readFileSync(new URL("./page.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const rolesBlock = /const ROLES = \[([\s\S]*?)\n\];/.exec(src)?.[1] ?? "";

/** The account type each audience signs up as. */
const AUDIENCE_TYPE: Record<string, string> = { lawyer: "lawyer", firm: "firm", notary: "provider", courts: "provider" };

function audiences(): { id: string; body: string }[] {
  const parts = rolesBlock.split(/\n {4}id: "/).slice(1);
  return parts.map((part) => ({ id: part.slice(0, part.indexOf('"')), body: part }));
}

function toolHrefs(body: string): string[] {
  const tools = /\n {4}tools: \[([\s\S]*?)\n {4}\],/.exec(body)?.[1] ?? "";
  return [...tools.matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
}

test("every audience is read, and each has at least one tool", () => {
  assert.deepEqual(audiences().map((a) => a.id), ["lawyer", "firm", "notary", "courts"]);
  for (const a of audiences()) assert.ok(toolHrefs(a.body).length > 0, a.id);
});

test("G-02 / G-03: every tool card opens a page its audience's account type may open, and that works", () => {
  const problems: string[] = [];
  for (const { id, body } of audiences()) {
    const type = AUDIENCE_TYPE[id];
    const hrefs = toolHrefs(body);
    assert.equal(new Set(hrefs).size, hrefs.length, `${id}: a card href is its React key`);
    for (const href of hrefs) {
      const path = href.split(/[?#]/)[0];
      if (!isRouteAllowedFor(path, type)) problems.push(`${id}: ${href} is refused to ${type}`);
      if (isDeadHref(href, type)) problems.push(`${id}: ${href} is not a working page`);
    }
  }
  assert.deepEqual(problems, []);
});

test("G-02: no client-portal card and no «بوابة العميل» stat", () => {
  assert.doesNotMatch(rolesBlock, /\/dashboard\/firm\/client-portal/);
  assert.doesNotMatch(rolesBlock, /بوابة العميل|بوابة العملاء/);
});
