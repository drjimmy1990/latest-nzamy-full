/**
 * caseMapSide.test.ts — l27 (owner 6 Dec 2026, section ٦): «خريطة القضية» on
 * the company case file. One map component, two stores: a company account's
 * map of its case lives in its own tables (20261228_10), never in the
 * lawyer's row of the same case.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/services/caseMapSide.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CASE_MAP_STORES, caseMapSideFor } from "./caseMapSide.ts";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");

test("a company account works on the company's own map; everyone else on the office map", () => {
  assert.equal(caseMapSideFor("corporate"), "company");
  for (const t of ["lawyer", "firm", "admin", "individual", "", null, undefined]) {
    assert.equal(caseMapSideFor(t), "office", String(t));
  }
});

test("the office store is the lawyer's tables, unchanged; the company store is its own", () => {
  assert.deepEqual(CASE_MAP_STORES.office, { graph: "case_graphs", board: "case_free_boards", open: "case_board_open" });
  assert.deepEqual(CASE_MAP_STORES.company, {
    graph: "business_case_graphs",
    board: "business_case_free_boards",
    open: "business_case_map_open",
  });
});

test("the company tables and rule are the ones 20261228_10 creates", () => {
  const mig = read("supabase/migrations/20261228_10_l27_business_case_map.sql");
  for (const name of Object.values(CASE_MAP_STORES.company)) {
    assert.match(mig, new RegExp(`create (table if not exists|or replace function) public\\.${name}\\b`), name);
  }
});

// ── the two routes the map calls ─────────────────────────────────────────────
const graph = read("src/app/api/v1/lawyer/case-graph/[caseId]/route.ts");
const board = read("src/app/api/v1/lawyer/case-board/[caseId]/route.ts");

test("both routes admit a company account and pick the store from the caller, never from the request", () => {
  for (const [name, src] of [["case-graph", graph], ["case-board", board]] as const) {
    assert.equal((src.match(/assertCaseWorker\(\["corporate"\]\)/g) ?? []).length, 2, `${name}: GET and PUT`);
    assert.doesNotMatch(src, /assertCaseWorker\(\)/, name);
    assert.equal((src.match(/caseMapSideFor\(auth\.userType\)/g) ?? []).length, 2, `${name}: GET and PUT`);
    assert.doesNotMatch(src, /\.from\("(case_graphs|case_free_boards|business_case_graphs|business_case_free_boards)"\)/,
      `${name}: every table name comes from the store`);
    assert.doesNotMatch(src, /createAdminClient|createServiceClient|service_role/, name);
  }
});

test("a company save never touches the lawyer's row: no firm lookup, no owner_user_id, no legacy upsert", () => {
  assert.match(graph, /if \(side === "company"\)/);
  const company = graph.slice(graph.indexOf('if (side === "company")'));
  const branch = company.slice(0, company.indexOf("\n    }\n") + 6);
  assert.doesNotMatch(branch, /firm_members|owner_user_id|upsert\(/);
  assert.match(branch, /created_by: user\.id, updated_by: user\.id/);
});

test("the writes fit the company tables' column grants (update: content + updated_by only; insert names its writer)", () => {
  // case-graph: the update runs for both sides before the company branch
  assert.match(graph, /\.update\(\{ nodes, edges, viewport: vp, updated_by: user\.id \}\)/);
  // case-board: one write path for both sides — compare-and-set update, else insert; never upsert
  assert.match(board, /\.update\(\{ cards, links, updated_by: user\.id \}\)/);
  assert.match(board, /\.insert\(\{ case_request_id: caseId, cards, links, created_by: user\.id, updated_by: user\.id \}\)/);
  assert.doesNotMatch(board, /upsert\(|owner_user_id|firm_id/);
});
