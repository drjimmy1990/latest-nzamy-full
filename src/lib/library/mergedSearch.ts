import { apiSlug } from "../../utils/apiSlug.ts";
import { normalizeSearch } from "../../utils/normalizeArabic.ts";

export function mergedReaderHref(slug: string, name: string): string {
  return `/laws/${apiSlug(slug)}?viewMode=regulation&regulation=${encodeURIComponent(name)}`;
}

type Option = { kind: string; key: string; label: string };

/** Never resolve a partial title to a sibling or a linked document. */
export function mergedSelection(name: string, options: readonly Option[]): Option | null {
  const title = normalizeSearch(name);
  if (!title) return null;
  const matches = options.filter(o => o.kind !== "linked" &&
    [o.label, o.key].some(value => normalizeSearch(value) === title));
  return matches.length === 1 ? matches[0] : null;
}
