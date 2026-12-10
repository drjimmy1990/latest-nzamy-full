/**
 * homesLibraryLock.test.ts — profile review 2026-12-10, item E-01.
 *
 * The legal library is closed by default to the provider and the government and
 * NGO accounts (accountAccess.ts LIBRARY_ACCESS_DEFAULTS; their home opens the
 * «…وستُفتح لحسابات أخرى قريباً» notice). Their homes now read the same lock the
 * sidebar reads (useLibraryAccountLocked) and draw no library card while it is
 * locked or not yet answered — as the business and micro homes already do. The
 * government and NGO first-visit banners offer the library in their text and
 * their actions, so those two homes draw the banner only once the library is
 * known to be open.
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

test("E-01: the government and NGO banners (which offer the library) are drawn only while it is open; the provider's is not tied to it", () => {
  assert.match(read("./government/page.tsx"), /\{libraryOpen && <OnboardingBanner role="government" name=\{user\.name\} isDark=\{isDark\} \/>\}/);
  assert.match(read("./ngo/page.tsx"), /\{libraryOpen && <OnboardingBanner role="ngo" name=\{user\.name\} isDark=\{isDark\} \/>\}/);
  assert.match(read("./provider/page.tsx"), /\n\s*<OnboardingBanner role="provider" name=\{user\.name\} isDark=\{isDark\} \/>/);
  const banner = read("../../components/OnboardingBanner.tsx");
  const provider = /\n {2}provider: \{([\s\S]*?)\n {2}\},?/.exec(banner)?.[1] ?? "";
  assert.ok(provider, "the provider banner block");
  assert.doesNotMatch(provider, /\/laws|المكتبة/, "the provider banner does not offer the library");
});
