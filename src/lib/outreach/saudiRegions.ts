/**
 * Outreach (lawyer WhatsApp campaigns, 2026-12-07): Saudi city → one of the
 * 13 administrative regions (مناطق), so the owner can filter "by province".
 *
 * The owner's lawyer files carry a city per row in many spellings (جده / جدة,
 * الاحساء / الأحساء / الاحساء_الهفوف, بريده / بريدة, RIYADH …). cityKey folds
 * those spellings; resolveCity gives one canonical city name and its region.
 * A city not in the table keeps its cleaned name and has no region (the owner
 * still filters it by city). «منطقة المكتب» in the gold file is the district
 * (حي), not the region, so it is never used here.
 *
 * Pure, with no imports, so `node --test` loads it directly and the browser
 * importer and the server routes share one table.
 */

export const REGION_CODES = [
  "riyadh",
  "makkah",
  "madinah",
  "qassim",
  "eastern",
  "asir",
  "tabuk",
  "hail",
  "northern_borders",
  "jazan",
  "najran",
  "baha",
  "jouf",
] as const;

export type RegionCode = (typeof REGION_CODES)[number];

export const REGION_LABELS_AR: Readonly<Record<RegionCode, string>> = Object.freeze({
  riyadh: "منطقة الرياض",
  makkah: "منطقة مكة المكرمة",
  madinah: "منطقة المدينة المنورة",
  qassim: "منطقة القصيم",
  eastern: "المنطقة الشرقية",
  asir: "منطقة عسير",
  tabuk: "منطقة تبوك",
  hail: "منطقة حائل",
  northern_borders: "منطقة الحدود الشمالية",
  jazan: "منطقة جازان",
  najran: "منطقة نجران",
  baha: "منطقة الباحة",
  jouf: "منطقة الجوف",
});

export function isRegionCode(v: unknown): v is RegionCode {
  return typeof v === "string" && (REGION_CODES as readonly string[]).includes(v);
}

/** [canonical city, region, ...other spellings]. Spellings are folded by cityKey. */
const CITY_TABLE: ReadonlyArray<readonly [string, RegionCode, ...string[]]> = [
  // ── منطقة الرياض
  ["الرياض", "riyadh", "riyadh", "الرياض المملكة العربية السعودية"],
  ["الخرج", "riyadh"],
  ["الدلم", "riyadh"],
  ["الدرعية", "riyadh"],
  ["العيينة", "riyadh"],
  ["الدوادمي", "riyadh", "الجمش"],
  ["المجمعة", "riyadh"],
  ["المزاحمية", "riyadh"],
  ["الزلفي", "riyadh"],
  ["وادي الدواسر", "riyadh"],
  ["عفيف", "riyadh"],
  ["حوطة بني تميم", "riyadh"],
  ["الحريق", "riyadh"],
  ["شقراء", "riyadh"],
  ["القصب", "riyadh"],
  ["حريملاء", "riyadh"],
  ["ضرماء", "riyadh"],
  ["الأفلاج", "riyadh", "الافلاج", "ليلى"],
  ["ثادق", "riyadh"],
  ["رماح", "riyadh"],
  ["السليل", "riyadh"],
  ["القويعية", "riyadh"],
  ["الرين", "riyadh"],
  ["تمير", "riyadh"],
  ["حوطة سدير", "riyadh"],
  ["جلاجل", "riyadh"],
  ["الأرطاوية", "riyadh"],
  ["حرمة", "riyadh"],
  ["البجادية", "riyadh"],
  ["نفي", "riyadh"],
  ["ملهم", "riyadh"],
  // ── منطقة مكة المكرمة
  ["مكة المكرمة", "makkah", "مكة", "مكه"],
  ["جدة", "makkah"],
  ["الطائف", "makkah", "المحاني", "الحوية", "السيل", "ام الدوم"],
  ["رابغ", "makkah"],
  ["الجموم", "makkah"],
  ["خليص", "makkah"],
  ["عسفان", "makkah"],
  ["الكامل", "makkah"],
  ["الخرمة", "makkah"],
  ["القنفذة", "makkah"],
  ["الليث", "makkah"],
  ["تربة", "makkah"],
  ["رنية", "makkah"],
  ["بحرة", "makkah"],
  ["العرضيات", "makkah", "العرضية الشمالية", "العرضية الجنوبية"],
  ["أضم", "makkah"],
  ["ميسان", "makkah"],
  ["المويه", "makkah"],
  // ── منطقة المدينة المنورة
  ["المدينة المنورة", "madinah", "المدينه", "المدينة"],
  ["ينبع", "madinah", "ينبع البحر", "ينبع الصناعية", "ينبع النخل"],
  ["العلا", "madinah"],
  ["بدر", "madinah"],
  ["خيبر", "madinah"],
  ["المهد", "madinah", "مهد الذهب"],
  ["الحناكية", "madinah"],
  ["وادي الفرع", "madinah"],
  // ── منطقة القصيم
  ["بريدة", "qassim"],
  ["عنيزة", "qassim"],
  ["الرس", "qassim"],
  ["البكيرية", "qassim"],
  ["البدائع", "qassim"],
  ["المذنب", "qassim"],
  ["رياض الخبراء", "qassim", "الخبراء"],
  ["عيون الجواء", "qassim", "عيون الجوا"],
  ["الشماسية", "qassim"],
  ["الأسياح", "qassim", "الاسياح"],
  ["النبهانية", "qassim"],
  ["القصيم", "qassim"],
  // ── المنطقة الشرقية
  ["الدمام", "eastern"],
  ["الخبر", "eastern"],
  ["الظهران", "eastern"],
  ["الأحساء", "eastern", "الاحساء الهفوف", "الهفوف", "المبرز", "الاحساء والهفوف"],
  ["الجبيل", "eastern", "الجبيل الصناعية"],
  ["حفر الباطن", "eastern"],
  ["القطيف", "eastern"],
  ["سيهات", "eastern"],
  ["صفوى", "eastern"],
  ["تاروت", "eastern"],
  ["عنك", "eastern"],
  ["رأس تنورة", "eastern", "راس تنوره"],
  ["الخفجي", "eastern"],
  ["بقيق", "eastern", "ابقيق"],
  ["عين دار", "eastern", "عين دار الجديدة"],
  ["النعيرية", "eastern"],
  ["القيصومة", "eastern"],
  ["قرية العليا", "eastern"],
  // ── منطقة عسير
  ["أبها", "asir"],
  ["خميس مشيط", "asir", "تندحة ملغاة", "تندحة"],
  ["محايل عسير", "asir", "محايل", "قنا"],
  ["بيشة", "asir"],
  ["النماص", "asir"],
  ["سراة عبيدة", "asir"],
  ["أحد رفيدة", "asir"],
  ["المجاردة", "asir"],
  ["رجال ألمع", "asir", "رجال المع"],
  ["ظهران الجنوب", "asir"],
  ["بارق", "asir"],
  ["تثليث", "asir"],
  ["طريب", "asir"],
  ["البرك", "asir"],
  ["تنومة", "asir"],
  ["بلقرن", "asir", "بالقرن"],
  ["بلسمر", "asir"],
  ["خيبر الجنوب", "asir"],
  ["مدينة سلطان", "asir"],
  // ── منطقة تبوك
  ["تبوك", "tabuk"],
  ["تيماء", "tabuk"],
  ["ضباء", "tabuk"],
  ["الوجه", "tabuk"],
  ["أملج", "tabuk"],
  ["حقل", "tabuk"],
  ["البدع", "tabuk"],
  // ── منطقة حائل
  ["حائل", "hail"],
  ["بقعاء", "hail"],
  ["الشملي", "hail"],
  ["الغزالة", "hail"],
  ["الحائط", "hail"],
  ["موقق", "hail"],
  // ── منطقة الحدود الشمالية
  ["عرعر", "northern_borders"],
  ["رفحاء", "northern_borders"],
  ["طريف", "northern_borders"],
  ["العويقيلة", "northern_borders"],
  // ── منطقة جازان
  ["جازان", "jazan", "جيزان"],
  ["أبو عريش", "jazan"],
  ["صبيا", "jazan", "صبياء"],
  ["صامطة", "jazan"],
  ["بيش", "jazan"],
  ["ضمد", "jazan"],
  ["أحد المسارحة", "jazan", "احد مسارحة"],
  ["الدرب", "jazan"],
  ["العارضة", "jazan"],
  ["الموسم", "jazan"],
  ["العيدابي", "jazan"],
  ["فرسان", "jazan"],
  ["هروب", "jazan"],
  ["الطوال", "jazan"],
  ["الظبية", "jazan"],
  ["الدائر", "jazan"],
  ["المضايا", "jazan"],
  ["فيفاء", "jazan", "فيفا"],
  ["الحرث", "jazan"],
  ["الريث", "jazan"],
  // ── منطقة نجران
  ["نجران", "najran"],
  ["شرورة", "najran"],
  ["حبونا", "najran"],
  ["يدمة", "najran"],
  ["خباش", "najran"],
  // ── منطقة الباحة
  ["الباحة", "baha"],
  ["بلجرشي", "baha"],
  ["المندق", "baha"],
  ["قلوة", "baha"],
  ["المخواة", "baha"],
  ["العقيق", "baha"],
  ["بني حسن", "baha"],
  ["القرى", "baha"],
  // ── منطقة الجوف
  ["سكاكا", "jouf"],
  ["القريات", "jouf"],
  ["دومة الجندل", "jouf"],
  ["طبرجل", "jouf"],
  ["الجوف", "jouf"],
];

/** Values that mean "no city" in the owner's files. Compared after cityKey. */
const PLACEHOLDERS = ["غير محدد", "اخري", "اخرى", "-", "لا يوجد", "غير معروف", "null", "n/a"];

/**
 * Folds the spellings of one city to one key: alef forms → ا, ة → ه, ى → ي,
 * tatweel and diacritics dropped, a bracketed part dropped («ضمد (جازان)»),
 * a leading «المملكة العربية السعودية -» / «منطقة» dropped, _ and - to spaces,
 * spaces collapsed, Latin lower-cased.
 */
export function cityKey(raw: string): string {
  let s = String(raw ?? "").normalize("NFC");
  s = s.replace(/\([^)]*\)/g, " ");
  s = s.replace(/^\s*المملكة العربية السعودية\s*[-–—:،,]\s*/u, "");
  s = s.replace(/[ً-ٰٟـ]/g, "");
  s = s.replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
  s = s.replace(/[_\-–—]+/g, " ");
  s = s.replace(/^\s*منطقه\s+/u, "");
  s = s.replace(/\s+/g, " ").trim().toLowerCase();
  return s;
}

const LOOKUP: ReadonlyMap<string, { city: string; region: RegionCode }> = (() => {
  const m = new Map<string, { city: string; region: RegionCode }>();
  for (const [city, region, ...alts] of CITY_TABLE) {
    for (const name of [city, ...alts]) {
      const k = cityKey(name);
      if (!m.has(k)) m.set(k, { city, region });
    }
  }
  return m;
})();

const PLACEHOLDER_KEYS = new Set(PLACEHOLDERS.map(cityKey));

export type ResolvedCity = { city: string | null; region: RegionCode | null };

/** One canonical city name and its region; an unknown city keeps its cleaned name. */
export function resolveCity(raw: string | null | undefined): ResolvedCity {
  const key = cityKey(raw ?? "");
  if (!key || PLACEHOLDER_KEYS.has(key)) return { city: null, region: null };
  const hit = LOOKUP.get(key);
  if (hit) return { city: hit.city, region: hit.region };
  const cleaned = String(raw ?? "").replace(/\([^)]*\)/g, " ").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return { city: cleaned || null, region: null };
}
