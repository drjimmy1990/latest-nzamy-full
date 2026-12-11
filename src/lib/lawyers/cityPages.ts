/**
 * cityPages.ts — the city pages of verified lawyers, «محامي في <المدينة>»
 * (owner decision ٢٦١, batch seo3): /lawyers/in (the list of cities) and
 * /lawyers/in/<city>.
 *
 * WHO IS LISTED. Exactly who GET /api/v1/lawyers lists, by the same rules: a
 * `lawyer` account whose licence the platform verified
 * (`verification_status = 'verified'`), who chose to be listed
 * (`marketplace_visible = true` — his own consent, default off) and who is an
 * advocate, not an independent consultant (`practice_kind <> 'consultant'`),
 * and — since L-36 — whose profile is complete (a city, a specialty, years
 * of experience > 0: ./profileComplete.ts). The query applies the rules (../../app/lawyers/in/_cityData.ts) and
 * publicCityLawyer() below applies them again on every row, so a projection
 * typo cannot list anyone. Only public columns: name, city, profile link,
 * specialties, years of experience — never a licence number, a rate, a phone
 * or an e-mail.
 *
 * THE CITY. `profiles.city` is the text the lawyer picked or typed (the
 * provider sign-up stores the Arabic label: «الرياض», «جدة», …, «أخرى»). It
 * is matched to one of the fixed cities below only on an EXACT normalized
 * label, English label or stored slug (alef/hamza forms, taa marbuta, alef
 * maqsura, tatweel, diacritics and spaces folded). Anything else — «أخرى», a
 * city abroad, a typo — belongs to no city page. Never a fuzzy match.
 *
 * THE THIN-PAGE GUARD (the owner's condition). A city with no listed lawyer
 * is `noindex` and stays out of the sitemap; so does the cities page while no
 * city has one. Both decisions are one predicate, cityIsIndexable(). A read
 * that could not be made is not "no lawyer": the page then says the list
 * could not be loaded (never «لا يوجد محامٍ») and is `noindex` too.
 *
 * THE ORDER (the owner's «ميثاق عدم التفاوت وخوارزمية الظهور العادل»). Not
 * paid and not ranked: the lawyers of a city are put in a fixed base order
 * (by account id, which says nothing about anyone) and that list is rotated
 * one place every day (Riyadh time), so each lawyer heads the list in turn.
 * Every card has the same form; no badge, no rating, no "featured" slot.
 * FAIRNESS_CHARTER_AR states exactly this and nothing more.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import { SAUDI_CITIES } from "../../constants/saudiCities.ts";
import { directoryRowComplete } from "./profileComplete.ts";

export const CITY_PAGES_BASE = "/lawyers/in";
const SITE = "https://nezamy.sa";

/** Cached read window of the city pages (seconds) — the pages' own `revalidate` literal. */
export const CITY_PAGES_REVALIDATE = 300;

/** At most this many listed lawyers are read (the whole list today is far smaller). */
export const CITY_LAWYERS_READ_CAP = 1000;

export interface LawyerCity {
  /** URL segment: the stored slug with `_` → `-` (hafr-albatin, khamis-mushait). */
  slug: string;
  /** The value saudiCities.ts stores (riyadh, hafr_albatin, …). */
  value: string;
  label: string;
  labelEn: string;
}

/** The fixed city list: every city of saudiCities.ts except «مدينة أخرى». */
export const LAWYER_CITIES: readonly LawyerCity[] = Object.freeze(
  SAUDI_CITIES.filter((c) => c.value !== "other").map((c) => ({
    slug: c.value.replace(/_/g, "-"),
    value: c.value,
    label: c.label,
    labelEn: c.labelEn,
  })),
);

const BY_SLUG: ReadonlyMap<string, LawyerCity> = new Map(LAWYER_CITIES.map((c) => [c.slug, c]));

export function lawyerCityBySlug(slug: string | null | undefined): LawyerCity | null {
  return (slug && BY_SLUG.get(slug)) || null;
}

export function cityPagePath(city: LawyerCity): string {
  return `${CITY_PAGES_BASE}/${city.slug}`;
}

/* ── Matching the stored city text ─────────────────────────────────────── */

/** Fold the spellings of one written city name into one key. */
export function normalizeCityText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .normalize("NFC")
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, "") // diacritics, superscript alef, tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Other spellings of the same city that people write (each still an exact
 * match after normalizeCityText). Short forms of the two holy cities and
 * the common English transliterations only.
 */
const EXTRA_NAMES: Readonly<Record<string, readonly string[]>> = {
  mecca: ["مكة", "makkah"],
  medina: ["المدينة", "madinah", "al madinah"],
  khobar: ["khobar"],
  ahsa: ["al hasa"],
  jazan: ["جيزان", "jizan"],
  taif: ["الطايف"],
};

const BY_NAME: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const c of LAWYER_CITIES) {
    for (const name of [c.label, c.labelEn, c.value, c.slug, ...(EXTRA_NAMES[c.value] ?? [])]) {
      const key = normalizeCityText(name);
      if (key) map.set(key, c.value);
    }
  }
  return map;
})();

/** The city value a stored `profiles.city` names, or null (no city, «أخرى», abroad, unknown). */
export function cityValueOfProfile(raw: unknown): string | null {
  const key = normalizeCityText(raw);
  return (key && BY_NAME.get(key)) || null;
}

/* ── The public row and its gate ───────────────────────────────────────── */

export interface CityLawyer {
  id: string;
  /** His chosen profile slug, when he set one. */
  slug: string | null;
  name: string | null;
  /** The matched city value (riyadh, …). */
  city: string;
  specialties: string[];
  /** 0 = not recorded (never shown). */
  yearsExperience: number;
}

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * One row of the read → a listed lawyer, or null. Re-applies every rule of
 * the query in code (see the header) and keeps only the public fields.
 */
export function publicCityLawyer(row: unknown): CityLawyer | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  const embedded = r.lawyer_profiles;
  const lp = (Array.isArray(embedded) ? embedded[0] : embedded) as Record<string, unknown> | null | undefined;
  if (!lp || typeof lp !== "object") return null;
  if (r.user_type !== "lawyer") return null;
  if (lp.verification_status !== "verified") return null;
  if (lp.marketplace_visible !== true) return null;
  if (typeof lp.practice_kind !== "string" || lp.practice_kind === "consultant") return null;
  // L-36: a complete profile only — city, a specialty, years > 0 (profileComplete.ts).
  if (!directoryRowComplete(r)) return null;
  const id = clean(r.id);
  if (!id) return null;
  const city = cityValueOfProfile(r.city);
  if (!city) return null;
  const years = typeof lp.years_experience === "number" && lp.years_experience > 0 ? Math.floor(lp.years_experience) : 0;
  return {
    id,
    slug: clean(lp.slug) || null,
    name: clean(r.display_name) || clean(r.display_name_en) || null,
    city,
    specialties: Array.isArray(lp.specialties) ? lp.specialties.map(clean).filter(Boolean).slice(0, 3) : [],
    yearsExperience: years,
  };
}

/** The read's rows → the listed lawyers of each city value. */
export function groupLawyersByCity(rows: readonly unknown[]): Record<string, CityLawyer[]> {
  const out: Record<string, CityLawyer[]> = {};
  for (const row of rows) {
    const lawyer = publicCityLawyer(row);
    if (!lawyer) continue;
    (out[lawyer.city] ??= []).push(lawyer);
  }
  return out;
}

/* ── What the server read gave ─────────────────────────────────────────── */

export type CityDirectoryLoad =
  /** The read answered: the listed lawyers per city value. */
  | { kind: "ok"; byCity: Record<string, CityLawyer[]> }
  /** No read was possible (the build without a database): nothing is claimed. */
  | { kind: "unavailable" };

export function cityLawyers(load: CityDirectoryLoad, city: LawyerCity): CityLawyer[] | null {
  return load.kind === "ok" ? load.byCity[city.value] ?? [] : null;
}

/**
 * THE thin-page guard: a city page is indexed (and in the sitemap) only when
 * the read answered AND the city has at least one listed lawyer.
 */
export function cityIsIndexable(load: CityDirectoryLoad, city: LawyerCity): boolean {
  const list = cityLawyers(load, city);
  return list !== null && list.length > 0;
}

/** The cities that pass the guard, in the fixed list's order. */
export function indexableCities(load: CityDirectoryLoad): LawyerCity[] {
  return LAWYER_CITIES.filter((c) => cityIsIndexable(load, c));
}

/** The cities page is indexed only while at least one city page is. */
export function cityHubIsIndexable(load: CityDirectoryLoad): boolean {
  return indexableCities(load).length > 0;
}

/** Sitemap paths: the cities page and each city page that pass the guard; none otherwise. */
export function citySitemapPaths(load: CityDirectoryLoad): string[] {
  const cities = indexableCities(load);
  if (cities.length === 0) return [];
  return [CITY_PAGES_BASE, ...cities.map(cityPagePath)];
}

/*
 * THE BETA GATE (batch seo3 review, decision 1). While the lawyer directory
 * is closed (`directoryClosed` = BETA_MONOPOLY_MODE, the same flag that keeps
 * /lawyers/browse closed), every city page and the cities page are `noindex`
 * and no city path is in the sitemap, whatever the list holds. The pages
 * still render their list as it is. Once the directory opens, the thin-page
 * guard above decides alone. The flag is an argument so both modes are tested.
 */

/** Is this city page `noindex`? Always while the directory is closed. */
export function cityPageNoIndex(load: CityDirectoryLoad, city: LawyerCity, directoryClosed: boolean): boolean {
  return directoryClosed || !cityIsIndexable(load, city);
}

/** Is the cities page `noindex`? Always while the directory is closed. */
export function cityHubNoIndex(load: CityDirectoryLoad, directoryClosed: boolean): boolean {
  return directoryClosed || !cityHubIsIndexable(load);
}

/** The sitemap's city paths: none while the directory is closed. */
export function citySitemapPathsFor(load: CityDirectoryLoad, directoryClosed: boolean): string[] {
  return directoryClosed ? [] : citySitemapPaths(load);
}

/** The cache tag of the city pages' one read; a write that changes who is listed clears it. */
export const LAWYER_CITIES_CACHE_TAG = "lawyer-cities";

/* ── The order: fixed base, rotated one place a day ────────────────────── */

const DAY_MS = 86_400_000;
const RIYADH_OFFSET_MS = 3 * 3_600_000; // UTC+3, no daylight saving

/** Days since 1970-01-01 in Riyadh time (the rotation's step). */
export function riyadhDayIndex(now: Date): number {
  return Math.floor((now.getTime() + RIYADH_OFFSET_MS) / DAY_MS);
}

/**
 * The fair order: sorted by account id (a fixed order that ranks nobody),
 * then rotated `day` places, so over n days each of n lawyers heads the list
 * once. Nothing else — no rate, rating, plan or payment — is read.
 */
export function fairOrder<T extends { id: string }>(lawyers: readonly T[], day: number): T[] {
  const base = [...lawyers].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = base.length;
  if (n < 2) return base;
  const shift = ((Math.trunc(day) % n) + n) % n;
  return [...base.slice(shift), ...base.slice(0, shift)];
}

/* ── Copy ───────────────────────────────────────────────────────────────── */

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
export const arabicDigits = (n: number): string => String(n).replace(/\d/g, (d) => AR_DIGITS[Number(d)]);

export const FAIRNESS_CHARTER_TITLE_AR = "ميثاق عدم التفاوت وخوارزمية الظهور العادل";

/** What the code above does, in the owner's words — nothing it does not do. */
export const FAIRNESS_CHARTER_AR: readonly string[] = Object.freeze([
  "يظهر في هذه الصفحة كل محامٍ وثّقت المنصة ترخيصه، واختار بنفسه الظهور العلني، وذكر هذه المدينة مدينةً لممارسته، ولا يظهر فيها غيره.",
  "لا يُشترى الترتيب في هذه الصفحة: لا أثر فيه لاشتراك أو باقة أو مبلغ مدفوع، ولا للتقييمات.",
  "يتناوب المحامون على رأس القائمة: تتقدّم القائمة كل يوم موضعاً واحداً، فيتصدّرها كل محامٍ بدوره.",
  "تُعرض بطاقات المحامين كلها بالشكل نفسه، بلا شارات تمييز.",
]);

export const NAMELESS_LAWYER_AR = "محامٍ موثّق";

export function cityPageTitle(city: LawyerCity): string {
  return `محامي في ${city.label} — محامون موثّقون`;
}

export function cityPageHeading(city: LawyerCity): string {
  return `محامي في ${city.label}`;
}

export function cityPageDescription(city: LawyerCity): string {
  return `محامون في ${city.label} وثّقت منصة نظامي تراخيصهم واختاروا الظهور العلني، بترتيب غير مدفوع يتناوب كل يوم. اطّلع على ملفاتهم المهنية واطلب الاستشارة.`;
}

export const CITY_HUB_TITLE_AR = "المحامون الموثّقون حسب المدينة";
export const CITY_HUB_DESCRIPTION_AR =
  "صفحات المدن للمحامين الذين وثّقت منصة نظامي تراخيصهم واختاروا الظهور العلني، بترتيب غير مدفوع يتناوب كل يوم.";

export const EMPTY_CITY_AR = (city: LawyerCity): string =>
  `لا يظهر في ${city.label} حالياً محامٍ موثّق اختار الظهور العلني على منصة نظامي. يمكنك طلب استشارة قانونية من المنصة مباشرة.`;
export const UNAVAILABLE_AR = "تعذّر تحميل قائمة المحامين الآن. حاول مرة أخرى بعد قليل.";
export const CONSULTATION_PATH = "/book/consultation";

/** A lawyer's profile address: his slug when he set one, else his id (both open /lawyers/[slug]). */
export function lawyerProfilePath(l: CityLawyer): string {
  return `/lawyers/${encodeURIComponent(l.slug ?? l.id)}`;
}

/* ── JSON-LD ────────────────────────────────────────────────────────────── */

function breadcrumb(url: string, crumbs: Array<{ name: string; item: string }>): Record<string, unknown> {
  return {
    "@type": "BreadcrumbList",
    "@id": `${url}#breadcrumb`,
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.item })),
  };
}

/**
 * A city page: CollectionPage + its ItemList (the listed lawyers, in the
 * page's order: name and profile address only) + BreadcrumbList
 * الرئيسية › المحامون حسب المدينة › محامي في <المدينة>. No ItemList when the
 * list is empty or could not be read.
 */
export function buildCityPageJsonLd(city: LawyerCity, lawyers: readonly CityLawyer[] | null): Record<string, unknown> {
  const url = `${SITE}${cityPagePath(city)}`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "CollectionPage",
      "@id": `${url}#page`,
      url,
      name: cityPageHeading(city),
      description: cityPageDescription(city),
      inLanguage: "ar",
      publisher: { "@id": `${SITE}/#organization` },
      breadcrumb: { "@id": `${url}#breadcrumb` },
      ...(lawyers && lawyers.length > 0 ? { mainEntity: { "@id": `${url}#lawyers` } } : {}),
    },
  ];
  if (lawyers && lawyers.length > 0) {
    graph.push({
      "@type": "ItemList",
      "@id": `${url}#lawyers`,
      name: cityPageHeading(city),
      numberOfItems: lawyers.length,
      itemListElement: lawyers.map((l, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: l.name ?? NAMELESS_LAWYER_AR,
        url: `${SITE}${lawyerProfilePath(l)}`,
      })),
    });
  }
  graph.push(
    breadcrumb(url, [
      { name: "الرئيسية", item: `${SITE}/` },
      { name: CITY_HUB_TITLE_AR, item: `${SITE}${CITY_PAGES_BASE}` },
      { name: cityPageHeading(city), item: url },
    ]),
  );
  return { "@context": "https://schema.org", "@graph": graph };
}

/** The cities page: CollectionPage + ItemList of the city pages it links + BreadcrumbList. */
export function buildCityHubJsonLd(cities: readonly LawyerCity[]): Record<string, unknown> {
  const url = `${SITE}${CITY_PAGES_BASE}`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "CollectionPage",
      "@id": `${url}#page`,
      url,
      name: CITY_HUB_TITLE_AR,
      description: CITY_HUB_DESCRIPTION_AR,
      inLanguage: "ar",
      publisher: { "@id": `${SITE}/#organization` },
      breadcrumb: { "@id": `${url}#breadcrumb` },
    },
  ];
  if (cities.length > 0) {
    graph.push({
      "@type": "ItemList",
      "@id": `${url}#cities`,
      numberOfItems: cities.length,
      itemListElement: cities.map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: cityPageHeading(c),
        url: `${SITE}${cityPagePath(c)}`,
      })),
    });
  }
  graph.push(
    breadcrumb(url, [
      { name: "الرئيسية", item: `${SITE}/` },
      { name: CITY_HUB_TITLE_AR, item: url },
    ]),
  );
  return { "@context": "https://schema.org", "@graph": graph };
}
