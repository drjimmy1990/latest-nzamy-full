/**
 * l28 Track M item D (owner ٩): «استوديو العقود». The contract tools sit under one
 * heading, in the hub and in the sidebars, in the owner's order: «عقد مبسّط» |
 * «عقد محترف» | «مراجعة وتفاوض عقد». Each account keeps the cards it could open
 * before: simple-contract for individual, corporate and micro; contract-drafter,
 * محترف العقود and its review for lawyer and firm. «مفاوض العقود» has no card any
 * more (its stances are in the review), and no tool opens to a new role.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/_hub/contractStudio.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CONTRACT_STUDIO_HREFS,
  CONTRACT_STUDIO_TITLE_AR,
  groupContractStudio,
  hubCardsFor,
  type AiToolCard,
  type HubUser,
} from "./hubCards.ts";
import { CONTRACT_REVIEW_HREF } from "../contracts/_mode.ts";
import { getPermissions } from "../../../hooks/userPermissions.ts";
import type { UserTier, UserType } from "../../../hooks/useUser.ts";
import { FIRM_SIDEBAR, LAWYER_SIDEBAR } from "../../../constants/navigation.sidebars.legal.ts";
import { INDIVIDUAL_SIDEBAR } from "../../../constants/navigation.sidebars.primary.ts";
import { CORPORATE_SIDEBAR, MICRO_SIDEBAR } from "../../../constants/navigation.sidebars.business.ts";
import type { SidebarGroup } from "../../../constants/navigation.types.ts";

const TYPES: UserType[] = ["individual", "corporate", "micro", "lawyer", "firm", "admin", "provider", "government", "ngo"];
const TIERS: UserTier[] = ["free", "shield", "ai", "pro", "max", "corp", "enterprise"];
const account = (userType: UserType, tier: UserTier, practiceKind: string | null = null): HubUser => ({
  userType,
  practiceKind,
  country: "SA",
  permissions: getPermissions(userType, tier),
});
const hrefs = (cards: readonly { href: string }[]) => cards.map((c) => c.href);
const read = (rel: string) => readFileSync(join(process.cwd(), "src", rel), "utf8").replace(/\r\n/g, "\n");

test("the studio: its title and its pages, in the owner's order (simple, pro, review)", () => {
  assert.equal(CONTRACT_STUDIO_TITLE_AR, "استوديو العقود");
  assert.deepEqual([...CONTRACT_STUDIO_HREFS], ["/ai/simple-contract", "/ai/contract-drafter", "/ai/contracts", CONTRACT_REVIEW_HREF]);
});

// l28 fix round 1 (M6), changed on purpose: "exactly when" holds without negotiatorLive; with it,
// a firm on free or shield also gets the review card (reviewCard.test.ts).
test("«مراجعة وتفاوض عقد» is drawn exactly when «محترف العقود» is (negotiator not live) — no new account, no price badge", () => {
  for (const t of TYPES) {
    for (const tier of TIERS) {
      for (const practiceKind of t === "lawyer" ? [null, "advocate", "consultant"] : [null]) {
        for (const adminShowAll of t === "admin" ? [false, true] : [false]) {
          const cards = hubCardsFor(account(t, tier, practiceKind), true, { adminShowAll });
          const who = `${t}/${tier}/${practiceKind ?? "-"}${adminShowAll ? "/all" : ""}`;
          const review = cards.find((c) => c.href === CONTRACT_REVIEW_HREF);
          assert.equal(!!review, cards.some((c) => c.href === "/ai/contracts"), who);
          if (!review) continue;
          assert.equal(review.titleAr, "مراجعة وتفاوض عقد", who);
          assert.equal(review.iconKey, "Handshake", who);
          assert.equal(review.badge ?? review.badgeAr ?? review.badgeEn, undefined, `${who}: its price is not shown (q296)`);
        }
      }
    }
  }
  // It is a lawyer and firm card, as «محترف العقود» is.
  assert.ok(hubCardsFor(account("lawyer", "max"), true).some((c) => c.href === CONTRACT_REVIEW_HREF));
  assert.ok(hubCardsFor(account("firm", "max"), true).some((c) => c.href === CONTRACT_REVIEW_HREF));
  for (const t of ["individual", "corporate", "micro"] as const) {
    assert.ok(!hubCardsFor(account(t, "max"), true).some((c) => c.href === CONTRACT_REVIEW_HREF), t);
  }
});

test("«مفاوض العقود» has no card for anyone", () => {
  for (const t of TYPES) {
    for (const adminShowAll of t === "admin" ? [false, true] : [false]) {
      const cards = hubCardsFor(account(t, "max"), true, { adminShowAll });
      assert.ok(!cards.some((c) => c.href.startsWith("/ai/contract-negotiator") || c.titleAr === "مفاوض العقود"), String(t));
    }
  }
});

test("each account's studio cards", () => {
  const studio = (u: HubUser, simpleLive: boolean) => hrefs(groupContractStudio(hubCardsFor(u, simpleLive)).studio);
  assert.deepEqual(studio(account("lawyer", "max"), true), ["/ai/contract-drafter", "/ai/contracts", CONTRACT_REVIEW_HREF]);
  // The firm's plans hold no ai:contract-drafter, so its hub never drew that card (its sidebar row is in the studio group).
  assert.deepEqual(studio(account("firm", "max"), true), ["/ai/contracts", CONTRACT_REVIEW_HREF]);
  for (const t of ["individual", "corporate", "micro"] as const) {
    assert.deepEqual(studio(account(t, "max"), true), ["/ai/simple-contract"], t);
    assert.deepEqual(studio(account(t, "max"), false), [], `${t}: no card while it is switched off, so no heading`);
  }
  for (const t of ["provider", "government", "ngo"] as const) assert.deepEqual(studio(account(t, "max"), true), [], t);
});

test("groupContractStudio: the cards before the studio, the studio in the owner's order, the cards after", () => {
  const card = (href: string): AiToolCard => ({ id: null, href, titleAr: href, titleEn: href, iconKey: "FileText", descAr: "", descEn: "" });
  const g = groupContractStudio(["/ai/draft", "/ai/contracts", "/ai/wargaming", CONTRACT_REVIEW_HREF, "/ai/contract-drafter", "/ai/monitor"].map(card));
  assert.deepEqual(hrefs(g.before), ["/ai/draft"]);
  assert.deepEqual(hrefs(g.studio), ["/ai/contract-drafter", "/ai/contracts", CONTRACT_REVIEW_HREF]);
  assert.deepEqual(hrefs(g.after), ["/ai/wargaming", "/ai/monitor"]);
  const none = groupContractStudio(["/ai/draft", "/ai/monitor"].map(card));
  assert.deepEqual([hrefs(none.before), none.studio, none.after], [["/ai/draft", "/ai/monitor"], [], []]);
  // Every account's hub keeps every card it had: grouping only moves them.
  for (const t of TYPES) {
    for (const adminShowAll of t === "admin" ? [false, true] : [false]) {
      const cards = hubCardsFor(account(t, "max"), true, { adminShowAll });
      const grouped = groupContractStudio(cards);
      assert.deepEqual([...hrefs(grouped.before), ...hrefs(grouped.studio), ...hrefs(grouped.after)].sort(), hrefs(cards).sort(), String(t));
    }
  }
});

test("the hub draws the studio under its heading; the negotiator has no card, only its live rule for the review", () => {
  const hub = read("app/ai/_hub/AiHub.tsx");
  assert.ok(hub.includes("const { before, studio, after } = groupContractStudio(shownTools);"));
  assert.ok(hub.includes("{isRTL ? CONTRACT_STUDIO_TITLE_AR : CONTRACT_STUDIO_TITLE_EN}"));
  // l28 fix round 1 (M6), changed on purpose: the hub asks about contract-negotiator again,
  // for the review card only (reviewCard.test.ts); there is still no negotiator card or href.
  assert.doesNotMatch(hub, /CONTRACT_NEGOTIATOR|\/ai\/contract-negotiator/i);
  const cards = read("app/ai/_hub/hubCards.ts");
  assert.doesNotMatch(cards, /CONTRACT_NEGOTIATOR|\/ai\/contract-negotiator"/);
  assert.ok(cards.includes("if (t.href === CONTRACT_REVIEW_HREF) return canSeeLawyerTools(user.userType);"));
  assert.ok(cards.includes('(t) => t.href !== CONTRACT_REVIEW_HREF || user.permissions.includes("ai:contracts") || view.negotiatorLive === true'));
  assert.ok(cards.indexOf("if (t.href === CONTRACT_REVIEW_HREF)") < cards.indexOf("if (!t.id) return true;"), "before the open-card rule");
});

// ── the sidebars ──────────────────────────────────────────────────────────────

const studioGroup = (sidebar: SidebarGroup[]) => sidebar.find((g) => g.title === CONTRACT_STUDIO_TITLE_AR);
const groupAfter = (sidebar: SidebarGroup[], title: string) => sidebar[sidebar.findIndex((g) => g.title === title) + 1];
const allHrefs = (sidebar: SidebarGroup[]) => sidebar.flatMap((g) => g.items.map((i) => i.href));

test("the sidebars: one «استوديو العقود» group with the contract rows each account already had, in the owner's order", () => {
  const cases: Array<[string, SidebarGroup[], string, string[]]> = [
    ["lawyer", LAWYER_SIDEBAR, "ذكاء نظامي", ["/ai/contracts"]],
    ["firm", FIRM_SIDEBAR, "ذكاء نظامي", ["/ai/contract-drafter", "/ai/contracts"]],
    ["individual", INDIVIDUAL_SIDEBAR, "ذكاء نظامي", ["/ai/simple-contract"]],
    ["corporate", CORPORATE_SIDEBAR, "الخدمات القانونية", ["/ai/simple-contract"]],
    ["micro", MICRO_SIDEBAR, "سوق الخدمات", ["/ai/simple-contract"]],
  ];
  for (const [who, sidebar, after, rows] of cases) {
    const group = studioGroup(sidebar);
    assert.ok(group, `${who}: no studio group`);
    assert.equal(group.titleEn, "Contract Studio", who);
    assert.equal(groupAfter(sidebar, after), group, `${who}: right after «${after}»`);
    assert.deepEqual(group.items.map((i) => i.href), rows, who);
    for (const href of rows) assert.equal(allHrefs(sidebar).filter((h) => h === href).length, 1, `${who}: ${href} once`);
    assert.ok(!allHrefs(sidebar).some((h) => h.startsWith("/ai/contract-negotiator")), who);
  }
});
