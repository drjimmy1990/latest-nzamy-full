/**
 * Owner decision Q27 (2026-10-06): نظامي presents itself as a LegalTech
 * provider, not as a law firm, and says that consultations come from the
 * licensed lawyers who join it. These guards read the page sources (the pages
 * are .tsx and cannot be loaded by `node --test`).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  LEGAL_IDENTITY_AR,
  LEGAL_IDENTITY_EN,
  NO_DIRECT_CONSULTATION_AR,
  NO_DIRECT_CONSULTATION_EN,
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

test("Q27: the owner's identity sentence is the one exported", () => {
  assert.match(LEGAL_IDENTITY_AR, /شركة تقنية قانونية مرخصة تقدم حلول البرمجيات السحابية وإدارة وتنسيق الخدمات القانونية \(LegalTech Provider\)/);
  assert.match(NO_DIRECT_CONSULTATION_AR, /بصفتها شخصية اعتبارية/);
  assert.match(NO_DIRECT_CONSULTATION_AR, /المحامين المرخصين المنضمين/);
  assert.match(LEGAL_IDENTITY_EN, /LegalTech Provider/);
  assert.match(NO_DIRECT_CONSULTATION_EN, /licensed lawyers/);
});

test("Q27: no page names the platform «شركة نظامي للمحاماة» or a «Law Firm»", () => {
  for (const path of IDENTITY_PAGES) {
    const text = src(path);
    assert.doesNotMatch(text, /نظامي للمحاماة/, `${path}: «شركة نظامي للمحاماة»`);
    assert.doesNotMatch(text, /N[e]?zamy Law Firm/, `${path}: "Nezamy Law Firm"`);
  }
});

test("Q27: the footer, terms, contact page and FAQ show the identity from the shared constant", () => {
  for (const path of ["components/Footer.tsx", "app/terms/page.tsx", "app/contact/page.tsx"]) {
    assert.match(src(path), /@\/constants\/legalIdentity/, `${path}: does not use the shared identity`);
  }
  // The FAQ's answers moved to a pure module (owner 18 Nov, item 4.4): a relative import.
  assert.match(src("app/faq/faqData.ts"), /from "\.\.\/\.\.\/constants\/legalIdentity\.ts"/);
  assert.match(src("app/faq/faqData.ts"), /\$\{LEGAL_IDENTITY_AR\}/);
});

test("Q27: client screens call the platform «فريق نظامي», not «مكتب نظامي»", () => {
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

test("Q27: the home page's structured data is an Organization, not a schema.org LegalService (a law firm)", () => {
  // Built in src/lib/publicSeo/structuredData.ts since 18 Nov (owner item 4.5).
  // seo1: the Organization is printed site-wide (SiteJsonLd, siteSchema.ts, built on
  // buildOrganizationJsonLd); the home page adds the registry fields under its @id.
  assert.match(src("app/page.tsx"), /buildOrganizationRegistryJsonLd\(registry\)/);
  assert.match(src("lib/publicSeo/siteSchema.ts"), /buildOrganizationJsonLd\(ORGANIZATION_REGISTRY\)/);
  const text = src("lib/publicSeo/structuredData.ts");
  assert.doesNotMatch(text, /"@type":\s*"LegalService"/);
  assert.match(text, /"@type":\s*"Organization"/);
  assert.match(text, /description:\s*LEGAL_IDENTITY_AR/);
});
