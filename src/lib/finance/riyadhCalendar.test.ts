/**
 * A-57 (profile audit 2026-12-10): a statement's date, month and year are
 * read on the Riyadh calendar, whatever the server's own time zone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { riyadhMonthYear, formatRiyadhDateAr } from "./riyadhCalendar.ts";

test("a statement issued at 22:30 UTC on 31 Dec belongs to January in Riyadh", () => {
  assert.deepEqual(riyadhMonthYear("2026-12-31T22:30:00Z"), { month: 1, year: 2027 });
});

test("a statement issued at 20:00 UTC on 31 Dec stays in December", () => {
  assert.deepEqual(riyadhMonthYear("2026-12-31T20:00:00Z"), { month: 12, year: 2026 });
});

test("an unreadable timestamp gives null, not a made-up month", () => {
  assert.equal(riyadhMonthYear("not a date"), null);
  assert.equal(riyadhMonthYear(""), null);
});

test("the printed date is the Riyadh day", () => {
  const late = formatRiyadhDateAr("2026-12-31T22:30:00Z");
  const sameDayRiyadh = formatRiyadhDateAr("2027-01-01T09:00:00Z");
  assert.equal(late, sameDayRiyadh);
  assert.notEqual(late, formatRiyadhDateAr("2026-12-31T09:00:00Z"));
});

test("an unreadable timestamp is printed as given", () => {
  assert.equal(formatRiyadhDateAr("not a date"), "not a date");
});

test("the lawyer finance route uses the Riyadh helpers", () => {
  const src = readFileSync(join(import.meta.dirname, "../../app/api/v1/lawyer/finance/route.ts"), "utf8");
  assert.match(src, /from "@\/lib\/finance\/riyadhCalendar"/);
  assert.match(src, /date: formatRiyadhDateAr\(String\(p\.created_at\)\)/);
  assert.doesNotMatch(src, /created\.getMonth\(\)/);
  assert.doesNotMatch(src, /created\.getFullYear\(\)/);
  assert.doesNotMatch(src, /function formatDateAr\(/);
});
