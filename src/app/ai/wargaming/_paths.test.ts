/**
 * l28 Track M item C (owner ٩): «محلل قوة الموقف» joins «المحاكي الشامل للقضايا».
 *
 * /ai/wargaming has two paths at the top: «تقييم قوة الموقف السريع» runs
 * `analyze-strength` (its own form and report, 75 points) and «محاكاة الخصم
 * والمحكمة الشاملة» runs `wargaming` (75 for one target, 150 for two or more).
 * /ai/analyze-strength is a 308 to /ai/wargaming?path=strength
 * (proxyRedirects.test.ts, "l28"); /ai/memo-studio re-exports the page, so the
 * same `?path=` works there.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/wargaming/_paths.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { SIMULATOR_TITLE_AR, SIM_PATHS, simPathFor, simPathHref, simPathPrices } from "./_paths.ts";
import { AI_TOOLS } from "../../../lib/ai/tools.ts";

const AI = join(process.cwd(), "src", "app", "ai");
const read = (rel: string) => readFileSync(join(AI, rel), "utf8");

test("two paths, in the owner's words and order, each on its own tool id", () => {
  assert.equal(SIMULATOR_TITLE_AR, "المحاكي الشامل للقضايا");
  assert.deepEqual(
    SIM_PATHS.map((p) => [p.id, p.label, p.tool]),
    [
      ["strength", "تقييم قوة الموقف السريع", "analyze-strength"],
      ["full", "محاكاة الخصم والمحكمة الشاملة", "wargaming"],
    ],
  );
});

test("?path=strength opens the strength path; anything else the full simulation (the page as it was)", () => {
  assert.equal(simPathFor("strength"), "strength");
  assert.equal(simPathFor("full"), "full");
  assert.equal(simPathFor(null), "full");
  assert.equal(simPathFor("junk"), "full");
  assert.equal(simPathHref("/ai/wargaming", "strength"), "/ai/wargaming?path=strength");
  assert.equal(simPathHref("/ai/memo-studio", "full"), "/ai/memo-studio?path=full", "memo-studio keeps its own address");
});

test("the prices come from the functions the server charges with: 75; 150 for two or more targets, 75 for one", () => {
  // Ruling: the owner's «١٥٠» is the simulation with two or more targets.
  const p = simPathPrices();
  assert.equal(p.strength, AI_TOOLS["analyze-strength"].price({}, { pages: null } as never));
  assert.equal(p.strength, 75);
  assert.equal(p.full, AI_TOOLS.wargaming.price({ targets: ["opponent", "court"] }, { pages: null } as never));
  assert.equal(p.full, 150);
  assert.equal(p.fullOneTarget, AI_TOOLS.wargaming.price({ targets: ["opponent"] }, { pages: null } as never));
  assert.equal(p.fullOneTarget, 75);
});

// Changed on purpose in l28 fix round 1 (item 11, owner ٩ «إمدادهما بالجراف والمكتبة»):
// the strength path is supplied the library and the graph, optionally (optionalRetrieval.test.ts).
// Changed on purpose by SIM-2 (owner 20 Dec 2026, A-G4): the full simulation reads the library the same way.
test("retrieval: both simulator paths have the library and the graph as an optional help", () => {
  assert.equal(AI_TOOLS["analyze-strength"].retrieval?.optional, true);
  assert.deepEqual(AI_TOOLS.wargaming.retrieval, AI_TOOLS["analyze-strength"].retrieval);
});

test("the page reads ?path under Suspense inside the Art. 18 lock, keeps its address, and mounts both tools", () => {
  const page = read("wargaming/page.tsx");
  assert.ok(page.includes("useSearchParams()"));
  assert.ok(page.includes("usePathname()"), "memo-studio's address is kept when the path changes");
  assert.ok(page.includes('simPathFor(params.get("path"))'));
  assert.ok(page.includes("{SIMULATOR_TITLE_AR}"));
  const gate = page.indexOf("<ConsultantGate>");
  const suspense = page.indexOf("<Suspense");
  assert.ok(gate > 0 && suspense > gate, "both paths sit inside ConsultantGate (both tools are consultantBlocked)");
  assert.ok(page.includes("<StrengthPath />"));
  assert.ok(page.includes("<AIWargamingPage />"));
  assert.ok(page.includes('useToolDraft("analyze-strength"'), "back from a top-up, a strength draft reopens its path");
  assert.ok(page.includes('useToolDraft("wargaming"'));
  // The tab prices wait for tool-status, as each tool's own price line does.
  assert.ok(page.includes('const strengthUsable = useToolUsable("analyze-strength");'));
  assert.ok(page.includes('const fullUsable = useToolUsable("wargaming");'));
  assert.equal(read("memo-studio/page.tsx").includes('export { default } from "@/app/ai/wargaming/page";'), true);
});

test("the strength path is the old page's body, with its own gate, form, report and draft", () => {
  const strength = read("wargaming/_StrengthPath.tsx");
  assert.ok(strength.includes("export function StrengthPath()"));
  assert.ok(strength.includes('useToolDraft("analyze-strength"'));
  assert.ok(strength.includes('"analyze-strength",'), "it starts analyze-strength");
  assert.ok(strength.includes("<StrengthUsableGate"));
  assert.ok(strength.includes('toolLabel={aiToolLabelAr("analyze-strength")}'));
  assert.ok(strength.includes('href="/login?from=%2Fai%2Fwargaming%3Fpath%3Dstrength"'));
  assert.equal(existsSync(join(AI, "analyze-strength")), false, "the old page is gone");
});
