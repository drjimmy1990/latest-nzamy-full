#!/usr/bin/env node
/**
 * scripts/vertex-generate-probe.mjs — ONE tiny generateContent call on Google
 * Cloud Vertex AI with the server's service account (batch l24 «licence»,
 * owner item ١٣). Run it ON THE SERVER, after the deploy and BEFORE adding
 * GEMINI_CHECKS_BACKEND=vertex to .env.local:
 *
 *   cd /www/wwwroot/nzamy/latest-nzamy-full
 *   node --import tsx scripts/vertex-generate-probe.mjs                 # the licence check's request
 *   node --import tsx scripts/vertex-generate-probe.mjs --kind=review   # the review check's request
 *
 * Prints ONE line: the step (login / generateContent), the HTTP status, the
 * model and the location. Never the answer, the token, the key, the project
 * or the account. Exit 0 only on a 2xx answer.
 *
 * Read-only: reads <repo>/.env.local (or --dotenv=<path>) into a private
 * object — never into process.env, never printed — makes one login and one
 * call, writes nothing, touches no database. Costs one tiny model call.
 * The pure half and its tests: src/lib/ai/vertexProbe.ts(.test.ts).
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PROBE_TIMEOUT_MS,
  parseDotEnv,
  parseProbeArgs,
  planVertexProbe,
  probeExitCode,
  probeLine,
  probeRequest,
} from "../src/lib/ai/vertexProbe.ts";
import { geminiGenerateContent } from "../src/lib/ai/geminiChecks.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const args = parseProbeArgs(process.argv.slice(2));
if ("error" in args) {
  console.error(`vertex probe: ${args.error} — use --kind=licence|review [--dotenv=<path>]`);
  process.exit(2);
}
const envPath = args.envFile ? resolve(args.envFile) : join(ROOT, ".env.local");
if (!existsSync(envPath)) {
  console.error("vertex probe: the env file was not found");
  process.exit(2);
}
const env = parseDotEnv(readFileSync(envPath, "utf8"));

const plan = planVertexProbe(env, args.kind);
if (!plan.ok) {
  console.log(plan.line);
  process.exit(1);
}
const result = await geminiGenerateContent({
  backend: plan.backend,
  model: plan.model,
  request: probeRequest(args.kind, plan.model),
  timeoutMs: PROBE_TIMEOUT_MS,
});
console.log(probeLine(result, plan.model, plan.location));
process.exit(probeExitCode(result));
