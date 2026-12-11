/**
 * settingsBuiltTabs.test.ts — owner question ح٢٢ (package v3, 11 Dec 2026):
 * «إخفاء تبويبات الإعدادات غير المبنية». A tab whose panel only says the
 * feature is not there yet is not shown; a `?tab=` deep link to one opens the
 * account's first tab, with the refusal line, never an empty panel.
 *
 * The role policy (settingsReadiness.ts) is unchanged: it still says what a
 * role may have. The hook drops what is not built (settingsBuiltTabs.ts).
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/settings/hooks/settingsBuiltTabs.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getSettingsRolePolicy } from "../../../constants/settingsReadiness.ts";
import type { UserSession } from "../../../hooks/useUser.ts";
import { builtSettingsTabs, isSettingsTabBuilt } from "./settingsBuiltTabs.ts";
import { INITIAL_SETTINGS_TAB_STATE, nextSettingsTab, refusedSettingsTab } from "./settingsActiveTab.ts";

function session(over: Partial<UserSession>): UserSession {
  return { userType: "individual", tier: "free", membershipState: "ok", ...over } as UserSession;
}

function shown(over: Partial<UserSession>): string[] {
  return builtSettingsTabs(getSettingsRolePolicy(session(over)).visibleTabs, over.userType ?? "individual");
}

const PERSONAL = ["security", "notifications", "privacy"];

test("ح٢٢: each account type sees only the tabs that are built", () => {
  assert.deepEqual(shown({ userType: "individual" }), ["profile", ...PERSONAL, "payments", "subscription", "help"]);
  for (const tier of ["free", "pro"] as const) {
    assert.deepEqual(shown({ userType: "lawyer", tier }), ["profile", "profession", "signature", ...PERSONAL, "payments", "subscription", "help"], tier);
  }
  for (const subRole of ["notary", "arbitrator", "bailiff"] as const) {
    assert.deepEqual(shown({ userType: "provider", subRole }), ["profile", ...PERSONAL, "payments", "subscription", "help"], subRole);
  }
  assert.deepEqual(shown({ userType: "firm" }), ["profile", "role-scope", "entity", "team", "signature", "payments", "subscription", ...PERSONAL, "help"]);
  assert.deepEqual(shown({ userType: "corporate", businessRole: "owner" }), ["profile", "role-scope", "entity", "team", "delegation", "payments", "subscription", ...PERSONAL, "help"]);
  assert.deepEqual(shown({ userType: "micro" }), ["profile", "entity", ...PERSONAL, "payments", "subscription", "help"]);
  assert.deepEqual(shown({ userType: "government" }), ["profile", "role-scope", "entity", ...PERSONAL, "help"]);
  assert.deepEqual(shown({ userType: "ngo" }), ["profile", "role-scope", "entity", "subscription", ...PERSONAL, "help"]);
  assert.deepEqual(shown({ userType: "admin" }), ["profile", ...PERSONAL, "help"]);
});

test("ح٢٢: the unbuilt tabs, and the account types a tab is built for", () => {
  for (const t of ["compliance", "referral", "invoice"]) {
    for (const u of ["individual", "lawyer", "provider", "firm", "corporate", "micro", "government", "ngo"]) {
      assert.equal(isSettingsTabBuilt(t, u), false, `${t} ${u}`);
    }
  }
  assert.equal(isSettingsTabBuilt("delegation", "corporate"), true);
  for (const u of ["lawyer", "provider", "firm", "government", "ngo"]) assert.equal(isSettingsTabBuilt("delegation", u), false, u);
  for (const u of ["firm", "corporate"]) assert.equal(isSettingsTabBuilt("team", u), true, u);
  for (const u of ["lawyer", "government", "ngo"]) assert.equal(isSettingsTabBuilt("team", u), false, u);
  for (const u of ["lawyer", "firm"]) assert.equal(isSettingsTabBuilt("signature", u), true, u);
  assert.equal(isSettingsTabBuilt("signature", "provider"), false);
  assert.equal(isSettingsTabBuilt("profession", "lawyer"), true);
  assert.equal(isSettingsTabBuilt("profession", "provider"), false);
  for (const t of ["profile", "role-scope", "entity", "security", "notifications", "privacy", "payments", "subscription", "help"]) {
    assert.equal(isSettingsTabBuilt(t, "firm"), true, t);
  }
});

test("ح٢٢: a deep link to a hidden tab opens the first shown tab and says so", () => {
  const allowed = shown({ userType: "lawyer" });
  for (const requested of ["delegation", "referral", "team", "compliance", "invoice"]) {
    const input = { loading: false, isLoggedIn: true, uncertain: false, allowed, requested };
    assert.deepEqual(nextSettingsTab(INITIAL_SETTINGS_TAB_STATE, input), { activeTab: "profile", deepLinkConsumed: true }, requested);
    assert.equal(refusedSettingsTab(input), requested, requested);
  }
});

test("ح٢٢: the settings hook builds its tab list from the built tabs only", () => {
  const hook = readFileSync(new URL("./useSettingsTabs.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(hook, /builtSettingsTabs\(policy\.visibleTabs, userType\)\n\s+\.map\(\(id\) => SETTINGS_TABS\[id\]\)/);
  assert.match(hook, /refusedSettingsTab\(\{ loading, isLoggedIn, uncertain, allowed: tabIds, requested \}\)/);
});
