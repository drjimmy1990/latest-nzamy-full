import { test } from "node:test";
import assert from "node:assert/strict";
import { cityKey, resolveCity, REGION_LABELS_AR, REGION_CODES } from "./saudiRegions.ts";

test("thirteen regions, each with an Arabic label", () => {
  assert.equal(REGION_CODES.length, 13);
  for (const r of REGION_CODES) assert.ok(REGION_LABELS_AR[r].length > 2, r);
});

test("cityKey folds hamza, ta marbuta, alef maqsura, brackets, prefixes and spaces", () => {
  assert.equal(cityKey("جده"), cityKey("جدة"));
  assert.equal(cityKey("الاحساء"), cityKey("الأحساء"));
  assert.equal(cityKey("الآحساء"), cityKey("الأحساء"));
  assert.equal(cityKey("ضمد (جازان)"), cityKey("ضمد"));
  assert.equal(cityKey("  الرياض  "), cityKey("الرياض"));
  assert.equal(cityKey("منطقة القصيم"), cityKey("القصيم"));
  assert.equal(cityKey("المملكة العربية السعودية - الرياض"), cityKey("الرياض"));
});

test("known spellings resolve to one canonical city and its region", () => {
  assert.deepEqual(resolveCity("بريده"), { city: "بريدة", region: "qassim" });
  assert.deepEqual(resolveCity("بريدة"), { city: "بريدة", region: "qassim" });
  assert.deepEqual(resolveCity("جده"), { city: "جدة", region: "makkah" });
  assert.deepEqual(resolveCity("الاحساء_الهفوف"), { city: "الأحساء", region: "eastern" });
  assert.deepEqual(resolveCity("الهفوف"), { city: "الأحساء", region: "eastern" });
  assert.deepEqual(resolveCity("RIYADH"), { city: "الرياض", region: "riyadh" });
  assert.deepEqual(resolveCity("خميس مشيط"), { city: "خميس مشيط", region: "asir" });
  assert.deepEqual(resolveCity("حفر الباطن"), { city: "حفر الباطن", region: "eastern" });
  assert.deepEqual(resolveCity("عرعر"), { city: "عرعر", region: "northern_borders" });
  assert.deepEqual(resolveCity("سكاكا"), { city: "سكاكا", region: "jouf" });
  assert.deepEqual(resolveCity("الطائف"), { city: "الطائف", region: "makkah" });
  assert.deepEqual(resolveCity("ينبع البحر"), { city: "ينبع", region: "madinah" });
});

test("placeholders and blanks give no city and no region", () => {
  for (const v of ["(غير محدد)", "غير محدد", "", "   ", "أخرى", "أخري", "-", null, undefined]) {
    assert.deepEqual(resolveCity(v as string), { city: null, region: null }, String(v));
  }
});

test("an unknown city keeps its cleaned name and has no region", () => {
  assert.deepEqual(resolveCity("  قرية  مجهولة "), { city: "قرية مجهولة", region: null });
  // Umm al-Quwain is in the UAE, not a Saudi region.
  assert.equal(resolveCity("أم القوين").region, null);
});

test("every city the owner's two files carry with 20+ rows has a region", () => {
  const big = ["الرياض", "جدة", "مكة المكرمة", "المدينة المنورة", "الطائف", "الدمام", "بريده", "الخبر", "تبوك",
    "الاحساء", "جازان", "أبها", "خميس مشيط", "حائل", "حفر الباطن", "بريدة", "عنيزة", "عرعر", "سكاكا", "الخرج",
    "الظهران", "الجبيل", "نجران", "الأحساء", "القطيف", "الرس", "القريات", "المجمعة", "ابو عريش", "ينبع", "صبيا",
    "الدرعية", "الدوادمي", "بيشة", "الباحة", "الهفوف", "صامطة", "البكيرية", "البدائع", "الدلم", "الخفجي",
    "المزاحمية", "الزلفي", "دومة الجندل", "محايل عسير", "الجوف", "المذنب", "وادي الدواسر", "عفيف"];
  for (const c of big) assert.notEqual(resolveCity(c).region, null, c);
});
