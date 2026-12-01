/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sayeghV2.test.ts
 * sayegh-v2 (owner decision 21 Nov 2026): its own registry tool, staff-only until opened.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { AI_TOOLS } from "./tools.ts";

const spec = AI_TOOLS["sayegh-v2"];
const facts = "وقائع القضية ".repeat(10);
const base = { kind: "appeal", client_role: "plaintiff", facts };

test("registry: staff mode, own n8n path, priced like legal-drafter's kinds, legal-drafter untouched", () => {
  assert.equal(spec.defaultMode, "staff");
  assert.equal(spec.n8nPath, "nzamy-ai/legal-drafter-v2");
  assert.equal(spec.consultantBlocked, true);
  assert.equal(spec.price({ kind: "appeal" }, { pages: null }), 800);
  assert.equal(AI_TOOLS["legal-drafter"].n8nPath, "nzamy-ai/legal-drafter");
});

test("input: the full pipeline sends no stages; draft sends stages [] ; defaults to fail on error", () => {
  const full = spec.validateInput({ ...base });
  assert.ok(full.ok);
  if (full.ok) {
    assert.equal(full.input.pipeline, "v2");
    assert.equal(full.input.on_stage_error, "fail");
    assert.ok(!("stages" in full.input));
  }
  const d = spec.validateInput({ ...base, stage: "draft", on_stage_error: "skip" });
  assert.ok(d.ok);
  if (d.ok) assert.deepEqual([d.input.stages, d.input.on_stage_error], [[], "skip"]);
});

test("input: what n8n cannot do is refused, never faked", () => {
  for (const extra of [{ stage: "extraction" }, { stage: "intake" }, { dossier_id: "x" }, { parent_run_id: "x" }, { on_stage_error: "retry" }]) {
    assert.equal(spec.validateInput({ ...base, ...extra }).ok, false, JSON.stringify(extra));
  }
  assert.equal(spec.validateInput({ ...base, facts: "قصير" }).ok, false);
  assert.equal(spec.validateInput({ ...base, kind: "nope" }).ok, false);
  assert.equal(spec.validateInput({ ...base, client_role: "مدعي" }).ok, false);
  assert.equal(spec.validateInput(null).ok, false);
});

const memo = { title: "لائحة", sections: [{ heading: "أ", body: "نص" }, { heading: "ب", body: "نص" }], requests: ["طلب"], cited: [] };

test("output: memo, lawyer report and najiz copy stay separate; unknown fields are dropped", () => {
  const out = spec.validateOutput!({ ...memo, lawyer_notes: { adversary: { verdict: "x" } }, najiz: { text: "ناجز", chars: 4, over_limit: false }, secret: "no" }, {})!;
  assert.deepEqual(out.lawyer_notes, { adversary: { verdict: "x" } });
  // l21: the same filter as legal-drafter (najizOf), which reports markers_kept (default true).
  assert.deepEqual(out.najiz, { text: "ناجز", chars: 4, over_limit: false, markers_kept: true });
  assert.ok(!("secret" in out));
  assert.ok(!JSON.stringify(out.sections).includes("verdict"));
  assert.equal(spec.validateOutput!({ ...memo, sections: [] }, {}), null);
  assert.equal(spec.validateOutput!("x", {}), null);
});

// ── l21 (batch l21, staging/sayegh-v2) ───────────────────────────────────────

test("T14: the owner's prices 200 / 500 / 800 / 1500 by kind, and the admin's setting wins (as legal-drafter)", () => {
  const p = (kind: string, draftPrices?: Record<string, number>) => spec.price({ kind }, { pages: null, ...(draftPrices ? { draftPrices } : {}) });
  assert.deepEqual(
    ["claim", "reply", "rejoinder", "supplementary", "closing", "appeal", "cassation", "petition"].map((k) => p(k)),
    [200, 500, 500, 500, 500, 800, 1500, 1500],
  );
  // NEGATIVE CONTROL: before l21 the price ignored ctx.draftPrices → 800 here.
  assert.equal(p("appeal", { appeal: 900 }), 900);
  assert.equal(p("appeal", { appeal: 900 }), AI_TOOLS["legal-drafter"].price({ kind: "appeal" }, { pages: null, turn: 0, draftPrices: { appeal: 900 } }));
});

test("a drafting tool waits for the verified licence, as legal-drafter (owner س٢١٤)", () => {
  assert.equal(spec.licenceRequired, true);
});

test("T04: the lawyer's report keeps known keys only — no model ids, no prompt source, no English skip reason", () => {
  const out = spec.validateOutput!({
    ...memo,
    lawyer_notes: {
      intake: { brief: "ملخص" },
      adversary: { verdict: "x" },
      engine: { models: ["models/gemini-3.5-flash-lite"], prompts: { draft: "temp" } },
      skipped: [{ stage: "refine", reason: "the refined memo is not a memo" }, { stage: "najiz", reason: "deadline" }, { stage: "system", reason: "x" }],
      secret: "no",
    },
  }, {})!;
  assert.deepEqual(Object.keys(out.lawyer_notes as object).sort(), ["adversary", "intake", "skipped"]);
  assert.deepEqual((out.lawyer_notes as Record<string, unknown>).skipped, [{ stage: "refine", reason: "error" }, { stage: "najiz", reason: "deadline" }]);
  assert.ok(!JSON.stringify(out).includes("gemini"), "no model id reaches the lawyer");
  const huge = spec.validateOutput!({ ...memo, lawyer_notes: { adversary: { verdict: "x".repeat(200_000) } } }, {})!;
  assert.equal(huge.lawyer_notes, undefined, "an oversized report is dropped, the memo stays");
});

test("T04: the Najiz copy goes through the same filter as legal-drafter's (markers_kept kept)", () => {
  const out = spec.validateOutput!({ ...memo, najiz: { text: "ناجز", chars: 4, over_limit: false, markers_kept: false, extra: 1 } }, {})!;
  assert.deepEqual(out.najiz, { text: "ناجز", chars: 4, over_limit: false, markers_kept: false });
});

test("T09: court_ready and blanks are computed from the memo and its Najiz copy; n8n can only make it stricter", () => {
  const clean = spec.validateOutput!({ ...memo }, {})!;
  assert.equal(clean.court_ready, true);
  assert.deepEqual(clean.blanks, []);
  const withBlank = spec.validateOutput!({ ...memo, requests: ["إلزامه بمبلغ [....]"], court_ready: true }, {})!;
  assert.equal(withBlank.court_ready, false, "n8n's true never clears a blank");
  assert.deepEqual(withBlank.blanks, [{ where: "request:1", marker: "blank" }]);
  const inNajiz = spec.validateOutput!({ ...memo, najiz: { text: "نسخة [يحتاج تحقق]" } }, {})!;
  assert.equal(inNajiz.court_ready, false);
  const n8nSaysNo = spec.validateOutput!({ ...memo, court_ready: false }, {})!;
  assert.equal(n8nSaysNo.court_ready, false);
  const cites = spec.validateOutput!({ ...memo, sections: [{ heading: "أ", body: "نص [S1]" }, { heading: "ب", body: "نص" }] }, {})!;
  assert.equal(cites.court_ready, true, "a citation marker is not a blank");
});
