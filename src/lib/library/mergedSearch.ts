import { apiSlug } from "../../utils/apiSlug.ts";
import { normalizeSearch, normalizeTitle } from "../../utils/normalizeArabic.ts";
import { regulationNameOf } from "./regulationName.ts";

export function mergedReaderHref(slug: string, name: string): string {
  return `/laws/${apiSlug(slug)}?viewMode=regulation&regulation=${encodeURIComponent(name)}`;
}

type Option = { kind: string; key: string; label: string };

/**
 * A title without what differs between the two places one document is named in
 * (the owner's list and the stored rows): «لعام 1445هـ», and a bracket that
 * carries a number — a decree, a date, an edition's year.
 */
export function mergedTitleCore(name: string): string {
  return normalizeTitle(name.replace(/\([^()]*\p{N}[^()]*\)/gu, " ").replace(/(^|\s)لعام\s+\p{N}+\s*(?:هـ?|م)?(?=\s|$|[^\p{L}\p{N}])/gu, " "));
}

const bareWord = (w: string) => w.replace(/^(?:وال|بال|لل|ال|ل|و|ب)(?=\p{L}{2})/u, "");

/**
 * «اللائحة التنفيذية لنظام الغذاء» is the document «اللائحة التنفيذية» of
 * «نظام الغذاء»: the longer name starts with the stored one, and every word
 * after it is in the parent law's own title. Both names normalised.
 */
export function namedWithParent(longer: string, stored: string, parentTitle: string): boolean {
  if (!stored || !longer.startsWith(stored + " ")) return false;
  const parent = new Set(normalizeTitle(parentTitle).split(" ").flatMap((w) => [w, bareWord(w)]));
  return longer.slice(stored.length + 1).split(" ").every((w) => parent.has(w) || parent.has(bareWord(w)));
}

/**
 * The option a merged document's name opens; null when none, or when more than
 * one could be meant: never a partial title, a sibling or a linked document.
 * Owner v9 (16 Dec 2026, OWN16-21): the name may differ from the stored one in
 * a year, a decree or the parent law's name. `part`: the law stores this
 * regulation article by article («المادة الأولى من …»), so the option is its
 * first article and not the whole of it.
 */
export function mergedSelection(name: string, options: readonly Option[], parentTitle = ""): (Option & { part?: true }) | null {
  const own = options.filter((o) => o.kind !== "linked");
  const matching = (same: (value: string) => boolean) => own.filter((o) => [o.label, o.key].some(same));
  const bracketless = (value: string) => normalizeTitle(value.replace(/\([^()]*\)/g, " "));
  for (const fold of [normalizeSearch, mergedTitleCore, bracketless]) {
    const title = fold(name);
    if (!title) return null;
    const matches = matching((value) => fold(value) === title);
    if (matches.length > 0) return matches.length === 1 ? matches[0] : null;
  }
  const title = mergedTitleCore(name);
  const regulation = (value: string) => mergedTitleCore(regulationNameOf(value));
  const matches = matching((value) => {
    const stored = regulation(value);
    return stored === title || namedWithParent(title, stored, parentTitle);
  });
  if (matches.length === 0) return null;
  const isPart = (o: Option) => regulation(o.label) !== mergedTitleCore(o.label);
  const first = matches.find((o) => o.kind === "merged") ?? matches[0];
  if (!isPart(first)) return matches.length === 1 ? first : null;
  return matches.every((o) => isPart(o) && regulation(o.label) === regulation(first.label)) ? { ...first, part: true } : null;
}
