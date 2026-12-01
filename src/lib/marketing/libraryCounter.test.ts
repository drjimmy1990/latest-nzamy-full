/**
 * libraryCounter.test.ts — owner package v4.5 file 04 §1 (TC-19 / TC-20),
 * batch l21 counter: the pure half (reading the route, the sentences, the
 * settings validator) executed, and source pins on the route, the component
 * and the /laws mount.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/marketing/libraryCounter.test.ts
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  counterNumberAr,
  founderCounterSentenceAr,
  lawsCounterCta,
  libraryCounterSentenceAr,
  libraryCounterSettingsIssue,
  parseLibraryCounter,
} from "./libraryCounter.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, ...rel.split("/")), "utf8");
const codeOnly = (s: string) =>
  s
    .split(/\r?\n/)
    .filter((l) => {
      const t = l.trimStart();
      return !t.startsWith("*") && !t.startsWith("/*") && !t.startsWith("//");
    })
    .join("\n");

test("the route's body is read defensively: a bad number hides that counter, never a default", () => {
  assert.deepEqual(parseLibraryCounter({ library: { count: 76 }, founder: { count: 12, cap: 1096 } }), {
    library: { count: 76 },
    founder: { count: 12, cap: 1096 },
  });
  assert.deepEqual(parseLibraryCounter(null), { library: null, founder: null });
  assert.deepEqual(parseLibraryCounter({ library: null, founder: null }), { library: null, founder: null });
  assert.deepEqual(parseLibraryCounter({ library: { count: "76" } }).library, null);
  assert.deepEqual(parseLibraryCounter({ library: { count: 0 } }).library, null);
  assert.deepEqual(parseLibraryCounter({ library: { count: 7.5 } }).library, null);
  // a founder count above its capacity is not shown
  assert.equal(parseLibraryCounter({ founder: { count: 1200, cap: 1096 } }).founder, null);
  assert.equal(parseLibraryCounter({ founder: { count: 5 } }).founder, null);
});

test("the owner's sentence, with the counted noun Arabic needs", () => {
  assert.equal(libraryCounterSentenceAr(76), "انضم إلى ٧٦ محامياً ومكتباً في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(100), "انضم إلى ١٠٠ محامٍ ومكتبٍ في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(105), "انضم إلى ١٠٥ محامين ومكاتب في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(1234), "انضم إلى ١٬٢٣٤ محامياً ومكتباً في مكتبة نظامي القانونية");
  assert.equal(libraryCounterSentenceAr(0), null);
  assert.equal(libraryCounterSentenceAr(Number.NaN), null);
});

test("founder: count and capacity only, never LAWYER30, never a «remaining» of its own", () => {
  const s = founderCounterSentenceAr(37, 1096);
  assert.equal(s, "عدد المحامين المؤسسين حتى الآن: ٣٧ من أصل ١٬٠٩٦ مقعداً");
  assert.doesNotMatch(s!, /LAWYER30|المتبقي|متبقية/);
  assert.equal(founderCounterSentenceAr(0, 1096), null);
  assert.equal(founderCounterSentenceAr(1100, 1096), null);
  assert.equal(counterNumberAr(1096), "١٬٠٩٦");
});

test("/laws: the LAWYER30 call only while that campaign is live", () => {
  assert.deepEqual(lawsCounterCta(true, "LAWYER30"), { text: "فعّل شهرك المجاني بكوبون LAWYER30", href: "/laws-offer" });
  assert.deepEqual(lawsCounterCta(false, "LAWYER30"), { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" });
  assert.deepEqual(lawsCounterCta(true, null), { text: "اطّلع على باقات المكتبة", href: "/laws/subscribe" });
});

test("settings: all six fields, whole numbers in range, step_min <= step_max, launch_at with its offset", () => {
  const ok = { base_offset: 71, step_days: 2, step_min: 1, step_max: 5, crossover_threshold: 150, launch_at: "2026-12-01T00:00:00+03:00" };
  assert.equal(libraryCounterSettingsIssue(ok), null);
  assert.equal(libraryCounterSettingsIssue({ ...ok, launch_at: "2026-11-30T21:00:00+00:00" }), null);
  assert.match(libraryCounterSettingsIssue({ ...ok, step_min: 6 })!, /أقل زيادة/);
  assert.match(libraryCounterSettingsIssue({ ...ok, base_offset: -1 })!, /رقم البداية/);
  assert.match(libraryCounterSettingsIssue({ ...ok, step_days: 0 })!, /طول الدورة/);
  assert.match(libraryCounterSettingsIssue({ ...ok, base_offset: 71.5 })!, /رقم البداية/);
  assert.match(libraryCounterSettingsIssue({ ...ok, launch_at: "2026-12-01" })!, /تاريخ البداية/);
  assert.match(libraryCounterSettingsIssue({ ...ok, extra: 1 })!, /حقل غير معروف/);
  const { crossover_threshold: _drop, ...missing } = ok;
  void _drop;
  assert.match(libraryCounterSettingsIssue(missing)!, /عتبة/);
  assert.ok(libraryCounterSettingsIssue(null));
});

test("route: the SQL's numbers only, cache 60–120 s, a failure is nulls with no-store (never a typed number)", () => {
  const code = codeOnly(read("app/api/v1/public/library-counter/route.ts"));
  assert.ok(code.includes('rpc("library_counter_public")'));
  assert.ok(code.includes('"public, max-age=60, s-maxage=120"'));
  assert.ok(code.includes('export const dynamic = "force-dynamic"'));
  assert.equal((code.match(/\{ library: null, founder: null \}/g) ?? []).length >= 2, true);
  assert.doesNotMatch(code, /\b71\b|\b1096\b/, "no counter number typed in the route");
  assert.doesNotMatch(code, /\breal\b/, "the real count never leaves the server");
});

test("component: /laws hides while access is unknown and for full-library viewers; founder never says LAWYER30", () => {
  const code = codeOnly(read("components/marketing/LibraryCounter.tsx"));
  assert.ok(code.includes("useLibraryFullAccess()"));
  assert.ok(code.includes("const show = !access.loading && !access.hasFullAccess;"));
  assert.ok(code.includes("if (!show || !reply?.library) return null;"));
  assert.doesNotMatch(code, /text-gray-(100|200)\b/, "dark-mode trap");
  assert.doesNotMatch(code, /LAWYER30/, "the coupon comes from the campaign route, and never on /founder");
  const founderArm = code.slice(code.indexOf('if (variant === "founder")'), code.indexOf("if (!reply?.library) return null;\n  const sentence"));
  assert.ok(founderArm.includes("founderCounterSentenceAr"));
  assert.doesNotMatch(founderArm, /lawsCounterCta|useLawyer30Live/);
});

test("/laws mounts the counter band and the reviews (non-subscribers only)", () => {
  const page = read("app/laws/(index)/page.tsx");
  assert.ok(page.includes('<LibraryCounter variant="laws"'));
  assert.ok(/<VerifiedReviewsSection hideForSubscribers\b/.test(page));
});
