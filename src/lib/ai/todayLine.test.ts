import assert from "node:assert/strict";
import test from "node:test";
import { todayLine } from "./todayLine.ts";

test("the day in both calendars, as Riyadh reads it", () => {
  const line = todayLine(new Date("2026-12-22T17:00:00Z"));
  assert.match(line, /22 ديسمبر 2026/);
  assert.match(line, /13 رجب 1448/);
  // 23:30 in London is already the next day in Riyadh.
  assert.match(todayLine(new Date("2026-12-22T21:30:00Z")), /23 ديسمبر 2026/);
});

test("it is for counting time only: never a date for the document, and no braces for the workflow", () => {
  const line = todayLine(new Date("2026-12-22T17:00:00Z"));
  assert.match(line, /لا تكتبه تاريخاً/);
  assert.match(line, /نفاذه/);
  assert.doesNotMatch(line, /[{}\n]/);
});
