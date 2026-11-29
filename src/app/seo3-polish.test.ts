/**
 * Batch seo3 (polish): the service-page prices in one module (and their Offer
 * JSON-LD), first-paint fixes on the home page and five service pages, and
 * Arabic-Indic page numbers on the library hubs.
 *
 * Source-level where the code is .tsx (it cannot load under node --test); the
 * built HTML is the real check (seo3-polish report).
 *
 * Negative controls (eea5914a): servicePagePrices.ts and servicePriceOffers.ts
 * do not exist; the five pages type their prices («1,999 ر.س», «'٢,٤٩٩'»,
 * «"٣,٩٩٩"», «"٤,٩٩٩"»); the layouts say "No Offer"; UserTypeSelector's
 * header and cards start at opacity 0; the corporate hero's FadeUps have no
 * `first`; hub titles print «الصفحة 2». Every test below fails there.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/seo3-polish.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  COMPANY_FORMATION_PRICES,
  CORPORATE_PLAN_PRICES,
  HEALTH_CHECK_TIERS,
  SECONDED_COUNSEL_PRICES,
  TRADEMARK_PRICES,
  groupThousands,
  groupThousandsAr,
} from "../constants/servicePagePrices.ts";
import { SERVICE_PRICE_PATHS, priceOffer, servicePriceOffers } from "../lib/publicSeo/servicePriceOffers.ts";
import { buildServicePageJsonLd } from "../lib/publicSeo/serviceSchema.ts";
import { buildHubJsonLd, hubPageLabel, hubPageName } from "../lib/library/libraryHubs.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

type Offer = Record<string, unknown> & { priceSpecification?: Record<string, unknown> };

/* ── one price module ───────────────────────────────────────────────────── */

test("formatting reproduces what the pages printed", () => {
  assert.equal(groupThousands(999), "999");
  assert.equal(groupThousands(1999), "1,999");
  assert.equal(groupThousands(14999), "14,999");
  assert.equal(groupThousandsAr(2499), "٢,٤٩٩");
  assert.equal(groupThousandsAr(14999), "١٤,٩٩٩");
  assert.equal(groupThousandsAr(19999), "١٩,٩٩٩");
});

test("the module holds the figures the pages printed before it (no price changed)", () => {
  const cf = COMPANY_FORMATION_PRICES;
  // Batch l20 (owner ٢٦٦): the hero's «يبدأ من» is the cheapest card's price.
  assert.equal(cf.heroFrom, 999);
  assert.equal(cf.heroFrom, Math.min(...Object.values(cf.entities).map((e) => e.sar)));
  assert.deepEqual(Object.values(cf.entities).map((e) => e.sar), [1999, 4999, 7999, 999]);
  const tm = TRADEMARK_PRICES;
  assert.equal(tm.heroFrom, 2499);
  assert.deepEqual(Object.values(tm.services).map((e) => e.sar), [499, 2499, 1499, 4999, 3999]);
  assert.equal(tm.services.madrid.from, true);
  assert.deepEqual(Object.values(CORPORATE_PLAN_PRICES).map((e) => e.sar), [2499, 5999]);
  assert.deepEqual(Object.values(SECONDED_COUNSEL_PRICES).map((e) => e.sar), [3999, 7999, 14999, null]);
  assert.deepEqual(HEALTH_CHECK_TIERS.map((t) => [t.standalone, t.subscriber]), [[4999, 2999], [9999, 5999], [19999, 11999], [null, null]]);
});

const PAGES: Record<string, string> = {
  "/services/business/company-formation": "./services/business/company-formation/page.tsx",
  "/services/business/trademark": "./services/business/trademark/page.tsx",
  "/services/corporate": "./services/corporate/page.tsx",
  "/services/corporate/seconded-counsel": "./services/corporate/seconded-counsel/page.tsx",
  "/services/corporate/health-check": "./services/corporate/health-check/page.tsx",
};

test("the five pages type no price: they read the module", () => {
  // A quoted amount in a price field (the trademark FAQ's SAIP fee is a quoted fact, not a card).
  const TYPED = /(price|standalone|subscriber): ["'`][^"'`]*[0-9٠-٩][,٬][0-9٠-٩]{3}|(price|standalone|subscriber): ["'`][^"'`]*\b[0-9٠-٩]{3}\b ر\.س/;
  for (const rel of Object.values(PAGES)) {
    const src = strip(read(rel));
    assert.doesNotMatch(src, TYPED, rel);
    assert.match(src, /from "@\/constants\/servicePagePrices"|from '@\/constants\/servicePagePrices'/, rel);
  }
});

/* ── Offers from the same numbers ───────────────────────────────────────── */

test("Offers: fixed price, «يبدأ من» floor, monthly plans, indicative tiers, none without an amount", () => {
  const cf = servicePriceOffers("/services/business/company-formation") as Offer[];
  assert.deepEqual(cf.map((o) => o.price), ["1999", "4999", "7999", "999"]);
  // Owner ٢٦٦ (seo4): each Offer names its service — a company is formed, a sole establishment registered.
  assert.deepEqual(cf.map((o) => o.name), [
    "تأسيس شركة ذات مسؤولية محدودة (LLC)",
    "تأسيس شركة مساهمة مقفلة",
    "تسجيل فرع شركة أجنبية",
    "تسجيل مؤسسة فردية",
  ]);
  assert.equal(cf[0].url, "https://nezamy.sa/services/business/company-formation");

  const tm = servicePriceOffers("/services/business/trademark") as Offer[];
  assert.equal(tm.length, 5);
  const madrid = tm.find((o) => o.name === "حماية دولية (بروتوكول مدريد)")!;
  assert.equal(madrid.price, undefined);
  assert.deepEqual(madrid.priceSpecification, { "@type": "PriceSpecification", minPrice: 4999, priceCurrency: "SAR" });

  const corp = servicePriceOffers("/services/corporate") as Offer[];
  assert.deepEqual(corp.map((o) => [o.name, o.price]), [["باقة الأساسية", "2499"], ["باقة المؤسسية", "5999"]]);
  for (const o of corp) assert.equal(o.priceSpecification?.billingDuration, "P1M");

  const sc = servicePriceOffers("/services/corporate/seconded-counsel") as Offer[];
  assert.deepEqual(sc.map((o) => o.price), ["3999", "7999", "14999"], "«حسب الاتفاق» has no Offer");

  const hc = servicePriceOffers("/services/corporate/health-check") as Offer[];
  assert.deepEqual(hc.map((o) => o.price), ["4999", "2999", "9999", "5999", "19999", "11999"], "«تواصل معنا» has no Offer");
  for (const o of hc) assert.match(String(o.description), /سعر استرشادي/);

  for (const path of SERVICE_PRICE_PATHS) {
    for (const o of servicePriceOffers(path) as Offer[]) {
      assert.equal(o.priceCurrency, "SAR");
      assert.ok(!("availability" in o) && !("valueAddedTaxIncluded" in o), "no availability or VAT claim");
    }
  }
  assert.equal(priceOffer({ nameAr: "x", sar: null }, "https://nezamy.sa/x"), null);
});

test("each priced page prints its Offers inside its Service node", () => {
  for (const path of SERVICE_PRICE_PATHS) {
    const ld = buildServicePageJsonLd({ path, offers: servicePriceOffers(path) }) as { "@graph": Array<Record<string, unknown>> };
    const service = ld["@graph"][0];
    assert.equal(service["@type"], "Service");
    assert.ok(Array.isArray(service.offers) && (service.offers as unknown[]).length > 0, path);
  }
  for (const leaf of ["business/company-formation", "business/trademark", "corporate/seconded-counsel", "corporate/health-check"]) {
    const layout = strip(read(`./services/${leaf}/layout.tsx`));
    assert.match(layout, new RegExp(`<ServiceJsonLd path="/services/${leaf}" offers=\\{servicePriceOffers\\("/services/${leaf}"\\)\\} />`), leaf);
    assert.doesNotMatch(read(`./services/${leaf}/layout.tsx`), /No Offer/, `${leaf}: stale comment`);
  }
  assert.match(strip(read("./services/corporate/page.tsx")), /<ServiceJsonLd path="\/services\/corporate" offers=\{servicePriceOffers\("\/services\/corporate"\)\} \/>/);
});

/* ── first paint ────────────────────────────────────────────────────────── */

test("home: the section under the hero (UserTypeSelector) — header and cards drawn by the server", () => {
  const src = strip(read("../components/UserTypeSelector.tsx"));
  // From the section to the end of the cards grid (the provider CTA below keeps its entrance).
  const cards = src.slice(src.indexOf('<section id="user-type"'), src.indexOf("<motion.div", src.indexOf("</motion.a>")));
  assert.equal((cards.match(/initial=\{false\}/g) ?? []).length, 2, "header + each card");
  assert.doesNotMatch(cards, /initial=\{\{\s*opacity/);
});

test("service heroes: no opacity:0 heading in the first HTML", () => {
  const corp = strip(read("./services/corporate/page.tsx"));
  assert.match(corp, /initial=\{first \? false : \{ opacity: 0, y: 28 \}\}/);
  const hero = corp.slice(corp.indexOf("max-w-[1400px] mx-auto px-6 md:px-10 grid"), corp.indexOf("max-w-[1400px] mx-auto px-6 md:px-10 mt-24"));
  assert.equal((hero.match(/<FadeUp first/g) ?? []).length, 5);
  assert.doesNotMatch(hero, /<FadeUp(?! first)/);
  for (const rel of ["./services/business/company-formation/page.tsx", "./services/business/trademark/page.tsx"]) {
    assert.match(strip(read(rel)), /<motion\.section variants=\{fadeUp\} initial=\{false\} animate="show" custom=\{0\}>/, rel);
  }
  const hc = strip(read("./services/corporate/health-check/page.tsx"));
  assert.match(hc, /<motion\.h1 initial=\{false\}/);
  assert.match(hc, /<motion\.p initial=\{false\}/);
  const sc = strip(read("./services/corporate/seconded-counsel/page.tsx"));
  const scHero = sc.slice(sc.indexOf('<div className="relative max-w-[1200px] mx-auto px-6">'), sc.indexOf("</h1>"));
  assert.doesNotMatch(scHero, /initial=\{\{\s*opacity/);
});

/* ── library hubs: Arabic-Indic page numbers ────────────────────────────── */

test("library hubs print page numbers in Arabic-Indic digits (the blog's style); URLs keep Latin digits", () => {
  assert.doesNotMatch(hubPageName("order", 1), /الصفحة/, "page 1 has no number");
  assert.match(hubPageName("order", 12), /— الصفحة ١٢$/);
  assert.doesNotMatch(hubPageName("law", 3), /[0-9]/);
  assert.equal(hubPageLabel(46), "٤٦");
  const ld = buildHubJsonLd({ kind: "law", page: 2, pageCount: 46, total: 4578, items: [] }) as { "@graph": Array<Record<string, unknown>> };
  assert.match(String(ld["@graph"][0].name), /الصفحة ٢$/);
  assert.equal(ld["@graph"][0].url, "https://nezamy.sa/laws/page/2");
  const hub = strip(read("../components/library/LibraryHub.tsx"));
  assert.doesNotMatch(hub, /الصفحة \$\{(hub\.)?page\}/, "no Latin page number in a title");
  assert.match(hub, /\{hubPageLabel\(p\)\}/, "pagination labels");
  assert.doesNotMatch(read("../lib/library/libraryHubs.ts"), /الصفحة \$\{hub\.page\}/);
});
