#!/usr/bin/env node
/**
 * scripts/ai-eval-l26.mjs — l26 Task 1: does the library retrieval give a
 * tool the article a question needs, before and after the text dedupe?
 * READ-ONLY: it calls the retrieval only (the same retrieveLibrary a live run
 * calls). No n8n, no embedding, no model, no write.
 *
 *   node --env-file=.env.local --import tsx scripts/ai-eval-l26.mjs
 *   node --env-file=.env.local --import tsx scripts/ai-eval-l26.mjs --k=6 --path=graph
 *   node --import tsx scripts/ai-eval-l26.mjs --dry        # the questions and their searches; no database
 *
 * The database comes from the environment it runs in (NEXT_PUBLIC_SUPABASE_URL
 * or SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY); it reads no file of keys
 * itself and never prints one.
 *
 * The questions: a fixed list of 10 from docs/graph-rag/gold-set.json — the
 * notice-period question (labor-12 → labour law article 75, the article the
 * owner's 4 Dec run did not get) and 9 others, most on the laws the library
 * holds twice (labour, evidence), where the copies took the places. Each
 * expected article is found on the server as graph-gold does: every law copy,
 * every version, whose text holds the gold phrase.
 *
 * For each question and each path (keyword: the switch off; graph: the graph
 * WITHOUT a vector, so not exactly the live vector path), retrieval runs twice:
 * «before» (textDedupe: false — every copy, the graph's old +2 headroom) and
 * «after» (the l26 dedupe). The searches are the explorer's own word picker
 * (graphExplorerCore deriveLabQueries), not n8n's search writer.
 *
 * Each line also counts the copies sent, before → after: article places whose
 * article repeats one above it, by the dedupe's own key (rowDedupeKey: the
 * article number + the body; the sent ids are read back, read-only). A law
 * sending one article number twice after the dedupe (two versions of one
 * article) is flagged, not failed.
 *
 * PASS: on every path the notice question has article 75 in the top K after
 * the dedupe, and no question's recall@K drops. Exit 0 PASS, 1 FAIL, 2 setup —
 * including article 75 not found on the server (the notice question cannot be
 * scored) and a retrieval that throws (its error code only).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

import { deriveLabQueries } from "../src/lib/ai/graphExplorerCore.ts";
import { expectNumbers, hitRate, idsWithPhrase, meanRecall, parseGoldSet, scoreAnswer } from "../src/lib/ai/graphGoldCore.ts";
import { cleanQueries, retrieveLibrary, rowDedupeKey } from "../src/lib/ai/retrieval.ts";
import { parseArabicArticleNumber } from "../src/lib/library/articleMentions.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The notice-period question: labour law article 75. */
const NOTICE_ID = "labor-12";
/** The fixed list: the notice question, then 9 gold questions (labour and evidence: laws held twice). */
const EVAL_IDS = [NOTICE_ID, "labor-01", "labor-02", "labor-04", "labor-05", "labor-06", "labor-09", "evidence-02", "civil-01", "family-02"];

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const dry = args.includes("--dry");
const K = Math.max(1, Math.min(20, Number(opt("k", "8")) || 8));
const pathArg = opt("path", "both");
const PATHS = pathArg === "both" ? ["keyword", "graph"] : [pathArg];
if (!PATHS.every((p) => p === "keyword" || p === "graph")) {
  console.error("[ai-eval-l26] --path must be keyword, graph or both.");
  process.exit(2);
}
// The tools' usual counts (tools.ts: quick-answer and assistant 8 articles, 4 principles).
const PRINCIPLES = 4;

const gold = parseGoldSet(JSON.parse(readFileSync(join(ROOT, "docs/graph-rag/gold-set.json"), "utf8")));
const items = EVAL_IDS.map((id) => gold.items.find((i) => i.id === id));
const missing = EVAL_IDS.filter((_, n) => !items[n]);
if (missing.length) {
  console.error(`[ai-eval-l26] not in the gold set: ${missing.join(", ")}`);
  process.exit(2);
}
if (items[0].expect[0]?.article !== 75) {
  console.error(`[ai-eval-l26] ${NOTICE_ID} no longer expects article 75; check docs/graph-rag/gold-set.json.`);
  process.exit(2);
}
const searchesOf = (question) => cleanQueries(deriveLabQueries(question, []));

if (dry) {
  console.log(`[ai-eval-l26] --dry: ${items.length} questions, K=${K}; no database.`);
  for (const item of items) {
    const e = item.expect.map((x) => `${x.law_title} ${expectNumbers(x).join("/")}`).join(" + ");
    console.log(`  ${item.id.padEnd(12)} ${item.question}\n               expects ${e} · searches: ${searchesOf(item.question).join(" | ") || "(none)"}`);
  }
  process.exit(0);
}

const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
if (!supabaseUrl || !serviceKey) {
  console.error("[ai-eval-l26] NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY must be set in the environment (e.g. node --env-file=.env.local …).");
  process.exit(2);
}
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

/** A failed read: its code only (never the message, never a key). */
const codeOf = (error) => (error && typeof error.code === "string" && error.code ? error.code : "error");
/** A read of ours that failed: its message is ours (what was read + the code). Anything else prints its code only. */
class ReadError extends Error {}
const said = (err) => (err instanceof ReadError ? err.message : codeOf(err));

/** Every article id an expectation accepts: every law copy and version whose text holds a gold phrase (as graph-gold). */
async function resolveExpect(e) {
  let slugs = [];
  if (e.laws.length) {
    const { data, error } = await admin.schema("library").from("laws").select("slug").in("slug", e.laws);
    if (error) throw new ReadError(`laws by slug: ${codeOf(error)}`);
    slugs = (data ?? []).map((r) => r.slug);
  }
  if (slugs.length === 0 && e.law_title) {
    const { data, error } = await admin.schema("library").from("laws").select("slug").eq("title", e.law_title).limit(5);
    if (error) throw new ReadError(`laws by title: ${codeOf(error)}`);
    slugs = (data ?? []).map((r) => r.slug);
  }
  if (slugs.length === 0) return new Set();
  const { data, error } = await admin
    .schema("library")
    .from("articles")
    .select("id, text, original_text")
    .in("law_slug", slugs)
    .in("number", expectNumbers(e))
    .limit(50);
  if (error) throw new ReadError(`articles: ${codeOf(error)}`);
  return idsWithPhrase(data ?? [], e.must_contain);
}

const articleIdsOf = (out) => Object.values(out.map).filter((s) => s.kind === "article").map((s) => s.id);

/**
 * The copies a run sent, by the dedupe's own key: the sent articles read back
 * by id (a graph hit's key is its row's — graphBuilder.test pins the round
 * trip), `copies` = places whose key repeats one above (no body: never a
 * copy), `sameNumber` = a law sending one article number more than once.
 */
async function copiesIn(out) {
  const ids = articleIdsOf(out);
  if (ids.length === 0) return { copies: 0, sameNumber: [] };
  const { data, error } = await admin
    .schema("library")
    .from("articles")
    .select("id, law_slug, number, number_text, text, original_text")
    .in("id", ids);
  if (error) throw new ReadError(`sent articles: ${codeOf(error)}`);
  const byId = new Map((data ?? []).map((r) => [r.id, r]));
  const keys = new Set();
  const numbers = new Map();
  let copies = 0;
  for (const id of ids) {
    const row = byId.get(id);
    const key = row ? rowDedupeKey(row) : "";
    if (key && keys.has(key)) copies++;
    if (key) keys.add(key);
    const num = row ? (parseArabicArticleNumber(row.number) ?? parseArabicArticleNumber(row.number_text)) : null;
    if (row && num !== null) {
      const at = `${row.law_slug} ${num}`;
      numbers.set(at, (numbers.get(at) ?? 0) + 1);
    }
  }
  return { copies, sameNumber: [...numbers].filter(([, n]) => n > 1).map(([at]) => at) };
}
const mark = (score) => score.ranks.map((x) => (x === null ? "✗" : `#${x}`)).join(",");
const pct = (x) => (x === null ? "—" : x.toFixed(2));

console.log(
  `[ai-eval-l26] ${items.length} questions · K=${K} · paths: ${PATHS.join(", ")}${PATHS.includes("graph") ? " (graph without a vector)" : ""} · searches: the explorer's word picker (no n8n, no AI call)`,
);

const rows = [];
const unresolved = [];
const flags = [];
/** Why the notice question cannot be scored (article 75 not found on the server, or its read failed); null when it can. */
let noticeUnscored = null;
for (const item of items) {
  let resolved;
  try {
    resolved = await Promise.all(item.expect.map(resolveExpect));
  } catch (err) {
    console.log(`  ${item.id.padEnd(12)} skipped: ${said(err)}`);
    if (item.id === NOTICE_ID) noticeUnscored = `its expected article could not be read (${said(err)})`;
    continue;
  }
  resolved.forEach((ids, n) => {
    if (ids.size === 0) unresolved.push(`${item.id} (${item.expect[n].law_title} ${item.expect[n].article})`);
  });
  if (item.id === NOTICE_ID && resolved.every((ids) => ids.size === 0)) {
    noticeUnscored = "article 75 holding its gold phrase was not found on the server";
  }
  const queries = searchesOf(item.question);
  const limits = { laws: K, principles: PRINCIPLES };
  const pin = { question: item.question };
  const line = [];
  for (const path of PATHS) {
    const run = async (textDedupe) => {
      let trace = null;
      let out;
      try {
        out = await retrieveLibrary(admin, queries, limits, pin, undefined, {
          ...(path === "graph" ? { useGraph: true, queryEmbedding: null } : {}),
          textDedupe,
          onTrace: (t) => (trace = t),
        });
      } catch (err) {
        // Its code only: never the message, a stack or the environment.
        console.error(`[ai-eval-l26] the retrieval threw (${item.id}, ${path}): ${codeOf(err)}`);
        process.exit(2);
      }
      let sent;
      try {
        sent = await copiesIn(out);
      } catch (err) {
        console.error(`[ai-eval-l26] ${item.id}, ${path}: ${said(err)}`);
        process.exit(2);
      }
      return { out, sent, score: scoreAnswer(articleIdsOf(out), resolved, K), answered: trace?.path ?? path, miss: trace?.graphMiss ?? null };
    };
    const before = await run(false);
    const after = await run(true);
    rows.push({ id: item.id, path, before: before.score, after: after.score });
    const via = path === "graph" && after.answered !== "graph" ? ` [keyword: graph ${after.miss ?? "miss"}]` : "";
    const twice = after.sent.sameNumber.length ? ` ⚑ one number twice: ${after.sent.sameNumber.join(", ")}` : "";
    if (twice) flags.push(`${item.id} ${path}${after.answered !== path ? ` (answered by ${after.answered})` : ""}: ${after.sent.sameNumber.join(", ")}`);
    line.push(`${path} ${mark(before.score)}→${mark(after.score)} (copies sent ${before.sent.copies}→${after.sent.copies})${via}${twice}`);
  }
  console.log(`  ${item.id.padEnd(12)} ${line.join(" · ")}${item.id === NOTICE_ID ? "  ← notice, article 75" : ""}`);
}

console.log("");
const failures = [];
for (const path of PATHS) {
  const mine = rows.filter((r) => r.path === path);
  console.log(
    `  ${path.padEnd(8)} recall@${K} ${pct(meanRecall(mine.map((r) => r.before)))} → ${pct(meanRecall(mine.map((r) => r.after)))} · hit@${K} ${pct(hitRate(mine.map((r) => r.before)))} → ${pct(hitRate(mine.map((r) => r.after)))}`,
  );
  const notice = mine.find((r) => r.id === NOTICE_ID);
  if (!noticeUnscored && (!notice || notice.after.found === 0)) failures.push(`${path}: the notice question did not retrieve article 75 in the top ${K}`);
  for (const r of mine) {
    if (r.before.recall !== null && r.after.recall !== null && r.after.recall < r.before.recall) {
      failures.push(`${path}: ${r.id} recall dropped ${pct(r.before.recall)} → ${pct(r.after.recall)}`);
    }
  }
}
if (unresolved.length) console.log(`\n  not found on the server (not scored): ${unresolved.join(", ")}`);
if (flags.length) console.log(`\n  flagged (not a failure): a law sent one article number twice after the dedupe — two versions of one article?\n  - ${flags.join("\n  - ")}`);
if (failures.length) {
  console.log(`\nFAIL\n  - ${failures.join("\n  - ")}`);
  if (noticeUnscored) console.log(`  (and the notice question was not scored: ${noticeUnscored})`);
  process.exit(1);
}
if (noticeUnscored) {
  const others = rows.some((r) => r.id !== NOTICE_ID) ? "no recall drop on the questions scored" : "no question was scored";
  console.log(`\nNOT SCORED: the notice question cannot be checked — ${noticeUnscored}; ${others}.`);
  process.exit(2);
}
console.log("\nPASS: article 75 retrieved for the notice question, and no recall drop.");
process.exit(0);
