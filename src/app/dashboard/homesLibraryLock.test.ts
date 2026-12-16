/**
 * homesLibraryLock.test.ts — profile review 2026-12-10, item E-01.
 *
 * The legal library is closed by default to the provider and the government and
 * NGO accounts (accountAccess.ts LIBRARY_ACCESS_DEFAULTS; their home opens the
 * «…وستُفتح لحسابات أخرى قريباً» notice). Their homes now read the same lock the
 * sidebar reads (useLibraryAccountLocked) and draw no library card while it is
 * locked or not yet answered — as the business and micro homes already do. The
 * government and NGO first-visit banners no longer offer the library (Wave 3),
 * so those two homes draw them whatever the lock says.
 *
 * Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/homesLibraryLock.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const HOMES = [
  { file: "./provider/page.tsx", list: "links" },
  { file: "./government/page.tsx", list: "tools" },
  { file: "./ngo/page.tsx", list: "sections" },
];

test("E-01: each home reads the account's library lock and drops library links until the library is known to be open", () => {
  for (const { file, list } of HOMES) {
    const src = read(file);
    assert.match(src, /import \{ useLibraryAccountLocked \} from "@\/lib\/library\/useLibraryFullAccess";/, file);
    assert.match(src, /import \{ isLibraryHref \} from "@\/lib\/library\/accountAccess";/, file);
    assert.match(src, /const libraryLock = useLibraryAccountLocked\(\);/, file);
    assert.match(src, /const libraryOpen = !libraryLock\.loading && !libraryLock\.locked;/, file);
    assert.match(src, new RegExp(`\\{${list}\\.map\\(`), `${file}: draws the filtered list`);
    assert.match(src, /libraryOpen \|\| !isLibraryHref\((?:link|tool|section)\.href\)/, file);
  }
  // The provider's list itself stays pinned by navigation.deadLinks.roles.test.ts.
  assert.match(read("./provider/page.tsx"), /providerHomeLinks\(subRole, user\.active_roles \?\? \[\]\)/);
});

// Wave 3 changed this pin on purpose: the government and NGO banners no longer
// offer the library (OnboardingBanner.test.ts reads every role's text), so the
// two homes draw them again — while the quick question, their one action, is
// not switched off. No banner of these three accounts names the library.
test("E-01: the government and NGO banners are no longer tied to the library lock; no provider/government/NGO banner offers the library", () => {
  assert.match(read("./government/page.tsx"), /\{quickAnswerOpen && <OnboardingBanner role="government" name=\{user\.name\} isDark=\{isDark\} \/>\}/);
  assert.match(read("./ngo/page.tsx"), /\{quickAnswerOpen && <OnboardingBanner role="ngo" name=\{user\.name\} isDark=\{isDark\} \/>\}/);
  assert.match(read("./provider/page.tsx"), /\{!user\.loading && !subRoleUnread && <OnboardingBanner role="provider" name=\{user\.name\} isDark=\{isDark\} \/>\}/);
  const banner = read("../../components/OnboardingBanner.tsx");
  for (const role of ["provider", "government", "ngo"]) {
    const block = new RegExp(`\\n {2}${role}: \\{([\\s\\S]*?)\\n {2}\\},?`).exec(banner)?.[1] ?? "";
    assert.ok(block, `the ${role} banner block`);
    assert.doesNotMatch(block, /\/laws|المكتبة/, `the ${role} banner does not offer the library`);
  }
});
