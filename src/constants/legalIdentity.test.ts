/**
 * Owner decision ٢٥٧ (29 Nov 2026, batch seo2), which reverses Q27
 * (2026-10-06): the platform is operated by «شركة نيزامي للمحاماة والاستشارات
 * القانونية» — the literal name on its commercial registration and ZATCA
 * certificate — and it gives legal consultations and services itself or
 * through the licensed lawyers who join it. These guards read the page
 * sources (the pages are .tsx and cannot be loaded by `node --test`).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  COMMERCIAL_REGISTRATION_NUMBER,
  CONSULTATION_PROVISION_AR,
  CONSULTATION_PROVISION_EN,
  LEGAL_IDENTITY_AR,
  LEGAL_IDENTITY_EN,
  LEGAL_NAME_AR,
  LEGAL_NAME_EN,
  VAT_NUMBER,
} from "./legalIdentity.ts";

function src(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const IDENTITY_PAGES = [
  "components/Footer.tsx",
  "app/terms/page.tsx",
  "app/refund-policy/page.tsx",
  "app/contact/page.tsx",
  "app/faq/page.tsx",
  "app/faq/FaqView.tsx",
  "app/faq/faqData.ts",
];

/** Every source that prints who operates the platform or who gives the consultations. */
const IDENTITY_SOURCES = [
  ...IDENTITY_PAGES,
  "constants/legalIdentity.ts",
  "components/BetaReviewGate.tsx",
  "app/about/layout.tsx",
  "app/about/page.tsx",
  "app/services/page.tsx",
  "lib/publicSeo/llmsTxt.ts",
  "lib/publicSeo/structuredData.ts",
  "lib/publicSeo/siteSchema.ts",
  "lib/publicSeo/serviceSchema.ts",
  "lib/siteAssistant/answer.ts",
];

test("٢٥٧: the literal legal name, commercial registration and VAT number", () => {
  assert.equal(LEGAL_NAME_AR, "شركة نيزامي للمحاماة والاستشارات القانونية");
  assert.equal(LEGAL_NAME_EN, "NEZAMY Company For Lawyership and Legal Consultations");
  assert.equal(COMMERCIAL_REGISTRATION_NUMBER, "7049168854");
  assert.equal(VAT_NUMBER, "312890255700003");
});

test("٢٥٧: the owner's consultation sentence, verbatim", () => {
  assert.equal(
    CONSULTATION_PROVISION_AR,
    "تقدّم المنصة الاستشارات والخدمات القانونية بنفسها (بصفتها شركة محاماة مهنية مرخّصة) أو بواسطة المحامين المرخّصين المنضمين إليها.",
  );
  assert.match(CONSULTATION_PROVISION_EN, /^The platform provides legal consultations and services itself \(as a licensed professional law firm\) or through the licensed lawyers who have joined it\.$/);
});

test("٢٥٧: the identity sentence names the company and its commercial registration", () => {
  assert.ok(LEGAL_IDENTITY_AR.includes(LEGAL_NAME_AR));
  assert.ok(LEGAL_IDENTITY_AR.includes(COMMERCIAL_REGISTRATION_NUMBER));
  assert.ok(LEGAL_IDENTITY_AR.includes(VAT_NUMBER));
  assert.ok(LEGAL_IDENTITY_EN.includes(LEGAL_NAME_EN));
  assert.ok(LEGAL_IDENTITY_EN.includes(COMMERCIAL_REGISTRATION_NUMBER));
  assert.ok(LEGAL_IDENTITY_EN.includes(VAT_NUMBER));
});

test("٢٥٧: nothing still says the platform gives no consultations itself, or that it is not a law firm", () => {
  const OLD = [
    /استشارات قانونية مباشرة/,
    /بصفتها شخصية اعتبارية/,
    /شركة تقنية قانونية/,
    /LegalTech/,
    /legal ?tech/i,
    /تقنية قانونية/,
    /منصة تقنية/,
    /not a law firm/i,
    /does not give legal consultations/i,
    /NO_DIRECT_CONSULTATION/,
  ];
  for (const path of IDENTITY_SOURCES) {
    const text = src(path);
    for (const re of OLD) assert.doesNotMatch(text, re, `${path}: ${re}`);
  }
});

test("no page names the platform «شركة نظامي للمحاماة» (the registered name is «نيزامي») or a «Law Firm»", () => {
  for (const path of IDENTITY_PAGES) {
    const text = src(path);
    assert.doesNotMatch(text, /نظامي للمحاماة/, `${path}: «شركة نظامي للمحاماة»`);
    assert.doesNotMatch(text, /N[e]?zamy Law Firm/, `${path}: "Nezamy Law Firm"`);
  }
});

test("٢٥٧: the footer, terms, contact page and FAQ show the identity and the sentence from the shared constant", () => {
  for (const path of ["components/Footer.tsx", "app/terms/page.tsx", "app/contact/page.tsx"]) {
    const text = src(path);
    assert.match(text, /@\/constants\/legalIdentity/, `${path}: does not use the shared identity`);
    assert.match(text, /LEGAL_IDENTITY_AR/, path);
    assert.match(text, /CONSULTATION_PROVISION_AR/, path);
  }
  // The FAQ's answers moved to a pure module (owner 18 Nov, item 4.4): a relative import.
  assert.match(src("app/faq/faqData.ts"), /from "\.\.\/\.\.\/constants\/legalIdentity\.ts"/);
  assert.match(src("app/faq/faqData.ts"), /\$\{LEGAL_IDENTITY_AR\} \$\{CONSULTATION_PROVISION_AR\}/);
  assert.match(src("lib/siteAssistant/answer.ts"), /lines: \[LEGAL_IDENTITY_AR, CONSULTATION_PROVISION_AR,/);
});

test("Q27 (kept): client screens call the platform «فريق نظامي», not «مكتب نظامي»", () => {
  for (const path of [
    "app/dashboard/client/cases/page.tsx",
    "app/dashboard/business/cases/page.tsx",
    "app/dashboard/business/page.tsx",
    "app/dashboard/client/find-lawyer/page.tsx",
    "components/floating/WhatsAppWidget.tsx",
    "app/settings/components/tabs/InvoiceTab.tsx",
  ]) {
    assert.doesNotMatch(src(path), /مكتب نظامي/, `${path}: «مكتب نظامي»`);
  }
});

test("the home page's structured data stays an Organization; its legal name and numbers come from the shared constant", () => {
  // Built in src/lib/publicSeo/structuredData.ts since 18 Nov (owner item 4.5).
  // seo1: the Organization is printed site-wide (SiteJsonLd, siteSchema.ts, built on
  // buildOrganizationJsonLd); the home page adds the licence under its @id.
  assert.match(src("app/page.tsx"), /buildOrganizationRegistryJsonLd\(registry, sameAsUrls\(officialProfiles\)\)/);
  assert.match(src("lib/publicSeo/siteSchema.ts"), /buildOrganizationJsonLd\(ORGANIZATION_REGISTRY\)/);
  const text = src("lib/publicSeo/structuredData.ts");
  assert.doesNotMatch(text, /"@type":\s*"LegalService"/);
  assert.match(text, /"@type":\s*"Organization"/);
  assert.match(text, /description:\s*LEGAL_IDENTITY_AR/);
  assert.match(text, /legalName:\s*LEGAL_NAME_AR/);
  assert.match(text, /vatID:\s*VAT_NUMBER/);
});

/**
 * Review fix B1 (owner ٢٥٧): no public page source frames نظامي as a
 * technology platform that only connects people to lawyers. Every .ts/.tsx
 * under src/app (outside api/ and dashboard/) and src/components (outside
 * admin/ and dashboard/), comments removed, tests skipped.
 * Negative control: on efe3d704 this fails on app/about/page.tsx (the hero),
 * app/faq/faqData.ts (FAQ #1) and app/services/page.tsx (the hero line).
 */
test("٢٥٧: no public page calls نظامي a tech platform that connects people to lawyers", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { join, relative } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const SKIP = [/^app[\/]api[\/]/, /^app[\/]dashboard[\/]/, /^components[\/](admin|dashboard)[\/]/, /\.test\.tsx?$/];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const rel = relative(root, full);
      if (SKIP.some((re) => re.test(rel))) continue;
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(name)) files.push(rel);
    }
  };
  walk(join(root, "app"));
  walk(join(root, "components"));
  assert.ok(files.length > 200, `scanned ${files.length} files`);
  const REVERSED = [
    /منصة تقنية/,
    /تقنية قانونية/,
    /legal ?tech/i,
    /تربط (الأفراد|أصحاب الحاجة)/,
    /منصة[^."\n]{0,40}تربط/,
    /connect(s|ing) (individuals|legal seekers)/i,
  ];
  const strip = (t: string) =>
    t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const rel of files) {
    const text = strip(readFileSync(join(root, rel), "utf8"));
    for (const re of REVERSED) assert.doesNotMatch(text, re, `${rel}: ${re}`);
  }
});

test("٢٥٧: the /about hero says who operates the platform and who gives the services, from the shared constant", () => {
  const about = src("app/about/page.tsx");
  assert.match(about, /from "@\/constants\/legalIdentity"/);
  assert.match(about, /\$\{LEGAL_NAME_AR\}، وتقدّم الاستشارات والخدمات القانونية بنفسها أو بواسطة المحامين المرخّصين المنضمين إليها/);
  assert.match(about, /\$\{LEGAL_NAME_EN\}/);
  const faq = src("app/faq/faqData.ts");
  assert.match(faq, /نظامي منصة قانونية سعودية تشغّلها \$\{LEGAL_NAME_AR\}، وتقدّم الاستشارات والخدمات القانونية بنفسها أو بواسطة المحامين المرخّصين المنضمين إليها/);
});

/**
 * Review fix S6 (owner ٢٥٧): /terms no longer calls the platform «وسيط» in
 * the requests market. Batch seo4 (owner ٢٦٥ with ٢٣٤): the clause says who
 * the agreement is with, that the fees are collected through the platform,
 * and keeps the one true limit — the outcome is not guaranteed. Batch l20
 * (owner ٢٦٥, decisions file of 29 Nov): the clause ends with his exact
 * sentence. Negative control: on ba7869f6 the last two assertions fail.
 */
test("٢٥٧ + ٢٦٥: /terms does not call the platform an intermediary; the market clause says how it works", () => {
  const terms = src("app/terms/page.tsx");
  assert.doesNotMatch(terms, /المنصة وسيط/);
  assert.doesNotMatch(terms, /platform is an intermediary/i);
  assert.doesNotMatch(terms, /أمين على الأتعاب|trustee of fees\./);
  assert.doesNotMatch(terms, /ولا تُحصَّل الأتعاب عبر المنصة حالياً|fees are not collected through the platform at present/);
  assert.match(terms, /ويكون الاتفاق على القضية بين طالب الخدمة وذلك المحامي أو مكتبه، وتُحصَّل الأتعاب عبر منصة نظامي \(للمنصة أولاً ثم تُحوَّل للمحامي\) ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي، ولا تضمن المنصة نتيجة الطلب، ولا تُعدّ أميناً على أتعاب تُدفع خارجها\./);
  assert.match(terms, /the platform does not guarantee the outcome of the request, and is not a trustee of fees paid outside it/);
});

/**
 * Review fix S3 (owner ٢٥٧): the admin licence card says the public pages'
 * legal name, CR and VAT number are fixed, and «بيانات المنشأة» is the
 * receipts' record. Negative control: on efe3d704 both assertions fail.
 */
test("٢٥٧: the admin licence card does not say the public legal name comes from «بيانات المنشأة»", () => {
  const card = src("app/dashboard/admin/settings/_components/PlatformLicenceCard.tsx");
  assert.doesNotMatch(card, /يُؤخذان من «بيانات المنشأة»/);
  assert.match(card, /في الصفحات العامة فثابتة في المنصة \(قرار المالك ٢٥٧\)/);
  assert.match(card, /«بيانات المنشأة» تُطبع في الإيصالات/);
  // The public identity reads the constants, never the receipts' record.
  assert.doesNotMatch(src("lib/publicSeo/platformRegistry.ts"), /["'`]billing_company["'`]/);
});
