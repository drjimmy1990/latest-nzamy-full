/**
 * authors.ts — the blog's named writer, one profile for every place that
 * prints him (owner decision ٢٦٠, batch seo2).
 *
 * The articles table holds his name in more than one spelling («أ.د/ أشرف
 * عبدالرازق إبراهيم ويح», the same with a slip «ويدح», with other titles in
 * author_credentials). Whatever a row holds, the article page, the list
 * cards, the feed, the head and the JSON-LD print THIS profile: the unified
 * name, the owner's exact description, and his page on the site. The data
 * migration 20261211_10_seo2_author_unify.sql brings the rows to the same
 * values; the pages read correctly before and after it runs.
 *
 * The description is the owner's, word for word: «محامٍ مصري بدرجة نقض
 * وأستاذ جامعي». Never a wording that presents him as licensed to practise
 * in the Kingdom, and never the row's own credentials text for him.
 *
 * Pure (no imports), so `node --test` loads it.
 */

export interface AuthorProfile {
  slug: string;
  /** The page on this site. */
  path: string;
  url: string;
  /** The JSON-LD Person node's id — the same on his page and in every article. */
  personId: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  /** His own site — outside links (JSON-LD sameAs, the link on his page). */
  sameAs: readonly string[];
}

const SITE_URL = "https://nezamy.sa";

export const ASHRAF_WEEH: AuthorProfile = {
  slug: "ashraf-weeh",
  path: "/team/ashraf-weeh",
  url: `${SITE_URL}/team/ashraf-weeh`,
  personId: `${SITE_URL}/team/ashraf-weeh#person`,
  nameAr: "أ.د. أشرف ويح",
  nameEn: "Dr. Ashraf Weeh",
  descriptionAr: "محامٍ مصري بدرجة نقض وأستاذ جامعي",
  descriptionEn: "Egyptian lawyer admitted before the Court of Cassation and university professor",
  sameAs: ["https://drashrafweeh.com"],
};

/** Every profile the blog knows, by slug. */
export const AUTHOR_PROFILES: readonly AuthorProfile[] = [ASHRAF_WEEH];

/**
 * The spellings the articles table holds today, plus the unified one — the
 * author page's read filters on these (an exact match, so no pattern has to
 * travel through a query string).
 */
export const ASHRAF_WEEH_STORED_NAMES: readonly string[] = [
  "أ.د/ أشرف عبدالرازق إبراهيم ويح",
  "أ.د/ أشرف عبدالرازق إبراهيم ويدح",
  ASHRAF_WEEH.nameAr,
];

/**
 * His name, in any of its stored spellings: an optional title (أ.د/ ، أ.د.
 * ، د. ، أ. ، الأستاذ الدكتور), «أشرف», optionally «عبدالرازق» and
 * «إبراهيم», then «ويح» (or the slip «ويدح») as the last word. Anchored, so
 * another writer whose name only contains one of these words never matches.
 * The same pattern is in 20261211_10_seo2_author_unify.sql (keep the two
 * alike; authors.test.ts runs both on the same list).
 */
export const ASHRAF_WEEH_NAME_PATTERN =
  /^(?:(?:الأستاذ\s+الدكتور|أ\s*\.?\s*د|د|أ)\s*[./]?\s*\/?\s*)?[أا]شرف(?:\s+عبد\s*الرازق)?(?:\s+إبراهيم)?\s+ويد?ح$/u;

/** Latin spellings seen in older pages («Ashraf Wih», «Dr. Ashraf Weeh»). */
const ASHRAF_WEEH_LATIN = /^(?:(?:prof|dr)\.?\s+)*ashraf\s+(?:abdelrazek\s+)?(?:ibrahim\s+)?(?:weeh|wih|weih)$/i;

function squeeze(value: string): string {
  // Tatweel and Arabic diacritics never decide a match; runs of spaces are one.
  return value.replace(/[ـً-ْ]/g, "").replace(/\s+/g, " ").trim();
}

export function isAshrafWeehName(name: string | null | undefined): boolean {
  if (typeof name !== "string") return false;
  const v = squeeze(name);
  if (!v) return false;
  return ASHRAF_WEEH_NAME_PATTERN.test(v) || ASHRAF_WEEH_LATIN.test(v);
}

/** The profile a stored byline belongs to, or null (another writer, or none). */
export function authorProfileFor(name: string | null | undefined): AuthorProfile | null {
  return isAshrafWeehName(name) ? ASHRAF_WEEH : null;
}

export interface ResolvedAuthor {
  name: string;
  nameEn: string;
  /** The title printed under the name, or null. */
  credentials: string | null;
  credentialsEn: string | null;
  profile: AuthorProfile | null;
}

/**
 * The byline of one row. His rows → the profile (the row's credentials and
 * stored address are not read: the profile is the one source). Any other
 * writer → the row's own name and credentials, as before. No name → the
 * fallback (the platform's team), with no credentials.
 */
export function resolveBlogAuthor(
  row: { author_name?: string | null; author_credentials?: string | null },
  fallbackName: string,
): ResolvedAuthor {
  const profile = authorProfileFor(row.author_name);
  if (profile) {
    return {
      name: profile.nameAr,
      nameEn: profile.nameEn,
      credentials: profile.descriptionAr,
      credentialsEn: profile.descriptionEn,
      profile,
    };
  }
  const name = (row.author_name ?? "").trim();
  if (!name) return { name: fallbackName, nameEn: fallbackName, credentials: null, credentialsEn: null, profile: null };
  const credentials = (row.author_credentials ?? "").trim() || null;
  return { name, nameEn: name, credentials, credentialsEn: credentials, profile: null };
}

/**
 * An articles row as the public blog API returns it (seo2 review S4): his
 * rows carry the unified name, the owner's description and his page, whatever
 * the row stores; any other row is returned as it is. Pure, never throws.
 */
export function withUnifiedAuthor<T>(row: T): T {
  if (!row || typeof row !== "object") return row;
  const stored = (row as { author_name?: unknown }).author_name;
  const profile = authorProfileFor(typeof stored === "string" ? stored : null);
  if (!profile) return row;
  return { ...row, author_name: profile.nameAr, author_credentials: profile.descriptionAr, author_url: profile.url };
}

/**
 * The «راجعه» line: a reviewer's name, or null. Shown only for a value that
 * is a person's name as typed by the staff — never the team's label («فريق
 * نظامي القانوني», often stored as a markdown link), never markup, an
 * address or a long text, never the writer himself, and never generated.
 */
const TEAM_WORDS = /فريق|نظامي|المنصة|التحرير|هيئة|إدارة|قسم|لجنة|team|nezamy|nzamy|editor|staff/iu;
const NOT_A_NAME = /[[\]()<>*_#`|@:\\{}=+]|https?|www\.|\d|[٠-٩]/iu;

export function reviewerDisplayName(
  raw: string | null | undefined,
  authorName?: string | null,
): string | null {
  if (typeof raw !== "string") return null;
  const v = squeeze(raw);
  if (!v || v.length > 60) return null;
  if (TEAM_WORDS.test(v) || NOT_A_NAME.test(v)) return null;
  const words = v.split(" ").filter((w) => /[\p{L}]/u.test(w));
  if (words.length < 2 || words.length > 7) return null;
  // Letters, spaces, a title's dot or slash, the Arabic comma: nothing else.
  if (!/^[\p{L}\p{M}\s./،'-]+$/u.test(v)) return null;
  if (isAshrafWeehName(v)) return null;
  if (authorName && squeeze(authorName) === v) return null;
  return v;
}
