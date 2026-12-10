/**
 * _settingsRead.test.ts — a settings card saves only after the stored values
 * were read (profile audit 2026-12-10, F-14 and the LibraryLocksPanel piece of
 * F-22).
 * Run with:
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/admin/settings/_settingsRead.test.ts
 *
 * The cards used to treat a refused or failed GET as "loaded, nothing stored":
 * the defaults stayed on screen as if stored, and Save wrote them over the
 * real values (the licence card wrote empty strings).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { adminSettingsFrom, canSaveSettings, readAdminSettings } from "./_settingsRead.ts";

test("a 2xx with a data object is a read; everything else is a failure", () => {
  assert.deepEqual(adminSettingsFrom(true, { data: { a: 1 } }), { ok: true, data: { a: 1 } });
  assert.deepEqual(adminSettingsFrom(true, { data: {} }), { ok: true, data: {} });
  assert.deepEqual(adminSettingsFrom(false, { data: { a: 1 } }), { ok: false }, "a 403/500/503 is not a read");
  assert.deepEqual(adminSettingsFrom(true, null), { ok: false });
  assert.deepEqual(adminSettingsFrom(true, { error: "x" }), { ok: false }, "an error body is not an empty store");
  assert.deepEqual(adminSettingsFrom(true, { data: [] }), { ok: false });
});

test("readAdminSettings never throws", async () => {
  const ok = await readAdminSettings(async () => ({ ok: true, json: async () => ({ data: { k: "v" } }) }));
  assert.deepEqual(ok, { ok: true, data: { k: "v" } });
  const refused = await readAdminSettings(async () => ({ ok: false, json: async () => ({ error: "غير مصرح" }) }));
  assert.deepEqual(refused, { ok: false });
  const badJson = await readAdminSettings(async () => ({ ok: true, json: async () => { throw new Error("html"); } }));
  assert.deepEqual(badJson, { ok: false });
  const offline = await readAdminSettings(async () => { throw new Error("offline"); });
  assert.deepEqual(offline, { ok: false });
});

test("Save is offered only once the stored values were read", () => {
  assert.equal(canSaveSettings("ready"), true);
  assert.equal(canSaveSettings("loading"), false);
  assert.equal(canSaveSettings("failed"), false);
});

// ── the cards ────────────────────────────────────────────────────────────────
const ADMIN = join(import.meta.dirname, "..");
const CARDS = [
  "founder/FounderInvitesSettings.tsx",
  "settings/_components/DrafterRevisionsCard.tsx",
  "settings/_components/FirmRulesCard.tsx",
  "settings/_components/PaymentRulesCard.tsx",
  "settings/_components/PlatformLicenceCard.tsx",
  "settings/_components/SimpleContractPriceCard.tsx",
  "settings/_draft-and-ai-history.tsx",
  "settings/_library-public-guard.tsx",
  "settings/_library-reader-display.tsx",
  "settings/_library-rules.tsx",
];

for (const rel of CARDS) {
  test(`${rel}: reads through readAdminSettings, says a failed read, and saves only after a read`, () => {
    const src = readFileSync(join(ADMIN, rel), "utf8");
    assert.match(src, /readAdminSettings\(\)/, "the shared read (a non-2xx is a failure)");
    assert.doesNotMatch(src, /fetch\("\/api\/v1\/admin\/settings"(, \{ cache: "no-store" \})?\)\s*\.then/, "no ad-hoc GET that turns a refusal into defaults");
    assert.doesNotMatch(src, /the defaults stay on screen/);
    assert.match(src, /<SettingsLoadFailed /, "a failed read is said on screen, with a retry");
    assert.match(src, /!canSaveSettings\(load\)/, "Save is disabled until the read succeeded");
  });
}

test("LibraryLocksPanel: the reader caps are not shown as live before they are read (F-22)", () => {
  const src = readFileSync(join(ADMIN, "security/LibraryLocksPanel.tsx"), "utf8");
  assert.doesNotMatch(src, /useState<MonitorSettings>\(\{ \.\.\.MONITOR_SETTINGS_DEFAULTS \}\)/);
  assert.match(src, /useState<MonitorSettings \| null>\(null\)/);
  assert.match(src, /تعذّر قراءة الحدود الحالية/);
});
