/**
 * Batch seo1 (perf): icons looked up by name come from explicit maps, never
 * from the whole icon package.
 *
 * `import * as X from "@phosphor-icons/react"` plus `X[name]` keeps every
 * icon of the package (all weights) in the bundle of every page that imports
 * the file. The navbar is on every page; the taxonomy icons are on the
 * consultation booking and the library tabs.
 *
 *   1. every icon name navigation.navbar.ts gives a nav item is in NAV_ICONS;
 *   2. every iconName LEGAL_TAXONOMY gives a category is in TAXONOMY_ICONS;
 *   3. an unknown name gets the fallback icon (names can come from data);
 *   4. no file under src/ imports the package as a namespace (the library's
 *      three files under src/app/laws are the library builder's).
 *
 * Negative controls (run on the old code): with Navbar.tsx still importing
 * the namespace, test 4 lists it (and consultation/constants.ts,
 * constants/lawsLibraryData.ts); with "FileWarning" dropped from NAV_ICONS,
 * test 1 names it; with "HandshakeSimple" dropped from TAXONOMY_ICONS, test 2
 * names it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/icons/iconMaps.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BookOpen } from "@phosphor-icons/react";
import { NAV_ICONS, NAV_ICON_FALLBACK, navIcon } from "../../components/navIcons.ts";
import { TAXONOMY_ICONS, TAXONOMY_ICON_FALLBACK, taxonomyIcon } from "./taxonomyIcons.ts";
import { LEGAL_TAXONOMY } from "../../constants/taxonomies.ts";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");
const isIcon = (v: unknown) => v != null && (typeof v === "object" || typeof v === "function");

test("every navbar icon name has an icon in NAV_ICONS", () => {
  const names = [...read("constants/navigation.navbar.ts").matchAll(/\bicon:\s*"([A-Za-z0-9]+)"/g)].map((m) => m[1]);
  assert.ok(names.length > 20, "the nav constants name their icons");
  const missing = [...new Set(names)].filter((n) => !Object.prototype.hasOwnProperty.call(NAV_ICONS, n));
  assert.deepEqual(missing, []);
  for (const [name, icon] of Object.entries(NAV_ICONS)) assert.ok(isIcon(icon), `${name} is an icon`);
});

test("every taxonomy iconName has an icon in TAXONOMY_ICONS", () => {
  const names = LEGAL_TAXONOMY.map((c) => c.iconName).filter((n): n is string => Boolean(n));
  assert.ok(names.length > 20);
  const missing = [...new Set(names)].filter((n) => !Object.prototype.hasOwnProperty.call(TAXONOMY_ICONS, n));
  assert.deepEqual(missing, []);
  for (const [name, icon] of Object.entries(TAXONOMY_ICONS)) assert.ok(isIcon(icon), `${name} is an icon`);
});

test("unknown or missing names get the fallback icon", () => {
  assert.ok(isIcon(NAV_ICON_FALLBACK));
  assert.equal(navIcon("NoSuchIcon"), NAV_ICON_FALLBACK);
  assert.equal(navIcon("toString"), NAV_ICON_FALLBACK);
  assert.equal(navIcon("Gavel"), NAV_ICONS.Gavel);
  assert.equal(TAXONOMY_ICON_FALLBACK, BookOpen);
  assert.equal(taxonomyIcon(undefined), BookOpen);
  assert.equal(taxonomyIcon(""), BookOpen);
  assert.equal(taxonomyIcon("NoSuchIcon"), BookOpen);
  assert.equal(taxonomyIcon("constructor"), BookOpen);
  assert.equal(taxonomyIcon("Mosque"), TAXONOMY_ICONS.Mosque);
});

// The library builder's files (batch seo1 plan: library replaces these).
const LIBRARY_OWNED = new Set([
  "app/laws/(index)/page.tsx",
  "app/laws/components/LibraryHero.tsx",
  "app/laws/components/ListItems.tsx",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?|mjs)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(full);
  }
  return out;
}

test("next.config.ts rewrites named icon imports to per-icon modules", () => {
  const config = readFileSync(path.join(SRC, "..", "next.config.ts"), "utf8");
  assert.match(config, /optimizePackageImports:\s*\[[^\]]*"@phosphor-icons\/react"/);
});

test("no file imports the icon package as a namespace", () => {
  const offenders = walk(SRC)
    .map((f) => path.relative(SRC, f).split(path.sep).join("/"))
    .filter((rel) => !LIBRARY_OWNED.has(rel))
    .filter((rel) => /import\s+\*\s+as\s+\w+\s+from\s+["']@phosphor-icons\/react[^"']*["']/.test(read(rel)));
  assert.deepEqual(offenders, []);
});
