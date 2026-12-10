/**
 * settingsDeepLinks.test.ts — profile review 2026-12-10, item G-09.
 *
 * A settings deep link the account's role does not have used to open another
 * tab without a word. Now:
 *   - a refused `?tab=` is named on the page («هذا التبويب غير متاح لحسابك»);
 *   - the avatar menu offers «الاشتراك والباقة» only when the account has the
 *     subscription tab.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/settings/hooks/settingsDeepLinks.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REFUSED_SETTINGS_TAB_AR, refusedSettingsTab, type SettingsTabInput } from "./settingsActiveTab.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const GOV = ["profile", "role-scope", "security", "notifications", "privacy", "help"];
function input(over: Partial<SettingsTabInput>): SettingsTabInput {
  return { loading: false, isLoggedIn: true, uncertain: false, allowed: GOV, requested: null, ...over };
}

test("G-09: a resolved role without the requested tab names it; anything unsettled says nothing", () => {
  assert.equal(refusedSettingsTab(input({ requested: "subscription" })), "subscription");
  assert.equal(refusedSettingsTab(input({ requested: "profile" })), null, "an allowed tab");
  assert.equal(refusedSettingsTab(input({ requested: null })), null, "no deep link");
  assert.equal(refusedSettingsTab(input({ requested: "subscription", loading: true })), null);
  assert.equal(refusedSettingsTab(input({ requested: "subscription", isLoggedIn: false })), null);
  assert.equal(refusedSettingsTab(input({ requested: "subscription", uncertain: true })), null, "a degraded role read is not a refusal");
  assert.equal(refusedSettingsTab(input({ requested: "subscription", allowed: [] })), null);
  assert.match(REFUSED_SETTINGS_TAB_AR, /^هذا التبويب غير متاح لحسابك/);
});

test("G-09: the settings page shows the refusal until a tab is chosen", () => {
  const hook = read("./useSettingsTabs.ts");
  assert.match(hook, /refusedSettingsTab\(\{ loading, isLoggedIn, uncertain, allowed: tabIds, requested \}\)/);
  assert.match(hook, /refusedTab,/);
  const page = read("../page.tsx");
  assert.match(page, /\{ready && refusedTab && \(/);
  assert.match(page, /\{REFUSED_SETTINGS_TAB_AR\}/);
});

test("G-09: the avatar menu offers «الاشتراك والباقة» only with a subscription tab", () => {
  const nav = read("../../../components/Navbar.tsx");
  const links = [...nav.matchAll(/href(?:=|: )"\/settings\?tab=subscription"/g)];
  assert.equal(links.length, 2, "desktop and mobile");
  assert.match(nav, /const showSubscriptionLink = getSettingsRolePolicy\(user\)\.visibleTabs\.includes\("subscription"\);/);
  for (const m of links) {
    const before = nav.slice(Math.max(0, m.index! - 400), m.index!);
    assert.match(before, /\.\.\.\(showSubscriptionLink \? \[|\{showSubscriptionLink && \(/, "each link sits inside the check");
  }
});
