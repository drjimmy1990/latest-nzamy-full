/**
 * navigation.providerTeamOrder.test.ts — profile review 2026-12-10, item E-03.
 *
 * /ai/draft?mode=arbitration|notary|report|minutes is a specialist mode with no
 * AI kind (draftKindFromMemo → null), and a provider is outside the drafter's
 * roles, so every one of these rows ends in an order the Nezamy team drafts
 * (app/ai/draft/page.tsx: aiOpen false → StepSubmit variant="order"). The rows
 * that open them are not sold as AI tools: no «AI» badge, no «صائغ» (drafter)
 * label, no «AI» / «الذكية» group title; the provider home says the team drafts
 * it; «رد احترافي» is named after the type it opens («مذكرة رد»).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/navigation.providerTeamOrder.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { getSidebarByUserType } from "./navigation.sidebars.ts";
import { draftKindFromMemo } from "../lib/ai/draftKinds.ts";
import { providerHomeLinks, PROVIDER_DRAFT_ORDER_SUB } from "../app/dashboard/provider/homeLinks.ts";
import type { SidebarGroup } from "./navigation.types.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** The menus that carry a specialist /ai/draft row: each provider specialty, and a lawyer with each add-on. */
const MENUS: { id: string; groups: SidebarGroup[] }[] = [
  { id: "provider", groups: getSidebarByUserType("provider", "full", undefined, [], undefined, undefined, undefined, true, undefined, undefined, undefined, undefined, false, true) },
  { id: "provider/notary", groups: getSidebarByUserType("provider", "full", "notary", [], undefined, undefined, undefined, true, undefined, undefined, undefined, undefined, false, true) },
  { id: "provider/arbitrator", groups: getSidebarByUserType("provider", "full", "arbitrator", [], undefined, undefined, undefined, true, undefined, undefined, undefined, undefined, false, true) },
  { id: "provider/bailiff", groups: getSidebarByUserType("provider", "full", "bailiff", [], undefined, undefined, undefined, true, undefined, undefined, undefined, undefined, false, true) },
  { id: "lawyer+notary+arbitrator", groups: getSidebarByUserType("lawyer", "full", undefined, ["notary", "arbitrator"], undefined, undefined, undefined, true, undefined, undefined, undefined, undefined, false, true) },
];

const SPECIALIST = /^\/ai\/draft\?mode=(arbitration|notary|report|minutes|reply)$/;

test("E-03: the specialist modes have no AI kind — they are team orders", () => {
  for (const mode of ["arbitration", "notary", "report", "minutes"]) {
    assert.equal(draftKindFromMemo(mode, "أي نوع"), null, mode);
  }
});

test("E-03: no specialist /ai/draft row is sold as an AI tool, in any menu that carries one", () => {
  let seen = 0;
  for (const { id, groups } of MENUS) {
    for (const group of groups) {
      for (const item of group.items) {
        if (!SPECIALIST.test(item.href)) continue;
        seen++;
        assert.notEqual(item.badge, "AI", `${id}: ${item.label}`);
        assert.doesNotMatch(item.label, /صائغ|AI/, `${id}: ${item.label}`);
        assert.doesNotMatch(group.title ?? "", /AI|الذكي/, `${id}: group «${group.title}» over ${item.label}`);
      }
    }
  }
  assert.ok(seen >= 8, `found ${seen} specialist rows`);
});

test("E-03: «رد احترافي» is named after the court memo type it opens", () => {
  const provider = MENUS[0].groups.flatMap((g) => g.items);
  const reply = provider.find((i) => i.href === "/ai/draft?mode=reply");
  assert.equal(reply?.label, "مذكرة رد");
  assert.match(read("../components/draft/draftConstants.ts"), /\{ id: "reply",\s*label: "مذكرة رد"/);
});

test("E-03: the provider home says the Nezamy team drafts it", () => {
  for (const sub of [null, "notary", "arbitrator", "bailiff"]) {
    for (const link of providerHomeLinks(sub, [], true)) {
      if (!link.href.startsWith("/ai/draft")) continue;
      assert.equal(link.sub, PROVIDER_DRAFT_ORDER_SUB, `${sub}: ${link.label}`);
    }
  }
  assert.match(PROVIDER_DRAFT_ORDER_SUB, /فريق نظامي/);
});

test("E-03: the floating shortcut and the drafter's mode header say the same", () => {
  const floating = read("../components/floating/constants/floatingServices.tsx");
  const notary = floating.split("\n").find((l) => l.includes('key: "provider-notary-ai"')) ?? "";
  assert.ok(notary, "the notary shortcut");
  assert.doesNotMatch(notary, /badge: "AI"|صائغ|مسودة أولية/);
  assert.match(notary, /فريق نظامي/);
  const draft = read("../app/ai/draft/page.tsx");
  const labels = /const MODE_BADGE_LABELS[\s\S]*?\n\};/.exec(draft)?.[0] ?? "";
  assert.ok(labels, "MODE_BADGE_LABELS");
  assert.doesNotMatch(labels, /صائغ|رد احترافي/);
});

test("E-03: the arbitrator's cases page offers the award as a team order, not an AI draft in seconds", () => {
  const page = read("../app/dashboard/provider/arbitration/cases/page.tsx");
  const at = page.indexOf('href="/ai/draft?mode=arbitration"');
  assert.ok(at > 0, "the award link");
  const card = page.slice(Math.max(0, at - 1500), at);
  assert.doesNotMatch(card, /صائغ|\(AI\)|الذكاء الاصطناعي|في ثوانٍ|in seconds/);
  assert.match(card, /فريق نظامي/);
});
