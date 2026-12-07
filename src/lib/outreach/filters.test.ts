/**
 * filters.ts — the contact filters a client sends, cleaned before
 * `outreach_search` (migration 20261230_10) sees them.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/outreach/filters.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FILTERS_PARAM_MAX, parseFiltersParam, sanitizeFilters } from "./filters.ts";

test("sanitizeFilters: a full, valid filter set passes unchanged", () => {
  const f = {
    q: "محمد",
    regions: ["riyadh", "makkah"],
    cities: ["الرياض", "جدة"],
    kind: "lawyer",
    membership: ["محامي عضو أساسي في هيئة المحامين"],
    verification: ["ناجز فقط"],
    sources: ["gold", "firms"],
    sent: "ever",
    sentCountMin: 1,
    sentCountMax: 3,
    lastSentBefore: "2026-12-01",
    lastSentAfter: "2026-11-01",
    template: "promo_ar_v1",
    templateMode: "not_sent",
    replied: "call_request",
    registered: "no",
    includeOptedOut: true,
    order: "last_sent_desc",
  };
  assert.deepEqual(sanitizeFilters(f), f);
});

test("sanitizeFilters: not an object → {}", () => {
  for (const v of [null, undefined, "x", 3, [], [{ q: "a" }]]) assert.deepEqual(sanitizeFilters(v), {});
});

test("sanitizeFilters: unknown keys and bad enum values are dropped", () => {
  assert.deepEqual(
    sanitizeFilters({ hack: 1, kind: "admin", sent: "sometimes", replied: "yes", registered: true, order: "random()", templateMode: "sent" }),
    {},
  );
});

test("sanitizeFilters: regions only the 13 codes, de-duplicated; sources only gold / firms / generic / manual", () => {
  assert.deepEqual(sanitizeFilters({ regions: ["riyadh", "RIYADH", "mars", 5, "riyadh", "jouf"] }), { regions: ["riyadh", "jouf"] });
  assert.deepEqual(sanitizeFilters({ regions: ["mars"] }), {});
  assert.deepEqual(sanitizeFilters({ sources: ["gold", "excel", "manual", "gold"] }), { sources: ["gold", "manual"] });
});

test("sanitizeFilters: text lists trimmed, de-duplicated, blanks and non-strings dropped, capped", () => {
  assert.deepEqual(sanitizeFilters({ cities: ["  الرياض ", "الرياض", "", 7, null, "جدة"] }), { cities: ["الرياض", "جدة"] });
  const many = Array.from({ length: 400 }, (_, i) => `مدينة ${i}`);
  assert.equal(sanitizeFilters({ cities: many }).cities?.length, 300);
  assert.equal(sanitizeFilters({ membership: many }).membership?.length, 50);
  assert.equal(sanitizeFilters({ cities: ["x".repeat(500)] }).cities?.[0].length, 200);
  assert.deepEqual(sanitizeFilters({ cities: "الرياض" }), {});
});

test("sanitizeFilters: q trimmed, spaces collapsed, invisible marks dropped, ≤ 100 chars; a blank q dropped", () => {
  assert.deepEqual(sanitizeFilters({ q: "  محمد ‏  علي " }), { q: "محمد علي" });
  assert.equal(sanitizeFilters({ q: "ا".repeat(300) }).q?.length, 100);
  assert.deepEqual(sanitizeFilters({ q: "   " }), {});
  assert.deepEqual(sanitizeFilters({ q: 5 }), {});
});

test("sanitizeFilters: counts are whole numbers ≥ 0 (a digit string accepted, the database reads numbers only)", () => {
  assert.deepEqual(sanitizeFilters({ sentCountMin: "2", sentCountMax: 4.7 }), { sentCountMin: 2, sentCountMax: 4 });
  assert.deepEqual(sanitizeFilters({ sentCountMin: -1, sentCountMax: "x" }), {});
  assert.deepEqual(sanitizeFilters({ sentCountMin: Infinity, sentCountMax: NaN }), {});
  assert.deepEqual(sanitizeFilters({ sentCountMin: 0 }), { sentCountMin: 0 });
  assert.deepEqual(sanitizeFilters({ sentCountMax: 1e12 }), { sentCountMax: 1_000_000 });
});

test("sanitizeFilters: dates are real YYYY-MM-DD days", () => {
  assert.deepEqual(sanitizeFilters({ lastSentBefore: "2026-02-28", lastSentAfter: "2024-02-29" }), {
    lastSentBefore: "2026-02-28",
    lastSentAfter: "2024-02-29",
  });
  for (const bad of ["2026-02-30", "2026-13-01", "26-01-01", "2026-1-1", "2026-01-01T00:00:00Z", "1900-01-01", 20260101]) {
    assert.deepEqual(sanitizeFilters({ lastSentBefore: bad }), {}, String(bad));
  }
});

test("sanitizeFilters: templateMode only with a template; includeOptedOut only when literally true", () => {
  assert.deepEqual(sanitizeFilters({ templateMode: "not_sent" }), {});
  assert.deepEqual(sanitizeFilters({ template: " promo ", templateMode: "nope" }), { template: "promo" });
  assert.deepEqual(sanitizeFilters({ includeOptedOut: "true" }), {});
  assert.deepEqual(sanitizeFilters({ includeOptedOut: 1 }), {});
  assert.deepEqual(sanitizeFilters({ includeOptedOut: false }), {});
});

test("sanitizeFilters: a __proto__ key is ignored and pollutes nothing", () => {
  const f = sanitizeFilters(JSON.parse('{"__proto__":{"includeOptedOut":true},"kind":"firm"}'));
  assert.deepEqual(f, { kind: "firm" });
  assert.equal(({} as Record<string, unknown>).includeOptedOut, undefined);
});

test("parseFiltersParam: JSON → clean filters; bad JSON, empty or oversized → {}", () => {
  assert.deepEqual(parseFiltersParam(JSON.stringify({ kind: "firm", regions: ["eastern"], x: 1 })), { kind: "firm", regions: ["eastern"] });
  assert.deepEqual(parseFiltersParam("{bad"), {});
  assert.deepEqual(parseFiltersParam(""), {});
  assert.deepEqual(parseFiltersParam(null), {});
  assert.deepEqual(parseFiltersParam("[1,2]"), {});
  assert.deepEqual(parseFiltersParam(`{"q":"${"a".repeat(FILTERS_PARAM_MAX)}"}`), {});
});
