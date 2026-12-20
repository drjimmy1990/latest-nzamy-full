/**
 * darkSurfaceText.test.ts — no text is written in a colour that dark mode turns
 * into a surface.
 *
 * `.dark` in src/app/globals.css redefines a few palette steps as dark SURFACES
 * (slate 50-300, gray 50-200, emerald 50/100, sky 50/100). A text class on one of
 * them in a dark branch is a 10-15 % tint on a dark card: invisible. Release 33's
 * screen check found the client home's welcome line and its profile link gone in
 * dark mode, and more of the same in the console.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(import.meta.dirname, "..");
const SURFACE = "(?:slate-(?:50|100|200|300)|gray-(?:50|100|200)|emerald-(?:50|100)|sky-(?:50|100))(?![0-9])";
/** A dark variant, the dark branch of a theme ternary, or emerald / sky 50-100 anywhere (nobody puts those on a light card). */
const FAULTS = [
  new RegExp(`dark:(?:[a-z-]+:)*text-${SURFACE}`, "g"),
  new RegExp(`\\b(?:isDark|dark)\\s*\\?\\s*["'\`][^"'\`]*?(?<![\\w:-])text-${SURFACE}`, "g"),
  /(?<![\w:-])text-(?:emerald|sky)-(?:50|100)(?![0-9])/g,
];

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /(?<!\.test)\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
}

test("no text in a colour that dark mode redefines as a surface", () => {
  const css = readFileSync(join(SRC, "app", "globals.css"), "utf8");
  for (const name of ["slate-300", "gray-200", "emerald-100", "sky-100"]) {
    assert.match(css, new RegExp(`--color-${name}: rgba\\(`), `globals.css still redefines ${name}; if not, this guard can go`);
  }
  const hits: string[] = [];
  for (const file of sources(SRC)) {
    // comments explain the trap by its class names
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/^[ \t]*\/\/.*$/gm, "");
    for (const fault of FAULTS) {
      for (const m of code.matchAll(fault)) hits.push(`${file.slice(SRC.length + 1)}:${code.slice(0, m.index).split("\n").length}: ${m[0].slice(-40)}`);
    }
  }
  assert.deepEqual(hits, []);
});
