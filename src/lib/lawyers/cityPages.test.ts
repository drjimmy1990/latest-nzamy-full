/**
 * The city pages of verified lawyers (owner decision ٢٦١, batch seo3):
 * who is listed, how the stored city is matched, the thin-page guard
 * (noindex + sitemap), the fair order, the copy and the JSON-LD — the pure
 * half (cityPages.ts). The wiring (pages, read, sitemap, links) is pinned
 * from source in src/app/lawyers/in/cityPagesWiring.test.ts.
 *
 * Negative controls (run on eea5914a, before this batch): cityPages.ts did
 * not exist, so every test here failed on import. On this batch, each guard
 * was broken once and its test failed: cityIsIndexable returning true for an
 * empty city (the guard tests), publicCityLawyer without the
 * practice_kind / marketplace_visible checks (the gate test), fairOrder
 * without the base sort (the order test), normalizeCityText without the
 * taa-marbuta fold («جده» unmatched).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyers/cityPages.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CITY_PAGES_BASE,
  FAIRNESS_CHARTER_AR,
  FAIRNESS_CHARTER_TITLE_AR,
  LAWYER_CITIES,
  buildCityHubJsonLd,
  buildCityPageJsonLd,
  cityHubIsIndexable,
  cityHubNoIndex,
  cityIsIndexable,
  cityPageNoIndex,
  cityLawyers,
  cityPageDescription,
  cityPagePath,
  cityPageTitle,
  citySitemapPaths,
  citySitemapPathsFor,
  cityValueOfProfile,
  fairOrder,
  groupLawyersByCity,
  indexableCities,
  lawyerCityBySlug,
  lawyerProfilePath,
  publicCityLawyer,
  riyadhDayIndex,
  type CityDirectoryLoad,
} from "./cityPages.ts";
import { SAUDI_CITIES } from "../../constants/saudiCities.ts";
import { SLUG_RE } from "../services/lawyerProfileFields.ts";
import { isPrivatePath } from "../publicSeo/privatePages.ts";

const row = (over: Record<string, unknown> = {}, lp: Record<string, unknown> = {}) => ({
  id: "00000000-0000-4000-8000-000000000001",
  display_name: "محامٍ تجريبي",
  display_name_en: null,
  city: "الرياض",
  user_type: "lawyer",
  ...over,
  lawyer_profiles: {
    slug: "test-lawyer",
    specialties: ["عمالي", "تجاري"],
    years_experience: 7,
    verification_status: "verified",
    marketplace_visible: true,
    practice_kind: "advocate",
    ...lp,
  },
});

const riyadh = lawyerCityBySlug("riyadh")!;
const jeddah = lawyerCityBySlug("jeddah")!;

test("the fixed list: every pick-list city except «مدينة أخرى», hyphenated slugs that round-trip", () => {
  assert.equal(LAWYER_CITIES.length, SAUDI_CITIES.length - 1);
  assert.ok(!LAWYER_CITIES.some((c) => c.value === "other"));
  for (const c of LAWYER_CITIES) {
    assert.match(c.slug, /^[a-z]+(-[a-z]+)*$/, c.slug);
    assert.equal(lawyerCityBySlug(c.slug), c);
    assert.equal(c.slug.replace(/-/g, "_"), c.value);
    assert.equal(cityPagePath(c), `/lawyers/in/${c.slug}`);
  }
  assert.equal(lawyerCityBySlug("hafr-albatin")?.value, "hafr_albatin");
  assert.equal(lawyerCityBySlug("khamis-mushait")?.value, "khamis_mushait");
  assert.equal(lawyerCityBySlug("hafr_albatin"), null);
  assert.equal(lawyerCityBySlug("other"), null);
  assert.equal(lawyerCityBySlug(""), null);
});

test("the URL segment «in» can never be a lawyer's profile slug (no clash with /lawyers/[slug])", () => {
  assert.equal(CITY_PAGES_BASE, "/lawyers/in");
  assert.ok(!SLUG_RE.test("in"));
});

test("the city pages are public paths", () => {
  assert.ok(!isPrivatePath(CITY_PAGES_BASE));
  for (const c of LAWYER_CITIES) assert.ok(!isPrivatePath(cityPagePath(c)), c.slug);
});

test("city matching: the seven sign-up labels, exact normalized spellings only", () => {
  // src/app/register/provider/components/Steps.tsx — the provider sign-up pick list.
  assert.equal(cityValueOfProfile("الرياض"), "riyadh");
  assert.equal(cityValueOfProfile("جدة"), "jeddah");
  assert.equal(cityValueOfProfile("الدمام"), "dammam");
  assert.equal(cityValueOfProfile("مكة المكرمة"), "mecca");
  assert.equal(cityValueOfProfile("المدينة المنورة"), "medina");
  assert.equal(cityValueOfProfile("الطائف"), "taif");
  assert.equal(cityValueOfProfile("أخرى"), null);
  // Folded spellings of the same name.
  assert.equal(cityValueOfProfile("  جده "), "jeddah");
  assert.equal(cityValueOfProfile("الاحساء"), "ahsa");
  assert.equal(cityValueOfProfile("الرّياض"), "riyadh");
  assert.equal(cityValueOfProfile("الريـــاض"), "riyadh");
  assert.equal(cityValueOfProfile("مكة"), "mecca");
  assert.equal(cityValueOfProfile("Riyadh"), "riyadh");
  assert.equal(cityValueOfProfile("khamis_mushait"), "khamis_mushait");
  assert.equal(cityValueOfProfile("Hafr Al Batin"), "hafr_albatin");
  // Never a fuzzy or partial match.
  for (const v of ["الرياض، حي النخيل", "رياض", "القاهرة", "Cairo", "other", "مدينة أخرى", "", null, undefined, 7]) {
    assert.equal(cityValueOfProfile(v), null, String(v));
  }
});

test("the gate in code: verified + listed + advocate + lawyer + a known city, public fields only", () => {
  const ok = publicCityLawyer(row());
  assert.deepEqual(ok, {
    id: "00000000-0000-4000-8000-000000000001",
    slug: "test-lawyer",
    name: "محامٍ تجريبي",
    city: "riyadh",
    specialties: ["عمالي", "تجاري"],
    yearsExperience: 7,
  });
  assert.equal(publicCityLawyer(row({}, { verification_status: "pending" })), null);
  assert.equal(publicCityLawyer(row({}, { marketplace_visible: false })), null);
  assert.equal(publicCityLawyer(row({}, { marketplace_visible: "true" })), null);
  assert.equal(publicCityLawyer(row({}, { practice_kind: "consultant" })), null);
  assert.equal(publicCityLawyer(row({}, { practice_kind: undefined })), null);
  assert.equal(publicCityLawyer(row({ user_type: "notary" })), null);
  assert.equal(publicCityLawyer(row({ city: "أخرى" })), null);
  assert.equal(publicCityLawyer(row({ id: "" })), null);
  assert.equal(publicCityLawyer({ ...row(), lawyer_profiles: null }), null);
  assert.equal(publicCityLawyer(null), null);
  // An embed returned as a one-element array is read the same way.
  assert.equal(publicCityLawyer({ ...row(), lawyer_profiles: [row().lawyer_profiles] })?.city, "riyadh");
  // Extra columns a wider read might carry never reach the public row.
  const wide = publicCityLawyer(row({ phone: "x", email: "x" }, { license_number: "x", hourly_rate: 1, bar_association: "x" }));
  assert.deepEqual(Object.keys(wide!).sort(), ["city", "id", "name", "slug", "specialties", "yearsExperience"]);
  // Nameless → null name (the page prints «محامٍ موثّق»); English name as fallback.
  assert.equal(publicCityLawyer(row({ display_name: " " }))?.name, null);
  assert.equal(publicCityLawyer(row({ display_name: "", display_name_en: "A. Lawyer" }))?.name, "A. Lawyer");
  // L-36 (the user's decision, 12-11): an incomplete profile is not listed —
  // no years of experience (0 / missing is «not stated»), no specialty, or a
  // blank city (profileComplete.ts). Before L-36 these were listed with 0.
  assert.equal(publicCityLawyer(row({}, { years_experience: 0 })), null);
  assert.equal(publicCityLawyer(row({}, { years_experience: null })), null);
  assert.equal(publicCityLawyer(row({}, { specialties: [] })), null);
  assert.equal(publicCityLawyer(row({}, { specialties: null })), null);
  assert.equal(publicCityLawyer(row({ city: "  " })), null);
});

test("groupLawyersByCity drops every row the gate refuses", () => {
  const byCity = groupLawyersByCity([
    row(),
    row({ id: "b", city: "جدة" }),
    row({ id: "c", city: "جدة" }, { verification_status: "rejected" }),
    row({ id: "d", city: "القاهرة" }),
  ]);
  assert.deepEqual(Object.keys(byCity).sort(), ["jeddah", "riyadh"]);
  assert.equal(byCity.jeddah.length, 1);
});

test("THE thin-page guard: 0 lawyers → noindex + out of the sitemap; 1 → indexed + in it; no read → neither", () => {
  const empty: CityDirectoryLoad = { kind: "ok", byCity: {} };
  const one: CityDirectoryLoad = { kind: "ok", byCity: groupLawyersByCity([row()]) };
  const none: CityDirectoryLoad = { kind: "unavailable" };

  assert.equal(cityIsIndexable(empty, riyadh), false);
  assert.equal(cityHubIsIndexable(empty), false);
  assert.deepEqual(citySitemapPaths(empty), []);
  assert.deepEqual(cityLawyers(empty, riyadh), []);

  assert.equal(cityIsIndexable(one, riyadh), true);
  assert.equal(cityIsIndexable(one, jeddah), false);
  assert.equal(cityHubIsIndexable(one), true);
  assert.deepEqual(indexableCities(one), [riyadh]);
  assert.deepEqual(citySitemapPaths(one), ["/lawyers/in", "/lawyers/in/riyadh"]);

  assert.equal(cityIsIndexable(none, riyadh), false);
  assert.equal(cityHubIsIndexable(none), false);
  assert.deepEqual(citySitemapPaths(none), []);
  assert.equal(cityLawyers(none, riyadh), null, "no read is not «no lawyer»");
});

test("THE beta gate: while the directory is closed every city page and the cities page are noindex and out of the sitemap, whatever the list holds", () => {
  // Negative control: with cityPageNoIndex = !cityIsIndexable (the gate
  // ignored) the "closed" assertions below fail.
  const empty: CityDirectoryLoad = { kind: "ok", byCity: {} };
  const one: CityDirectoryLoad = { kind: "ok", byCity: groupLawyersByCity([row()]) };
  const none: CityDirectoryLoad = { kind: "unavailable" };

  // Closed (BETA_MONOPOLY_MODE on): noindex and no sitemap path, even with a listed lawyer.
  for (const load of [empty, one, none]) {
    assert.equal(cityPageNoIndex(load, riyadh, true), true);
    assert.equal(cityPageNoIndex(load, jeddah, true), true);
    assert.equal(cityHubNoIndex(load, true), true);
    assert.deepEqual(citySitemapPathsFor(load, true), []);
  }
  // The page still renders its list as it is (the gate is the head + sitemap only).
  assert.equal(cityLawyers(one, riyadh)?.length, 1);
  assert.deepEqual(indexableCities(one), [riyadh]);

  // Open (beta over): the thin-page guard alone — indexed only with at least one listed lawyer.
  assert.equal(cityPageNoIndex(one, riyadh, false), false);
  assert.equal(cityPageNoIndex(one, jeddah, false), true);
  assert.equal(cityHubNoIndex(one, false), false);
  assert.deepEqual(citySitemapPathsFor(one, false), ["/lawyers/in", "/lawyers/in/riyadh"]);
  assert.equal(cityPageNoIndex(empty, riyadh, false), true);
  assert.equal(cityHubNoIndex(empty, false), true);
  assert.deepEqual(citySitemapPathsFor(empty, false), []);
  assert.equal(cityPageNoIndex(none, riyadh, false), true);
  assert.equal(cityHubNoIndex(none, false), true);
  assert.deepEqual(citySitemapPathsFor(none, false), []);
});

test("the fair order: a fixed base by id, rotated one place a day, so each lawyer heads the list in turn", () => {
  const ls = ["c", "a", "d", "b"].map((id) => ({ id }));
  assert.deepEqual(fairOrder(ls, 0).map((l) => l.id), ["a", "b", "c", "d"]);
  assert.deepEqual(fairOrder(ls, 1).map((l) => l.id), ["b", "c", "d", "a"]);
  assert.deepEqual(fairOrder(ls, 4).map((l) => l.id), ["a", "b", "c", "d"]);
  assert.deepEqual(fairOrder(ls, -1).map((l) => l.id), ["d", "a", "b", "c"]);
  const heads = new Set([0, 1, 2, 3].map((d) => fairOrder(ls, d)[0].id));
  assert.equal(heads.size, 4, "over n days every lawyer heads the list once");
  // The input order (e.g. by experience from a query) has no effect.
  assert.deepEqual(fairOrder([...ls].reverse(), 2), fairOrder(ls, 2));
  assert.deepEqual(fairOrder([], 3), []);
  assert.equal(ls[0].id, "c", "the input is not mutated");
});

test("the rotation's day is Riyadh's (UTC+3)", () => {
  const a = riyadhDayIndex(new Date("2026-11-29T20:59:59Z")); // 23:59:59 Riyadh
  const b = riyadhDayIndex(new Date("2026-11-29T21:00:00Z")); // 00:00 Riyadh, next day
  assert.equal(b - a, 1);
});

test("the charter: the owner's heading, and only what the code does — nothing paid, no badge, no number", () => {
  assert.equal(FAIRNESS_CHARTER_TITLE_AR, "ميثاق عدم التفاوت وخوارزمية الظهور العادل");
  const all = FAIRNESS_CHARTER_AR.join("\n");
  assert.match(all, /وثّقت المنصة ترخيصه/);
  assert.match(all, /اختار بنفسه الظهور العلني/);
  assert.match(all, /لا يُشترى الترتيب في هذه الصفحة/);
  assert.match(all, /كل يوم موضعاً واحداً/);
  assert.match(all, /بلا شارات/);
  assert.doesNotMatch(all, /\d|[٠-٩]|وزارة العدل|هيئة المحامين|مرخّص من/u);
});

test("title, description and copy name the city and claim nothing the gate does not", () => {
  assert.equal(cityPageTitle(riyadh), "محامي في الرياض — محامون موثّقون");
  const d = cityPageDescription(jeddah);
  assert.match(d, /جدة/);
  assert.ok(d.length <= 160, `description ${d.length} chars`);
  assert.doesNotMatch(d, /\d|[٠-٩]|الأفضل|الأول|وزارة العدل/u);
});

test("JSON-LD: CollectionPage + ItemList (name + profile URL only) + BreadcrumbList; no ItemList when empty", () => {
  const lawyers = fairOrder(groupLawyersByCity([row(), row({ id: "z", display_name: "" }, { slug: null })]).riyadh, 0);
  const ld = buildCityPageJsonLd(riyadh, lawyers) as any;
  const types = ld["@graph"].map((n: any) => n["@type"]);
  assert.deepEqual(types, ["CollectionPage", "ItemList", "BreadcrumbList"]);
  const list = ld["@graph"][1];
  assert.equal(list.numberOfItems, 2);
  assert.deepEqual(list.itemListElement.map((i: any) => i.url), [
    "https://nezamy.sa/lawyers/test-lawyer",
    "https://nezamy.sa/lawyers/z",
  ]);
  assert.equal(list.itemListElement[1].name, "محامٍ موثّق");
  for (const item of list.itemListElement) assert.deepEqual(Object.keys(item).sort(), ["@type", "name", "position", "url"]);
  const crumbs = ld["@graph"][2].itemListElement.map((c: any) => c.item);
  assert.deepEqual(crumbs, ["https://nezamy.sa/", "https://nezamy.sa/lawyers/in", "https://nezamy.sa/lawyers/in/riyadh"]);
  assert.ok(!JSON.stringify(ld).includes('"https://nezamy.sa/lawyers"'), "never the /lawyers redirect");

  for (const empty of [[], null]) {
    const e = buildCityPageJsonLd(riyadh, empty) as any;
    assert.deepEqual(e["@graph"].map((n: any) => n["@type"]), ["CollectionPage", "BreadcrumbList"]);
    assert.equal(e["@graph"][0].mainEntity, undefined);
  }

  const hub = buildCityHubJsonLd([riyadh]) as any;
  assert.deepEqual(hub["@graph"].map((n: any) => n["@type"]), ["CollectionPage", "ItemList", "BreadcrumbList"]);
  assert.deepEqual(hub["@graph"][1].itemListElement.map((i: any) => i.url), ["https://nezamy.sa/lawyers/in/riyadh"]);
  assert.deepEqual((buildCityHubJsonLd([]) as any)["@graph"].map((n: any) => n["@type"]), ["CollectionPage", "BreadcrumbList"]);
});

test("a profile link is the lawyer's slug, else his id", () => {
  const [a] = groupLawyersByCity([row()]).riyadh;
  assert.equal(lawyerProfilePath(a), "/lawyers/test-lawyer");
  const [b] = groupLawyersByCity([row({}, { slug: "" })]).riyadh;
  assert.equal(lawyerProfilePath(b), "/lawyers/00000000-0000-4000-8000-000000000001");
});
