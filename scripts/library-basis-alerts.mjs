#!/usr/bin/env node
/**
 * scripts/library-basis-alerts.mjs — the owner's «تغيّر السند النظامي بعد صدور
 * الحكم» alerts into library_graph.basis_alerts (batch l21, library delivery
 * 30-Nov-2026 §2.2; migration 20261220_71; pure half:
 * src/lib/library/basisAlertsImport.ts, tested).
 *
 * Reads his graph/alerts_accepted_*.json, keeps the accepted
 * basis_changed_alert rows with his exact wording, and NO date (the reader
 * never shows the instrument's date as an effective date).
 *
 * DRY by default: reads, checks, prints the counts, writes nothing anywhere
 * (and does not read .env.local).
 *
 *   node scripts/library-basis-alerts.mjs --file <alerts.json> [--out <dir>]
 *   node scripts/library-basis-alerts.mjs --file <alerts.json> --apply --confirm-host auth.nezamy.sa
 *
 *   --out        dry run: also write alerts-rows.jsonl + alerts-rejected.tsv
 *   --allow-cloud  allow a *.supabase.co target (the old cloud project)
 *
 * --apply (same guard as library-owner-edges.mjs: --confirm-host must equal the
 * host of NEXT_PUBLIC_SUPABASE_URL in .env.local) loads the rows (500 per
 * call, upsert by edge_id), retires the rows of any older alerts file, and
 * resolves them once (library_basis_alerts_resolve). Writes only
 * library_graph.basis_alerts through service_role functions.
 */
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const emitWarning = process.emitWarning;
process.emitWarning = (warning, ...rest) => {
  if (String(warning).includes("Module type of file")) return;
  return emitWarning.call(process, warning, ...rest);
};
const { readBasisAlerts, buildBasisAlertRows, formatBasisAlertReport } = await import("../src/lib/library/basisAlertsImport.ts");
const { liveWriteDecision } = await import("../src/lib/library/seedOwnerArgs.ts");
const { fetchWithTimeout } = await import("../src/lib/library/fetchWithTimeout.ts");

function quit(code) {
  process.exitCode = code;
  setTimeout(() => process.exit(code), 50);
  return new Promise(() => {});
}

const USAGE = fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(2, 26).map((l) => l.replace(/^ \*\s?/, "")).join("\n");

const VALUE_OPTS = new Set(["file", "out", "confirm-host"]);
const FLAG_OPTS = new Set(["apply", "allow-cloud", "help"]);
const args = {};
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h") { args.help = true; continue; }
    if (!a.startsWith("--")) { console.error(`❌ unexpected value: ${a}\n\n${USAGE}`); await quit(2); }
    const k = a.slice(2);
    if (FLAG_OPTS.has(k)) { args[k] = true; continue; }
    if (!VALUE_OPTS.has(k)) { console.error(`❌ unknown option --${k}\n\n${USAGE}`); await quit(2); }
    const v = argv[++i];
    if (v === undefined || v.startsWith("--")) { console.error(`❌ --${k} needs a value`); await quit(2); }
    args[k] = v;
  }
}
if (args.help) {
  console.log(USAGE);
  await quit(0);
}
if (!args.file) {
  console.error(`❌ --file <his alerts file> is required\n\n${USAGE}`);
  await quit(2);
}
if (args["confirm-host"] && !args.apply) {
  console.error("❌ --confirm-host without --apply: nothing would be written. Add --apply, or drop --confirm-host for a dry run.");
  await quit(2);
}

const filePath = path.resolve(process.cwd(), args.file);
if (!fs.existsSync(filePath)) {
  console.error(`❌ not found: ${filePath}`);
  await quit(2);
}
const raw = fs.readFileSync(filePath);
const sha256 = createHash("sha256").update(raw).digest("hex");
let alerts;
try {
  alerts = readBasisAlerts(raw.toString("utf8"));
} catch (e) {
  console.error(`❌ ${filePath}: ${e.message}`);
  await quit(2);
}
const { rows, rejected, report } = buildBasisAlertRows(alerts);
console.log(`his file: ${filePath}`);
console.log(formatBasisAlertReport(report, sha256));
if (rejected.length) {
  console.log("\nfirst rejected rows:");
  for (const r of rejected.slice(0, 15)) console.log(`  ${r.edge_id}\t${r.reason}`);
}

if (!args.apply) {
  if (args.out) {
    const outDir = path.resolve(process.cwd(), args.out);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, "alerts-rows.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
    fs.writeFileSync(path.join(outDir, "alerts-rejected.tsv"), ["edge_id\treason", ...rejected.map((r) => `${r.edge_id}\t${r.reason}`)].join("\n") + "\n");
    console.log(`\nDRY RUN: wrote ${path.join(outDir, "alerts-rows.jsonl")} and alerts-rejected.tsv — nothing written to any database.`);
  } else {
    console.log("\nDRY RUN: nothing written. Add --apply --confirm-host <host> to load.");
  }
  await quit(0);
}

// ── LIVE ─────────────────────────────────────────────────────────────────────
if (report.refusals.length) {
  console.error("\n❌ --apply refused (above). Nothing was written.");
  await quit(1);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(ROOT, ".env.local");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const m = line.match(/^([^#=\s]+)\s*=\s*(.*)/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
let targetHost;
try {
  targetHost = new URL(SUPABASE_URL).hostname;
} catch {
  console.error("❌ NEXT_PUBLIC_SUPABASE_URL is missing or invalid in .env.local");
  await quit(1);
}
if (!args["allow-cloud"] && (targetHost === "supabase.co" || targetHost.endsWith(".supabase.co"))) {
  console.error(`❌ Refusing cloud host "${targetHost}" (pass --allow-cloud only if you really mean it).`);
  await quit(1);
}
const decision = liveWriteDecision({ apply: true, confirmHost: args["confirm-host"] }, targetHost);
if (!decision.live) {
  console.error(`❌ ${decision.error ?? "not confirmed"}`);
  await quit(2);
}
if (!SERVICE_KEY) {
  console.error("❌ SUPABASE_SERVICE_ROLE_KEY is missing in .env.local (required for --apply)");
  await quit(1);
}
const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: fetchWithTimeout() },
});

console.log(`\nLIVE: loading ${rows.length} alerts into ${targetHost} …`);
for (let i = 0; i < rows.length; i += 500) {
  const batch = rows.slice(i, i + 500);
  const { data, error } = await supabase.rpc("library_basis_alerts_load", { p_rows: batch, p_source_sha256: sha256 });
  if (error || Number(data) !== batch.length) {
    console.error(`❌ batch at ${i}: ${error ? error.message : `stored ${data} of ${batch.length}`}. Stopped; older rows were NOT retired. Re-run the same command.`);
    await quit(1);
  }
}
{
  const { data, error } = await supabase.rpc("library_basis_alerts_retire", { p_source_sha256: sha256 });
  if (error) {
    console.error(`❌ retire: ${error.message}`);
    await quit(1);
  }
  console.log(`rows of older alert files retired: ${data}`);
}
{
  const { data, error } = await supabase.rpc("library_basis_alerts_resolve");
  if (error) {
    console.error(`❌ resolve: ${error.message} (the rows are stored; re-run the same command)`);
    await quit(1);
  }
  console.log(`resolved: ${JSON.stringify(data)}`);
}
await quit(0);
