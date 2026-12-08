/**
 * aiAdminLabels.test.ts — owner note 6 (8 Dec 2026): the admin AI usage page
 * in Arabic — every tool and every run error by name, the two test tools apart.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/aiAdminLabels.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AI_TOOLS } from "./tools.ts";
import { AI_RUN_ERROR_LABELS_AR, adminToolLabelAr, aiRunErrorLabelAr, isTestTool, runPointsLabelAr } from "./aiAdminLabels.ts";

test("every registry tool has an Arabic name on the admin page, and the two drafters are told apart", () => {
  const names = new Set<string>();
  for (const id of Object.keys(AI_TOOLS)) {
    const label = adminToolLabelAr(id);
    assert.match(label, /[؀-ۿ]/, `${id}: an Arabic name`);
    assert.ok(!names.has(label), `${id}: «${label}» is not another tool's name`);
    names.add(label);
  }
  assert.notEqual(adminToolLabelAr("legal-drafter"), adminToolLabelAr("sayegh-v2"));
  assert.equal(adminToolLabelAr("no-such-tool"), "no-such-tool", "an unknown id is shown as it is");
});

test("the two connection-test tools are marked as tests, and nothing else is", () => {
  assert.equal(isTestTool("echo-fast"), true);
  assert.equal(isTestTool("echo-job"), true);
  for (const id of Object.keys(AI_TOOLS)) if (!id.startsWith("echo-")) assert.equal(isTestTool(id), false, id);
  assert.match(adminToolLabelAr("echo-fast"), /اختبار/);
});

test("every error a run can end with reads in Arabic; an unknown code is shown as it is", () => {
  for (const code of ["ungrounded", "model_error", "schema_invalid", "output_truncated", "model_refused", "input_rejected", "download_failed", "no_queries", "no_sources", "timeout", "bad_reply", "output_blocked", "store_failed", "internal"]) {
    assert.match(aiRunErrorLabelAr(code), /[؀-ۿ]/, code);
    assert.ok(AI_RUN_ERROR_LABELS_AR[code], code);
  }
  assert.equal(aiRunErrorLabelAr("brand_new_code"), "brand_new_code");
  assert.equal(aiRunErrorLabelAr(null), "");
  // Every code n8n may report (runCore N8N_ERROR_CODES) has its name.
  const core = readFileSync(join(process.cwd(), "src/lib/ai/runCore.ts"), "utf8");
  const set = core.match(/const N8N_ERROR_CODES[^;]+;/)![0];
  for (const m of set.matchAll(/"([a-z_]+)"/g)) assert.ok(AI_RUN_ERROR_LABELS_AR[m[1]], m[1]);
});

test("a run's points: charged, refunded, free, or not charged — never a bare «— (0)»", () => {
  assert.equal(runPointsLabelAr({ charged: true, charged_points: 200, price_points: 200, refunded_at: null }), "200");
  assert.equal(runPointsLabelAr({ charged: true, charged_points: 200, price_points: 200, refunded_at: "2026-12-08" }), "200 (أُعيدت)");
  assert.equal(runPointsLabelAr({ charged: false, charged_points: 0, price_points: 0, refunded_at: null }), "مجاني (سؤال مجاني أو من رصيد الباقة)");
  assert.equal(runPointsLabelAr({ charged: false, charged_points: 0, price_points: 30, refunded_at: null }), "لم يُخصم (سعرها 30)");
  // prod 2026-12-09: every 0-price run was a later message of a conversation the first message paid for
  assert.equal(runPointsLabelAr({ charged: false, charged_points: 0, price_points: 0, refunded_at: null, conversation_id: "c-1" }), "ضمن سعر المحادثة (رسالة متابعة)");
  assert.equal(runPointsLabelAr({ charged: false, charged_points: 0, price_points: 0, refunded_at: null, conversation_id: null }), "مجاني (سؤال مجاني أو من رصيد الباقة)");
});

test("the page uses the labels, keeps the test tools apart, names the chosen model, and does not guess the charging state", () => {
  const page = readFileSync(join(process.cwd(), "src/app/dashboard/admin/ai-usage/page.tsx"), "utf8");
  assert.doesNotMatch(page, /عبر النموذج \(Claude\)/);
  assert.match(page, /adminToolLabelAr\(/);
  assert.match(page, /aiRunErrorLabelAr\(/);
  assert.match(page, /runPointsLabelAr\(/);
  assert.match(page, /isTestTool\(/);
  assert.match(page, /useState<boolean \| null>\(null\)/, "charging is unknown until the page has read it");
  assert.doesNotMatch(page, /`— \(\$\{r\.price_points\}\)`/);
});
