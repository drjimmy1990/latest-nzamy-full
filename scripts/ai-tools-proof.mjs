#!/usr/bin/env node
/**
 * scripts/ai-tools-proof.mjs — run each AI tool once for real, as the staff
 * account, through startRunWith (the path /api/v1/ai/runs uses), and report
 * how each run ended. The proof that the tools work before the owner is asked
 * to test them by hand.
 *
 *   cd /www/wwwroot/nzamy/latest-nzamy-full
 *   node --env-file=.env.local --import tsx scripts/ai-tools-proof.mjs [--tools quick-answer,wargaming]
 *        [--inputs-since 2026-12-04T09:00:00Z] [--wait 600] [--out /tmp/ai-proof]
 *
 * WRITES (live database): one ai_runs row per tool under the staff account
 * (profiles.user_type = 'admin', the only one; a staff run is never charged
 * points), its progress rows, and library_graph.call_log rows from the
 * retrieval. Nothing else. Job tools' results come back through the live
 * site's /api/v1/ai/callback, as for any run.
 *
 * INPUTS: each tool's latest input from the staff account's own ai_runs since
 * --inputs-since (default: the owner's test of 4 Dec 2026), so a run repeats
 * one that failed then. A tool with none is skipped and said so.
 *
 * DIFFERENCES from the website route, all for the staff account: no library
 * gate (staff pass it), no free question / founder credit / plan allowance /
 * licence check (asked for non-staff only), no file, no case, no «اشرح لي»
 * pin check (staff may open every article).
 *
 * LIMITS (learnt 2026-12-05): each tool's daily limit counts for the staff
 * account too (staff runs are free of points, not of the limit; most job tools
 * allow 5 a day, reset at midnight Riyadh), so a refused tool says «بلغت الحد
 * اليومي». And one pass is ~20 Gemini calls in under a minute: a second pass
 * started within the same minute failed with «The service is receiving too
 * many requests from you» (model_error, refunded) for most tools. Leave at
 * least two minutes between passes.
 *
 * OUTPUT: one line per tool and, in --out, <tool>.json: the input, the reply,
 * the stored run, and the raw n8n answer of a fast tool (a job tool's raw
 * answer goes to the callback and is not seen here). The database and n8n
 * come from the environment it runs in; it never prints a key.
 * Exit 0 when every run succeeded, 1 when any failed, 2 on a setup error.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const requireApp = createRequire(join(ROOT, "package.json"));
const load = (rel) => import(pathToFileURL(join(ROOT, rel)).href);

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};

const ALL_TOOLS = [
  "quick-answer",
  "library-assistant",
  "assistant",
  "communicate",
  "legal-opinion-consult",
  "legal-drafter",
  "simple-contract",
  "contract-drafter",
  "wargaming",
  "analyze-strength",
  "contract-negotiator",
];
const TOOLS = opt("tools", ALL_TOOLS.join(",")).split(",").map((t) => t.trim()).filter(Boolean);
const SINCE = opt("inputs-since", "2026-12-04T09:00:00Z");
const WAIT_S = Math.max(30, Math.min(1800, Number(opt("wait", "600")) || 600));
const OUT = opt("out", "/tmp/ai-proof");

const { createClient } = await import(pathToFileURL(requireApp.resolve("@supabase/supabase-js")).href);
const { startRunWith } = await load("src/lib/ai/runCore.ts");
const { callN8n } = await load("src/lib/ai/n8nClient.ts");
const { embedQueryWithin, graphRagEnabled } = await load("src/lib/ai/graphRagSwitch.ts");
const { retrieveLibrary } = await load("src/lib/ai/retrieval.ts");
const { withGraphCallLog } = await load("src/lib/ai/graphCallLog.ts");
const { resolveAiFiles } = await load("src/lib/ai/aiFiles.ts");
const { aiTextFilesConfig, pastedFileUrlFrom } = await load("src/lib/ai/textFilesConfig.ts");
const { progressSink } = await load("src/lib/ai/progressEvents.ts");
const { assistantGuardState } = await load("src/lib/ai/assistantGuard.ts");

const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const site = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
if (!url || !serviceKey || !/^https:\/\//.test(site) || !process.env.N8N_AI_BASE_URL || !process.env.NZAMY_AI_KEY) {
  console.error("[ai-proof] needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, an https NEXT_PUBLIC_SITE_URL, N8N_AI_BASE_URL and NZAMY_AI_KEY (run with --env-file=.env.local).");
  process.exit(2);
}
const unknown = TOOLS.filter((t) => !ALL_TOOLS.includes(t));
if (unknown.length) {
  console.error(`[ai-proof] not a tool this script runs: ${unknown.join(", ")}`);
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

const staff = await admin.from("profiles").select("id, user_type, display_name").eq("user_type", "admin");
if (staff.error || !Array.isArray(staff.data) || staff.data.length !== 1) {
  console.error(`[ai-proof] expected exactly one staff account: ${staff.error ? staff.error.code : `${staff.data?.length ?? 0} found`}`);
  process.exit(2);
}
const actor = {
  userId: staff.data[0].id,
  userType: "admin",
  practiceKind: "advocate",
  displayName: typeof staff.data[0].display_name === "string" ? staff.data[0].display_name : null,
};

const graphOn = graphRagEnabled();
const textFiles = aiTextFilesConfig({
  NZAMY_AI_TEXT_FILES: process.env.NZAMY_AI_TEXT_FILES,
  NZAMY_AI_KEY: process.env.NZAMY_AI_KEY,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
});
const background = [];

/** The raw n8n answer of the tool call itself (not the search writer's), per tool. */
const raw = {};
let current = "";
const deps = {
  callbackUrl: `${site}/api/v1/ai/callback`,
  n8n: async (call) => {
    const outcome = await callN8n({ ...call, baseUrl: process.env.N8N_AI_BASE_URL, key: process.env.NZAMY_AI_KEY });
    const tool = call.body && typeof call.body === "object" ? call.body.tool : "";
    if (tool !== "lib-queries") raw[current] = outcome;
    return outcome;
  },
  libraryAccess: async () => null,
  ...(graphOn ? { embedQuery: (text) => embedQueryWithin(text) } : {}),
  retrieve: (queries, limits, pin, opts) =>
    retrieveLibrary(admin, queries, limits, pin, undefined, graphOn ? withGraphCallLog(opts ?? { useGraph: true }, admin, "ai_run") : undefined),
  resolveFiles: (userId, fileIds, rules) => resolveAiFiles(admin, userId, fileIds, rules, new Date(), textFiles ? { textFiles } : {}),
  ...(textFiles ? { pastedFileUrl: pastedFileUrlFrom(textFiles) } : {}),
  progress: progressSink(admin, (work) => background.push(work)),
  promptGuard: assistantGuardState,
};

const RUN_COLS = "id, tool, status, error_code, error_message, output, citations, source_ids, usage, model, created_at, finished_at";
const startedAt = new Date();
const results = [];

for (const tool of TOOLS) {
  const prior = await admin
    .from("ai_runs")
    .select("input, status, error_code, created_at")
    .eq("user_id", actor.userId)
    .eq("tool", tool)
    .gte("created_at", SINCE)
    .order("created_at", { ascending: false })
    .limit(1);
  const input = prior.data?.[0]?.input;
  if (prior.error || !input || typeof input !== "object") {
    results.push({ tool, skipped: prior.error ? `input read failed: ${prior.error.code}` : `no input since ${SINCE}` });
    console.log(`${tool.padEnd(22)} SKIPPED (${results.at(-1).skipped})`);
    continue;
  }
  current = tool;
  const t0 = Date.now();
  let reply;
  try {
    reply = await startRunWith(admin, deps, actor, { tool, input, idempotencyKey: randomUUID() });
  } catch (err) {
    reply = { status: 0, body: { error: `threw: ${err?.name ?? "error"}: ${String(err?.message ?? "").slice(0, 200)}` } };
  }
  const entry = { tool, input, before: prior.data[0].error_code ?? prior.data[0].status, reply, ms: Date.now() - t0, runId: reply.body?.runId ?? null };
  results.push(entry);
  console.log(`${tool.padEnd(22)} started: HTTP ${reply.status}${reply.body?.code ? ` ${reply.body.code}` : ""} in ${(entry.ms / 1000).toFixed(1)}s`);
}

// Job tools answer 202; their result arrives through the site's callback.
const deadline = Date.now() + WAIT_S * 1000;
for (;;) {
  const ids = results.filter((r) => r.runId).map((r) => r.runId);
  if (!ids.length) break;
  const { data, error } = await admin.from("ai_runs").select(RUN_COLS).in("id", ids);
  if (error) {
    console.error(`[ai-proof] reading the runs failed: ${error.code}`);
    break;
  }
  for (const row of data ?? []) {
    const r = results.find((x) => x.runId === row.id);
    if (r) r.run = row;
  }
  const open = results.filter((r) => r.runId && (!r.run || r.run.status === "running" || r.run.status === "queued"));
  if (!open.length || Date.now() > deadline) break;
  await new Promise((resolve) => setTimeout(resolve, 5000));
}
await Promise.allSettled(background);

console.log("\n=== results ===");
let failed = 0;
for (const r of results) {
  if (r.skipped) {
    console.log(`${r.tool.padEnd(22)} SKIPPED  ${r.skipped}`);
    continue;
  }
  const run = r.run;
  const status = run?.status ?? `no run (HTTP ${r.reply.status})`;
  if (status !== "succeeded") failed++;
  const secs = run?.finished_at ? ((new Date(run.finished_at) - new Date(run.created_at)) / 1000).toFixed(0) : "?";
  const sources = run?.source_ids && typeof run.source_ids === "object" ? Object.keys(run.source_ids).length : 0;
  const cites = Array.isArray(run?.citations) ? run.citations.length : 0;
  const size = run?.output ? JSON.stringify(run.output).length : 0;
  const err = run?.error_code
    ? ` ${run.error_code}: ${String(run.error_message ?? "").slice(0, 160)}`
    : !run && r.reply.body?.error
      ? ` ${String(r.reply.body.error).slice(0, 160)}`
      : "";
  const flag = run?.output && run.output.ungrounded ? " (kept, flagged ungrounded)" : "";
  console.log(`${r.tool.padEnd(22)} ${status.padEnd(10)} ${secs}s  sources ${sources}  citations ${cites}  output ${size} chars  (previous run: ${r.before})${err}${flag}`);
  writeFileSync(join(OUT, `${r.tool}.json`), JSON.stringify({ tool: r.tool, input: r.input, reply: r.reply, run, raw: raw[r.tool] ?? null }, null, 2));
}
console.log(`\nretrieval paths: library_graph.call_log rows since ${startedAt.toISOString()} (read them in psql)`);
console.log(`files: ${OUT}/<tool>.json`);
process.exit(failed ? 1 : 0);
