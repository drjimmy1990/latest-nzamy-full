/**
 * L-34 (owner 11-Dec live test): after an Arabic ⇄ English switch the years-of-
 * experience select showed empty while step 2 still counted it complete, and
 * the specialty chips looked unticked (picking them again stored both
 * languages). The values were the labels of the language on screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EXPERIENCE_OPTIONS, optionLabel, zipOptions } from "./stableOptions.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("experience: one fixed value per option, whatever the language on screen", () => {
  // The values are the Arabic texts the sign-up has always sent for an Arabic
  // screen (experience_years), which the sign-up trigger parses.
  assert.deepEqual(
    EXPERIENCE_OPTIONS.map((o) => o.value),
    ["أقل من سنة", "١-٣ سنوات", "٣-٧ سنوات", "٧-١٥ سنة", "أكثر من ١٥ سنة"],
  );
  assert.deepEqual(
    EXPERIENCE_OPTIONS.map((o) => optionLabel(o, false)),
    ["Less than 1 year", "1-3 years", "3-7 years", "7-15 years", "15+ years"],
  );
  for (const o of EXPERIENCE_OPTIONS) assert.equal(optionLabel(o, true), o.value);
});

test("a value picked in Arabic is still an option in English, and the other way round (the select never shows empty)", () => {
  const picked = EXPERIENCE_OPTIONS[2].value; // chosen on the Arabic screen
  const englishValues = EXPERIENCE_OPTIONS.map((o) => o.value); // what the English select renders as values
  assert.ok(englishValues.includes(picked));
  const label = EXPERIENCE_OPTIONS.find((o) => o.value === picked)!;
  assert.equal(optionLabel(label, false), "3-7 years");
});

test("zipOptions: the Arabic text is the value, the English the label; a missing English falls back to Arabic", () => {
  assert.deepEqual(zipOptions(["عمالي", "تجاري"], ["Labor", "Commercial"]), [
    { value: "عمالي", en: "Labor" },
    { value: "تجاري", en: "Commercial" },
  ]);
  assert.deepEqual(zipOptions(["عمالي", "تجاري"], ["Labor"]), [
    { value: "عمالي", en: "Labor" },
    { value: "تجاري", en: "تجاري" },
  ]);
});

test("the provider form uses the fixed values for experience and specialties (no label of the screen's language as a value)", () => {
  const steps = read("./components/Steps.tsx");
  assert.match(steps, /EXPERIENCE_OPTIONS\.map\(\(o\) => \(\s*<option key=\{o\.value\} value=\{o\.value\}>\{optionLabel\(o, isAr\)\}<\/option>/);
  assert.doesNotMatch(steps, /isAr \? "أقل من سنة" : "Less than 1 year"/);
  assert.match(steps, /const active = selectedSpecs\.includes\(spec\.value\);/);
  assert.match(steps, /onClick=\{\(\) => toggleSpec\(spec\.value\)\}/);
  assert.doesNotMatch(steps, /const specs = isAr \? specializations\.ar : specializations\.en;/);
});
