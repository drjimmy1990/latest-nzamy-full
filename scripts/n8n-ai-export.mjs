#!/usr/bin/env node
/**
 * n8n-ai-export.mjs — writes one importable file per AI tool workflow,
 * n8n/ai/<tool>.json, from n8n/ai/workflows.mjs (the single source), and the
 * Sayegh v2 staging workflow, n8n/ai/legal-drafter-v2.json, from
 * n8n/ai/legalDrafterV2.mjs, and its stage-by-stage twin, legal-drafter-stages.json, from
 * n8n/ai/legalDrafterStages.mjs, and the memo review's, brief-check-stages.json, from
 * n8n/ai/briefCheckStages.mjs, and the negotiation's, contract-negotiator-rounds.json, from
 * n8n/ai/contractNegotiatorRounds.mjs. Import in n8n: Workflows → Import from File, then
 * re-select the credentials.
 *
 *   node scripts/n8n-ai-export.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AI_WORKFLOWS, ECHO_WORKFLOWS, toEchoWorkflow, toWorkflow } from "../n8n/ai/workflows.mjs";
import { toLegalDrafterV2Workflow } from "../n8n/ai/legalDrafterV2.mjs";
import { toLegalDrafterStagesWorkflow } from "../n8n/ai/legalDrafterStages.mjs";
import { toBriefCheckStagesWorkflow } from "../n8n/ai/briefCheckStages.mjs";
import { toNegotiatorRoundsWorkflow } from "../n8n/ai/contractNegotiatorRounds.mjs";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "n8n", "ai");
for (const def of AI_WORKFLOWS) {
  const file = path.join(dir, `${def.tool}.json`);
  fs.writeFileSync(file, `${JSON.stringify(toWorkflow(def), null, 2)}\n`);
  console.log("wrote", path.relative(process.cwd(), file));
}

// 8 Dec 2026: the admin page's connection test (echo-fast / echo-job).
for (const def of ECHO_WORKFLOWS) {
  const file = path.join(dir, `${def.tool}.json`);
  fs.writeFileSync(file, `${JSON.stringify(toEchoWorkflow(def), null, 2)}\n`);
  console.log("wrote", path.relative(process.cwd(), file));
}

// Sayegh v2 (staging) and the tools done stage by stage: kept out of AI_WORKFLOWS, which mirrors the app's tool registry.
for (const [name, workflow] of [["legal-drafter-v2", toLegalDrafterV2Workflow()], ["legal-drafter-stages", toLegalDrafterStagesWorkflow()], ["brief-check-stages", toBriefCheckStagesWorkflow()], ["contract-negotiator-rounds", toNegotiatorRoundsWorkflow()]]) {
  const file = path.join(dir, `${name}.json`);
  fs.writeFileSync(file, `${JSON.stringify(workflow, null, 2)}\n`);
  console.log("wrote", path.relative(process.cwd(), file));
}
