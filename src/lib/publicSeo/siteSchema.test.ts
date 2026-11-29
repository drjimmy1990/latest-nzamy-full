/**
 * Batch seo1 (meta row): the site-wide Organization + WebSite, the home
 * page's registry half, and the Service / Offer / BreadcrumbList markup of
 * the service pages and /pricing.
 *
 * Negative controls (run against the base commit's files): the root layout
 * printed no JSON-LD and the home page printed the whole Organization (the
 * layout / home tests fail); no service layout printed any (the layout walk
 * fails); /pricing printed none.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/publicSeo/siteSchema.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ORGANIZATION_ID,
  WEBSITE_ID,
  PRICING_GUEST_BOOK_CARDS,
  buildOrganizationRegistryJsonLd,
  buildPricingJsonLd,
  bookOffers,
  buildSiteGraphJsonLd,
  catalogOffer,
} from "./siteSchema.ts";
import { buildServicePageJsonLd, serviceCrumbs } from "./serviceSchema.ts";
import { buildOrganizationJsonLd, ORGANIZATION_REGISTRY } from "./structuredData.ts";
import { SERVICE_PAGES } from "./servicePages.ts";
import { CLIENT_SERVICE_CATALOG, type ClientServiceCatalogItem } from "../../constants/clientServiceCatalog.ts";
import { bookEntry, isOnSale, offeredSar } from "../pricing/priceBook.ts";
import { INDIVIDUALS_PYRAMID_PLANS } from "../pricing/plans.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
type G = { "@graph": Array<Record<string, any>> };

/* ── site-wide ── */

test("the site graph: one Organization (the legal name and numbers of ٢٥٧, no licence field) and one WebSite", () => {
  const g = buildSiteGraphJsonLd() as G & Record<string, unknown>;
  assert.equal(g["@context"], "https://schema.org");
  const [org, site] = g["@graph"];
  const { ["@context"]: _c, ...expected } = buildOrganizationJsonLd(ORGANIZATION_REGISTRY);
  assert.deepEqual(org, expected);
  assert.equal(org["@id"], ORGANIZATION_ID);
  assert.equal(org["@type"], "Organization");
  // Owner ٢٥٧: one source (src/constants/legalIdentity.ts), printed on every page.
  assert.equal(org.legalName, "شركة نيزامي للمحاماة والاستشارات القانونية");
  assert.equal(org.vatID, "312890255700003");
  assert.deepEqual((org.identifier as Array<Record<string, string>>).map((i) => i.value), ["7049168854"]);
  assert.equal(site["@type"], "WebSite");
  assert.equal(site["@id"], WEBSITE_ID);
  assert.equal(site.name, "نظامي");
  assert.deepEqual(site.publisher, { "@id": ORGANIZATION_ID });
  assert.equal(site.potentialAction, undefined, "no SearchAction whose URL template is unverified");
  assert.equal(g["@graph"].length, 2);
});

test("the root layout prints it once, from a static component (no settings, cookie or header read)", () => {
  const layout = read("../../app/layout.tsx");
  assert.equal((layout.match(/<SiteJsonLd \/>/g) ?? []).length, 1);
  const component = read("../../components/seo/SiteJsonLd.tsx");
  assert.doesNotMatch(component, /loadPlatformRegistry|cookies\(|headers\(|fetch\(|async function/);
  assert.match(component, /buildSiteGraphJsonLd\(\)/);
});

test("the root layout gives no og:url (a page without its own head would inherit the home page's)", () => {
  const layout = read("../../app/layout.tsx");
  const og = layout.slice(layout.indexOf("openGraph: {"), layout.indexOf("twitter: {"));
  // Four spaces: a key of openGraph itself (the image's url sits deeper).
  assert.doesNotMatch(og, /^ {4}url:/m);
});

test("the home page adds only the licence (admin settings), under the same @id — never a second legal name", () => {
  assert.equal(buildOrganizationRegistryJsonLd({ licence: "", licenceIssuer: "" }), null);
  const registry = { licence: "123", licenceIssuer: "وزارة العدل" };
  const full = buildOrganizationJsonLd(registry);
  const extra = buildOrganizationRegistryJsonLd(registry) as Record<string, unknown>;
  assert.deepEqual(extra, {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    identifier: full.identifier,
  });
  assert.equal((extra as Record<string, unknown>).legalName, undefined);
  const home = read("../../app/page.tsx");
  assert.match(home, /<JsonLd data=\{organizationRegistryJsonLd\} \/>/);
  assert.doesNotMatch(home, /buildOrganizationJsonLd\(/, "the whole node is not printed twice");
});

/* ── offers from the client catalogue ── */

test("catalogOffer reads a fixed price as `price` and «يبدأ من» as minPrice, as the cards do", () => {
  const url = "https://nezamy.sa/services/consultations";
  const voice = catalogOffer("voice-call", CLIENT_SERVICE_CATALOG, "صوتية", url)!;
  const entry = CLIENT_SERVICE_CATALOG.find((s) => s.serviceId === "voice-call")!;
  assert.equal(entry.priceMode, "fixed");
  assert.equal(voice.price, String(entry.basePrice));
  assert.equal(voice.priceCurrency, "SAR");
  const review = catalogOffer("contract-review", CLIENT_SERVICE_CATALOG, "مراجعة", url)!;
  const reviewEntry = CLIENT_SERVICE_CATALOG.find((s) => s.serviceId === "contract-review")!;
  assert.equal(review.price, undefined);
  assert.deepEqual(review.priceSpecification, { "@type": "PriceSpecification", minPrice: reviewEntry.basePrice, priceCurrency: "SAR" });
  const business = catalogOffer("contract-review", CLIENT_SERVICE_CATALOG, "مراجعة — أعمال", url, "corporate")!;
  const variant = CLIENT_SERVICE_CATALOG.find((s) => s.serviceId === "contract-review-business")!;
  assert.equal((business.priceSpecification as { minPrice: number }).minPrice, variant.basePrice);
});

test("catalogOffer gives no Offer where the card prints no amount", () => {
  assert.equal(catalogOffer("no-such-service", CLIENT_SERVICE_CATALOG, "x", "u"), null);
  assert.equal(catalogOffer("voice-call", CLIENT_SERVICE_CATALOG, "x", "u", "corporate"), null, "no business variant");
  const custom = CLIENT_SERVICE_CATALOG.map((s) => (s.serviceId === "voice-call" ? { ...s, priceMode: "custom" } : s)) as ClientServiceCatalogItem[];
  assert.equal(catalogOffer("voice-call", custom, "x", "u"), null);
  const free = CLIENT_SERVICE_CATALOG.map((s) => (s.serviceId === "voice-call" ? { ...s, basePrice: 0 } : s)) as ClientServiceCatalogItem[];
  assert.equal(catalogOffer("voice-call", free, "x", "u"), null);
});

test("an admin price in the merged catalogue is the one marked up", () => {
  const edited = CLIENT_SERVICE_CATALOG.map((s) => (s.serviceId === "in-person" ? { ...s, basePrice: 999 } : s)) as ClientServiceCatalogItem[];
  assert.equal(catalogOffer("in-person", edited, "x", "u")!.price, "999");
});

/* ── service pages ── */

test("٢٥٧: نظامي is the provider of every service page (it gives the services itself or through its licensed lawyers); no broker", () => {
  const labor = buildServicePageJsonLd({ path: "/services/labor" }) as G;
  const service = labor["@graph"][0];
  assert.equal(service["@type"], "Service");
  assert.equal(service.name, SERVICE_PAGES["/services/labor"].titleAr);
  assert.equal(service.description, SERVICE_PAGES["/services/labor"].descriptionAr);
  assert.deepEqual(service.provider, { "@id": ORGANIZATION_ID });
  assert.equal(service.broker, undefined);
  assert.equal(service.offers, undefined, "no Offer without a shared price");
  for (const path of Object.keys(SERVICE_PAGES)) {
    const g = buildServicePageJsonLd({ path }) as G | null;
    if (!g) continue;
    assert.deepEqual(g["@graph"][0].provider, { "@id": ORGANIZATION_ID }, path);
    assert.equal(g["@graph"][0].broker, undefined, path);
  }
});

test("breadcrumb: الرئيسية › الخدمات القانونية › (parent) › page, every item with a URL", () => {
  assert.deepEqual(serviceCrumbs("/services/business/trademark").map((c) => c.path), [
    "/",
    "/services",
    "/services/business",
    "/services/business/trademark",
  ]);
  const g = buildServicePageJsonLd({ path: "/services/corporate/governance" }) as G;
  const crumbs = g["@graph"][1];
  assert.equal(crumbs["@type"], "BreadcrumbList");
  const items = crumbs.itemListElement as Array<{ position: number; name: string; item?: string }>;
  assert.deepEqual(items.map((i) => i.position), [1, 2, 3, 4]);
  assert.equal(items[0].item, "https://nezamy.sa/");
  assert.equal(items[3].item, "https://nezamy.sa/services/corporate/governance");
  for (const i of items) assert.ok(i.item && i.name, JSON.stringify(i));
});

test("no markup for a noindex page or a path with no entry", () => {
  assert.equal(buildServicePageJsonLd({ path: "/services/lawyers/vault" }), null);
  assert.equal(buildServicePageJsonLd({ path: "/services" }), null);
  assert.equal(buildServicePageJsonLd({ path: "/services/nope" }), null);
});

const SERVICES_DIR = fileURLToPath(new URL("../../app/services", import.meta.url));
function pageDirs(dir: string, rel = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (!statSync(abs).isDirectory() || name.startsWith("_")) continue;
    if (existsSync(join(abs, "page.tsx"))) out.push(`${rel}/${name}`);
    out.push(...pageDirs(abs, `${rel}/${name}`));
  }
  return out;
}

test("every indexable service page prints its own markup — a leaf from its layout, a page with sub-pages from the page", () => {
  const dirs = pageDirs(SERVICES_DIR);
  assert.ok(dirs.length >= 20, `walk found ${dirs.length}`);
  const parents = new Set(dirs.filter((d) => dirs.some((o) => o.startsWith(`${d}/`))));
  assert.deepEqual([...parents].sort(), ["/business", "/corporate", "/lawyers"]);
  for (const d of dirs) {
    const path = `/services${d}`;
    if (SERVICE_PAGES[path]?.noIndex) continue;
    const tag = new RegExp(`<ServiceJsonLd path="${path.replace(/[/-]/g, "\\$&")}"`);
    const layout = read(`../../app/services${d}/layout.tsx`);
    const page = read(`../../app/services${d}/page.tsx`);
    if (parents.has(d)) {
      assert.match(page, tag, `${path}: page`);
      assert.doesNotMatch(layout, /ServiceJsonLd/, `${path}: its layout would print it on the sub-pages too`);
    } else {
      assert.match(layout, tag, `${path}: layout`);
    }
  }
});

test("/services/consultations reads the catalogue through the hour cache, never `no-store`", () => {
  const layout = read("../../app/services/consultations/layout.tsx");
  assert.match(layout, /await loadClientPricingCatalogCached\(\)/);
  assert.doesNotMatch(layout, /loadClientPricingCatalog\(/);
  assert.match(layout, /consultationServiceId\(type\)/, "the cards' own type → service mapping");
  const cached = read("../pricing/clientPricingCached.ts");
  assert.match(cached, /cache: undefined,/);
  assert.match(cached, /next: \{ revalidate: CLIENT_PRICING_JSONLD_REVALIDATE_SECONDS/);
  assert.match(cached, /return loadClientPricingCatalog\(revalidatingFetch\);/);
});

test("/services/contracts marks up the review price from the catalogue the page prints", () => {
  const layout = read("../../app/services/contracts/layout.tsx");
  assert.match(layout, /catalogOffer\("contract-review", CLIENT_SERVICE_CATALOG,/);
  const page = read("../../app/services/contracts/page.tsx");
  assert.match(page, /dualAudiencePriceLabel\("contract-review", CLIENT_SERVICE_CATALOG, lang\)/);
});

/* ── /pricing ── */

test("/pricing: one Service per sold guest card, an Offer per billing the book sells today", () => {
  const g = buildPricingJsonLd() as G;
  const services = g["@graph"].filter((n) => n["@type"] === "Service");
  const sold = PRICING_GUEST_BOOK_CARDS.filter((id) => isOnSale(bookEntry(id)!));
  assert.deepEqual(services.map((s) => s["@id"]), sold.map((id) => `https://nezamy.sa/pricing#${id}`));
  for (const s of services) {
    const id = String(s["@id"]).split("#")[1];
    const entry = bookEntry(id)!;
    assert.equal(s.name, entry.labelAr);
    assert.deepEqual(s.provider, { "@id": ORGANIZATION_ID });
    for (const o of s.offers as Array<Record<string, any>>) {
      assert.equal(o.priceCurrency, "SAR");
      const billing = Object.entries(entry.prices).find(([, p]) => p && String(p.sar) === o.price && !p.retired);
      assert.ok(billing, `${id}: ${o.price} is a sold price of the book`);
    }
  }
  assert.equal(g["@graph"].at(-1)!["@type"], "BreadcrumbList");
});

test("/pricing never marks up a retired or coming-soon price", () => {
  const g = buildPricingJsonLd(["ind-ai", "ind-preventive", "ind-protection"]) as G;
  const ids = g["@graph"].filter((n) => n["@type"] === "Service").map((s) => String(s["@id"]).split("#")[1]);
  assert.deepEqual(ids, ["ind-ai"]);
  const aiPlan = g["@graph"][0];
  const entry = bookEntry("ind-ai")!;
  for (const o of aiPlan.offers as Array<{ price: string }>) {
    const cycle = Object.entries(entry.prices).find(([, p]) => p && String(p.sar) === o.price)!;
    assert.ok(!cycle[1]!.retired, `${o.price} is retired`);
  }
});

test("PRICING_GUEST_BOOK_CARDS are the individuals cards the price book sells (pricing.individuals.ts)", () => {
  const src = read("../../constants/pricing/pricing.individuals.ts");
  const arList = src.slice(0, src.indexOf('id: "pay-per-piece"', src.indexOf('id: "pay-per-piece"') + 1));
  const ids = [...new Set([...arList.matchAll(/id: "([^"]+)"/g)].map((m) => m[1]))];
  const bookSold = ids.filter((id) => bookEntry(id) !== undefined && isOnSale(bookEntry(id)!));
  assert.deepEqual([...PRICING_GUEST_BOOK_CARDS], bookSold);
});

test("the /pricing layout prints it", () => {
  const layout = read("../../app/pricing/layout.tsx");
  assert.match(layout, /const PRICING_JSON_LD = buildPricingJsonLd\(\);/);
  assert.match(layout, /<JsonLd data=\{PRICING_JSON_LD\} \/>/);
});

test("/services/individuals marks up each plan card in exactly the cycles the page prices (pyramidPrice = offeredSar)", () => {
  const layout = read("../../app/services/individuals/layout.tsx");
  assert.match(layout, /Object\.values\(INDIVIDUALS_PYRAMID_PLANS\)\.flatMap\(\(plan\) =>\n\s*bookOffers\(plan\.id, "https:\/\/nezamy\.sa\/services\/individuals", \["monthly", "yearly"\]\),/);
  const page = read("../../app/services/individuals/page.tsx");
  assert.match(page, /const PYRAMID_CYCLES: readonly PyramidCycle\[\] = \["monthly", "yearly"\];/);
  assert.match(page, /return entry \? offeredSar\(entry, cycle\) : null;/);
  for (const plan of Object.values(INDIVIDUALS_PYRAMID_PLANS)) {
    const offers = bookOffers(plan.id, "u", ["monthly", "yearly"]);
    const entry = bookEntry(plan.id);
    for (const cycle of ["monthly", "yearly"] as const) {
      const sar = entry ? offeredSar(entry, cycle) : null;
      const offer = offers.find((o) => (o.priceSpecification as { billingDuration?: string })?.billingDuration === (cycle === "monthly" ? "P1M" : "P1Y"));
      assert.equal(offer?.price, sar === null ? undefined : String(sar), `${plan.id} ${cycle}`);
    }
  }
});
