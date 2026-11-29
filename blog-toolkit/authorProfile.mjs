/**
 * authorProfile.mjs — the blog writer's one byline for seed-blog.mjs (owner
 * decision ٢٦٠, batch seo2 review S4).
 *
 * An article file whose frontmatter `author` is one of his spellings is
 * written with the unified name, the owner's exact description and his page,
 * whatever its `author_credentials` / `author_url` say. Other writers' files
 * keep their own fields.
 *
 * A copy of src/constants/authors.ts (ASHRAF_WEEH, ASHRAF_WEEH_NAME_PATTERN,
 * the Latin spellings): this script runs under plain node, which does not
 * load .ts. src/constants/authors.test.ts checks the two stay alike.
 *
 * Pure: no imports, no I/O.
 */

export const UNIFIED_AUTHOR = Object.freeze({
  author_name: "أ.د. أشرف ويح",
  author_credentials: "محامٍ مصري بدرجة نقض وأستاذ جامعي",
  author_url: "https://nezamy.sa/team/ashraf-weeh",
});

export const AUTHOR_NAME_PATTERN =
  /^(?:(?:الأستاذ\s+الدكتور|أ\s*\.?\s*د|د|أ)\s*[./]?\s*\/?\s*)?[أا]شرف(?:\s+عبد\s*الرازق)?(?:\s+إبراهيم)?\s+ويد?ح$/u;

export const AUTHOR_NAME_LATIN = /^(?:(?:prof|dr)\.?\s+)*ashraf\s+(?:abdelrazek\s+)?(?:ibrahim\s+)?(?:weeh|wih|weih)$/i;

function squeeze(value) {
  return value.replace(/[ـً-ْ]/g, "").replace(/\s+/g, " ").trim();
}

/** True for any of his stored spellings (the same rule as isAshrafWeehName). */
export function isUnifiedAuthorName(name) {
  if (typeof name !== "string") return false;
  const v = squeeze(name);
  return Boolean(v) && (AUTHOR_NAME_PATTERN.test(v) || AUTHOR_NAME_LATIN.test(v));
}

/** The three author fields of a row: his → the unified byline; anyone else's → as given. */
export function authorFields(name, credentials, url) {
  if (isUnifiedAuthorName(name)) return { ...UNIFIED_AUTHOR };
  return { author_name: name || null, author_credentials: credentials || null, author_url: url || null };
}
