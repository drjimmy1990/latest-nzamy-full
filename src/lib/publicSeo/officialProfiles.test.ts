/**
 * Batch seo3 — owner decision ٢٥٨: the Organization `sameAs` and the /contact
 * «تابعنا على» icons come from ONE admin setting (official_profiles); an
 * account is published only once the admin switches it on; nothing is on by
 * default; no account address is typed in the code.
 *
 * Negative controls run while writing these tests (each test failed on the
 * old code / a broken variant, then passed):
 *   - the old structuredData.ts (typed sameAs ["https://x.com/nezamy"]) fails
 *     "the site-wide node carries no sameAs";
 *   - activeOfficialProfiles without the `active !== true` check fails
 *     "an entry that is off is never published";
 *   - normalizeProfileUrl with `hostname.endsWith(host)` instead of the exact
 *     match fails the look-alike host cases;
 *   - the old buildOrganizationRegistryJsonLd (licence only) fails
 *     "the home node carries the active accounts";
 *   - deleting `tiktok` from OFFICIAL_PROFILE_ICONS fails the icon test (and tsc);
 *   - the old contact page (typed X link) fails the contact test and the
 *     Q33 / ٢٥٨ scan in src/lib/contactPolicy.test.ts.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/publicSeo/officialProfiles.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  OFFICIAL_PROFILE_PLATFORMS,
  OFFICIAL_PROFILES_KEY,
  activeOfficialProfiles,
  normalizeProfileUrl,
  officialProfileIssue,
  officialProfilesFromRows,
  officialProfilesSettingIssue,
  sameAsUrls,
  socialProfileLinks,
} from "./officialProfiles.ts";
import { buildOrganizationJsonLd, ORGANIZATION_REGISTRY } from "./structuredData.ts";
import { buildOrganizationRegistryJsonLd, buildSiteGraphJsonLd, ORGANIZATION_ID } from "./siteSchema.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const GOOD: Record<string, string> = {
  linkedin: "https://www.linkedin.com/company/example-co",
  youtube: "https://www.youtube.com/@example.co",
  x: "https://x.com/example_co",
  instagram: "https://www.instagram.com/example.co",
  tiktok: "https://www.tiktok.com/@example.co",
  snapchat: "https://www.snapchat.com/add/example.co",
  wikidata: "https://www.wikidata.org/wiki/Q123456789",
};

/* ── the platform list ── */

test("the platforms: the owner's accounts (LinkedIn, YouTube, X, Instagram, …) plus the Wikidata item", () => {
  assert.deepEqual(
    OFFICIAL_PROFILE_PLATFORMS.map((p) => p.id),
    ["linkedin", "youtube", "x", "instagram", "tiktok", "snapchat", "wikidata"],
  );
  assert.equal(OFFICIAL_PROFILES_KEY, "official_profiles");
  for (const p of OFFICIAL_PROFILE_PLATFORMS) {
    assert.ok(p.labelAr && p.labelEn && p.hintAr, p.id);
    assert.ok(normalizeProfileUrl(p.id, GOOD[p.id]), `${p.id}: the sample address is accepted`);
  }
  assert.equal(OFFICIAL_PROFILE_PLATFORMS.find((p) => p.id === "wikidata")!.social, false, "Wikidata is no follow icon");
});

/* ── address checks ── */

test("an address must be https on that platform's own host — exact match, no look-alikes", () => {
  assert.equal(normalizeProfileUrl("x", "https://x.com/example_co/"), "https://x.com/example_co");
  assert.equal(normalizeProfileUrl("x", "  https://X.com/example_co  "), "https://x.com/example_co");
  for (const bad of [
    "http://x.com/example_co",
    "https://evilx.com/example_co",
    "https://x.com.evil.example/example_co",
    "https://x.com@evil.example/example_co",
    "https://user:pw@x.com/example_co",
    "https://x.com:8443/example_co",
    "https://x.com/example_co?ref=1",
    "https://x.com/example_co?",
    "https://x.com/example_co#top",
    "https://x.com/intent",
    "https://x.com/home",
    "https://x.com/i/lists/1",
    "https://x.com/NEZAMY.SA",
    "javascript:alert(1)",
    "x.com/example_co",
    "",
    "https://x.com/" + "a".repeat(16),
  ]) {
    assert.equal(normalizeProfileUrl("x", bad), null, bad);
  }
  assert.equal(normalizeProfileUrl("linkedin", "https://www.linkedin.com/in/someone"), null, "a person, not the company page");
  assert.equal(normalizeProfileUrl("linkedin", "https://evil-linkedin.com/company/x"), null);
  assert.equal(normalizeProfileUrl("instagram", GOOD.x), null, "another platform's address");
  assert.equal(normalizeProfileUrl("wikidata", "https://www.wikidata.org/wiki/Q0"), null);
  // l21 (owner P-08): the bare item id is accepted and published as the item address
  assert.equal(normalizeProfileUrl("wikidata", " Q123456789 "), "https://www.wikidata.org/wiki/Q123456789");
  for (const bad of ["Q0", "q123", "Q", "Q1234567890123", "Q12 34", "P31"]) assert.equal(normalizeProfileUrl("wikidata", bad), null, bad);
  assert.equal(normalizeProfileUrl("linkedin", "Q123"), null, "a bare id is Wikidata's only");
  assert.equal(normalizeProfileUrl("wikidata", "https://www.wikidata.org/wiki/Special:Search"), null);
  assert.equal(normalizeProfileUrl("wikidata", "https://wikidata.org.evil.example/wiki/Q1"), null);
  assert.equal(normalizeProfileUrl("facebook", "https://www.facebook.com/x"), null, "an unknown platform");
  assert.equal(normalizeProfileUrl("x", 42), null);
});

test("the admin validator: known platforms, {url, active} only; an entry can be on only with a valid address", () => {
  const allOff = Object.fromEntries(Object.keys(GOOD).map((k) => [k, { url: "", active: false }]));
  assert.equal(officialProfilesSettingIssue(allOff), null, "everything empty and off");
  assert.equal(officialProfilesSettingIssue({}), null);
  assert.equal(officialProfilesSettingIssue({ x: { url: GOOD.x, active: false } }), null, "saved, not yet on");
  assert.equal(officialProfilesSettingIssue({ x: { url: GOOD.x, active: true } }), null);
  for (const bad of [
    null,
    [],
    "https://x.com/example_co",
    { facebook: { url: "", active: false } },
    { x: "https://x.com/example_co" },
    { x: { url: GOOD.x } },
    { x: { url: GOOD.x, active: "yes" } },
    { x: { url: "", active: true } },
    { x: { url: "https://evilx.com/example_co", active: false } },
    { x: { url: GOOD.x, active: true, note: "<b>" } },
  ]) {
    assert.ok(officialProfilesSettingIssue(bad), JSON.stringify(bad));
  }
  assert.match(officialProfileIssue("x", "", true)!, /لا يُفعَّل إكس قبل كتابة رابطه/);
});

/* ── what is published ── */

test("an entry that is off is never published; malformed values read as nothing", () => {
  assert.deepEqual(activeOfficialProfiles(undefined), []);
  assert.deepEqual(activeOfficialProfiles(null), []);
  assert.deepEqual(activeOfficialProfiles("x"), []);
  assert.deepEqual(activeOfficialProfiles({ x: { url: GOOD.x, active: false } }), []);
  assert.deepEqual(activeOfficialProfiles({ x: { url: GOOD.x, active: "true" } }), []);
  assert.deepEqual(activeOfficialProfiles({ x: { url: "https://evilx.com/a", active: true } }), [], "a bad stored address is dropped");
  const stored = {
    wikidata: { url: GOOD.wikidata, active: true },
    instagram: { url: GOOD.instagram, active: false },
    x: { url: GOOD.x + "/", active: true },
    linkedin: { url: GOOD.linkedin, active: true },
    facebook: { url: "https://www.facebook.com/x", active: true },
  };
  // Platform order, normalized, the off / unknown entries left out.
  assert.deepEqual(activeOfficialProfiles(stored), [
    { platform: "linkedin", url: GOOD.linkedin },
    { platform: "x", url: GOOD.x },
    { platform: "wikidata", url: GOOD.wikidata },
  ]);
  assert.deepEqual(
    officialProfilesFromRows([{ key: "license_number", value: "1" }, { key: OFFICIAL_PROFILES_KEY, value: stored }]).map((p) => p.platform),
    ["linkedin", "x", "wikidata"],
  );
  assert.deepEqual(officialProfilesFromRows([]), [], "no row: nothing");
  assert.deepEqual(officialProfilesFromRows(null), []);
});

test("sameAs takes every active entry (Wikidata included); the /contact icons only the accounts", () => {
  const profiles = activeOfficialProfiles({
    x: { url: GOOD.x, active: true },
    wikidata: { url: GOOD.wikidata, active: true },
  });
  assert.deepEqual(sameAsUrls(profiles), [GOOD.x, GOOD.wikidata]);
  assert.deepEqual(socialProfileLinks(profiles), [{ platform: "x", url: GOOD.x, labelAr: "إكس", labelEn: "X" }]);
  // The list reaches /contact over the network: re-checked there.
  assert.deepEqual(socialProfileLinks([{ platform: "x", url: "javascript:alert(1)" } as never]), []);
  assert.deepEqual(socialProfileLinks([{ platform: "myspace", url: GOOD.x } as never]), []);
});

/* ── the Organization JSON-LD ── */

test("the site-wide node carries no sameAs (no address typed in code)", () => {
  assert.equal((buildOrganizationJsonLd() as Record<string, unknown>).sameAs, undefined);
  const [org] = (buildSiteGraphJsonLd() as { "@graph": Array<Record<string, unknown>> })["@graph"];
  assert.equal(org.sameAs, undefined);
  const sd = read("./structuredData.ts");
  const orgSource = sd.slice(sd.indexOf("const ORGANIZATION_CONTACT"), sd.indexOf("/* ── /blog"));
  assert.ok(orgSource.length > 500, "the Organization builder's source was found");
  assert.doesNotMatch(orgSource, /x\.com\/nezamy|sameAs:/);
});

test("the home node carries the active accounts under the shared @id; nothing when no licence and none on", () => {
  assert.equal(buildOrganizationRegistryJsonLd(ORGANIZATION_REGISTRY), null);
  assert.equal(buildOrganizationRegistryJsonLd(ORGANIZATION_REGISTRY, []), null);
  assert.deepEqual(buildOrganizationRegistryJsonLd(ORGANIZATION_REGISTRY, [GOOD.x, GOOD.wikidata, GOOD.x]), {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    sameAs: [GOOD.x, GOOD.wikidata],
  });
  const both = buildOrganizationRegistryJsonLd({ licence: "123", licenceIssuer: "" }, [GOOD.linkedin]) as Record<string, unknown>;
  assert.deepEqual(both.sameAs, [GOOD.linkedin]);
  assert.ok(Array.isArray(both.identifier));
  assert.equal(both.legalName, undefined, "never a second legal name");
  assert.equal(
    buildOrganizationRegistryJsonLd(ORGANIZATION_REGISTRY, ["javascript:alert(1)"]),
    null,
    "only https addresses",
  );
});

test("the home page reads the setting through the cached loader and passes the active accounts", () => {
  const home = read("../../app/page.tsx");
  assert.match(home, /const officialProfiles = await loadOfficialProfiles\(\);/);
  assert.match(home, /buildOrganizationRegistryJsonLd\(registry, sameAsUrls\(officialProfiles\)\)/);
  assert.match(home, /^export const revalidate = 300;$/m, "still a 5-minute page");
  const server = read("./officialProfilesServer.ts");
  assert.match(server, /^import "server-only";$/m);
  assert.match(server, /export const OFFICIAL_PROFILES_CACHE_TAG = "official-profiles";/);
  assert.match(server, /next: \{ revalidate: OFFICIAL_PROFILES_REVALIDATE_SECONDS, tags: \[OFFICIAL_PROFILES_CACHE_TAG\] \}/);
  assert.doesNotMatch(server, /cache: "no-store"/);
  assert.match(server, /if \(!url \|\| !key\) return \[\];/, "no env (the dummy build): nothing");
  assert.match(server, /catch \{\n\s*return \[\];/, "any error: nothing");
  // The site-wide component stays static (siteSchema.test.ts pins it as well).
  assert.doesNotMatch(read("../../components/seo/SiteJsonLd.tsx"), /loadOfficialProfiles|fetch\(/);
});

/* ── the admin route, the public route, /contact ── */

test("the settings route allows the key and validates it", () => {
  const route = read("../../app/api/v1/admin/settings/route.ts");
  assert.match(route, /\n  OFFICIAL_PROFILES_KEY,\n\] as const;/);
  assert.match(route, /\[OFFICIAL_PROFILES_KEY\]: officialProfilesSettingIssue,/);
  // Review fix (N6): a save is shown at once. Negative control: without this
  // line in the route the next assertion fails.
  assert.match(route, /import \{ revalidateOfficialProfiles \} from "@\/lib\/publicSeo\/officialProfilesServer";/);
  assert.match(route, /if \(key === OFFICIAL_PROFILES_KEY\) revalidateOfficialProfiles\(\);/);
  const server = read("../../lib/publicSeo/officialProfilesServer.ts");
  assert.match(server, /revalidateTag\(OFFICIAL_PROFILES_CACHE_TAG, \{ expire: 0 \}\)/);
});

test("the public route answers only the active list, cached for 5 minutes", () => {
  const route = read("../../app/api/v1/public/official-profiles/route.ts");
  assert.match(route, /export const dynamic = "force-static";/);
  assert.match(route, /export const revalidate = 300;/);
  assert.match(route, /const profiles = await loadOfficialProfiles\(\);/);
  assert.match(route, /\{ profiles \}/);
});

test("/contact: icons from the public route only, no typed address, no box while none is on", () => {
  const page = read("../../app/contact/page.tsx");
  assert.match(page, /fetch\("\/api\/v1\/public\/official-profiles"\)/);
  assert.match(page, /setLinks\(socialProfileLinks\(body\.profiles as OfficialProfile\[\]\)\);/);
  assert.match(page, /\{socialLinks\.length > 0 && \(/);
  assert.match(page, /const SocialIcon = officialProfileIcon\(s\.platform\);/);
  assert.doesNotMatch(page, /https:\/\/(?:www\.)?(?:x|twitter|linkedin|instagram|youtube|tiktok|snapchat)\.com\//);
});

test("every platform has an icon, and an unknown name falls back to one", () => {
  const icons = read("../../components/seo/officialProfileIcons.tsx");
  const map = icons.slice(icons.indexOf("OFFICIAL_PROFILE_ICONS:"), icons.indexOf("};", icons.indexOf("OFFICIAL_PROFILE_ICONS:")));
  for (const p of OFFICIAL_PROFILE_PLATFORMS) {
    assert.match(map, new RegExp(`\\n  ${p.id}: [A-Z][A-Za-z]+,`), p.id);
  }
  assert.match(icons, /Readonly<Record<OfficialProfilePlatform, Icon>>/, "typed over every platform (tsc)");
  assert.match(icons, /\?\? OFFICIAL_PROFILE_FALLBACK_ICON;/);
});

test("the admin card writes the one key, checks before saving, and starts with everything off", () => {
  const card = read("../../app/dashboard/admin/settings/_components/OfficialProfilesCard.tsx");
  assert.match(card, /body: JSON\.stringify\(\{ key: OFFICIAL_PROFILES_KEY, value \}\)/);
  assert.match(card, /const issue = officialProfilesSettingIssue\(value\);/);
  assert.match(card, /out\[p\.id\] = \{ url: "", active: false \};/);
  assert.match(card, /active: active === true/);
  assert.doesNotMatch(card, /text-gray-(?:100|200)\b/, "dark-mode gray trap");
  assert.match(read("../../app/dashboard/admin/settings/page.tsx"), /<OfficialProfilesCard \/>/);
});

test("the admin card saves only after a successful load; a failed load shows an error and a retry, never an empty form", () => {
  // Review fix (S3). Negative control: the previous card (a failed load set
  // `loaded = true` and showed the empty form) fails every assertion below.
  const card = read("../../app/dashboard/admin/settings/_components/OfficialProfilesCard.tsx");
  assert.match(card, /type LoadState = "loading" \| "ok" \| "failed";/);
  assert.doesNotMatch(card, /setLoaded\(true\)/);
  // ok only from a 200 whose `data` is an object; anything else is "failed".
  assert.match(card, /if \(!res\.ok\) throw new Error/);
  assert.match(card, /if \(typeof data !== "object" \|\| data === null \|\| Array\.isArray\(data\)\) throw new Error/);
  assert.match(card, /setLoadState\("ok"\);/);
  assert.match(card, /\.catch\(\(\) => \{\s*if \(aliveRef\.current\) setLoadState\("failed"\);/);
  // Save: disabled and refused unless the load succeeded.
  assert.match(card, /disabled=\{loadState !== "ok" \|\| saving\}/);
  assert.match(card, /async function save\(\) \{\s*if \(loadState !== "ok" \|\| saving\) return;/);
  // The failed state: an honest message + retry, and no editable inputs.
  assert.match(card, /LOAD_FAILED_AR = "تعذّر تحميل الإعداد/);
  assert.match(card, /loadState === "failed" \? \([\s\S]*?LOAD_FAILED_AR[\s\S]*?onClick=\{load\}[\s\S]*?\) : loadState === "loading" \? \(/);
});
