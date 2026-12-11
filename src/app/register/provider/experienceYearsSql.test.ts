/**
 * Review note S2-a: the band a lawyer picks at sign-up is stored as a number
 * by public.signup_experience_years() (supabase/migrations/
 * 20270106_10_years_experience_from_signup.sql). «٧-١٥ سنة» was stored as 15
 * by 20260614's LIKE cascade (the number of «أكثر من ١٥ سنة»), and as 0 since
 * 20260616 (nothing read the band any more).
 *
 * Nothing maps the number back to a band: every reader prints it. So the round
 * trip is: every option the form sends (its Arabic value, and the English
 * label sent before L-34) has one number, the five numbers differ, and each
 * lies inside its own band. This pins the SQL mapping to EXPERIENCE_OPTIONS,
 * so a changed option text cannot silently fall through to 0.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXPERIENCE_OPTIONS } from "./stableOptions.ts";

const sql = readFileSync(
  new URL("../../../../supabase/migrations/20270106_10_years_experience_from_signup.sql", import.meta.url),
  "utf8",
);
const fnBody = sql.slice(
  sql.indexOf("create or replace function public.signup_experience_years"),
  sql.indexOf("comment on function public.signup_experience_years"),
);

/** The number the SQL CASE gives an exact text, or null when it has no branch. */
function sqlYears(text: string): number | null {
  const esc = text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = fnBody.match(new RegExp(`when '${esc}'\\s+then (\\d+)`));
  return m ? Number(m[1]) : null;
}

/** Band bounds, read off the English label. «Less than 1» → [0, 1]; «15+» → [15, ∞). */
const BOUNDS: Record<string, [number, number]> = {
  "Less than 1 year": [0, 1],
  "1-3 years": [1, 3],
  "3-7 years": [3, 7],
  "7-15 years": [7, 15],
  "15+ years": [15, Infinity],
};

test("S2-a: «٧-١٥ سنة» and «7-15 years» are stored as 10", () => {
  assert.equal(sqlYears("٧-١٥ سنة"), 10);
  assert.equal(sqlYears("7-15 years"), 10);
});

test("S2-a: every sign-up option has one number, the Arabic value and the English label agree", () => {
  for (const o of EXPERIENCE_OPTIONS) {
    const ar = sqlYears(o.value);
    assert.notEqual(ar, null, `no SQL branch for «${o.value}»`);
    assert.equal(sqlYears(o.en), ar, `«${o.en}» and «${o.value}» differ`);
  }
});

test("S2-a: round trip — five distinct numbers, each inside its own band, none of them 0 («not stated»)", () => {
  const nums = EXPERIENCE_OPTIONS.map((o) => sqlYears(o.value)!);
  assert.equal(new Set(nums).size, EXPERIENCE_OPTIONS.length);
  for (const [i, o] of EXPERIENCE_OPTIONS.entries()) {
    const [lo, hi] = BOUNDS[o.en];
    assert.ok(nums[i] > 0 && nums[i] >= lo && nums[i] <= hi, `«${o.value}» → ${nums[i]} is outside ${lo}-${hi}`);
  }
});

test("S2-a: an exact match, not a LIKE cascade (a '%١٥%' test would catch «٧-١٥ سنة» first)", () => {
  assert.doesNotMatch(fnBody, /\blike\b/i);
});
