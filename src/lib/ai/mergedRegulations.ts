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
import { itemsCited, regulationByName, regulationName } from "./citationCheck.ts";
import { citedStatus } from "./citationStatus.ts";
import { articleRefs, lawNames, type ArticleRef } from "./questionRefs.ts";
import { BYLAW_HEADING } from "./graphRouting.ts";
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

/** The longest bylaw text sent under one law article, and the wait for it. */
export const BYLAW_TEXT_MAX = 1500;
const BYLAW_READ_MS = 1500;

/** The fold's label when what is under it is not the text in force: an earlier version, a repealed one, a translation. */
const PAST_LABEL = /السابق|تاريخي|ملغا|English text/u;

/**
 * A bylaw item's text without its folded earlier versions («<details> 📜 الإصدارات السابقة»): some 800 items of
 * status «active» carry them, and 81 are nothing else. A folded guide or table stays, its tags do not.
 */
export function dropPastVersions(text: string): string {
  if (!/<\/?details/i.test(text)) return text;
  return text
    .replace(/<details\b[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?(?:<\/details>|$)/giu, (block, label: string) => (PAST_LABEL.test(label) ? "" : block))
    .replace(/<\/?(?:details|summary)\b[^>]*>/giu, "");
}

/** The export's marks («####» before a heading, a last «>» and «***») are not the text. */
const clean = (text: unknown, withPast = false): string =>
  (withPast ? stripArticleAuditNotes(text) : dropPastVersions(stripArticleAuditNotes(text))).replace(/^[ \t]*#+[ \t]*/gmu, "").replace(/^[ \t]*(?:>|\*{3,})[ \t]*$/gmu, "").replace(/\n{3,}/g, "\n\n").trim();

type ItemRow = { article_id: string; reg_num: string | null; status: string | null; text: string | null; ref?: string | null };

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
  const found = new Map<string, { ref: string; law_slug: string; asked: ArticleRef[] }>();
  for (const [i, reg] of (await Promise.all(names.map((n) => regulationByName(admin, n, { signal })))).entries()) {
    if (!reg) continue;
    const key = `${reg.law_slug}|${reg.ref}`;
    if (!found.has(key) && found.size >= REGULATIONS_MAX) continue;
    const entry = found.get(key) ?? { ...reg, asked: [] };
    for (const r of refs) if (r.law === names[i]) entry.asked.push(r);
    found.set(key, entry);
  }
  const lists = await Promise.all([...found.values()].map(async ({ ref, law_slug, asked }) => {
    const { data, error } = await admin.schema("library").from("article_regulations").select("article_id, reg_num, status, text")
      .eq("law_slug", law_slug).eq("ref", ref).eq("is_secondary_display", false)
      .order("sort_key", { ascending: true }).limit(1000).abortSignal(signal);
    if (error) {
      if (!signal.aborted) console.warn("[ai/retrieval] merged regulation", error.code, error.message);
      return { named: [], near: [] };
    }
    const rows = ((data ?? []) as ItemRow[]).map((r) => ({ ...r, body: clean(r.text, r.status === "repealed") })).filter((r) => r.body);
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
    const numbered = rows.map((r) => ({ r, number: String(r.reg_num ?? "").trim() }));
    const named = new Set(asked.flatMap((c) => itemsCited(numbered, c)).map((x) => x.r));
    return { named: rows.filter((r) => named.has(r)).map(item), near };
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

/** «**اللائحة التنفيذية:**» at the head of an item: the part's own line names the regulation in full. */
const OWN_NAME_LINE = /^\*\*\s*(?:ال)?(?:لائح|لوائح)[^*\n]*\*\*:?[ \t]*\n+/u;
const AMENDMENT_HEADING = "«ملخص التعديل»:";

/**
 * Each law article with the bylaw's articles the library keeps under it (owner v11, GRAPH-03): the keyword
 * search and a named article brought the law's text alone, and the graph's text was cut where the bylaw began.
 * One read for all the articles; its answer takes the place of the part the graph fused, which names no
 * regulation in a third of them and carries folded earlier versions. The items nearest to the question fill the
 * room, in the bylaw's order, each run of them under its regulation's name: one law can have several. Items
 * already sent as their own sources (`own`) are not repeated, a repealed one is not sent, and a failed read
 * changes nothing.
 */
export async function withBylaws(
  admin: ServiceClient, found: Retrieved, question: string, signal: AbortSignal, own: readonly RegulationItem[] = [],
): Promise<Retrieved> {
  const ids = [...new Set(found.sources.filter((s) => s.kind === "article").map((s) => found.map[s.sid]?.id).filter(Boolean))];
  if (ids.length === 0) return found;
  let rows: ItemRow[] = [];
  try {
    const { data, error } = await admin.schema("library").from("article_regulations").select("article_id, reg_num, status, text, ref")
      .in("article_id", ids).eq("is_secondary_display", false)
      .order("sort_key", { ascending: true }).limit(500).abortSignal(AbortSignal.any([signal, AbortSignal.timeout(BYLAW_READ_MS)]));
    if (error) throw new Error(`${error.code} ${error.message}`);
    rows = (data ?? []) as ItemRow[];
  } catch (e) {
    if (!signal.aborted) console.warn("[ai/retrieval] bylaw articles", e instanceof Error ? e.message : e);
    return found;
  }
  if (rows.length === 0) return found;
  const terms = concepts(question);
  const pinned = clean(found.sources.find((s) => s.pinned)?.text);
  const score = (text: string) => { const c = coverage(text, terms); return c.words * 10 + c.near * 8; };
  const parts = new Map<string, string>();
  for (const id of ids) {
    const mine = rows.filter((r) => r.article_id === id);
    if (mine.length === 0) continue;
    const items = mine
      .filter((r) => r.status !== "repealed")
      .map((r, n) => ({ n, name: regulationName(String(r.ref ?? "")), text: clean(r.text) }))
      // The item a reader pressed «اشرح لي» on already stands first in its article's text (pinnedArticle).
      .filter((i) => i.text && !own.some((o) => o.article_id === id && o.text === i.text) && !pinned.includes(i.text.slice(0, 80)))
      .map((i) => ({ ...i, text: i.text.replace(OWN_NAME_LINE, "") }));
    const kept: typeof items = [];
    let room = BYLAW_TEXT_MAX;
    for (const i of [...items].sort((a, b) => score(b.text) - score(a.text) || a.n - b.n)) {
      if (room < 200 && kept.length > 0) break;
      kept.push(i.text.length > room ? { ...i, text: `${i.text.slice(0, room - 1)}…` } : i);
      room -= i.text.length + 1;
    }
    kept.sort((a, b) => a.n - b.n);
    parts.set(id, kept.map((i, k) => (i.name === kept[k - 1]?.name ? i.text : `من ${i.name}:\n${i.text}`)).join("\n"));
  }
  return {
    map: found.map,
    sources: found.sources.map((s) => {
      const part = s.kind === "article" ? parts.get(found.map[s.sid]?.id ?? "") : undefined;
      if (part === undefined) return s;
      const [law, fused = ""] = s.text.split(BYLAW_HEADING);
      const amended = fused.indexOf(AMENDMENT_HEADING);
      return { ...s, text: [law.trimEnd(), part && `${BYLAW_HEADING}\n${part}`, amended >= 0 && fused.slice(amended)].filter(Boolean).join("\n\n") };
    }),
  };
}
