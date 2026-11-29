/**
 * Owner decision ٢٥٩ (29 Nov 2026, batch seo2): every marketing figure,
 * percentage or rank claim without a source is removed from the public pages,
 * and the platform is described by what it has today — the most
 * comprehensive revised Saudi legal library, with live cross-references and
 * amendment tracking, and legal AI tools made for the Saudi practitioner.
 *
 * Source-level (the pages are .tsx and cannot be loaded by `node --test`).
 * Negative control: run against the base commit 5b26f220, every test but the
 * last fails (the home description, the hero badge and the login brand line
 * say «الأولى في المملكة»; the four service pages print their figures; the
 * academy demo data carries students / ratings / «١٢,٠٠٠+ متدرب»).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/seo2-unsourcedFigures.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** The code without its comments (the notes that record what was removed may quote it). */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const RANK_CLAIM = /الأولى في المملكة|الأول في المملكة|First Legal Platform|leading legal platform/i;

test("٢٥٩: no «first in the Kingdom» claim on the home page, its hero badge or the sign-in page", () => {
  for (const rel of ["./page.tsx", "../components/Hero.tsx", "./login/page.tsx"]) {
    assert.doesNotMatch(code(rel), RANK_CLAIM, rel);
  }
});

test("٢٥٩: the home description says what the platform has — the library and the legal AI tools — with no number", () => {
  const home = code("./page.tsx");
  const m = home.match(/const HOME_DESCRIPTION =\s*"([^"]+)"/);
  assert.ok(m, "HOME_DESCRIPTION");
  const d = m[1];
  assert.match(d, /المكتبة القانونية السعودية الأشمل/);
  assert.match(d, /إحالات حيّة/);
  assert.match(d, /تتبّع للتعديلات/);
  assert.match(d, /ذكاء اصطناعي قانوني/);
  assert.match(d, /للممارس السعودي/);
  assert.doesNotMatch(d, /[0-9٠-٩٪%]/, "no figure");
  assert.ok(d.length <= 170, `description is ${d.length} characters`);
  const hero = code("../components/Hero.tsx");
  assert.match(hero, /"المكتبة القانونية السعودية الأشمل"/);
});

test("٢٥٩: the service pages print no success figure", () => {
  const FIGURES: Record<string, RegExp[]> = {
    "./services/cases/page.tsx": [/٤٢٠/, /قضية مُغلقة/],
    "./services/labor/page.tsx": [/٩٣٪/, /١٨ يوماً/, /٦٨٠/, /نسبة القضايا/],
    "./services/collection/page.tsx": [/٨٧٪/, /٢٣ يوماً/, /١,٢٠٠/, /نسبة التحصيل/],
    "./services/arbitration/page.tsx": [/بـ٣ مرات/, /3× Faster/, /٤٠٪/, /40% Lower/],
  };
  for (const [rel, list] of Object.entries(FIGURES)) {
    const src = code(rel);
    for (const re of list) assert.doesNotMatch(src, re, `${rel}: ${re}`);
  }
  // The New York Convention figure is a public fact: it stays, with its source named.
  assert.match(code("./services/arbitration/page.tsx"), /ar: "\+١٦٠ دولة", en: "160\+ Countries", sub_ar: "وفق اتفاقية نيويورك"/);
});

test("٢٥٩: the academy's sample courses carry no enrolment count, rating or headline counter (no academy data exists)", () => {
  for (const rel of ["./academy/page.tsx", "./academy/[slug]/page.tsx"]) {
    const src = code(rel);
    assert.doesNotMatch(src, /students|rating/, rel);
    assert.doesNotMatch(src, /١٢,٠٠٠|٨,٥٠٠|٤٠\+|3420|2180/, rel);
    assert.doesNotMatch(src, /عاماً خبرة|— ١٠ سنوات/, rel);
  }
});

test("٢٥٩: the public service and page descriptions (Service JSON-LD, llms.txt) carry no percentage or «+N» counter", () => {
  const pages = read("../lib/publicSeo/servicePages.ts");
  assert.doesNotMatch(pages, /[0-9٠-٩]+ ?[٪%]|\+ ?[0-9٠-٩]{2,}|[0-9٠-٩]{2,} ?\+/);
});

/**
 * Review fix B2 (owner ٢٥٩): /join prints no income figure, no «2024 data»
 * footnote and no percentage bars — none of them has a source.
 * Negative control: on efe3d704 every assertion here fails (the per-role
 * «… ر.س / شهر» ranges, «متوسط الدخل الشهري ١٥,٠٠٠», «خلال ٢٠٢٤», pct: 78).
 */
test("٢٥٩: /join prints no income figure, footnote or percentage", () => {
  const join = code("./join/page.tsx");
  for (const re of [/ر\.س \/ شهر|SAR [0-9,]+ ?– ?[0-9,]+ \/ month/, /متوسط الدخل|Average Monthly Income/, /خلال ٢٠٢٤|during 2024/, /pct: ?\d/, /earningAr|earningEn/, /١٥,٠٠٠|15,000/]) {
    assert.doesNotMatch(join, re, `./join/page.tsx: ${re}`);
  }
  // In their place: the owner's ٢٥٩ value line (the library and the legal AI tools).
  assert.match(join, /المكتبة القانونية السعودية الأشمل/);
  assert.match(join, /الذكاء الاصطناعي القانوني المتخصصة للممارس السعودي/);
});

/**
 * Review fix S1 (owner ٢٥٩): no word-form count («آلاف المحامين»,
 * «مئات القوالب», "thousands of clients") and no unsupported rank badge on the
 * recruiting, sign-up, consultation and Pro pages, nor the home AI showcase.
 * Negative control: on efe3d704 this fails on every file listed.
 */
test("٢٥٩: no «thousands of lawyers / clients»-type claim or rank badge on the public pages", () => {
  const COUNT_WORDS = /آلاف (المحامين|العملاء|المحترفين)|لآلاف|مئات الآلاف|مئات القوالب|thousands of|hundreds of/i;
  for (const rel of [
    "./join/page.tsx",
    "./register/provider/page.tsx",
    "./services/consultations/page.tsx",
    "./pro/marketplace/page.tsx",
    "./pro/page.tsx",
    "../components/AIShowcase.tsx",
  ]) {
    assert.doesNotMatch(code(rel), COUNT_WORDS, rel);
  }
  const market = code("./pro/marketplace/page.tsx");
  assert.doesNotMatch(market, /الأعلى تقييماً|Top Rated/, "no rating exists to rank by");
  assert.doesNotMatch(market, /40\+|١٥\+|15\+/, "no counted feature figure");
});

/**
 * Batch seo3 (polish, item 3; owner ٢٥٩ «وأي أرقام غير موثّقة مشابهة»): the
 * illustrative figures left on public pages after seo2 — the home hero's
 * «تقدم القضية ٦٨%», the /services/corporate 78/45/91٪ bars, /services/tracking's
 * «أكثر من ٢٠ جهة» / «+ ١٢ جهة أخرى» (eight are listed) and its sample card's
 * typed ٥٠٪, and /about's unconfirmed years (٢٠٢٠ / ٢٠٢٢ / ٢٠٢٤, «خمس سنوات»;
 * the rule of owner ١٠٧: no date unless it is confirmed).
 * Negative control: on eea5914a every assertion below fails.
 */
test("٢٥٩ (seo3): no sample percentage, coverage count or unconfirmed year on the home hero, corporate, tracking and about pages", () => {
  const hero = code("../components/Hero.tsx");
  assert.doesNotMatch(hero, /٦٨|68%|تقدم القضية|Case Progress/, "Hero.tsx");
  const corporate = code("./services/corporate/page.tsx");
  assert.doesNotMatch(corporate, /78, 45, 91|\[78|٪<\/span>/, "services/corporate");
  for (const rel of ["./services/tracking/page.tsx", "../components/tracking/constants.ts"]) {
    assert.doesNotMatch(code(rel), /٢٠ جهة|١٢ جهة|than 20|12 more/, rel);
  }
  const mock = code("../components/tracking/TrackingMockCard.tsx");
  assert.doesNotMatch(mock, /٥٠٪|"50%"/, "the sample card's bar comes from its own steps");
  assert.match(mock, /trackingSteps\.filter\(\(s\) => s\.status === "done"\)\.length/);
  const about = code("./about/page.tsx");
  assert.doesNotMatch(about, /٢٠٢٠|٢٠٢٢|٢٠٢٤|2020|2022|2024|خمس سنوات|five years/i, "about");
  assert.match(about, /year: "المرحلة الأولى"/);
});
