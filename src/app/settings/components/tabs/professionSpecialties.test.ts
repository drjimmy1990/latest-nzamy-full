/**
 * Review note S2-b: the lawyer's specialties editor (/settings «المهنة»,
 * ProfessionTab.tsx — the one specialties LIST a lawyer can save; the
 * dashboard's /dashboard/lawyer/profile/edit is a free-text field) offered
 * its own eight chips: «قانون تجاري»، «قانون العمل»، «عقارات»… while sign-up
 * stores «تجاري»، «عمالي»، «عقاري»… (register/provider/data.ts). A lawyer's
 * sign-up choices showed only as extra chips at the end, and picking «قانون
 * تجاري» next to his «تجاري» saved both vocabularies.
 *
 * The editor now offers the sign-up list itself (stableOptions.ts, Arabic
 * stored); a stored value outside it (an older chip, an English label) is
 * still shown — ticked — and kept on save.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LAWYER_SPECIALTIES_AR,
  LAWYER_SPECIALTIES_EN,
  specialtyChoices,
} from "../../../register/provider/stableOptions.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("S2-b: the sign-up list is the canonical list (Arabic stored, English shown on an English screen)", () => {
  assert.deepEqual(
    [...LAWYER_SPECIALTIES_AR],
    ["عمالي", "تجاري", "أحوال شخصية", "جنائي", "إداري", "عقاري", "ملكية فكرية", "بنكي/مالي", "شركات", "تنفيذ"],
  );
  assert.equal(LAWYER_SPECIALTIES_EN.length, LAWYER_SPECIALTIES_AR.length);
  assert.equal(LAWYER_SPECIALTIES_EN[0], "Labor");
});

test("S2-b: a sign-up value is one of the editor's own options, not an extra chip", () => {
  const choices = specialtyChoices(["عمالي", "تجاري"]);
  assert.deepEqual(choices.map((o) => o.value), [...LAWYER_SPECIALTIES_AR]);
  // selected = the stored values, so «عمالي» shows ticked; saving sends them unchanged
  const stored = ["عمالي", "تجاري"];
  for (const v of stored) assert.ok(choices.some((o) => o.value === v), `«${v}» is not offered`);
});

test("S2-b: values outside the list still show, after it, in stored order, once each — never translated", () => {
  const stored = ["قانون تجاري", "Labor", "عمالي", "قانون تجاري", "  "];
  const choices = specialtyChoices(stored);
  assert.deepEqual(choices.map((o) => o.value), [...LAWYER_SPECIALTIES_AR, "قانون تجاري", "Labor"]);
  const legacy = choices.find((o) => o.value === "Labor")!;
  assert.equal(legacy.en, "Labor");
  assert.equal(choices.find((o) => o.value === "قانون تجاري")!.en, "قانون تجاري");
});

test("S2-b: no stored specialties → exactly the sign-up list", () => {
  assert.deepEqual(specialtyChoices([]).map((o) => o.value), [...LAWYER_SPECIALTIES_AR]);
});

test("S2-b: sign-up and the editor read the same list", () => {
  const data = read("../../../register/provider/data.ts");
  assert.match(data, /export const specializations = \{\s*ar: \[\.\.\.LAWYER_SPECIALTIES_AR\],\s*en: \[\.\.\.LAWYER_SPECIALTIES_EN\],\s*\};/);

  const tab = read("./ProfessionTab.tsx");
  assert.doesNotMatch(tab, /SUGGESTED_SPECIALTIES/);
  assert.doesNotMatch(tab, /"قانون تجاري"|"قانون العمل"|"عقارات"/);
  assert.match(tab, /const specialtyOptions = specialtyChoices\(selected\);/);
  assert.match(tab, /onClick=\{\(\) => toggleSpecialty\(o\.value\)\}/);
  assert.match(tab, /selected\.includes\(o\.value\)/);
  // the save sends the held values as they are: nothing dropped or rewritten
  assert.match(tab, /specialties: selected,/);
  assert.match(tab, /setSelected\(r\.specialties \?\? \[\]\);/);
});
