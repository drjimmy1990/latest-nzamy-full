/**
 * mergedRegulations.ts — the regulations the library shows inside their law's articles
 * (library.article_regulations), as sources for a tool that asks for them (RetrievalLimits.regulations).
 *
 * The library's searches read library.articles only, so a judgment resting on «اللائحة التنفيذية للموارد
 * البشرية في الخدمة المدنية» gave the drafter the law's article 30 and never the regulation's own articles
 * on absence (226, 227), and the memo could not answer the court (Sayegh v2, 20 Dec 2026).
 *
 * Nothing is read unless the question names a regulation. Pure: relative imports only, so `node --test` runs it.
 */
import type { createServiceClient } from "../supabase/server.ts";
import { apiSlug } from "../../utils/apiSlug.ts";
import { stripArticleAuditNotes } from "../library/lawPreambleBlocks.ts";
import { regulationByName, regulationName } from "./citationCheck.ts";
import { citedStatus } from "./citationStatus.ts";
import { articleRefs, lawNames } from "./questionRefs.ts";
import { concepts, coverage, enough } from "./questionSearch.ts";
import type { PackageSource, Retrieved } from "./retrieval.ts";

/** The service-role client (the alias library-column-lock.test.ts recognises). */
type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export interface RegulationItem {
  /** The law's article the item hangs from: what its link opens. */
  article_id: string;
  law_slug: string;
  name: string;
  number: string;
  text: string;
  status: string;
}

/** Regulations read for one question, names tried, and the longest text sent of one item (nine in ten are under 1,500). */
const REGULATIONS_MAX = 2;
const NAMES_MAX = 6;
const ITEM_TEXT_MAX = 3000;

/** The export's marks («####» before a heading, a last «>» and «***») are not the text. */
const clean = (text: unknown): string =>
  stripArticleAuditNotes(text).replace(/^[ \t]*#+[ \t]*/gmu, "").replace(/^[ \t]*(?:>|\*{3,})[ \t]*$/gmu, "").replace(/\n{3,}/g, "\n\n").trim();

type ItemRow = { article_id: string; reg_num: string | null; status: string | null; text: string | null };

/**
 * The items of the regulations a question names: the numbers it names, then the nearest to each of the run's
 * searches in turn, at most `max` in all. A repealed item only when named. A failed read gives none.
 */
export async function regulationItems(
  admin: ServiceClient, question: string, queries: readonly string[], max: number, signal: AbortSignal,
): Promise<RegulationItem[]> {
  const refs = articleRefs(question, 10);
  const names = [...new Set([...refs.map((r) => r.law), ...lawNames(question, NAMES_MAX)])].filter((n) => !/^\s*(?:ال)?نظام(?:\s|$)/u.test(n)).slice(0, NAMES_MAX);
  if (names.length === 0 || max <= 0) return [];
  const found = new Map<string, { ref: string; law_slug: string; numbers: Set<string> }>();
  for (const [i, reg] of (await Promise.all(names.map((n) => regulationByName(admin, n, { signal })))).entries()) {
    if (!reg) continue;
    const key = `${reg.law_slug}|${reg.ref}`;
    if (!found.has(key) && found.size >= REGULATIONS_MAX) continue;
    const entry = found.get(key) ?? { ...reg, numbers: new Set<string>() };
    for (const r of refs) if (r.law === names[i]) entry.numbers.add(String(r.article));
    found.set(key, entry);
  }
  const lists = await Promise.all([...found.values()].map(async ({ ref, law_slug, numbers }) => {
    const { data, error } = await admin.schema("library").from("article_regulations").select("article_id, reg_num, status, text")
      .eq("law_slug", law_slug).eq("ref", ref).eq("is_secondary_display", false)
      .order("sort_key", { ascending: true }).limit(1000).abortSignal(signal);
    if (error) {
      if (!signal.aborted) console.warn("[ai/retrieval] merged regulation", error.code, error.message);
      return { named: [], near: [] };
    }
    const rows = ((data ?? []) as ItemRow[]).map((r) => ({ ...r, body: clean(r.text) })).filter((r) => r.body);
    const item = (r: (typeof rows)[number]): RegulationItem =>
      ({ article_id: r.article_id, law_slug, name: regulationName(ref), number: String(r.reg_num ?? "").trim(), text: r.body, status: String(r.status ?? "") });
    const live = rows.filter((r) => r.status !== "repealed");
    const near = queries.map((q) => {
      const terms = concepts(q);
      return live
        .map((r) => {
          const c = coverage(r.body, terms);
          // The heading says what the article is about; its body may only mention it.
          return { r, words: c.words, score: c.words * 10 + c.near * 8 + coverage(r.body.split("\n", 1)[0], terms).words * 12 };
        })
        .filter((x) => terms.length > 0 && x.words >= enough(terms))
        .sort((a, b) => b.score - a.score)
        .map((x) => item(x.r));
    });
    return { named: rows.filter((r) => numbers.has(String(r.reg_num ?? "").trim())).map(item), near };
  }));
  const out: RegulationItem[] = [];
  const add = (i: RegulationItem | undefined) => {
    if (i && out.length < max && !out.some((x) => x.name === i.name && x.number === i.number && x.text === i.text)) out.push(i);
  };
  for (const l of lists) l.named.forEach(add);
  // The best of every search, then the second best of every search…
  const near = lists.flatMap((l) => l.near);
  for (let n = 0; n < Math.max(0, ...near.map((l) => l.length)) && out.length < max; n++) for (const l of near) add(l[n]);
  return out;
}

/** The items before the search's own sources, each under its regulation's name; the rest keep their order. */
export function withRegulations(found: Retrieved, items: readonly RegulationItem[]): Retrieved {
  if (items.length === 0) return found;
  const sources: PackageSource[] = [];
  const map: Retrieved["map"] = {};
  for (const i of items) {
    const sid = `S${sources.length + 1}`;
    const title = i.number ? `${i.name} — المادة ${i.number}` : i.name;
    const status = citedStatus(i.status);
    sources.push({ sid, kind: "article", title: status === "repealed" ? `${title} (مادة ملغاة)` : title, text: i.text.length > ITEM_TEXT_MAX ? `${i.text.slice(0, ITEM_TEXT_MAX)}…` : i.text });
    map[sid] = { kind: "article", id: i.article_id, title, url: `/laws/${apiSlug(i.law_slug)}#${encodeURIComponent(i.article_id)}`, ...(status ? { status } : {}) };
  }
  for (const s of found.sources) {
    const sid = `S${sources.length + 1}`;
    sources.push({ ...s, sid });
    map[sid] = found.map[s.sid];
  }
  return { sources, map };
}
