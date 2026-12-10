import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aiToolsSaveBlocked } from "./aiToolsSave.ts";

const ok = { toolsLoaded: true, saving: false, loading: false, rows: 12 };

test("R7-1: the tools Save waits for a good read of the stored setting", () => {
  assert.equal(aiToolsSaveBlocked(ok), false);
  assert.equal(aiToolsSaveBlocked({ ...ok, toolsLoaded: false }), true, "a failed or pending read never saves");
  assert.equal(aiToolsSaveBlocked({ ...ok, rows: 0 }), true, "an empty table never writes {} over ai_tools");
  assert.equal(aiToolsSaveBlocked({ ...ok, saving: true }), true);
  assert.equal(aiToolsSaveBlocked({ ...ok, loading: true }), true);
});

test("R7-1 wiring: the route refuses on a failed settings read; both Save buttons and save() use the rule", () => {
  const route = readFileSync(join(process.cwd(), "src/app/api/v1/admin/ai-runs/route.ts"), "utf8");
  assert.match(route, /const \{ data: settings, error: settingsError \} = await admin/);
  assert.match(route, /if \(settingsError\) \{[\s\S]{0,300}status: 503/);
  const page = readFileSync(join(process.cwd(), "src/app/dashboard/admin/ai-usage/page.tsx"), "utf8");
  assert.match(page, /setToolsLoaded\(Array\.isArray\(json\.tools\) && json\.tools\.length > 0\)/);
  const buttons = page.match(/onClick=\{\(\) => save\(tools\)\}/g) ?? [];
  assert.equal(buttons.length, 2);
  const blockedButtons = page.match(/disabled=\{toolsSaveBlocked\} onClick=\{\(\) => save\(tools\)\}/g) ?? [];
  assert.equal(blockedButtons.length, 2, "both «حفظ» buttons are held until the read succeeded");
  assert.match(page, /async function save\(next: ToolRow\[\]\) \{\r?\n\s+if \(aiToolsSaveBlocked\(/);
});
