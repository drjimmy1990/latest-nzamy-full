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
